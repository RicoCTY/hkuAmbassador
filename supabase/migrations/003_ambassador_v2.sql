-- HKU Ambassador v2:
-- 1) 1024-d BGE-M3 multilingual embeddings (SiliconFlow) + pg_trgm hybrid search
-- 2) Structured campus_faqs (FAQs & Campus POIs with trilingual replies & links)
-- 3) live2d_models (active model pack tracking in Supabase Storage)
-- 4) usage_logs (anonymous analytics for admin dashboard)

create extension if not exists vector;
create extension if not exists pg_trgm;

-- Fresh projects do not have the earlier tables. Create them before altering columns.
create table if not exists public.knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  source_url text not null,
  title text not null,
  content text not null,
  locale text,
  created_at timestamptz not null default now()
);

create index if not exists knowledge_chunks_source_idx on public.knowledge_chunks (source_url);

-- 1. Migrate knowledge_chunks to 1024-d BGE-M3 + trigram index
drop function if exists public.match_knowledge_chunks(vector, integer);
drop function if exists public.match_knowledge_hybrid(text, vector, integer);

alter table public.knowledge_chunks drop column if exists embedding;
alter table public.knowledge_chunks add column if not exists embedding vector(1024);

create index if not exists knowledge_chunks_embedding_hnsw_idx
  on public.knowledge_chunks using hnsw (embedding vector_cosine_ops);

create index if not exists knowledge_chunks_trgm_idx
  on public.knowledge_chunks using gin ((title || ' ' || content) gin_trgm_ops);

-- 2. Structured FAQs & Campus POIs (Tier 0 client cache + Tier 1 hybrid DB fast-path)
create table if not exists public.campus_faqs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  category text not null default 'faq',
  aliases text[] not null default '{}',
  question_en text not null,
  question_zh_hk text not null,
  question_zh_cn text not null,
  answer_en text not null,
  answer_zh_hk text not null,
  answer_zh_cn text not null,
  links jsonb not null default '[]'::jsonb,
  emotion text not null default 'happy',
  motion text,
  embedding vector(1024),
  audio jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.campus_faqs add column if not exists audio jsonb not null default '{}'::jsonb;

create index if not exists campus_faqs_embedding_hnsw_idx
  on public.campus_faqs using hnsw (embedding vector_cosine_ops);

create index if not exists campus_faqs_trgm_idx
  on public.campus_faqs using gin (
    (question_en || ' ' || question_zh_hk || ' ' || question_zh_cn) gin_trgm_ops
  );

-- 3. Active Live2D model packs
create table if not exists public.live2d_models (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  storage_key text not null unique,
  public_url text not null,
  size_bytes bigint not null default 0,
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create unique index if not exists live2d_models_single_active_idx
  on public.live2d_models (is_active)
  where is_active = true;

-- 4. Usage & routing telemetry for admin dashboard
create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  route_tier text not null,
  language text not null,
  latency_ms int not null default 0,
  tts_chars int not null default 0,
  matched_faq_id uuid references public.campus_faqs(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists usage_logs_created_at_idx
  on public.usage_logs (created_at desc);

-- 5. Hybrid FAQ matcher (pgvector cosine + pg_trgm + alias match)
create or replace function public.match_faqs_hybrid(
  query_text text,
  query_embedding vector(1024) default null,
  match_count int default 5
)
returns table (
  id uuid,
  slug text,
  category text,
  aliases text[],
  question_en text,
  question_zh_hk text,
  question_zh_cn text,
  answer_en text,
  answer_zh_hk text,
  answer_zh_cn text,
  links jsonb,
  emotion text,
  motion text,
  vector_score float,
  lexical_score float,
  hybrid_score float
)
language sql
stable
as $$
  with scored as (
    select
      f.id,
      f.slug,
      f.category,
      f.aliases,
      f.question_en,
      f.question_zh_hk,
      f.question_zh_cn,
      f.answer_en,
      f.answer_zh_hk,
      f.answer_zh_cn,
      f.links,
      f.emotion,
      f.motion,
      case
        when query_embedding is not null and f.embedding is not null
          then greatest(0.0, 1.0 - (f.embedding <=> query_embedding))
        else 0.0
      end as vector_score,
      greatest(
        similarity(lower(f.question_en || ' ' || f.question_zh_hk || ' ' || f.question_zh_cn), lower(query_text)),
        coalesce((
          select max(
            case
              when lower(query_text) = lower(a) then 1.0
              when char_length(a) >= 2 and lower(query_text) like '%' || lower(a) || '%'
                then least(0.97, 0.45 + char_length(a)::float / greatest(char_length(query_text), 1))
              else 0.0
            end
          )
          from unnest(f.aliases) as a
        ), 0.0)
      )::float as lexical_score
    from public.campus_faqs f
  )
  select
    s.id,
    s.slug,
    s.category,
    s.aliases,
    s.question_en,
    s.question_zh_hk,
    s.question_zh_cn,
    s.answer_en,
    s.answer_zh_hk,
    s.answer_zh_cn,
    s.links,
    s.emotion,
    s.motion,
    s.vector_score,
    s.lexical_score,
    case
      when query_embedding is not null then (0.68 * s.vector_score + 0.32 * s.lexical_score)
      else s.lexical_score
    end as hybrid_score
  from scored s
  order by hybrid_score desc
  limit match_count;
$$;

-- 6. Hybrid RAG retrieval over knowledge_chunks
create or replace function public.match_knowledge_hybrid(
  query_text text,
  query_embedding vector(1024) default null,
  match_count int default 5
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
  select
    k.id,
    k.source_url,
    k.title,
    k.content,
    k.locale,
    (
      case
        when query_embedding is not null and k.embedding is not null
          then 0.75 * greatest(0.0, 1.0 - (k.embedding <=> query_embedding))
        else 0.0
      end
      + 0.25 * similarity(lower(k.title || ' ' || k.content), lower(query_text))
    )::float as similarity
  from public.knowledge_chunks k
  order by similarity desc
  limit match_count;
$$;

create or replace function public.match_knowledge_chunks(
  query_embedding vector(1024),
  match_count int default 5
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
  select
    k.id,
    k.source_url,
    k.title,
    k.content,
    k.locale,
    (1 - (k.embedding <=> query_embedding))::float as similarity
  from public.knowledge_chunks k
  where k.embedding is not null
  order by k.embedding <=> query_embedding
  limit match_count;
$$;

alter table public.knowledge_chunks enable row level security;
alter table public.campus_faqs enable row level security;
alter table public.live2d_models enable row level security;
alter table public.usage_logs enable row level security;

notify pgrst, 'reload schema';
