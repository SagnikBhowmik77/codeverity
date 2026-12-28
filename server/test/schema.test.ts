import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

// Runs the real migration on a real Postgres (compiled to WebAssembly), with just enough of
// Supabase's own schema around it.
const [first, second, third, fourth, fifth, sixth] = ['001_init', '002_teams', '003_connections', '004_everything', '005_community', '006_studio'].map((name) => readFileSync(new URL(`../../db/${name}.sql`, import.meta.url), 'utf8'));
const db = new PGlite();
const A = '00000000-0000-4000-8000-00000000000a';
const OLD = '00000000-0000-4000-8000-0000000000f1';

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, last_sign_in_at timestamptz);
    create table auth.mfa_factors (id uuid primary key, user_id uuid, status text);
    create table auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz default now(), updated_at timestamptz, refreshed_at timestamp, not_after timestamptz, user_agent text);
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  await db.exec(first);
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
    A, 'a@example.com', { full_name: '  Asha Roy ', role: 'admin' },
  ]);
  // A review from before there were teams.
  await db.exec(`insert into projects (id, user_id, project_name) values ('${OLD}', '${A}', 'Old'); insert into reviews (project_id) values ('${OLD}')`);
  await db.exec(second);
  await db.exec(third);
  await db.exec(fourth);
  await db.exec(fifth);
  await db.exec(sixth);
});

const as = async (role: string, query: string) => {
  await db.exec(`set role ${role}`);
  try {
    return await db.query(query);
  } finally {
    await db.exec('reset role');
  }
};

test('the scripts can be run twice, and older reviews get their author', async () => {
  await db.exec(first);
  await db.exec(second);
  await db.exec(third);
  await db.exec(fourth);
  await db.exec(fifth);
  await db.exec(sixth);
  const { rows } = await db.query('select author_id from reviews where project_id = $1', [OLD]);
  assert.deepEqual(rows, [{ author_id: A }]);
});

test('signing up creates a normal profile, even if the form asks for admin', async () => {
  const { rows } = await db.query<{ full_name: string; role: string }>('select full_name, role from profiles where id = $1', [A]);
  assert.deepEqual(rows, [{ full_name: 'Asha Roy', role: 'user' }]);
});

test('signing up works with no name or a very long one', async () => {
  await db.exec(`insert into auth.users (id, raw_user_meta_data) values
    ('00000000-0000-4000-8000-00000000000b', null),
    ('00000000-0000-4000-8000-00000000000c', jsonb_build_object('full_name', repeat('x', 200)))`);
  const { rows } = await db.query<{ n: number }>('select char_length(full_name) n from profiles where id <> $1 order by n', [A]);
  assert.deepEqual(rows.map((r) => r.n), [0, 80]);
});

test('browser roles can read none of the tables; the server role can', async () => {
  for (const table of ['profiles', 'projects', 'reviews', 'review_files', 'review_findings', 'teams', 'team_members', 'team_rules', 'team_assignments', 'review_comments', 'dismissals', 'live_rooms']) {
    for (const role of ['anon', 'authenticated']) {
      await assert.rejects(as(role, `select * from public.${table}`), /permission denied/, `${role} ${table}`);
    }
    await as('service_role', `select * from public.${table}`);
  }
});

test('scores and severities outside the allowed values are refused, and deleting an account removes its work', async () => {
  const project = (await db.query<{ id: string }>(`insert into projects (user_id, project_name) values ('${A}', 'Lab 1') returning id`)).rows[0].id;
  await assert.rejects(db.query(`insert into reviews (project_id, author_id, overall_score) values ('${project}', '${A}', 101)`), /check/);
  const review = (await db.query<{ id: string }>(`insert into reviews (project_id, author_id, overall_score) values ('${project}', '${A}', 88) returning id`)).rows[0].id;
  const finding = (severity: string) =>
    db.query(`insert into review_findings (review_id, source, severity, issue, file_name) values ('${review}', 'static', '${severity}', 'x', 'a.js')`);
  await assert.rejects(finding('awful'), /check/);
  await finding('high');
  await db.query('delete from auth.users where id = $1', [A]);
  const { rows } = await db.query<{ n: number }>('select count(*)::int n from review_findings');
  assert.equal(rows[0].n, 0);
});

test('deleting a team keeps the projects; a student has one project per assignment', async () => {
  const [owner, student] = ['00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000d2'];
  await db.exec(`insert into auth.users (id) values ('${owner}'), ('${student}')`);
  const team = (await db.query<{ id: string }>(`insert into teams (owner_id, name, kind, join_code) values ('${owner}', 'C', 'class', 'abcdefghjkmn') returning id`)).rows[0].id;
  const work = (await db.query<{ id: string }>(`insert into team_assignments (team_id, title) values ('${team}', 'Lab') returning id`)).rows[0].id;
  const add = `insert into projects (user_id, project_name, team_id, assignment_id) values ('${student}', 'Lab', '${team}', '${work}')`;
  await db.query(add);
  await assert.rejects(db.query(add), /projects_assignment_idx/);
  await db.query('delete from auth.users where id = $1', [owner]);
  const { rows } = await db.query('select team_id, assignment_id from projects where user_id = $1', [student]);
  assert.deepEqual(rows, [{ team_id: null, assignment_id: null }]);
});

