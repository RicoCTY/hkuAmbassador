-- HKU Ambassador v3: Production Hybrid RAG (FTS + pg_trgm + optional pgvector RRF),
-- Layer 1.5 Fuzzy/Semantic Cache (zero extra API keys), Supabase Distributed Rate Limiting,
-- Structured Interaction Telemetry, and HITL Layer 1 FAQ Flywheel.

create extension if not exists vector;
create extension if not exists pg_trgm;

-- 1. Upgrade knowledge_chunks with Full-Text Search vector alongside pgvector + pg_trgm
alter table public.knowledge_chunks
  add column if not exists fts tsvector
  generated always as (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(content, ''))) stored;

create index if not exists knowledge_chunks_fts_idx
  on public.knowledge_chunks using gin (fts);

-- 2. Upgrade match_knowledge_hybrid to Reciprocal Rank Fusion (RRF)
create or replace function public.match_knowledge_hybrid(
  query_text text,
  query_embedding vector(1024) default null,
  match_count int default 6
)
returns table (
  id uuid,
  source_url text,
  title text,
  content text,
  locale text,
  similarity float
)
language sql
stable
as $$
  with dense as (
    select
      k.id,
      row_number() over (order by k.embedding <=> query_embedding) as rank_ix,
      greatest(0.0, 1.0 - (k.embedding <=> query_embedding)) as cos_sim
    from public.knowledge_chunks k
    where query_embedding is not null and k.embedding is not null
    order by k.embedding <=> query_embedding
    limit greatest(match_count * 4, 20)
  ),
  lexical as (
    select
      k.id,
      row_number() over (
        order by (
          ts_rank_cd(k.fts, websearch_to_tsquery('simple', query_text))
          + similarity(lower(k.title || ' ' || k.content), lower(query_text))
        ) desc
      ) as rank_ix,
      similarity(lower(k.title || ' ' || k.content), lower(query_text)) as trgm_sim
    from public.knowledge_chunks k
    where k.fts @@ websearch_to_tsquery('simple', query_text)
       or similarity(lower(k.title || ' ' || k.content), lower(query_text)) > 0.05
    limit greatest(match_count * 4, 20)
  ),
  combined as (
    select
      coalesce(d.id, l.id) as id,
      (
        coalesce(1.0 / (60.0 + d.rank_ix), 0.0) * 1.4
        + coalesce(1.0 / (60.0 + l.rank_ix), 0.0)
      )::float as rrf_score,
      coalesce(d.cos_sim, 0.0)::float as cos_sim,
      coalesce(l.trgm_sim, 0.0)::float as trgm_sim
    from dense d
    full outer join lexical l on d.id = l.id
  )
  select
    k.id,
    k.source_url,
    k.title,
    k.content,
    k.locale,
    greatest(c.cos_sim, least(0.99, c.rrf_score * 25.0))::float as similarity
  from combined c
  join public.knowledge_chunks k on k.id = c.id
  where (query_embedding is null) or (c.cos_sim >= 0.32 or c.trgm_sim >= 0.12)
  order by c.rrf_score desc
  limit match_count;
$$;

-- 3. Extend usage_logs with real TTFT & token telemetry
alter table public.usage_logs add column if not exists ttft_ms int not null default 0;
alter table public.usage_logs add column if not exists prompt_tokens int not null default 0;
alter table public.usage_logs add column if not exists completion_tokens int not null default 0;

-- 4. Distributed Rate Limiting table + atomic RPC (uses existing Supabase, zero external Redis needed)
create table if not exists public.rate_limits (
  bucket_key text primary key,
  hits int not null default 1,
  expires_at timestamptz not null
);

create index if not exists rate_limits_expires_at_idx
  on public.rate_limits (expires_at);

create or replace function public.check_rate_limit(
  p_bucket_key text,
  p_max_hits int,
  p_window_ms int
)
returns table (
  allowed boolean,
  hits int,
  retry_after_sec int
)
language plpgsql
as $$
declare
  v_now timestamptz := now();
  v_expires timestamptz := v_now + (p_window_ms || ' milliseconds')::interval;
  v_hits int;
  v_row_expires timestamptz;
begin
  insert into public.rate_limits (bucket_key, hits, expires_at)
  values (p_bucket_key, 1, v_expires)
  on conflict (bucket_key) do update
    set hits = case
        when public.rate_limits.expires_at <= v_now then 1
        else public.rate_limits.hits + 1
      end,
      expires_at = case
        when public.rate_limits.expires_at <= v_now then v_expires
        else public.rate_limits.expires_at
      end
  returning public.rate_limits.hits, public.rate_limits.expires_at
  into v_hits, v_row_expires;

  return query
  select
    (v_hits <= p_max_hits) as allowed,
    v_hits as hits,
    greatest(1, ceil(extract(epoch from (v_row_expires - v_now)))::int) as retry_after_sec;
