import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { AiFinding } from '../src/ai/types.ts';
import { newAiState } from '../src/ai/types.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp } from '../src/app.ts';
import { compare } from '../src/compare.ts';
import { config } from '../src/config.ts';
import { effortOf, priorityOf } from '../src/priority.ts';
import { memoryProfileStore } from '../src/profiles.ts';
import { memoryReviewStore, type Review, type SavedFinding } from '../src/reviews.ts';

let next = 0;
const finding = (over: Partial<SavedFinding> = {}): SavedFinding => ({
  id: `f${(next += 1)}`, source: 'static', category: 'unused', severity: 'low', issue: '`os` imported but unused', explanation: '', suggestedFix: '',
  fileName: 'a.py', line: 1, evidence: 'import os', fix: null, opinion: null, ...over,
});
const review = (content: string, findings: SavedFinding[], ai = true): Review => ({
  id: 'r', project: { id: 'p', name: 'P', teamId: null, assignmentId: null }, author: { id: 'asha', name: 'Asha' }, access: 'own', status: 'done', score: 90, createdAt: '2026-12-23', files: [{ fileName: 'a.py', language: 'python', content }], maskedSecrets: [], findings,
  report: { score: { value: 90 } } as Review['report'], ai: ai ? { ...newAiState({ level: 'beginner', language: 'en' }), status: 'done' } : null, previousId: null, share: null, pull: null, private: false,
});
const names = (list: { issue: string }[]) => list.map((f) => f.issue);

test('fix first: serious and easy come before minor or laborious, doubted ones drop', () => {
  const high = finding({ severity: 'high', category: 'bug' });
  const ready = { ...high, fix: { status: 'checked' as const, edits: [] } };
  const doubted = { ...ready, opinion: { verdict: 'disagree' as const, reason: '' } };
  const copied = finding({ severity: 'medium', category: 'duplicate' });
  const unused = finding();
  assert.deepEqual([effortOf(ready), effortOf(high), effortOf(copied), effortOf(unused)], ['quick', 'medium', 'large', 'quick']);
  const order = [unused, copied, doubted, high, ready].sort((a, b) => priorityOf(b) - priorityOf(a));
  assert.deepEqual(order, [ready, high, doubted, copied, unused]);
});

test('re-review: automatic findings are fixed, open or new, even when lines move', () => {
  const before = review('import os\nx = 1\n', [finding(), finding({ issue: 'Undefined name `y`', evidence: 'print(y)', line: 9 }), finding({ issue: 'Copied code, same as line 4', evidence: 'a' })]);
  const added = finding({ issue: 'Bare except', evidence: 'except:' });
  const after = review('\n\nimport os\n', [finding({ line: 3 }), finding({ issue: 'Copied code, same as line 40', evidence: 'b' }), added]);
  const c = compare(before, after);
  assert.deepEqual([names(c.fixed), names(c.open), c.added, c.unclear], [['Undefined name `y`'], ['`os` imported but unused', 'Copied code, same as line 40'], [added.id], []]);
  assert.equal(c.open[0].line, 3);
});

test('re-review: an AI finding is only called fixed when the code shows it', () => {
  const ai = (issue: string, evidence: string, over = {}) => finding({ source: 'ai', category: 'bug', severity: 'high', issue, evidence, ...over });
  const old = 'for i in range(1, n):\n    pass\nreturn total / n\nopen(path)\nbalance - amount\n';
  const before = review(old, [
    ai('Skips first', 'for i in range(1, n):', { fix: { status: 'checked', edits: [{ find: 'range(1, n)', replace: 'range(n)' }] } }),
    ai('Divides by zero', 'return total / n'),
    ai('File left open', 'open(path)', { category: 'practice' }),
    ai('Overdraft', 'balance - amount'),
  ]);
  const reworded = ai('May overdraw the account', 'balance - amount');
  const after = review('for i in range(n):\n    pass\nif n:\n    return total / n\nbalance - amount\n', [reworded]);
  const c = compare(before, after);
  assert.deepEqual([names(c.fixed), names(c.open), names(c.unclear), c.added], [['Skips first', 'File left open'], ['May overdraw the account'], ['Divides by zero'], []]);
  // A tested fix that keeps the old line and adds a check above it counts once it is in the code.
  const guard = ai('Divides by zero', 'return total / n', { fix: { status: 'checked', edits: [{ find: 'return total / n', replace: 'if not n:\n    return 0\nreturn total / n' }] } });
  assert.equal(compare(review(old, [guard]), review('if not n:\n    return 0\nreturn total / n\n', [])).fixed.length, 1);
  assert.equal(compare(review(old, [guard]), review('# x\nreturn total / n\n', [])).unclear.length, 1);
  // Same code, but the AI stayed silent this time: nothing was fixed.
  assert.deepEqual(names(compare(before, review(old, [])).open).length, 4);
  // Without an AI review of the new version only a tested fix can be recognised.
  const quiet = compare(before, review('for i in range(n):\n', [], false));
  assert.deepEqual([quiet.aiCompared, names(quiet.fixed), quiet.unclear.length], [false, ['Skips first'], 3]);
  // AI findings are not "new" when there was no AI review before.
  assert.deepEqual(compare(review(old, [], false), after).added, []);
  assert.equal(compare(before, { ...after, files: [] }).unclear.length, 3);
});

