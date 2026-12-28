import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { AdminStore } from '../src/admin.ts';
import { AiError, type Ai } from '../src/ai/gemini.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { analyse } from '../src/analysis/analyse.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { changedLines, createGithub, parsePullUrl } from '../src/github.ts';
import { brevoSender, createNotifier, finishedEmail, type Email } from '../src/mail.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { memoryReviewStore } from '../src/reviews.ts';
import { memoryTeamStore } from '../src/teams.ts';

const [BOSS, ASHA, BANNED] = [randomUUID(), randomUUID(), randomUUID()];
const profile = (id: string): Profile => ({ id, fullName: id, bio: '', role: id === BOSS ? 'admin' : 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: true, suspended: id === BANNED, createdAt: '' });
const CODE = 'import os\n\ndef f(a):\n    return a\n';
const PATCH = '@@ -1,2 +1,4 @@\n+import os\n \n-def f():\n+def f(a):\n     return a';
const json = (body: unknown, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const limits = { files: 3, fileBytes: 1000, totalBytes: 2000 };

type File = { filename: string; status?: string; changes?: number; patch?: string };
function fakeGithub(files: File[], contents: Record<string, string> = {}, { isPrivate = false, token = '' } = {}) {
  const asked: { url: string; auth: string | null }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    asked.push({ url, auth: new Headers(init?.headers).get('authorization') });
    if (url.startsWith('https://raw.')) {
      const text = contents[decodeURIComponent(url.split('/abc123/')[1])];
      return text === undefined ? new Response('', { status: 404 }) : new Response(text);
    }
    if (url.includes('/files?')) return json(files.map((f) => ({ status: 'modified', changes: 1, ...f })));
    return json({ title: 'Add a', html_url: '', changed_files: files.length, head: { sha: 'abc123' }, base: { repo: { private: isPrivate, full_name: 'Owner/Repo' } } });
  }) as typeof globalThis.fetch;
  return { asked, github: createGithub({ token, limits, fetch }) };
}

test('only real pull request addresses are accepted', () => {
  assert.deepEqual(parsePullUrl(' https://github.com/a-b/c.d_e/pull/12/files#diff-1 '), { repo: 'a-b/c.d_e', number: 12 });
  assert.deepEqual(parsePullUrl('github.com/a/b/pull/1'), { repo: 'a/b', number: 1 });
  for (const bad of ['https://github.com.evil.com/a/b/pull/1', 'https://evil.com/github.com/a/b/pull/1', 'https://github.com/a/../pull/1', 'https://github.com/a/b/pull/0', 'https://github.com/a/b/issues/1', 'https://x@github.com/a/b/pull/1', 'https://github.com/a/b%2f..%2f/pull/1', '']) assert.equal(parsePullUrl(bad), null, bad);
});

test('changed lines are read from the patch', () => {
  assert.deepEqual(changedLines(PATCH), [[1, 1], [3, 3]]);
  assert.deepEqual(changedLines('@@ -0,0 +1,2 @@\n+a\n+b\n\\ No newline at end of file'), [[1, 2]]);
  assert.deepEqual(changedLines('@@ -5 +5 @@ x\n-a\n+b\n@@ -20,2 +20,3 @@\n c\n+++d\n e'), [[5, 5], [21, 21]]);
});

test('a pull request keeps the files that can be checked and says what it left out', async () => {
  const { github, asked } = fakeGithub([
    { filename: 'small.py', changes: 1 }, { filename: 'src/a b.py', changes: 50, patch: PATCH }, { filename: 'gone.py', status: 'removed', changes: 90 },
    { filename: 'big.js', changes: 40 }, { filename: 'logo.png' }, { filename: 'empty.ts', changes: 30 },
  ], { 'src/a b.py': CODE, 'big.js': 'x'.repeat(1001), 'empty.ts': ' ', 'small.py': CODE }, { token: 'secret' });
  const { files, info } = await github.pull('https://github.com/owner/repo/pull/7');
  assert.deepEqual(files.map((f) => f.fileName), ['src/a b.py']);
  assert.deepEqual(info.changed, { 'src/a b.py': [[1, 1], [3, 3]] });
  assert.deepEqual(Object.fromEntries(info.leftOut.map((l) => [l.fileName, l.why])), { 'logo.png': 'not a language CodeVerity reads', 'small.py': 'more than 3 files', 'big.js': 'too large, or not readable', 'empty.ts': 'empty' });
  assert.equal(info.url, 'https://github.com/Owner/Repo/pull/7');
  // The key goes to the API only, and a second look within a minute asks nothing.
  assert.ok(asked.every((a) => (a.url.startsWith('https://api.github.com/') ? a.auth === 'Bearer secret' : a.auth === null)));
  const before = asked.length;
  await github.pull('https://github.com/Owner/repo/pull/7/files');
  assert.equal(asked.length, before);
});

