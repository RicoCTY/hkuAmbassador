-- Campus knowledge for the HKU guide.
-- text-embedding-3-small is 1536 dimensions.

create extension if not exists vector;

create table if not exists knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  source_url text not null,
  title text not null,
  content text not null,
  locale text,
  embedding vector(1536),
  created_at timestamptz not null default now()
);

create index if not exists knowledge_chunks_source_idx on knowledge_chunks (source_url);

create or replace function match_knowledge_chunks(
  query_embedding vector(1536),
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
    knowledge_chunks.id,
    knowledge_chunks.source_url,
    knowledge_chunks.title,
    knowledge_chunks.content,
    knowledge_chunks.locale,
    1 - (knowledge_chunks.embedding <=> query_embedding) as similarity
  from knowledge_chunks
  where knowledge_chunks.embedding is not null
  order by knowledge_chunks.embedding <=> query_embedding
  limit match_count;
$$;
