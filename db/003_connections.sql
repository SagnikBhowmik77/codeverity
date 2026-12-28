-- CodeVerity: GitHub sign-in, emails about finished reviews, and the admin dashboard.
-- Run once in Supabase -> SQL Editor, after 002_teams.sql. Running it again is safe; nothing here
-- deletes data.

-- ── profiles and reviews ────────────────────────────────────────────────────
alter table public.profiles add column if not exists email_when_done boolean not null default false;
alter table public.profiles add column if not exists suspended boolean not null default false;
-- Set just before the email goes out, so a review is never announced twice.
alter table public.reviews add column if not exists emailed_at timestamptz;
create index if not exists reviews_created_idx on public.reviews (created_at desc);

-- GitHub gives a name as "name", and some people there have only a user name.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  given jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(nullif(trim(given ->> 'full_name'), ''), nullif(trim(given ->> 'name'), ''), nullif(trim(given ->> 'user_name'), ''), ''), 80))
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ── the admin dashboard ─────────────────────────────────────────────────────
-- Figures only: no code, no findings and no file names.
create or replace function public.admin_stats()
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select jsonb_build_object(
    'people', (select count(*) from public.profiles),
    'newPeople', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'activePeople', (select count(distinct author_id) from public.reviews where created_at > now() - interval '30 days'),
    'suspended', (select count(*) from public.profiles where suspended),
    'reviews', (select count(*) from public.reviews),
    'reviewStatus', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.reviews group by status) s),
    'aiStatus', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (
      select metrics -> 'ai' ->> 'status' status, count(*) n from public.reviews
      where created_at > now() - interval '30 days' and metrics -> 'ai' ->> 'status' is not null group by 1) s),
    'aiProblems', (select coalesce(jsonb_object_agg(problem, n), '{}'::jsonb) from (
      select metrics -> 'ai' ->> 'problem' problem, count(*) n from public.reviews
      where created_at > now() - interval '30 days' and metrics -> 'ai' ->> 'status' = 'failed' and metrics -> 'ai' ->> 'problem' is not null group by 1) s),
    'languages', (select coalesce(jsonb_object_agg(language, n), '{}'::jsonb) from (select language, count(*) n from public.review_files group by language) s),
    'teams', (select count(*) from public.teams where kind = 'team'),
    'classes', (select count(*) from public.teams where kind = 'class'),
    'databaseBytes', pg_catalog.pg_database_size(pg_catalog.current_database()),
    'days', (select jsonb_agg(jsonb_build_object('day', d.day, 'reviews', coalesce(r.n, 0)) order by d.day) from
      (select pg_catalog.to_char((now() at time zone 'UTC')::date - i, 'YYYY-MM-DD') as day from pg_catalog.generate_series(0, 29) i) d
      left join (select pg_catalog.to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*) n from public.reviews
        where created_at > now() - interval '31 days' group by 1) r on r.day = d.day)
  );
$$;

create or replace function public.admin_people(wanted text default '', page_size int default 25, skip int default 0)
returns table (id uuid, full_name text, email text, role text, suspended boolean, created_at timestamptz, last_seen timestamptz, reviews bigint, total bigint)
language sql
stable
security definer set search_path = ''
as $$
  select p.id, p.full_name, u.email::text, p.role, p.suspended, p.created_at, u.last_sign_in_at,
    (select count(*) from public.reviews r where r.author_id = p.id), count(*) over ()
  from public.profiles p join auth.users u on u.id = p.id
  where wanted = '' or strpos(lower(p.full_name), lower(wanted)) > 0 or strpos(lower(u.email::text), lower(wanted)) > 0
  order by p.created_at desc, p.id
  limit least(page_size, 100) offset greatest(skip, 0);
$$;

-- Only the API may call these; browsers cannot.
revoke all on function public.admin_stats() from public, anon, authenticated;
revoke all on function public.admin_people(text, int, int) from public, anon, authenticated;
grant execute on function public.admin_stats() to service_role;
grant execute on function public.admin_people(text, int, int) to service_role;

notify pgrst, 'reload schema';

-- ── your first admin ────────────────────────────────────────────────────────
-- Sign up in the app first. Then run this line by itself, with your own email address:
--   update public.profiles set role = 'admin' where id = (select id from auth.users where email = 'you@example.com');
