-- CodeVerity: teams, classes, comments, dismissed findings and live rooms.
-- Run once in Supabase -> SQL Editor, after 001_init.sql. Running it again is safe; nothing here
-- deletes data. Reviews that already exist are kept and marked as written by the project's owner.

-- ── teams ───────────────────────────────────────────────────────────────────
-- kind: in a "team" everybody sees the shared projects. In a "class" only the student and the
-- owner (the teacher) see a submission.
create table if not exists public.teams (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  kind        text not null default 'team' check (kind in ('team', 'class')),
  join_code   text not null unique check (char_length(join_code) = 12),
  created_at  timestamptz not null default now()
);

-- The owner has a row here too.
create table if not exists public.team_members (
  team_id    uuid not null references public.teams (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  on_board   boolean not null default false, -- takes part in the leaderboard
  joined_at  timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index if not exists team_members_user_idx on public.team_members (user_id);

create table if not exists public.team_rules (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  rule        text not null check (char_length(rule) between 5 and 300),
  created_at  timestamptz not null default now()
);
create index if not exists team_rules_team_idx on public.team_rules (team_id, created_at);

create table if not exists public.team_assignments (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  brief       text not null default '' check (char_length(brief) <= 12000),
  due_at      timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists team_assignments_team_idx on public.team_assignments (team_id, created_at);

-- ── projects and reviews ────────────────────────────────────────────────────
-- When a team is deleted, its projects stay with the people who made them.
alter table public.projects add column if not exists team_id uuid references public.teams (id) on delete set null;
alter table public.projects add column if not exists assignment_id uuid references public.team_assignments (id) on delete set null;
create index if not exists projects_team_idx on public.projects (team_id);
create unique index if not exists projects_assignment_idx on public.projects (user_id, assignment_id) where assignment_id is not null;

-- In a team project the person who submits a version need not be the one who made the project.
alter table public.reviews add column if not exists author_id uuid references public.profiles (id) on delete cascade;
update public.reviews r set author_id = p.user_id from public.projects p where p.id = r.project_id and r.author_id is null;
alter table public.reviews alter column author_id set not null;
create index if not exists reviews_author_idx on public.reviews (author_id, created_at desc);

create table if not exists public.review_comments (
  id           uuid primary key default gen_random_uuid(),
  review_id    uuid not null references public.reviews (id) on delete cascade,
  author_id    uuid not null references public.profiles (id) on delete cascade,
  body         text not null check (char_length(body) between 1 and 2000),
  file_name    text,
  line_number  int check (line_number >= 1),
  created_at   timestamptz not null default now()
);
create index if not exists review_comments_review_idx on public.review_comments (review_id, created_at);

-- A finding somebody marked as not a problem. It is recognised again in later versions of the
-- project by its kind and its quoted code.
create table if not exists public.dismissals (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete set null,
  source      text not null check (source in ('static', 'ai')),
  category    text not null,
  issue       text not null,
  file_name   text not null,
  evidence    text not null default '',
  everywhere  boolean not null default false, -- the whole kind of problem, not only this place
  reason      text not null check (reason in ('wrong', 'intended', 'minor')),
  note        text not null default '' check (char_length(note) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists dismissals_project_idx on public.dismissals (project_id);

-- ── live rooms ──────────────────────────────────────────────────────────────
create table if not exists public.live_rooms (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  review_id   uuid references public.reviews (id) on delete set null, -- the review it started from
  name        text not null check (char_length(name) between 1 and 80),
  files       jsonb not null default '[]'::jsonb, -- [{ fileName, content }], with secrets masked
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists live_rooms_team_idx on public.live_rooms (team_id);

-- ── Access ──────────────────────────────────────────────────────────────────
-- As in 001: browsers never read these tables. Every request goes through the API.
alter table public.teams            enable row level security;
alter table public.team_members     enable row level security;
alter table public.team_rules       enable row level security;
alter table public.team_assignments enable row level security;
alter table public.review_comments  enable row level security;
alter table public.dismissals       enable row level security;
alter table public.live_rooms       enable row level security;

revoke all on public.teams, public.team_members, public.team_rules, public.team_assignments, public.review_comments, public.dismissals, public.live_rooms
  from anon, authenticated;
grant select, insert, update, delete
  on public.teams, public.team_members, public.team_rules, public.team_assignments, public.review_comments, public.dismissals, public.live_rooms
  to service_role;

-- Tells Supabase's API about the new tables straight away.
notify pgrst, 'reload schema';
