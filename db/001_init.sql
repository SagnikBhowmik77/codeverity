-- CodeVerity: first schema for Supabase (Postgres).
-- Run once in Supabase -> SQL Editor. Running it again is safe; nothing here deletes data.
--
-- The brief's "users" table is split in two: Supabase's own auth.users holds the email and the
-- password hash, and public.profiles holds everything the app adds about a person.

-- ── profiles ────────────────────────────────────────────────────────────────
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  full_name         text not null default '' check (char_length(full_name) <= 80),
  bio               text not null default '' check (char_length(bio) <= 500),
  role              text not null default 'user' check (role in ('user', 'admin')),
  explain_level     text not null default 'beginner' check (explain_level in ('beginner', 'intermediate', 'expert')),
  explain_language  text not null default 'en' check (explain_language in ('en', 'hi', 'bn')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Every new account gets a profile. The role is never taken from the sign-up form.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(trim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 80))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ── projects ────────────────────────────────────────────────────────────────
create table if not exists public.projects (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  project_name  text not null check (char_length(project_name) between 1 and 120),
  github_url    text, -- in the brief's design; unused while repository import is out of scope
  created_at    timestamptz not null default now()
);
create index if not exists projects_user_idx on public.projects (user_id, created_at desc);

-- ── reviews ─────────────────────────────────────────────────────────────────
create table if not exists public.reviews (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  review_type    text not null default 'full' check (review_type in ('static', 'full')),
  status         text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  overall_score  int check (overall_score between 0 and 100), -- null until it has been computed
  summary        text not null default '',
  metrics        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  finished_at    timestamptz
);
create index if not exists reviews_project_idx on public.reviews (project_id, created_at desc);

-- The exact code each review looked at, so an old report always matches its own line numbers.
create table if not exists public.review_files (
  id         uuid primary key default gen_random_uuid(),
  review_id  uuid not null references public.reviews (id) on delete cascade,
  file_name  text not null check (char_length(file_name) between 1 and 260),
  language   text not null check (language in ('javascript', 'typescript', 'python', 'java', 'cpp')),
  content    text not null check (octet_length(content) <= 512000),
  unique (review_id, file_name)
);

-- ── review_findings ─────────────────────────────────────────────────────────
create table if not exists public.review_findings (
  id             uuid primary key default gen_random_uuid(),
  review_id      uuid not null references public.reviews (id) on delete cascade,
  source         text not null check (source in ('static', 'ai')),
  category       text not null default 'other',
  severity       text not null check (severity in ('critical', 'high', 'medium', 'low', 'info')),
  issue          text not null,
  explanation    text not null default '',
  suggested_fix  text not null default '',
  file_name      text not null,
  line_number    int check (line_number >= 1),
  evidence       text not null default '', -- the quoted code that proves the finding
  created_at     timestamptz not null default now()
);
create index if not exists review_findings_review_idx on public.review_findings (review_id, severity);

-- ── Access ──────────────────────────────────────────────────────────────────
-- Browsers never read these tables: every request goes through the API, which checks who is
-- asking. So row level security is on with no policies, and the browser roles get no grants.
alter table public.profiles        enable row level security;
alter table public.projects        enable row level security;
alter table public.reviews         enable row level security;
alter table public.review_files    enable row level security;
alter table public.review_findings enable row level security;

revoke all on public.profiles, public.projects, public.reviews, public.review_files, public.review_findings
  from anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete
  on public.profiles, public.projects, public.reviews, public.review_files, public.review_findings
  to service_role;
revoke all on function public.handle_new_user() from public, anon, authenticated;
