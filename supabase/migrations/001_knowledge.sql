-- Campus knowledge for the HKU guide.
-- text-embedding-3-large defaults to 3072 dimensions.
-- pgvector ANN indexes reject vectors that large, so this corpus uses exact cosine search.
-- A curated campus set is small enough for that.

create extension if not exists vector;

create table if not exists knowledge_chunks (
  id uuid primary key default gen_random_uuid(),
  source_url text not null,
  title text not null,
  content text not null,
  locale text,
  embedding vector(3072),
  embedding_bge vector(1024),
  created_at timestamptz not null default now()
);

create index if not exists knowledge_chunks_source_idx on knowledge_chunks (source_url);

create or replace function match_knowledge_chunks(
  query_embedding vector(3072),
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

create or replace function match_knowledge_chunks_bge(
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
    knowledge_chunks.id,
    knowledge_chunks.source_url,
    knowledge_chunks.title,
    knowledge_chunks.content,
    knowledge_chunks.locale,
    1 - (knowledge_chunks.embedding_bge <=> query_embedding) as similarity
  from knowledge_chunks
  where knowledge_chunks.embedding_bge is not null
  order by knowledge_chunks.embedding_bge <=> query_embedding
  limit match_count;
$$;
