-- Krikbuzz Live - User Storage Schema for Supabase (PostgreSQL)
-- Run this once in your Supabase Dashboard -> SQL Editor.

create table if not exists public.app_users (
  id text primary key,
  email text not null unique,
  name text not null check (char_length(name) between 2 and 40),
  role text not null default 'fan' check (role in ('fan', 'admin')),
  active boolean not null default true,
  favorite_team text not null default '' check (char_length(favorite_team) <= 40),
  city text not null default '' check (char_length(city) <= 40),
  bio text not null default '' check (char_length(bio) <= 160),
  password_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz
);

create index if not exists idx_app_users_email on public.app_users (lower(email));
create index if not exists idx_app_users_updated_at on public.app_users (updated_at desc);

create or replace function public.set_app_users_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_app_users_updated_at on public.app_users;
create trigger trg_app_users_updated_at
before update on public.app_users
for each row execute function public.set_app_users_updated_at();

-- Keep Row Level Security enabled so the public/publishable key cannot read or
-- modify other users' accounts directly. The Express backend syncs via
-- SUPABASE_SERVICE_ROLE_KEY (server-side only).
alter table public.app_users enable row level security;

revoke all on table public.app_users from anon;
revoke all on table public.app_users from authenticated;