test('a GitHub account gets its name from GitHub', async () => {
  await db.exec(`insert into auth.users (id, raw_user_meta_data) values
    ('00000000-0000-4000-8000-0000000000e1', '{"full_name": "", "name": "Asha Roy", "user_name": "asha"}'),
    ('00000000-0000-4000-8000-0000000000e2', '{"name": null, "user_name": "ravi"}')`);
  const { rows } = await db.query<{ full_name: string }>("select full_name from profiles where id::text like '%e_' order by id");
  assert.deepEqual(rows.map((r) => r.full_name), ['Asha Roy', 'ravi']);
});

test('the admin figures count, the list searches, and only the server may ask', async () => {
  const id = '00000000-0000-4000-8000-0000000000aa';
  await db.exec(`insert into auth.users (id, email, raw_user_meta_data) values ('${id}', 'Meera_100%@example.com', '{"full_name":"Meera"}')`);
  const project = (await db.query<{ id: string }>(`insert into projects (user_id, project_name) values ('${id}', 'P') returning id`)).rows[0].id;
  await db.exec(`insert into reviews (project_id, author_id, status, metrics) values ('${project}', '${id}', 'done', '{"ai":{"status":"failed","problem":"quota"}}'), ('${project}', '${id}', 'queued', '{}')`);
  const { s } = (await db.query<{ s: Record<string, never> & { days: { day: string; reviews: number }[]; reviewStatus: object; aiStatus: object; aiProblems: object; databaseBytes: number } }>('select admin_stats() s')).rows[0];
  assert.deepEqual([s.reviewStatus, s.aiStatus, s.aiProblems], [{ done: 1, queued: 1, }, { failed: 1 }, { quota: 1 }]);
  assert.equal(s.days.length, 30);
  assert.deepEqual(s.days.at(-1), { day: new Date().toISOString().slice(0, 10), reviews: 2 });
  assert.ok(s.databaseBytes > 0);
  // % and _ are ordinary letters in a search.
  for (const [wanted, n] of [['meera', 1], ['_100%', 1], ['x%', 0]] as const) {
    const { rows } = await db.query<{ reviews: number; total: number }>('select * from admin_people($1)', [wanted]);
    assert.equal(rows.length, n, wanted);
    if (n) assert.deepEqual([rows[0].reviews, rows[0].total], [2, 1]);
  }
  for (const role of ['anon', 'authenticated']) for (const f of ['admin_stats()', "admin_people('')"]) await assert.rejects(as(role, `select * from public.${f}`), /permission denied/);
  await as('service_role', "select * from public.admin_people('')");
  await as('service_role', 'select public.admin_stats()');
});

// Their own people: the tests above delete theirs.
const C = '00000000-0000-4000-8000-0000000000c1';
const D = '00000000-0000-4000-8000-0000000000c2';
const people = () => db.exec(`insert into auth.users (id) values ('${C}'), ('${D}') on conflict do nothing`);

test('004: browsers read none of the new tables and call none of the functions', async () => {
  await people();
  for (const t of ['user_settings', 'activity', 'revision_cards', 'finding_outcomes', 'fix_examples', 'snippets', 'notifications', 'push_devices', 'api_keys', 'connections', 'schedules', 'usage_days', 'team_log', 'decisions', 'finding_tasks', 'team_notes', 'ended_sessions']) {
    for (const role of ['anon', 'authenticated']) await assert.rejects(as(role, `select * from ${t}`), /permission denied/, `${role} ${t}`);
    await as('service_role', `select * from ${t}`);
  }
  for (const call of [`session_state('${C}', '${C}')`, `list_sessions('${C}')`, `end_session('${C}', '${C}')`, `use_one('${C}', 'ai', 5)`, 'outcome_counts()']) {
    await assert.rejects(as('authenticated', `select * from ${call}`), /permission denied/, call);
    await as('service_role', `select * from ${call}`);
  }
});

test('004: sessions can be listed and ended only by their owner, and limits stop at the most', async () => {
  await people();
  const S = '00000000-0000-4000-8000-0000000000e1';
  await db.exec(`insert into auth.sessions (id, user_id, user_agent) values ('${S}', '${C}', 'Phone')`);
  const one = async (sql: string) => Object.values((await db.query<Record<string, unknown>>(sql)).rows[0] ?? {})[0];
  assert.equal(await one(`select end_session('${D}', '${S}')`), false);
  assert.deepEqual(await one(`select session_state('${C}', '${S}')`), { mfa: false, ended: false });
  assert.equal(await one(`select user_agent from list_sessions('${C}')`), 'Phone');
  assert.equal(await one(`select end_session('${C}', '${S}')`), true);
  await db.exec(`insert into auth.mfa_factors values ('${S}', '${C}', 'verified')`);
  assert.deepEqual(await one(`select session_state('${C}', '${S}')`), { mfa: true, ended: true });
  assert.equal(await one(`select use_one('${D}', 'reviews', 2)`), 1);
  assert.equal(await one(`select use_one('${D}', 'reviews', 2)`), 2);
  assert.equal(await one(`select use_one('${D}', 'reviews', 2)`), null);
});

