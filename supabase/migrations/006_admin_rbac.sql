-- HKU Ambassador v4: Supabase-managed Admin RBAC (replaces env-var ADMIN_EMAIL).
-- Staff roles live in public.admin_users and sync with Supabase Auth app_metadata.role.

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references auth.users(id) on delete cascade,
  email text not null unique,
  role text not null default 'admin' check (role in ('owner', 'admin', 'editor')),
  created_at timestamptz not null default now()
);

create index if not exists admin_users_email_lower_idx
  on public.admin_users (lower(email));

alter table public.admin_users enable row level security;

-- Helper for Supabase SQL Editor: select public.grant_admin_by_email('staff@hku.hk', 'admin');
create or replace function public.grant_admin_by_email(
  p_email text,
  p_role text default 'admin'
)
returns void
language plpgsql
security definer
as $$
declare
  v_uid uuid;
  v_email text := lower(trim(p_email));
begin
  if p_role not in ('owner', 'admin', 'editor') then
    raise exception 'Invalid role: %', p_role;
  end if;

  select id into v_uid from auth.users where lower(email) = v_email limit 1;

  insert into public.admin_users (user_id, email, role)
  values (v_uid, v_email, p_role)
  on conflict (email) do update
    set user_id = coalesce(excluded.user_id, public.admin_users.user_id),
        role = excluded.role;

  if v_uid is not null then
    update auth.users
    set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('role', p_role)
    where id = v_uid;
  end if;
end;
$$;

notify pgrst, 'reload schema';
