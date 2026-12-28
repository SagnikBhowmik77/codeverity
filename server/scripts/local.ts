// The API with an empty database on this computer, for trying things out without touching the real
// one. Everything is gone when it stops. Signing in still goes through the Supabase project in
// server/.env. Run: node --env-file=.env scripts/local.ts [--ai] [--admin]
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { generateVAPIDKeys } from 'web-push';
import type { AdminStore } from '../src/admin.ts';
import { createAi } from '../src/ai/setup.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp } from '../src/app.ts';
import { createSessionGate, supabaseTokenVerifier } from '../src/auth.ts';
import { config } from '../src/config.ts';
import { createBox, createHub } from '../src/connections.ts';
import { createForges } from '../src/forges.ts';
import { createGithub } from '../src/github.ts';
import { createLive } from '../src/live.ts';
import { createNotices } from '../src/notices.ts';
import { createPackageCheck } from '../src/packages.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { createPush } from '../src/push.ts';
import { memoryReviewStore } from '../src/reviews.ts';
import { MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES } from '../src/routes/reviews.ts';
import { createStarter } from '../src/starter.ts';
import { pgTables } from '../src/tables.ts';
import { memoryTeamStore } from '../src/teams.ts';

const db = new PGlite();
await db.exec(`
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb, last_sign_in_at timestamptz);
  create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid, status text);
  create table auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz default now(), updated_at timestamptz, refreshed_at timestamp, not_after timestamptz, user_agent text);`);
for (const name of ['001_init', '002_teams', '003_connections', '004_everything', '005_community', '006_studio']) await db.exec(readFileSync(new URL(`../../db/${name}.sql`, import.meta.url), 'utf8'));
// Reviews and teams live in memory, so rows that point at them cannot be checked.
await db.exec('set session_replication_role = replica');

const tables = pgTables((sql, values) => db.query(sql, values));
const teams = memoryTeamStore();
const store = memoryReviewStore(teams);
const people = new Map<string, Profile>();
const profiles = memoryProfileStore();
const saved = profiles.get;
profiles.get = async (id) => (await saved(id)) ?? people.get(id) ?? null;
profiles.update = async (id, patch) => { const p = people.get(id)!; Object.assign(p, patch); return { ...p }; };
const real = supabaseTokenVerifier(config.supabaseUrl);
const auth = {
  async verifyToken(token: string) {
    const user = await real(token);
    if (user && !people.has(user.id)) people.set(user.id, { id: user.id, fullName: 'Test Person', bio: '', role: process.argv.includes('--admin') ? 'admin' : 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: new Date().toISOString() });
    if (user?.sessionId) await db.query('insert into auth.sessions (id, user_id) values ($1, $2) on conflict do nothing', [user.sessionId, user.id]);
    return user;
  },
  profiles,
  gate: createSessionGate(tables),
};
const keys = generateVAPIDKeys();
const push = createPush(tables, { publicKey: keys.publicKey, privateKey: keys.privateKey, contact: 'mailto:nobody@example.com' });
const notices = createNotices(tables, push);
const limits = { files: MAX_FILES, fileBytes: MAX_FILE_BYTES, totalBytes: MAX_TOTAL_BYTES };
const forges = createForges({ limits });
const hub = createHub({ tables, box: createBox(randomBytes(32).toString('hex')), forges, appUrl: config.appUrl });
const ended = (id: string) => {
  void (async () => {
    const review = await store.any(id);
    if (!review || review.ai?.status === 'waiting' || review.ai?.status === 'running') return;
    if (!review.private) await notices.tell([review.author.id], { kind: 'review', link: `/reviews/${id}`, body: `${review.project.name}: ${review.score} out of 100` });
    await hub.finished(review);
  })().catch((err) => console.error(`[ended] ${id}: ${err.message}`));
};
const ai = process.argv.includes('--ai') ? createAi(config, tables) : null;
const checker = createChecker(store, { onDone: (id) => { reviewer?.add(id); ended(id); }, onFail: ended });
const reviewer = ai && createReviewer(store, checker, ai, { onDone: ended });
const live = createLive(auth, teams, { origins: config.clientOrigins });
// Figures of this copy. Reviews are in memory, so the counts of the real SQL function would be 0.
const admin: AdminStore = {
  async stats() { return (await db.query<{ s: Awaited<ReturnType<AdminStore['stats']>> }>('select admin_stats() as s')).rows[0].s; },
  async people(wanted) { const list = [...people.values()].filter((p) => p.fullName.toLowerCase().includes(wanted.toLowerCase())); return { total: list.length, people: list.map((p) => ({ id: p.id, fullName: p.fullName, email: '', role: p.role, suspended: p.suspended, createdAt: p.createdAt, lastSeen: null, reviews: 0 })) }; },
  async change(id, change) { const p = people.get(id); if (p) Object.assign(p, change); return Boolean(p); },
};
const app = createApp({
  admin, auth, teams, live, reviews: store, checker, reviewer, ai, tables, notices, push, forges, hub,
  github: createGithub({ token: config.githubToken, limits }), packages: createPackageCheck(), starter: createStarter({ token: config.githubToken }), forgetSession: auth.gate.forget,
}, { ...config, submissionsPerMinute: 60, requestsPerMinute: 2000 });
live.attach(app.listen(config.port, () => console.log(`Test copy of the CodeVerity API on http://localhost:${config.port}, AI ${ai ? 'on' : 'off'}`)));
