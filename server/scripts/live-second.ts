// Checks the features of steps 8A to 8M against the real Supabase project in server/.env, using
// throwaway accounts that it deletes again. The API must be running and db/004_everything.sql must
// have been run. Nothing is sent to other services. With --ai it also asks Gemini, which uses free
// daily requests. Run: node scripts/live-second.ts [--ai]
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Checker } from '../src/analysis/checker.ts';
import { config } from '../src/config.ts';
import { runSchedules } from '../src/jobs.ts';
import { supabaseReviewStore, type SavedFinding } from '../src/reviews.ts';
import { supabaseTables } from '../src/tables.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const base = `http://localhost:${config.port}`;
const made: string[] = [];
const reviewsMade: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail)?.slice(0, 600));
};
type Person = { id: string; token: string; email: string; password: string; client: SupabaseClient };
async function account(name: string): Promise<Person> {
  const email = `cv-live-${randomUUID()}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error) throw error;
  made.push(data.user.id);
  const client = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, token: signIn.data.session.access_token, email, password, client };
}
const call = async (who: Person | string, method: string, path: string, body?: object) => {
  const token = typeof who === 'string' ? who : who.token;
  const res = await fetch(`${base}/api${path}`, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function settled(who: Person | string, path: string, ready = (r: any) => r.status === 'done' || r.status === 'failed') {
  for (let i = 0; i < 90; i += 1) {
    const { body } = await call(who, 'GET', path);
    if (body?.review && ready(body.review)) return body.review;
    await wait(700);
  }
  throw new Error(`${path} did not finish`);
}
async function submit(who: Person, files: Record<string, string>, where: object = { projectName: 'Live' }, ai = false): Promise<any> {
  const sent = await call(who, 'POST', '/reviews', { ...where, ai, files: Object.entries(files).map(([fileName, content]) => ({ fileName, content })) });
  if (sent.status !== 201) throw new Error(`submit: ${JSON.stringify(sent.body)}`);
  reviewsMade.push(sent.body.id);
  return settled(who, `/reviews/${sent.body.id}`);
}
async function group(owner: Person, kind: 'team' | 'class', ...others: Person[]): Promise<string> {
  const { id } = (await call(owner, 'POST', '/teams', { name: `Live ${kind}`, kind })).body;
  const { joinCode } = (await call(owner, 'GET', `/teams/${id}`)).body.team;
  for (const p of others) await call(p, 'POST', `/teams/join/${joinCode}`);
  return id;
}
const CART = 'import os\n\ndef total(items):\n    result = 0\n    for i in range(1, len(items)):\n        result += items[i]\n    return result\n\ndef mean(items):\n    try:\n        return total(items) / len(items)\n    except:\n        pass\n';

async function access(a: Person) {
  const env = readFileSync(new URL('../../client/.env.local', import.meta.url), 'utf8');
  const publicKey = /^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m.exec(env)![1].trim();
  const tables = ['user_settings', 'activity', 'revision_cards', 'finding_outcomes', 'fix_examples', 'snippets', 'notifications', 'push_devices', 'api_keys', 'connections', 'schedules', 'usage_days', 'team_log', 'decisions', 'finding_tasks', 'team_notes', 'ended_sessions'];
  const signedIn = createClient(config.supabaseUrl, publicKey, { ...options, global: { headers: { authorization: `Bearer ${a.token}` } } });
  const open: string[] = [];
  await Promise.all(tables.map(async (t) => { if (!(await signedIn.from(t).select('*').limit(1)).error) open.push(t); }));
  check('a signed-in browser can read none of the 17 new tables', open.length === 0, open);
  const functions = { session_state: { who: a.id, session: randomUUID() }, list_sessions: { who: a.id }, end_session: { who: a.id, session: randomUUID() }, use_one: { who: a.id, what: 'ai', most: 9 }, outcome_counts: {} };
  const callable: string[] = [];
  await Promise.all(Object.entries(functions).map(async ([name, args]) => { if (!(await signedIn.rpc(name, args)).error) callable.push(name); }));
  check('and call none of the new functions', callable.length === 0, callable);
}

async function learning(a: Person, b: Person) {
  const review = await submit(a, { 'a.py': CART }, { projectName: 'Learning' });
  const id = review.id;
  const real = (review.findings as SavedFinding[]).filter((f) => f.line && !['info', 'low'].includes(f.severity));
  const spot = await call(a, 'POST', `/reviews/${id}/spot`, { marks: real.map((f) => ({ fileName: f.fileName, line: f.line })) });
  check('spotting the bugs first is marked', spot.body?.points === 1, spot);
  check('what you did in the browser is kept', (await call(a, 'POST', `/reviews/${id}/activity`, { kind: 'predict', topic: 'loops', points: 1 })).status === 204);
  const understood = await call(a, 'GET', `/reviews/${id}/understanding`);
  check('it feeds the understanding score', understood.status === 200 && JSON.stringify(understood.body.understanding) !== 'null', understood);

  const card = { findingIds: [real[0].id] };
  check('a finding becomes one revision card, not two', (await call(a, 'POST', `/reviews/${id}/cards`, card)).body?.added === 1 && (await call(a, 'POST', `/reviews/${id}/cards`, card)).body?.added === 0);
  const due = (await call(a, 'GET', '/me/cards')).body?.due;
  check('it is due at once', due?.length === 1, due);
  check('others cannot touch the card', due?.length === 1 && (await call(b, 'POST', `/me/cards/${due?.[0]?.id}`, { grade: 'good' })).status === 404);
  await call(a, 'POST', `/me/cards/${due?.[0]?.id}`, { grade: 'good' });
  check('a card you knew comes back later', due?.length === 1 && (await call(a, 'GET', '/me/cards')).body?.due.length === 0, due);

  const { challenges } = (await call(a, 'GET', '/me/challenges')).body;
  for (let i = 0; i < 2; i += 1) await call(a, 'POST', '/me/activity', { kind: 'challenge', id: challenges[0].id, points: 1 });
  const progress = (await call(a, 'GET', '/me/progress')).body;
  check('the daily challenge counts once', progress?.recent.filter((x: any) => x.kind === 'challenge').length === 1 && (await call(a, 'GET', '/me/challenges')).body.challenges[0].done, progress?.recent);
  check('streak, badges and skills have content', progress?.streak && progress.badges.length > 0 && progress.skills, progress);

  // The database is shared with real findings, so the difference is what counts.
  const count = async () => (await admin.rpc('outcome_counts')).data?.find((r: any) => r.band === 'automatic') ?? { held: 0, total: 0 };
  const before = await count();
  await call(a, 'POST', `/reviews/${id}/outcomes`, { findingId: real[0].id, held: true, how: 'judged' });
  const after = await count();
  check('judging a finding reaches the accuracy history', Number(after.total) === Number(before.total) + 1 && Number(after.held) === Number(before.held) + 1, { before, after });

  const [health, mutants, replay] = await Promise.all([call(a, 'GET', `/reviews/${id}/health`), call(a, 'GET', `/reviews/${id}/mutants?fileName=a.py`), call(a, 'GET', `/me/replay/${review.project.id}`)]);
  check('health, debt and the forecast', health.body?.debt?.minutes > 0 && health.body.roadmap.length > 0, health);
  check('small bugs to test the tests with', mutants.body?.mutants?.length > 3, mutants);
  check('the thinking replay', replay.body?.versions?.length === 1, replay);

  const many = await submit(a, { 'main.go': 'package main\n\nimport "os/exec"\n\nfunc run(s string) {\n\texec.Command("sh", "-c", s).Run()\n}\n', 'q.sql': 'DELETE FROM users;\n', Dockerfile: 'FROM node:latest\nCMD ["node"]\n', 'lib.rs': 'fn main() { let x: Option<i32> = None; println!("{}", x.unwrap()); }\n' }, { projectName: 'Languages' });
  check('the new languages can be stored and checked', many.status === 'done' && new Set(many.findings.map((f: SavedFinding) => f.fileName)).size >= 3, many.findings?.length);
}

async function settingsAndKeys(a: Person, b: Person) {
  const [shown, hidden] = await Promise.all([submit(a, { 'a.py': CART }, { projectName: 'Shown' }), submit(a, { 'a.py': CART }, { projectName: 'Hidden project' })]);
  const settings = await call(a, 'GET', '/me/settings');
  check('settings know the database is ready', settings.body?.can?.database === true && settings.body.can.push !== null, settings);
  check('today\'s use is counted', settings.body?.usage?.used.reviews >= 2 && settings.body.usage.plan === 'free', settings.body?.usage);
  check('Tamil explanations can be chosen', (await call(a, 'PATCH', '/me', { explainLanguage: 'ta' })).body?.user?.explainLanguage === 'ta');

  const handle = `live-${randomBytes(6).toString('hex')}`;
  const portfolio = { on: true, headline: 'Hi', link: '', projects: [shown.project.id] };
  check('a public page can be made', (await call(a, 'PATCH', '/me/settings', { handle, portfolio })).status === 204);
  check('two people cannot have the same address', (await call(b, 'PATCH', '/me/settings', { handle })).body?.error?.code === 'taken');
  const page = await call('', 'GET', `/public/people/${handle}`);
  check('it shows chosen projects only, without email or code', page.body?.person?.projects.map((p: any) => p.name).join() === 'Shown' && !JSON.stringify(page.body).match(/example\.com|Hidden|range\(/), page);
  await call(a, 'PATCH', '/me/settings', { portfolio: { ...portfolio, on: false } });
  check('and is gone when turned off', (await call('', 'GET', `/public/people/${handle}`)).status === 404);

  const { key, saved } = (await call(a, 'POST', '/me/keys', { name: 'laptop' })).body;
  const { data: rows } = await admin.from('api_keys').select('*').eq('user_id', a.id);
  check('an API key is not stored itself', rows?.length === 1 && !JSON.stringify(rows).includes(key));
  const sent = await call(key, 'POST', '/v1/reviews', { projectName: 'Terminal', ai: false, files: [{ fileName: 'a.py', content: CART }] });
  if (sent.body?.id) reviewsMade.push(sent.body.id);
  check('a review through the public API', sent.status === 201 && (await settled(key, `/v1/reviews/${sent.body.id}`)).status === 'done', sent);
  await call(a, 'DELETE', `/me/keys/${saved.id}`);
  check('a deleted key stops working', (await call(key, 'GET', '/v1/reviews')).status === 401);

  // example.com belongs to nobody, and the connection is removed before another review ends.
  const hook = await call(a, 'POST', '/connections', { kind: 'webhook', url: 'https://hooks.example.com/x' });
  const { data: stored } = await admin.from('connections').select('secret').eq('user_id', a.id);
  check('a connection is saved with its secret encrypted', hook.status === 201 && stored?.length === 1 && stored[0].secret.length > 20 && !stored[0].secret.includes(hook.body.once.signingKey), hook.status);
  check('others do not see it', (await call(b, 'GET', '/connections')).body?.connections.length === 0);
  check('it can be removed', (await call(a, 'DELETE', `/connections/${hook.body?.connection?.id}`)).status === 204 && (await call(a, 'GET', '/connections')).body?.connections.length === 0);

  check('a repeat can be planned', (await call(a, 'POST', '/me/schedules', { reviewId: shown.id, everyDays: 7 })).status === 201);
  check('but not for somebody else\'s review', (await call(b, 'POST', '/me/schedules', { reviewId: hidden.id, everyDays: 7 })).status === 404);
  // The API looks every five minutes. Here the same code runs at once, for this person's row only.
  await admin.from('schedules').update({ next_at: new Date(Date.now() - 60_000).toISOString() }).eq('user_id', a.id);
  const tables = supabaseTables(admin);
  const onlyMine = { ...tables, rows: (name: string, where: object, more?: object) => tables.rows(name, { ...where, user_id: a.id } as never, more as never) } as typeof tables;
  await runSchedules({ tables: onlyMine, store: supabaseReviewStore(admin), checker: { add() {} } as unknown as Checker, packages: null, notices: null, readAgain: null, weekly: null });
  const next = (await call(a, 'GET', '/me/schedules')).body?.schedules[0];
  const again = (await call(a, 'GET', '/reviews')).body?.reviews.filter((r: any) => r.project.id === shown.project.id);
  check('a planned check makes a new version and plans the next', again?.length === 2 && Date.parse(next?.nextAt) > Date.now() + 6 * 86_400_000, { versions: again?.length, next });

  const all = await call(a, 'GET', '/me/export');
  check('everything can be exported, without secrets', all.body?.reviews?.length >= 4 && !JSON.stringify(all.body).includes('"hash"'), all.status);
}

async function together(a: Person, b: Person, c: Person) {
  const team = await group(a, 'team', b, c);
  const review = await submit(a, { 'a.py': CART }, { projectName: 'Cart', teamId: team });
  const [finding] = review.findings as SavedFinding[];
  const version = { projectId: review.project.id, previousId: review.id };
  await submit(b, { 'a.py': `${CART}\ndef extra(x):\n    y = x + 1\n    return y\n` }, version);
  check('an owner gives roles, others cannot', (await call(a, 'PUT', `/teams/${team}/members/${c.id}/role`, { role: 'viewer' })).status < 300 && (await call(a, 'PUT', `/teams/${team}/members/${b.id}/role`, { role: 'reviewer' })).status < 300 && (await call(b, 'PUT', `/teams/${team}/members/${c.id}/role`, { role: 'admin' })).status === 403);
  check('a reviewer cannot add a version', (await call(b, 'POST', '/reviews', { ...version, ai: false, files: [{ fileName: 'a.py', content: CART }] })).body?.error?.code === 'no_project');
  const { roles } = (await call(b, 'GET', `/teams/${team}/roles`)).body;
  check('the roles are shown, the owner as owner', roles[a.id] === 'owner' && roles[b.id] === 'reviewer' && roles[c.id] === 'viewer', roles);
  const comment = { body: 'Look at this, @Mina Test', fileName: 'a.py', line: 3 };
  check('a viewer cannot comment, a reviewer can', (await call(c, 'POST', `/reviews/${review.id}/comments`, comment)).body?.error?.code === 'viewer' && (await call(b, 'POST', `/reviews/${review.id}/comments`, comment)).status === 201);
  const [told, author] = await Promise.all([call(c, 'GET', '/me/notifications'), call(a, 'GET', '/me/notifications')]);
  check('the named person and the author are notified', told.body?.notifications.some((n: any) => n.kind === 'mention') && author.body?.notifications.some((n: any) => n.kind === 'comment'), { told, author });
  await call(c, 'POST', '/me/notifications/read');
  check('notifications can be marked as read', (await admin.from('notifications').select('id').eq('user_id', c.id).eq('kind', 'mention').is('read_at', null)).data?.length === 0);
  await call(b, 'PUT', `/reviews/${review.id}/tasks/${finding.id}`, { assigneeId: a.id, dueOn: '2027-01-05', status: 'todo' });
  const tasks = await call(a, 'GET', '/me/tasks');
  check('a finding can be given to somebody, with a date', tasks.body?.tasks?.[0]?.dueOn === '2027-01-05', tasks);
  const decided = await call(b, 'POST', `/teams/${team}/decisions`, { title: 'Use SQLite', why: 'No server needed', fileName: 'a.py' });
  check('decisions are remembered', decided.status === 201 && (await call(a, 'GET', `/teams/${team}/decisions`)).body?.decisions[0]?.author === 'Ravi Test', decided);
  const own = await call(a, 'GET', `/teams/${team}/ownership`);
  check('who wrote what', own.body?.projects?.[0]?.people.length === 2, own);
  const { log } = (await call(a, 'GET', `/teams/${team}/log`)).body;
  check('the history has roles and tasks', ['role', 'task'].every((x) => log.some((l: any) => l.action.includes(x))), log);
  const snippet = await call(a, 'POST', '/me/snippets', { title: 'Loop', language: 'python', code: 'for x in y: pass', note: '', teamId: team });
  check('a snippet is shared with the team, and only its author deletes it', (await call(b, 'GET', '/me/snippets')).body?.snippets.length === 1 && (await call(b, 'DELETE', `/me/snippets/${snippet.body?.id}`)).status === 404, snippet);

  const room = await group(a, 'class', b, c);
  const work = (await call(a, 'POST', `/teams/${room}/assignments`, { title: 'Cart', brief: 'Write it', dueAt: null })).body.id;
  const long = Array.from({ length: 6 }, (_, i) => `def step${i}(values):\n    found = []\n    for v in values:\n        if v % ${i + 2} == 0 and v > ${i}:\n            found.append(v * ${i + 3} - 1)\n    return found\n`).join('\n') + CART;
  await Promise.all([submit(b, { 'a.py': long }, { assignmentId: work }), submit(c, { 'b.py': long.replaceAll('found', 'result2').replaceAll('values', 'nums') }, { assignmentId: work })]);
  const alike = await call(a, 'GET', `/teams/${room}/similar/${work}`);
  check('a renamed copy is noticed, by the teacher only', alike.body?.pairs?.length === 1 && alike.body.pairs[0].share > 60 && (await call(b, 'GET', `/teams/${room}/similar/${work}`)).status === 403, alike);
}

// The six digits an authenticator app would show now.
function code(secret: string): string {
  const bits = [...secret.replace(/=+$/, '')].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const seed = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const h = createHmac('sha1', seed).update(time).digest();
  const at = h[19] & 15;
  return String((h.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
async function security(d: Person, boss: Person) {
  const list = await call(d, 'GET', '/me/sessions');
  check('signed-in devices are listed', list.body?.sessions?.length === 1 && list.body.sessions[0].current, list);
  const other = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
  const second = await other.auth.signInWithPassword({ email: d.email, password: d.password });
  const phone = second.data.session!.access_token;
  await call(phone, 'GET', '/me');
  const away = (await call(d, 'GET', '/me/sessions')).body?.sessions.find((s: any) => !s.current);
  check('others cannot sign a device out', (await call(boss, 'DELETE', `/me/sessions/${away?.id}`)).status === 404);
  check('a device can be signed out from afar', (await call(d, 'DELETE', `/me/sessions/${away?.id}`)).status === 204 && (await call(phone, 'GET', '/me')).body?.error?.code === 'session_ended');

  const factor = await d.client.auth.mfa.enroll({ factorType: 'totp' });
  if (factor.error) throw factor.error;
  const proof = await d.client.auth.mfa.challengeAndVerify({ factorId: factor.data.id, code: code((factor.data as any).totp.secret) });
  check('two-step login can be turned on', !proof.error, proof.error?.message);
  d.token = proof.data!.access_token;
  const third = await createClient(config.supabaseUrl, config.supabaseSecretKey, options).auth.signInWithPassword({ email: d.email, password: d.password });
  check('the password alone is no longer enough', (await call(third.data.session!.access_token, 'GET', '/me')).body?.error?.code === 'mfa_needed');
  check('password and code are', (await call(d, 'GET', '/me')).status === 200);

  check('only an admin gives out plans', (await call(boss, 'PUT', `/admin/people/${d.id}/plan`, { plan: 'pro' })).status === 403);
  await admin.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
  let plan = await call(boss, 'PUT', `/admin/people/${d.id}/plan`, { plan: 'pro' });
  for (let i = 0; i < 15 && plan.status === 403; i += 1) { await wait(1000); plan = await call(boss, 'PUT', `/admin/people/${d.id}/plan`, { plan: 'pro' }); }
  const usage = (await call(d, 'GET', '/me/settings')).body?.usage;
  const free = (await call(boss, 'GET', '/me/settings')).body?.usage;
  check('a plan raises the limits', usage?.plan === 'pro' && usage.most.ai === 5 * free?.most.ai, { plan, usage, free });
  const used = await Promise.all(Array.from({ length: 8 }, () => admin.rpc('use_one', { who: d.id, what: 'ai', most: 3 })));
  check('the daily limit holds for many requests at once', used.filter((u) => u.data !== null).length === 3, used.map((u) => u.data ?? u.error));

  check('deleting an account needs its address', (await call(d, 'POST', '/me/delete', { confirm: 'something' })).status === 400);
  const gone = await call(d, 'POST', '/me/delete', { confirm: d.email });
  const left = await admin.from('profiles').select('id').eq('id', d.id);
  check('and then removes it', gone.status < 300 && left.data?.length === 0, gone);
  if (gone.status < 300 && left.data?.length === 0) made.splice(made.indexOf(d.id), 1);
}

async function withAi(a: Person, b: Person) {
  const [first, second] = await Promise.all([a, b].map(async (who) => {
    const review = await submit(who, { 'a.py': CART }, { projectName: 'With AI' }, true);
    return settled(who, `/reviews/${review.id}`, (r) => ['done', 'failed'].includes(r.ai?.status));
  }));
  if (first.ai.status === 'failed' || second.ai.status === 'failed') { console.log('SKIP the AI is busy or used up:', first.ai.error ?? second.ai.error); return; }
  const fixable = (r: any) => (r.findings as SavedFinding[]).filter((f) => f.source === 'ai' && f.fix?.status === 'checked');
  const [mine] = fixable(first);
  check('the AI review finds something and tests a fix', Boolean(mine), first.findings?.length);
  if (!mine) return;
  check('a fix can be shared without a name', (await call(a, 'POST', `/reviews/${first.id}/twins/${mine.id}`)).status === 201);
  const same = (second.findings as SavedFinding[]).find((f) => f.source === 'ai' && f.category === mine.category);
  if (same) {
    const twins = await call(b, 'GET', `/reviews/${second.id}/twins/${same.id}`);
    check('somebody with the same kind of mistake sees it', twins.body?.twins.length === 1 && !JSON.stringify(twins.body).includes(a.id), twins);
  } else console.log('SKIP the second review has no finding of the same kind');
  const applied = await call(a, 'POST', `/reviews/${first.id}/apply`, { findingIds: [mine.id] });
  if (applied.body?.id) reviewsMade.push(applied.body.id);
  const after = applied.body?.id && await settled(a, `/reviews/${applied.body.id}`);
  check('one click applies it as a new version', applied.body?.applied === 1 && after.files[0].content !== first.files[0].content && after.previousId === first.id, applied);
  const reading = await call(a, 'POST', '/me/reading', { language: 'python', level: 1 });
  if (reading.status === 200) check('the reading trainer', reading.body.reading.questions.length > 0, reading);
  else console.log('SKIP the reading trainer:', reading.body?.error?.code);
}

try {
  const [a, b, c, d, boss] = await Promise.all(['Asha Test', 'Ravi Test', 'Mina Test', 'Dev Test', 'Boss Test'].map(account));
  const parts: [string, () => Promise<void>][] = [['access', () => access(a)], ['learning', () => learning(a, b)], ['settings', () => settingsAndKeys(b, c)], ['together', () => together(a, b, c)], ['security', () => security(d, boss)]];
  if (process.argv.includes('--ai')) parts.push(['ai', () => withAi(a, c)]);
  await Promise.all(parts.map(([name, run]) => run().catch((err) => { failed += 1; console.log('FAIL', name, 'stopped:', (err as Error).stack?.slice(0, 500)); })));
} finally {
  // Outcomes outlive an account on purpose, so these would stay in the accuracy history.
  if (reviewsMade.length) {
    const { error } = await admin.from('finding_outcomes').delete().in('review_id', reviewsMade);
    if (error) { failed += 1; console.log('FAIL could not remove the test outcomes', error.message); }
  }
  await Promise.all(made.map(async (id) => {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) { failed += 1; console.log('FAIL could not delete a test account', id, error.message); }
  }));
}
console.log(failed ? `${failed} FAILED` : 'All good');
process.exit(failed ? 1 : 0);
