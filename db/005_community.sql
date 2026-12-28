-- CodeVerity: the third round of features (111 to 150): undoing changes, reviews between people,
-- mentors, the bug of the week, and README files as a part of a project.
-- Run once in Supabase -> SQL Editor, after 004_everything.sql. Running it again is safe; nothing
-- here deletes data.

-- README and other text files can be checked together with the code.
alter table public.review_files drop constraint if exists review_files_language_check;
alter table public.review_files add constraint review_files_language_check check (language in (
  'javascript', 'typescript', 'python', 'java', 'cpp', 'go', 'rust', 'csharp', 'php', 'kotlin', 'swift', 'sql', 'html', 'css', 'docker', 'config', 'docs'));

-- ── changes CodeVerity made to the code, and how to take them back ──────────
create table if not exists public.applied_fixes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  project_id  uuid not null references public.projects (id) on delete cascade,
  review_id   uuid references public.reviews (id) on delete set null, -- the version it led to
  kind        text not null check (kind in ('fix', 'rename', 'remove', 'undo')),
  title       text not null check (char_length(title) <= 300),
  edits       jsonb not null, -- what to put back, and where
  undone_at   timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists applied_fixes_project_idx on public.applied_fixes (project_id, created_at desc);
create index if not exists applied_fixes_user_idx on public.applied_fixes (user_id);
create index if not exists applied_fixes_review_idx on public.applied_fixes (review_id);

-- ── review somebody's code, and get a review of yours ───────────────────────
-- Neither side learns who the other is.
create table if not exists public.exchange_posts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  review_id    uuid not null references public.reviews (id) on delete cascade,
  ask          text not null default '' check (char_length(ask) <= 300),
  status       text not null default 'open' check (status in ('open', 'taken', 'done')),
  reviewer_id  uuid references public.profiles (id) on delete set null,
  taken_at     timestamptz,
  answer       jsonb,
  done_at      timestamptz,
  useful       boolean, -- what the person who asked thought of it
  created_at   timestamptz not null default now(),
  check (reviewer_id is distinct from user_id)
);
-- One question at a time, so nobody can spend a credit twice.
create unique index if not exists exchange_posts_one_idx on public.exchange_posts (user_id) where status <> 'done';
-- And one review in hand at a time.
create unique index if not exists exchange_posts_hand_idx on public.exchange_posts (reviewer_id) where status = 'taken';
create index if not exists exchange_posts_open_idx on public.exchange_posts (status, created_at);
create index if not exists exchange_posts_reviewer_idx on public.exchange_posts (reviewer_id);
create index if not exists exchange_posts_review_idx on public.exchange_posts (review_id);

-- ── mentors ─────────────────────────────────────────────────────────────────
create table if not exists public.mentors (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  active      boolean not null default true,
  about       text not null check (char_length(about) <= 500),
  languages   jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.mentor_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  mentor_id   uuid not null references public.profiles (id) on delete cascade,
  review_id   uuid references public.reviews (id) on delete cascade,
  finding     jsonb not null, -- the problem and the lines around it; the mentor sees nothing else
  message     text not null check (char_length(message) <= 1000),
  times       jsonb not null default '[]'::jsonb, -- when the person could meet
  status      text not null default 'asked' check (status in ('asked', 'accepted', 'declined', 'cancelled')),
  meet_at     timestamptz,
  link        text not null default '' check (link = '' or link ~ '^https://'),
  reply       text not null default '' check (char_length(reply) <= 2000),
  created_at  timestamptz not null default now(),
  check (mentor_id <> user_id)
);
create index if not exists mentor_requests_user_idx on public.mentor_requests (user_id, created_at desc);
create index if not exists mentor_requests_mentor_idx on public.mentor_requests (mentor_id, created_at desc);
create index if not exists mentor_requests_review_idx on public.mentor_requests (review_id);

-- ── bug of the week ─────────────────────────────────────────────────────────
create table if not exists public.bug_hunts (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  week        text not null check (week ~ '^\d{4}-W\d{2}$'),
  tries       int not null default 0 check (tries between 0 and 3),
  lines       jsonb not null default '[]'::jsonb,
  solved      boolean not null default false,
  created_at  timestamptz not null default now(),
  primary key (user_id, week)
);
create index if not exists bug_hunts_week_idx on public.bug_hunts (week, solved);

-- ── Access ──────────────────────────────────────────────────────────────────
-- As before: browsers never read these tables. Every request goes through the API.
do $$
declare
  t text;
begin
  foreach t in array array['applied_fixes', 'exchange_posts', 'mentors', 'mentor_requests', 'bug_hunts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end;
$$;

notify pgrst, 'reload schema';
