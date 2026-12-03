-- Live TTS files in the tts-cache bucket. Preset FAQ audio is not stored here.
create table if not exists public.tts_cache_entries (
  storage_key text primary key,
  size_bytes int not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);

create index if not exists tts_cache_entries_last_used_idx
  on public.tts_cache_entries (last_used_at);

alter table public.tts_cache_entries enable row level security;