test('private, missing and rate-limited pull requests get a clear answer, and are asked for again', async () => {
  await assert.rejects(fakeGithub([{ filename: 'a.py' }], {}, { isPrivate: true }).github.pull('github.com/a/b/pull/1'), { code: 'no_pull' });
  await assert.rejects(fakeGithub([{ filename: 'a.md' }]).github.pull('github.com/a/b/pull/1'), { code: 'no_code' });
  const answers = [json({}, 404), json({}, 403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 1500) }), json({}, 500)];
  const github = createGithub({ limits, fetch: (async () => answers.shift()!) as never });
  await assert.rejects(github.pull('github.com/a/b/pull/1'), { code: 'no_pull' });
  await assert.rejects(github.pull('github.com/a/b/pull/1'), (e: Error & { code: string }) => e.code === 'github_limit' && /25 minutes/.test(e.message));
  await assert.rejects(github.pull('github.com/a/b/pull/1'), { code: 'github_offline' });
});

test('findings on changed lines are never left off the list, and the AI is told the lines', async (t) => {
  const content = Array.from({ length: 60 }, (_, i) => `var a${i} = ${i};`).join('\n');
  const file = { fileName: 'a.js', language: 'javascript' as const, content };
  const plain = await analyse([file], []);
  const changed = await analyse([file], [], { 'a.js': [[50, 60]] });
  assert.ok(plain.report.hiddenFindings > 0);
  const at = (r: typeof plain) => new Set(r.findings.filter((f) => f.line! >= 50).map((f) => f.line)).size;
  assert.deepEqual([at(plain) < 11, at(changed)], [true, 11]);
  assert.equal(changed.report.score.value, plain.report.score.value);

  const prompts: string[] = [];
  const { github } = fakeGithub([{ filename: 'a.py', patch: PATCH }], { 'a.py': CODE });
  const { call, settle } = await start(t, { github, ask: async (q) => { prompts.push(q.prompt); return { data: { summary: 's', findings: [], verdicts: [] } as never, model: 'fake' }; } });
  await call(ASHA, 'POST', '/reviews', { projectName: 'P', pullUrl: 'https://github.com/owner/repo/pull/7' });
  await settle();
  assert.match(prompts[0], /pull request[\s\S]*- a\.py: 1, 3\n/);
});

