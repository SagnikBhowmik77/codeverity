// A whole server for tests: the real routes, a real Postgres with the real db/004 script, and a
// pretend AI. Reviews and teams live in memory, so rows that point at them are not checked.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import type { Ai } from '../src/ai/gemini.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp, type AppDeps } from '../src/app.ts';
import { createSessionGate } from '../src/auth.ts';
import { config } from '../src/config.ts';
import { createNotices } from '../src/notices.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { memoryReviewStore } from '../src/reviews.ts';
import { pgTables } from '../src/tables.ts';
import { memoryTeamStore } from '../src/teams.ts';

export const asha = '00000000-0000-4000-8000-0000000000a1';
export const ravi = '00000000-0000-4000-8000-0000000000a2';
export const mina = '00000000-0000-4000-8000-0000000000a3';
export const boss = '00000000-0000-4000-8000-0000000000a4';
const NAMES: Record<string, string> = { [asha]: 'Asha', [ravi]: 'Ravi', [mina]: 'Mina', [boss]: 'Boss' };
const person = (id: string, role: Profile['role'] = 'user'): Profile => ({ id, fullName: NAMES[id], bio: '', role, explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: '2026-01-01T00:00:00Z' });

export async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, last_sign_in_at timestamptz);
    create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
    create table auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz default now(), updated_at timestamptz, refreshed_at timestamp, not_after timestamptz, user_agent text);`);
  for (const name of ['001_init', '002_teams', '003_connections', '004_everything', '005_community', '006_studio']) await db.exec(readFileSync(new URL(`../../db/${name}.sql`, import.meta.url), 'utf8'));
  await db.exec(`insert into auth.users (id) values ('${asha}'), ('${ravi}'), ('${mina}'), ('${boss}'); set session_replication_role = replica`);
  return db;
}

export async function start(t: TestContext, more: (parts: { tables: ReturnType<typeof pgTables>; store: ReturnType<typeof memoryReviewStore> }) => Partial<AppDeps> = () => ({}), aiRequestsPerDay = 1000) {
  const db = await database();
  const tables = pgTables((sql, values) => db.query(sql, values));
  const teams = memoryTeamStore();
  // The memory store calls people by their id; here they have names.
  const get = teams.get;
  teams.get = async (id) => { const team = await get(id); return team && { ...team, members: team.members.map((m) => ({ ...m, name: NAMES[m.id] })) }; };
  const store = memoryReviewStore(teams);
  const prompts: string[] = [];
  const answers: unknown[] = [];
  const ai: Ai = { ask: async (q) => { prompts.push(`${q.system}\n${q.prompt}`); return { data: (answers.shift() ?? { summary: 's', findings: [], verdicts: [] }) as never, model: 'fake' }; } };
  const checker = createChecker(store, { onDone: (id) => reviewer.add(id) });
  const reviewer = createReviewer(store, checker, ai);
  // Every look at the clock is a minute later, so nothing is remembered.
  let clock = Date.now();
  const gate = createSessionGate(tables, () => (clock += 60_000));
  // A token is the person, and if wanted the device and how they signed in.
  const auth = { verifyToken: async (token: string) => { const [id, sessionId, aal] = token.split('|'); return { id, email: `${id.slice(-2)}@private.example`, ...(sessionId && { sessionId, aal }) }; }, profiles: memoryProfileStore([person(asha), person(ravi), person(mina), person(boss, 'admin')]), gate };
  const app = createApp({ auth, reviews: store, teams, checker, reviewer, ai, tables, notices: createNotices(tables, null), forgetSession: gate.forget, ...more({ tables, store }) }, { ...config, requestsPerMinute: 10_000, submissionsPerMinute: 1000, aiRequestsPerDay });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(async () => { server.close(); server.closeAllConnections(); await db.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (as: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(as && { authorization: `Bearer ${as}` }), 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : null) as any };
  };
  const ok = async (...args: Parameters<typeof call>) => {
    const r = await call(...args);
    assert.ok(r.status < 300, `${args.slice(1, 3).join(' ')}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const refused = async (code: string, ...args: Parameters<typeof call>) => {
    const r = await call(...args);
    assert.equal(r.body?.error?.code, code, `${args.slice(1, 3).join(' ')}: ${r.status} ${JSON.stringify(r.body)}`);
  };
  const settle = async () => { await checker.idle(); await reviewer.idle(); };
  const submit = async (as: string, files: Record<string, string>, where: object = { projectName: 'Work' }) => {
    const { id } = await ok(as, 'POST', '/reviews', { ai: true, ...where, files: Object.entries(files).map(([fileName, content]) => ({ fileName, content })) });
    await settle();
    return id as string;
  };
  const review = async (as: string, id: string) => (await ok(as, 'GET', `/reviews/${id}`)) as { review: any; notChecked: string[] };
  const group = async (kind: 'team' | 'class', ...members: string[]) => {
    const { id } = await ok(asha, 'POST', '/teams', { name: 'Group', kind });
    const { joinCode } = (await ok(asha, 'GET', `/teams/${id}`)).team;
    for (const m of members) await ok(m, 'POST', `/teams/join/${joinCode}`);
    return id as string;
  };
  return { db, tables, teams, store, checker, call, ok, refused, submit, review, group, settle, prompts, answers };
}
