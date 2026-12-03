-- Collapse to one 1536-d embedding column.
-- Existing vectors are discarded because the old columns used different models.

drop function if exists public.match_knowledge_chunks(vector, integer);
drop function if exists public.match_knowledge_chunks_bge(vector, integer);

alter table public.knowledge_chunks drop column if exists embedding_bge;
alter table public.knowledge_chunks drop column if exists embedding;
alter table public.knowledge_chunks add column if not exists embedding vector(1536);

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