test('005: browsers read none of the new tables, and the rules of the exchange hold in the database', async () => {
  await people();
  for (const t of ['applied_fixes', 'exchange_posts', 'mentors', 'mentor_requests', 'bug_hunts']) {
    for (const role of ['anon', 'authenticated']) await assert.rejects(as(role, `select * from ${t}`), /permission denied/, `${role} ${t}`);
    await as('service_role', `select * from ${t}`);
  }
  await db.exec(fifth); // safe to run twice
  const project = (await db.query<{ id: string }>(`insert into projects (user_id, project_name) values ('${C}', 'X') returning id`)).rows[0].id;
  const review = (await db.query<{ id: string }>(`insert into reviews (project_id, author_id) values ('${project}', '${C}') returning id`)).rows[0].id;
  await db.query(`insert into review_files (review_id, file_name, language, content) values ('${review}', 'README.md', 'docs', 'x')`);
  const post = `insert into exchange_posts (user_id, review_id, reviewer_id, status) values`;
  await db.exec(`${post} ('${C}', '${review}', null, 'open')`);
  await assert.rejects(db.exec(`${post} ('${C}', '${review}', null, 'open')`), /exchange_posts_one_idx/);
  await assert.rejects(db.exec(`${post} ('${D}', '${review}', '${D}', 'taken')`), /check constraint/);
  await db.exec(`insert into applied_fixes (user_id, project_id, review_id, kind, title, edits) values ('${C}', '${project}', '${review}', 'fix', 't', '[]')`);
  await assert.rejects(db.exec(`insert into mentor_requests (user_id, mentor_id, finding, message, link) values ('${C}', '${D}', '{}', 'm', 'http://x')`), /check constraint/);
  await db.exec(`delete from projects where id = '${project}'`);
  assert.equal((await db.query('select 1 from applied_fixes union all select 1 from exchange_posts')).rows.length, 0);
});

test('006: browsers read none of the new tables, and everything goes with its review or person', async () => {
  await people();
  const all = ['reviewers', 'plans', 'structures', 'rubrics', 'marks', 'assignment_variants', 'variant_students', 'feedback_bank', 'ai_calls', 'ai_cache'];
  for (const t of all) {
    for (const role of ['anon', 'authenticated']) await assert.rejects(as(role, `select * from ${t}`), /permission denied/, `${role} ${t}`);
    await as('service_role', `select * from ${t}`);
  }
  for (const role of ['anon', 'authenticated']) await assert.rejects(as(role, "select ai_spending('2020-01-01')"), /permission denied/);
  await as('service_role', "select ai_spending('2020-01-01')");
  await db.exec(sixth); // safe to run twice
  const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0].id;
  const project = await one(`insert into projects (user_id, project_name) values ('${C}', 'Shop') returning id`);
  const review = await one(`insert into reviews (project_id, author_id) values ('${project}', '${C}') returning id`);
  await db.exec(`insert into review_files (review_id, file_name, language, content) values ('${review}', 'a.sh', 'shell', 'ls')`);
  const key = 'a'.repeat(64);
  await db.exec(`insert into ai_cache (user_id, key, review_id, model, data) values ('${C}', '${key}', '${review}', 'm', '{}');
    insert into ai_calls (user_id, review_id, tool, model, tokens_in, tokens_out) values ('${C}', '${review}', 'review', 'm', 10, 5), ('${C}', '${review}', 'review', 'm', 1, 1);
    insert into structures (project_id, data) values ('${project}', '{}')`);
  await assert.rejects(db.exec(`insert into ai_cache (user_id, key, model, data) values ('${C}', 'short', 'm', '{}')`), /check constraint/);
  const { rows: [{ s }] } = await db.query<{ s: any }>(`select ai_spending('2020-01-01', '${C}') s`);
  assert.deepEqual(s.rows.filter((r: any) => r.part === 'review').map((r: any) => [r.id, r.calls, r.in, r.out]), [[review, 2, 11, 6]]);
  assert.equal(s.reviews[review].project, 'Shop');
  await db.exec(`delete from projects where id = '${project}'`);
  assert.equal((await db.query('select 1 from ai_cache union all select 1 from structures')).rows.length, 0);
  assert.equal((await db.query('select review_id from ai_calls where review_id is null')).rows.length, 2); // the count stays, without its review
  await db.exec(`delete from auth.users where id = '${C}'`);
  assert.equal((await db.query('select 1 from ai_calls')).rows.length, 0);
});