async function start(t: TestContext) {
  const profile = (id: string) => ({ id, fullName: id, bio: '', role: 'user' as const, explainLevel: 'beginner' as const, explainLanguage: 'en' as const, emailWhenDone: false, suspended: false, createdAt: '' });
  const store = memoryReviewStore();
  const checker = createChecker(store);
  const app = createApp({ auth: { verifyToken: async (id) => ({ id, email: `${id}@private.example` }), profiles: memoryProfileStore([profile('asha'), profile('ravi')]) }, reviews: store, checker }, { ...config, submissionsPerMinute: 100 });
  const server = app.listen(0);
  t.after(async () => { server.close(); server.closeAllConnections(); await checker.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const call = async (as: string | null, method: string, path: string, body?: object) => {
    const res = await fetch(base + path, { method, headers: { ...(as && { authorization: `Bearer ${as}` }), 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, type: res.headers.get('content-type'), corp: res.headers.get('cross-origin-resource-policy'), body: text.startsWith('{') ? JSON.parse(text) : null };
  };
  const send = async (as: string, body: object, content = 'import os\nprint(y)\n') => {
    const r = await call(as, 'POST', '/reviews', { files: [{ fileName: 'a.py', content }], ...body });
    await checker.idle();
    return r;
  };
  return { store, call, send };
}

test('a follow-up review is compared with the earlier one, inside the same project only', async (t) => {
  const { call, send } = await start(t);
  const first = (await send('asha', { projectName: 'Shop' })).body.id;
  const project = (await call('asha', 'GET', '/reviews/projects')).body.projects[0].id;
  const second = (await send('asha', { projectId: project, previousId: first }, 'import os\nprint(1)\n')).body.id;
  const { comparison } = (await call('asha', 'GET', `/reviews/${second}`)).body;
  assert.deepEqual([comparison.fixed.length, comparison.open.length, comparison.added.length], [1, 1, 0]);
  assert.equal((await call('asha', 'GET', `/reviews/${first}`)).body.comparison, null);
  assert.equal((await send('asha', { projectName: 'Other', previousId: first })).status, 404);
  await send('ravi', { projectName: 'R' });
  const his = (await call('ravi', 'GET', '/reviews/projects')).body.projects[0].id;
  assert.equal((await send('ravi', { projectId: his, previousId: first })).status, 404);
  assert.equal((await call('asha', 'DELETE', `/reviews/${first}`)).status, 204);
  assert.equal((await call('asha', 'GET', `/reviews/${second}`)).body.comparison, null); // the earlier one is gone
});

test('a secret that is only masked is still open in the next review', async (t) => {
  const { call, send } = await start(t);
  const first = (await send('asha', { projectName: 'S' }, `token = "ghp_${'a1'.repeat(18)}"\nurl = "postgres://u:pa55word@h/db"\nprint(token, url)\n`)).body.id;
  const project = (await call('asha', 'GET', '/reviews/projects')).body.projects[0].id;
  const { files } = (await call('asha', 'GET', `/reviews/${first}`)).body.review;
  const again = (await send('asha', { projectId: project, previousId: first }, files[0].content)).body.id;
  const { comparison, review } = (await call('asha', 'GET', `/reviews/${again}`)).body;
  assert.equal(review.files[0].content, files[0].content);
  assert.deepEqual([comparison.open.length, comparison.fixed.length, comparison.added.length], [2, 0, 0]);
});

test('statistics cover only your own work, and "fix first" only each project\'s newest review', async (t) => {
  const { call, send } = await start(t);
  await send('asha', { projectName: 'Shop' });
  const project = (await call('asha', 'GET', '/reviews/projects')).body.projects[0].id;
  await send('asha', { projectId: project }, 'import os\n');
  const { reviews, fixFirst } = (await call('asha', 'GET', '/reviews/stats')).body;
  assert.equal(reviews.length, 2);
  assert.deepEqual(reviews[0].categories, { unused: 1 });
  assert.equal(reviews[1].severities.high, 1);
  assert.deepEqual(fixFirst.map((f: { category: string }) => f.category), ['unused']);
  assert.deepEqual((await call('ravi', 'GET', '/reviews/stats')).body, { reviews: [], fixFirst: [] });
});

test('only the owner can delete, and an empty project is no longer listed', async (t) => {
  const { call, send } = await start(t);
  const { id } = (await send('asha', { projectName: 'Shop' })).body;
  assert.equal((await call('ravi', 'DELETE', `/reviews/${id}`)).status, 404);
  assert.equal((await call('asha', 'DELETE', '/reviews/nope')).status, 404);
  assert.equal((await call('asha', 'DELETE', `/reviews/${id}`)).status, 204);
  assert.equal((await call('asha', 'GET', `/reviews/${id}`)).status, 404);
  assert.deepEqual((await call('asha', 'GET', '/reviews/projects')).body.projects, []);
});

test('a link shows the report to anyone, the code only if allowed, and stops when turned off', async (t) => {
  const { store, call, send } = await start(t);
  const { id } = (await send('asha', { projectName: 'Shop' }, 'import os\napi_key = "k3yk3yk3yk3yk3y"\n')).body;
  const ai: AiFinding = { ...finding({ source: 'ai', evidence: 'import os', fix: { status: 'checked', edits: [{ find: 'import os', replace: 'import sys' }] } }) };
  await store.requestAi('asha', id, { level: 'beginner', language: 'en' });
  await store.finishAi(id, [ai], { model: 'm', summary: 's', dropped: 0, skippedFiles: [], secondOpinion: { status: 'not_needed' } });
  assert.equal((await call(null, 'GET', `/shared/${id}.${'a'.repeat(32)}`)).status, 404);
  assert.equal((await call('ravi', 'PUT', `/reviews/${id}/share`, { code: true })).status, 404);
  assert.equal((await call('asha', 'PUT', `/reviews/${id}/share`, {})).status, 400);

  const { share } = (await call('asha', 'PUT', `/reviews/${id}/share`, { code: false })).body;
  const key = `${id}.${share.token}`;
  const hidden = await call(null, 'GET', `/shared/${key}`);
  assert.equal(hidden.status, 200);
  assert.equal(hidden.body.review.findings.length, 3);
  assert.doesNotMatch(hidden.text, /import os|import sys|api_key|asha|private\.example|token|maskedSecrets/);
  assert.equal((await call(null, 'GET', `/shared/${id}.${share.token.slice(0, -1)}${share.token.endsWith('A') ? 'B' : 'A'}`)).status, 404);

  const badge = await call(null, 'GET', `/shared/${key}/badge.svg`);
  assert.match(badge.type!, /svg/);
  assert.equal(badge.corp, 'cross-origin');
  assert.match(badge.text, /\d+\/100/);

  const open = (await call('asha', 'PUT', `/reviews/${id}/share`, { code: true })).body.share;
  assert.equal(open.token, share.token); // the link stays the same
  assert.match((await call(null, 'GET', `/shared/${key}`)).text, /import sys/);

  assert.deepEqual((await call('asha', 'DELETE', `/reviews/${id}/share`)).body, { share: null });
  assert.equal((await call(null, 'GET', `/shared/${key}`)).status, 404);
  assert.equal((await call(null, 'GET', `/shared/${key}/badge.svg`)).status, 404);
  assert.notEqual((await call('asha', 'PUT', `/reviews/${id}/share`, { code: false })).body.share.token, share.token); // an old link never comes back
});
