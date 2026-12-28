-- CodeVerity: the fourth round of features (151 to 175): your own reviewers, plans and checklists,
-- the structure of a project, marking for teachers, and what the AI costs.
-- Run once in Supabase -> SQL Editor, after 005_community.sql. Running it again is safe; nothing
-- here deletes data.

-- Shell scripts can be checked too.
alter table public.review_files drop constraint if exists review_files_language_check;
alter table public.review_files add constraint review_files_language_check check (language in (
  'javascript', 'typescript', 'python', 'java', 'cpp', 'go', 'rust', 'csharp', 'php', 'kotlin', 'swift', 'sql', 'html', 'css', 'docker', 'config', 'docs', 'shell'));

-- ── a reviewer of your own: how strict, in what tone, and what to look at ───
create table if not exists public.reviewers (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  style       jsonb not null,
  created_at  timestamptz not null default now()
);
create index if not exists reviewers_user_idx on public.reviewers (user_id, created_at desc);

-- ── before any code is written: reviewed plans, tasks, and tricky inputs ────
create table if not exists public.plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('plan', 'tasks', 'edges')),
  title       text not null check (char_length(title) <= 160),
  data        jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists plans_user_idx on public.plans (user_id, created_at desc);

-- ── the layers somebody chose for a project ─────────────────────────────────
create table if not exists public.structures (
  project_id  uuid primary key references public.projects (id) on delete cascade,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ── marking ─────────────────────────────────────────────────────────────────
create table if not exists public.rubrics (
  assignment_id  uuid primary key references public.team_assignments (id) on delete cascade,
  team_id        uuid not null references public.teams (id) on delete cascade,
  criteria       jsonb not null,
  updated_at     timestamptz not null default now()
);

-- A draft until the teacher sends it. Students never see a draft.
create table if not exists public.marks (
  review_id      uuid primary key references public.reviews (id) on delete cascade,
  assignment_id  uuid not null references public.team_assignments (id) on delete cascade,
  team_id        uuid not null references public.teams (id) on delete cascade,
  student_id     uuid not null references public.profiles (id) on delete cascade,
  data           jsonb not null,
  sent_at        timestamptz,
  updated_at     timestamptz not null default now()
);
create index if not exists marks_assignment_idx on public.marks (assignment_id);
create index if not exists marks_team_idx on public.marks (team_id);
create index if not exists marks_student_idx on public.marks (student_id);

-- Several versions of one assignment, and which student got which.
create table if not exists public.assignment_variants (
  assignment_id  uuid primary key references public.team_assignments (id) on delete cascade,
  team_id        uuid not null references public.teams (id) on delete cascade,
  variants       jsonb not null,
  updated_at     timestamptz not null default now()
);
create table if not exists public.variant_students (
  assignment_id  uuid not null references public.team_assignments (id) on delete cascade,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  number         int not null check (number >= 0),
  created_at     timestamptz not null default now(),
  primary key (assignment_id, user_id)
);
create index if not exists variant_students_user_idx on public.variant_students (user_id);

-- A teacher's best comments.
create table if not exists public.feedback_bank (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 2000),
  category    text not null default '' check (char_length(category) <= 40),
  used        int not null default 0,
  created_at  timestamptz not null default now()
);
create index if not exists feedback_bank_user_idx on public.feedback_bank (user_id, used desc);

-- ── what the AI costs ───────────────────────────────────────────────────────
-- One row for each question to a model. Never the question itself, only its size.
create table if not exists public.ai_calls (
  id          bigint generated always as identity primary key,
  user_id     uuid references public.profiles (id) on delete cascade,
  review_id   uuid references public.reviews (id) on delete set null,
  tool        text not null default '' check (char_length(tool) <= 60),
  model       text not null check (char_length(model) <= 100),
  tokens_in   int not null default 0 check (tokens_in >= 0),
  tokens_out  int not null default 0 check (tokens_out >= 0),
  outcome     text not null default 'ok' check (outcome in ('ok', 'saved', 'failed')), -- saved: answered from ai_cache
  problem     text not null default '' check (char_length(problem) <= 40),
  created_at  timestamptz not null default now()
);
create index if not exists ai_calls_time_idx on public.ai_calls (created_at desc);
create index if not exists ai_calls_user_idx on public.ai_calls (user_id, created_at desc);
create index if not exists ai_calls_review_idx on public.ai_calls (review_id);

-- Answers for code that has not changed. They belong to one person and go with their review.
create table if not exists public.ai_cache (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  key         text not null check (key ~ '^[0-9a-f]{64}$'),
  review_id   uuid references public.reviews (id) on delete cascade,
  model       text not null,
  data        jsonb not null,
  tokens_in   int not null default 0,
  tokens_out  int not null default 0,
  created_at  timestamptz not null default now(),
  primary key (user_id, key)
);
create index if not exists ai_cache_review_idx on public.ai_cache (review_id);
create index if not exists ai_cache_time_idx on public.ai_cache (created_at);

-- Adds the rows up here, because the API only gets 1000 rows at a time. who: one person, or all.
create or replace function public.ai_spending(since timestamptz, who uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with c as materialized (
    select a.user_id, a.review_id, a.tool, a.model, a.tokens_in, a.tokens_out, a.outcome, a.problem, a.created_at
    from public.ai_calls a where a.created_at >= since and (who is null or a.user_id = who)
  ),
  sums as (
    select 'day' as part, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as id, model, outcome, count(*) n, sum(tokens_in) i, sum(tokens_out) o from c group by 2, 3, 4
    union all
    select 'tool', tool, model, outcome, count(*), sum(tokens_in), sum(tokens_out) from c group by 2, 3, 4
    union all
    select 'person', user_id::text, model, outcome, count(*), sum(tokens_in), sum(tokens_out) from c where user_id in
      (select user_id from c where user_id is not null group by user_id order by sum(tokens_in + tokens_out) desc limit 50) group by 2, 3, 4
    union all
    select 'review', review_id::text, model, outcome, count(*), sum(tokens_in), sum(tokens_out) from c where review_id in
      (select review_id from c where review_id is not null group by review_id order by sum(tokens_in + tokens_out) desc limit 50) group by 2, 3, 4
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('part', part, 'id', id, 'model', model, 'outcome', outcome, 'calls', n, 'in', i, 'out', o)) from sums), '[]'::jsonb),
    'people', coalesce((select jsonb_object_agg(p.id, p.full_name) from public.profiles p where p.id in (select user_id from c)), '{}'::jsonb),
    'reviews', coalesce((select jsonb_object_agg(r.id, jsonb_build_object('project', p.project_name, 'person', r.author_id, 'createdAt', r.created_at)) from public.reviews r join public.projects p on p.id = r.project_id where r.id in (select id::uuid from sums where part = 'review')), '{}'::jsonb),
    'problems', coalesce((select jsonb_object_agg(k, n) from (select model || ' ' || problem as k, count(*) n from c where outcome = 'failed' group by 1) x), '{}'::jsonb));
$$;

-- ── Access ──────────────────────────────────────────────────────────────────
-- As before: browsers never read these tables. Every request goes through the API.
do $$
declare
  t text;
begin
  foreach t in array array['reviewers', 'plans', 'structures', 'rubrics', 'marks', 'assignment_variants', 'variant_students', 'feedback_bank', 'ai_calls', 'ai_cache'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end;
$$;
revoke all on function public.ai_spending(timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.ai_spending(timestamptz, uuid) to service_role;

notify pgrst, 'reload schema';
