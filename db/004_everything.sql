-- CodeVerity: everything the second round of features stores (steps 8A to 8M).
-- Run once in Supabase -> SQL Editor, after 003_connections.sql. Running it again is safe; nothing
-- here deletes data.

-- ── wider choices for what is there already ─────────────────────────────────
alter table public.review_files drop constraint if exists review_files_language_check;
alter table public.review_files add constraint review_files_language_check check (language in (
  'javascript', 'typescript', 'python', 'java', 'cpp', 'go', 'rust', 'csharp', 'php', 'kotlin', 'swift', 'sql', 'html', 'css', 'docker', 'config'));
alter table public.profiles drop constraint if exists profiles_explain_language_check;
alter table public.profiles add constraint profiles_explain_language_check check (explain_language in ('en', 'hi', 'bn', 'ta', 'te', 'mr'));

-- What a member of a team may do. The owner is in teams.owner_id and can do everything.
alter table public.team_members add column if not exists role text not null default 'member';
alter table public.team_members drop constraint if exists team_members_role_check;
alter table public.team_members add constraint team_members_role_check check (role in ('admin', 'reviewer', 'member', 'viewer'));

-- ── people ──────────────────────────────────────────────────────────────────
create table if not exists public.user_settings (
  user_id         uuid primary key references public.profiles (id) on delete cascade,
  plan            text not null default 'free' check (plan in ('free', 'student', 'pro')), -- only an admin changes it
  weekly_email    boolean not null default false,
  weekly_sent_at  timestamptz,
  share_fixes     boolean not null default false, -- lets others see fixes, without a name
  handle          text unique check (handle ~ '^[a-z0-9][a-z0-9-]{2,29}$'), -- the public portfolio
  portfolio       jsonb not null default '{}'::jsonb,
  tour_done       boolean not null default false,
  updated_at      timestamptz not null default now()
);