end;
$$;

-- 5. Layer 1.5 TTL-bounded Response Cache (works with exact + pg_trgm fuzzy match, zero embedding key needed)
create table if not exists public.semantic_cache (
  id uuid primary key default gen_random_uuid(),
  query_text text not null,
  normalized_query text not null,
  language text not null,
  reply text not null,
  links jsonb not null default '[]'::jsonb,
  mood text not null default 'happy',
  embedding vector(1024),
  grounded boolean not null default true,
  hit_count int not null default 0,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists semantic_cache_embedding_hnsw_idx
  on public.semantic_cache using hnsw (embedding vector_cosine_ops);

create index if not exists semantic_cache_trgm_idx
  on public.semantic_cache using gin (normalized_query gin_trgm_ops);

create index if not exists semantic_cache_lookup_idx
  on public.semantic_cache (language, normalized_query, expires_at);

create or replace function public.match_semantic_cache_lexical(
  target_language text,
  target_query text,
  min_similarity float default 0.72
)
returns table (
  id uuid,
  query_text text,
  reply text,
  links jsonb,
  mood text,
  similarity float
)
language sql
stable
as $$
  select
    c.id,
    c.query_text,
    c.reply,
    c.links,
    c.mood,
    similarity(c.normalized_query, target_query)::float as similarity
  from public.semantic_cache c
  where c.language = target_language
    and c.grounded = true
    and c.expires_at > now()
    and similarity(c.normalized_query, target_query) >= min_similarity
  order by similarity(c.normalized_query, target_query) desc, c.created_at desc
  limit 1;
$$;

create or replace function public.match_semantic_cache(
  target_language text,
  query_embedding vector(1024),
  min_similarity float default 0.94
)
returns table (
  id uuid,
  query_text text,
  reply text,
  links jsonb,
  mood text,
  similarity float
)
language sql
stable
as $$
  select
    c.id,
    c.query_text,
    c.reply,
    c.links,
    c.mood,
    (1.0 - (c.embedding <=> query_embedding))::float as similarity
  from public.semantic_cache c
  where c.language = target_language
    and c.grounded = true
    and c.expires_at > now()
    and c.embedding is not null
    and (1.0 - (c.embedding <=> query_embedding)) >= min_similarity
  order by c.embedding <=> query_embedding
  limit 1;
$$;

-- 6. Anonymized Chat Interactions & User Feedback (feeds the Layer 1 HITL Flywheel)
create table if not exists public.chat_interactions (
  id uuid primary key default gen_random_uuid(),
  request_id text,
  route_tier text not null,
  language text not null,
  query_text text not null,
  standalone_query text,
  reply_text text not null,
  matched_faq_id uuid references public.campus_faqs(id) on delete set null,
  retrieved_sources jsonb not null default '[]'::jsonb,
  ttft_ms int not null default 0,
  latency_ms int not null default 0,
  prompt_tokens int not null default 0,
  completion_tokens int not null default 0,
  feedback smallint check (feedback in (-1, 1)),
  feedback_note text,
  created_at timestamptz not null default now()
);

create index if not exists chat_interactions_created_at_idx
  on public.chat_interactions (created_at desc);

create index if not exists chat_interactions_feedback_idx
  on public.chat_interactions (feedback, route_tier, created_at desc);

-- 7. HITL Layer 1 FAQ Candidates (Admin Review Queue for promoting verified replies & aliases)
create table if not exists public.faq_candidates (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'merged_alias')),
  candidate_type text not null default 'new_faq' check (candidate_type in ('new_faq', 'alias_expansion')),
  target_faq_slug text,
  sample_queries text[] not null default '{}',
  occurrence_count int not null default 1,
  positive_votes int not null default 0,
  negative_votes int not null default 0,
  grounded_score float not null default 0.0,
  grounded_reason text,
  suggested_slug text not null,
  category text not null default 'faq',
  aliases text[] not null default '{}',
  question_en text not null default '',
  question_zh_hk text not null default '',
  question_zh_cn text not null default '',
  answer_en text not null default '',
  answer_zh_hk text not null default '',
  answer_zh_cn text not null default '',
  links jsonb not null default '[]'::jsonb,
  emotion text not null default 'happy',
  source_interaction_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists faq_candidates_status_idx
  on public.faq_candidates (status, positive_votes desc, occurrence_count desc);

alter table public.rate_limits enable row level security;
alter table public.semantic_cache enable row level security;
alter table public.chat_interactions enable row level security;
alter table public.faq_candidates enable row level security;

notify pgrst, 'reload schema';