async function start(t: TestContext, { ask, github }: { ask?: Ai['ask']; github?: ReturnType<typeof fakeGithub>['github'] } = {}) {
  const teams = memoryTeamStore();
  const store = memoryReviewStore(teams, (id) => id === ASHA);
  const sent: Email[] = [];
  const notifier = createNotifier(store, { addressOf: async (id) => (id === ASHA ? 'asha@private.example' : null), send: async (e) => { sent.push(e); }, appUrl: 'https://app.example' });
  const changes: unknown[] = [];
  const admin: AdminStore = {
    stats: async () => ({ people: 3 }) as never,
    people: async (wanted, size, skip) => ({ people: [], total: [wanted, size, skip].length }),
    change: async (id, c) => { changes.push([id, c]); return id === ASHA; },
  };
  const checker = createChecker(store, { onDone: (id) => { reviewer.add(id); notifier.add(id); }, onFail: (id) => notifier.add(id) });
  const reviewer = createReviewer(store, checker, { ask: ask ?? (async () => ({ data: { summary: 's', findings: [], verdicts: [] } as never, model: 'fake' })) }, { onDone: (id) => notifier.add(id) });
  const app = createApp({ auth: { verifyToken: async (id) => ({ id, email: '' }), profiles: memoryProfileStore([BOSS, ASHA, BANNED].map(profile)) }, reviews: store, teams, checker, reviewer, admin, github }, { ...config, requestsPerMinute: 10_000, submissionsPerMinute: 1000 });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(async () => { server.close(); server.closeAllConnections(); await checker.close(); });
  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, { method, headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const settle = async () => { await checker.idle(); await reviewer.idle(); await notifier.idle(); };
  return { call, settle, sent, changes };
}

test('a pull request can be looked at and reviewed, and findings say if it changed that line', async (t) => {
  const { github } = fakeGithub([{ filename: 'a.py', patch: PATCH }, { filename: 'b.md' }], { 'a.py': CODE });
  const { call, settle } = await start(t, { github });
  const url = 'https://github.com/owner/repo/pull/7';
  const look = await call(ASHA, 'POST', '/reviews/pull', { url });
  assert.deepEqual([look.status, look.body.files, look.body.pull.title], [200, [{ fileName: 'a.py', changedLines: 2 }], 'Add a']);
  assert.equal((await call(ASHA, 'POST', '/reviews', { projectName: 'P', ai: false, pullUrl: url, files: [{ fileName: 'x.py', content: 'x' }] })).status, 400);
  assert.equal((await call(ASHA, 'POST', '/reviews', { projectName: 'P', ai: false, pullUrl: 'https://evil.com' })).status, 400);
  const { status, body } = await call(ASHA, 'POST', '/reviews', { projectName: 'P', ai: false, pullUrl: url });
  assert.equal(status, 201, JSON.stringify(body));
  await settle();
  const { review } = (await call(ASHA, 'GET', `/reviews/${body.id}`)).body;
  assert.equal(review.pull.number, 7);
  assert.equal(review.findings.find((f: { line: number }) => f.line === 1).inChange, true);
});

test('one email, when everything has ended, and only to people who want it', async (t) => {
  const { call, settle, sent } = await start(t);
  const files = [{ fileName: 'a.py', content: CODE }];
  const { id } = (await call(ASHA, 'POST', '/reviews', { projectName: 'Shop <b>', files })).body;
  await call(BOSS, 'POST', '/reviews', { projectName: 'Other', files });
  await settle();
  assert.deepEqual(sent.map((e) => [e.to, e.subject]), [['asha@private.example', 'Your review is ready: Shop <b>']]);
  assert.ok(sent[0].text.includes(`https://app.example/reviews/${id}`) && sent[0].html.includes('Shop &#60;b&#62;') && !sent[0].text.includes('import os'));
  // Asking for the AI review again is a new wait, so it gets a new email.
  await call(ASHA, 'POST', `/reviews/${id}/ai`);
  await settle();
  assert.equal(sent.length, 2);
});

test('the email says so when the AI part failed; a sending problem never shows the address', async (t) => {
  const { call, settle, sent } = await start(t, { ask: async () => { throw new AiError('quota'); } });
  await call(ASHA, 'POST', '/reviews', { projectName: 'P', files: [{ fileName: 'a.py', content: CODE }] });
  await settle();
  assert.match(sent[0].text, /AI review did not finish/);
  assert.match(finishedEmail({ id: 'x', userId: 'u', project: 'P\nBcc: x', failed: true, score: null, severities: {}, ai: 'none' }, 'https://a').subject, /^Your review could not be finished: P Bcc: x$/);
  let body: Record<string, unknown> = {};
  const post = (status: number) => (async (_: string, init: RequestInit) => { body = JSON.parse(init.body as string); return json({ code: 'unauthorized', message: 'asha@private.example is bad' }, status); }) as never;
  await brevoSender({ apiKey: 'k', from: 'me@example.com', fetch: post(201) })({ to: 'a@example.com', subject: 's', text: 't', html: 'h' });
  assert.deepEqual([body.sender, body.to], [{ email: 'me@example.com', name: 'CodeVerity' }, [{ email: 'a@example.com' }]]);
  await assert.rejects(brevoSender({ apiKey: 'k', from: 'm', fetch: post(401) })({ to: 'a', subject: '', text: '', html: '' }), { message: 'Brevo answered 401 unauthorized' });
});

test('the admin pages are for admins, who cannot change themselves; suspended accounts are locked out', async (t) => {
  const { call, changes } = await start(t);
  for (const path of ['/admin/stats', '/admin/people']) assert.equal((await call(ASHA, 'GET', path)).status, 403);
  assert.equal((await call(ASHA, 'PATCH', `/admin/people/${ASHA}`, { role: 'admin' })).status, 403);
  assert.equal((await call(ASHA, 'PATCH', '/me', { role: 'admin' })).status, 400);
  const { body } = await call(BOSS, 'GET', '/admin/stats');
  assert.deepEqual(body, { stats: { people: 3 }, services: { ai: true, mail: false, githubToken: false, connections: false, notifications: false, classroom: false } });
  assert.equal((await call(BOSS, 'GET', '/admin/people?page=0')).status, 400);
  assert.equal((await call(BOSS, 'PATCH', `/admin/people/${BOSS}`, { suspended: true })).status, 409);
  assert.equal((await call(BOSS, 'PATCH', `/admin/people/${ASHA}`, { suspended: true, role: 'admin' })).status, 400);
  assert.equal((await call(BOSS, 'PATCH', `/admin/people/${randomUUID()}`, { suspended: true })).status, 404);
  assert.equal((await call(BOSS, 'PATCH', `/admin/people/${ASHA}`, { suspended: true })).status, 204);
  assert.deepEqual(changes.at(-1), [ASHA, { suspended: true }]);
  assert.deepEqual([(await call(BANNED, 'GET', '/me')).status, (await call(BANNED, 'GET', '/reviews')).body.error.code], [403, 'suspended']);
});