-- What somebody did to learn. It feeds streaks, badges, the skill tree and the understanding score.
create table if not exists public.activity (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (char_length(kind) <= 40),
  review_id   uuid references public.reviews (id) on delete cascade,
  topic       text not null default '' check (char_length(topic) <= 80),
  points      numeric not null default 0 check (points between 0 and 1), -- how well it went
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists activity_user_idx on public.activity (user_id, created_at desc);
create index if not exists activity_review_idx on public.activity (review_id);

create table if not exists public.revision_cards (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  review_id   uuid not null references public.reviews (id) on delete cascade,
  finding_id  uuid not null,
  front       jsonb not null, -- the code, and where it is
  back        jsonb not null, -- what was wrong, and what to do
  topic       text not null default '',
  step        int not null default 0 check (step >= 0),
  due_at      timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  unique (user_id, finding_id)
);
create index if not exists revision_cards_due_idx on public.revision_cards (user_id, due_at);

-- Whether findings turned out to be right, by how sure CodeVerity was of them.
create table if not exists public.finding_outcomes (
  finding_id  uuid primary key,
  review_id   uuid references public.reviews (id) on delete set null,
  band        text not null check (char_length(band) <= 40),
  category    text not null default '',
  held        boolean not null, -- it was right
  how         text not null check (how in ('reproduced', 'fixed', 'dismissed', 'judged', 'withdrawn')),
  created_at  timestamptz not null default now()
);
create index if not exists finding_outcomes_band_idx on public.finding_outcomes (band);

create table if not exists public.fix_examples (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  finding_id  uuid not null unique,
  category    text not null,
  language    text not null,
  issue       text not null check (char_length(issue) <= 300),
  before_code text not null check (char_length(before_code) <= 4000),
  after_code  text not null check (char_length(after_code) <= 4000),
  created_at  timestamptz not null default now()
);
create index if not exists fix_examples_kind_idx on public.fix_examples (category, language);

create table if not exists public.snippets (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  team_id     uuid references public.teams (id) on delete set null,
  title       text not null check (char_length(title) between 1 and 120),
  language    text not null,
  code        text not null check (char_length(code) between 1 and 20000),
  note        text not null default '' check (char_length(note) <= 500),
  created_at  timestamptz not null default now()
);
create index if not exists snippets_user_idx on public.snippets (user_id, created_at desc);
create index if not exists snippets_team_idx on public.snippets (team_id);

create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null,
  body        text not null check (char_length(body) <= 300),
  link        text not null default '',
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

create table if not exists public.push_devices (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 1000),
  keys        jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists push_devices_user_idx on public.push_devices (user_id);

-- ── keys and connections ────────────────────────────────────────────────────
create table if not exists public.api_keys (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  start       text not null, -- the first letters, to recognise it by
  hash        text not null unique, -- the key itself is never stored
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists api_keys_user_idx on public.api_keys (user_id);

-- Other services: Slack, GitHub, Jira and so on. secret is encrypted by the server.
create table if not exists public.connections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  team_id     uuid references public.teams (id) on delete cascade,
  kind        text not null check (kind in ('webhook', 'slack', 'discord', 'msteams', 'github', 'gitlab', 'bitbucket', 'jira', 'linear', 'classroom')),
  name        text not null check (char_length(name) between 1 and 80),
  settings    jsonb not null default '{}'::jsonb,
  secret      text not null default '',
  last_ok     boolean,
  last_note   text not null default '',
  last_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists connections_user_idx on public.connections (user_id);
create index if not exists connections_team_idx on public.connections (team_id);

create table if not exists public.schedules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  review_id   uuid not null references public.reviews (id) on delete cascade, -- the version it starts from
  every_days  int not null check (every_days between 1 and 90),
  next_at     timestamptz not null,
  created_at  timestamptz not null default now(),
  unique (user_id, review_id)
);
create index if not exists schedules_next_idx on public.schedules (next_at);

-- How much of the daily limits somebody has used.
create table if not exists public.usage_days (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  day       date not null,
  ai        int not null default 0,
  reviews   int not null default 0,
  primary key (user_id, day)
);

-- ── teams ───────────────────────────────────────────────────────────────────
create table if not exists public.team_log (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null check (char_length(action) <= 60),
  detail      text not null default '' check (char_length(detail) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists team_log_team_idx on public.team_log (team_id, created_at desc);

create table if not exists public.decisions (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  author_id   uuid references public.profiles (id) on delete set null,
  review_id   uuid references public.reviews (id) on delete set null,
  title       text not null check (char_length(title) between 3 and 160),
  why         text not null check (char_length(why) between 1 and 3000),
  instead_of  text not null default '' check (char_length(instead_of) <= 1000),
  file_name   text not null default '' check (char_length(file_name) <= 260),
  created_at  timestamptz not null default now()
);
create index if not exists decisions_team_idx on public.decisions (team_id, created_at desc);

create table if not exists public.finding_tasks (
  id           uuid primary key default gen_random_uuid(),
  review_id    uuid not null references public.reviews (id) on delete cascade,
  finding_id   uuid not null,
  issue        text not null check (char_length(issue) <= 300),
  assignee_id  uuid references public.profiles (id) on delete set null,
  due_on       date,
  status       text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  ticket       text not null default '', -- its address in Jira or Linear
  created_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (review_id, finding_id)
);
create index if not exists finding_tasks_assignee_idx on public.finding_tasks (assignee_id, status);

-- What the AI worked out about a whole team or class.
create table if not exists public.team_notes (
  team_id     uuid not null references public.teams (id) on delete cascade,
  kind        text not null check (char_length(kind) <= 40),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (team_id, kind)
);

-- ── signed-in devices and two-step login ────────────────────────────────────
-- An access token works for up to an hour after its session has ended, so the API looks here too.
create table if not exists public.ended_sessions (
  session_id  uuid primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  ended_at    timestamptz not null default now()
);

create or replace function public.session_state(who uuid, session uuid)
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mfa', exists (select 1 from auth.mfa_factors f where f.user_id = who and f.status::text = 'verified'),
    'ended', exists (select 1 from public.ended_sessions e where e.session_id = session));
$$;

create or replace function public.list_sessions(who uuid)
returns table (id uuid, created_at timestamptz, used_at timestamptz, user_agent text)
language sql
stable
security definer set search_path = ''
as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at), left(coalesce(s.user_agent, ''), 300)
  from auth.sessions s where s.user_id = who and (s.not_after is null or s.not_after > now())
  order by 3 desc limit 50;
$$;

create or replace function public.end_session(who uuid, session uuid)
returns boolean
language plpgsql
security definer set search_path = ''
as $$
begin
  delete from auth.sessions s where s.id = session and s.user_id = who;
  if not found then return false; end if;
  insert into public.ended_sessions (session_id, user_id) values (session, who) on conflict do nothing;
  delete from public.ended_sessions where ended_at < now() - interval '2 days';
  return true;
end;
$$;

-- Counts one more use, or answers null when the limit has been reached.
create or replace function public.use_one(who uuid, what text, most int)
returns int
language plpgsql
security definer set search_path = ''
as $$
declare
  used int;
begin
  insert into public.usage_days (user_id, day) values (who, (now() at time zone 'UTC')::date) on conflict do nothing;
  if what = 'ai' then
    update public.usage_days set ai = ai + 1 where user_id = who and day = (now() at time zone 'UTC')::date and ai < most returning ai into used;
  else
    update public.usage_days set reviews = reviews + 1 where user_id = who and day = (now() at time zone 'UTC')::date and reviews < most returning reviews into used;
  end if;
  return used;
end;
$$;

-- How findings of each kind of certainty turned out, for everybody together.
create or replace function public.outcome_counts()
returns table (band text, held bigint, total bigint)
language sql
stable
security definer set search_path = ''
as $$
  select o.band, count(*) filter (where o.held), count(*) from public.finding_outcomes o group by o.band;
$$;

-- ── Access ──────────────────────────────────────────────────────────────────
-- As before: browsers never read these tables. Every request goes through the API.
do $$
declare
  t text;
begin
  foreach t in array array['user_settings', 'activity', 'revision_cards', 'finding_outcomes', 'fix_examples', 'snippets', 'notifications', 'push_devices',
    'api_keys', 'connections', 'schedules', 'usage_days', 'team_log', 'decisions', 'finding_tasks', 'team_notes', 'ended_sessions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end;
$$;

revoke all on function public.session_state(uuid, uuid), public.list_sessions(uuid), public.end_session(uuid, uuid), public.use_one(uuid, text, int), public.outcome_counts() from public, anon, authenticated;
grant execute on function public.session_state(uuid, uuid), public.list_sessions(uuid), public.end_session(uuid, uuid), public.use_one(uuid, text, int), public.outcome_counts() to service_role;

notify pgrst, 'reload schema';
