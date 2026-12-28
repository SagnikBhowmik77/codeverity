import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { Ai, Question } from '../src/ai/gemini.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { prepare } from '../src/analysis/runnable.ts';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { habits } from '../src/habits.ts';
import { memoryProfileStore } from '../src/profiles.ts';
import { memoryReviewStore, type ReviewDigest } from '../src/reviews.ts';

const CODE = 'def average(xs):\n    total = 0\n    for i in range(1, len(xs)):\n        total += xs[i]\n    return total / len(xs)\n';
const ONE = { name: 'one number', setup: '', call: 'average([5])', outcome: 'returns', expected: '5' };

async function start(t: TestContext, { files = [{ fileName: 'a.py', content: CODE }], perDay = 100, ai: wanted = true } = {}) {
  const profile = (id: string) => ({ id, fullName: id, bio: '', role: 'user' as const, explainLevel: 'beginner' as const, explainLanguage: 'en' as const, emailWhenDone: false, suspended: false, createdAt: '' });
  const answers: unknown[] = [];
  const asked: Question<unknown>[] = [];
  const ai: Ai = {
    async ask(q) {
      asked.push(q as Question<unknown>);
      return { data: q.schema.parse(answers.shift()), model: q.avoid ? 'second' : 'first' };
    },
  };
  const store = memoryReviewStore();
  const checker = createChecker(store, { onDone: (id) => reviewer.add(id) });
  const reviewer = createReviewer(store, checker, ai);
  const app = createApp({ auth: { verifyToken: async (id) => ({ id, email: '' }), profiles: memoryProfileStore([profile('asha'), profile('ravi')]) }, reviews: store, checker, reviewer }, { ...config, submissionsPerMinute: 100, aiRequestsPerDay: perDay });
  const server = app.listen(0);
  t.after(async () => { server.close(); server.closeAllConnections(); await checker.close(); });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/reviews`;
  const call = async (as: string, method: string, path: string, body?: object) => {
    const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() as any };
  };
  answers.push({ summary: 's', findings: [{ fileName: files[0].fileName, line: 3, rule: 0, quote: files[0].content.split('\n')[2], category: 'bug', severity: 'medium', issue: 'Skips the first', explanation: 'e', suggestedFix: 'f', hint: 'Where does it start?', edits: [] }] });
  const id = (await call('asha', 'POST', '', { projectName: 'P', files, ai: wanted })).body.id as string;
  await checker.idle();
  await reviewer.idle();
  if (!wanted) answers.length = 0;
  const get = async () => (await call('asha', 'GET', `/${id}`)).body.review;
  return { call, answers, asked, id, get, store };
}

test('viva: questions are about real code, and the expected points stay hidden until marked', async (t) => {
  const { call, answers, asked, id, get } = await start(t);
  const q = (quote: string, question = 'Why?') => ({ question, fileName: 'a.py', line: 1, quote, points: ['SECRET POINT'] });
  answers.push({ questions: [q('total = 0'), q('not in the code'), q('return total / len(xs)', 'What if xs is empty?')] });
  assert.equal((await call('asha', 'POST', `/${id}/viva/answers`, { answers: ['x'] })).status, 409);
  const { viva } = (await call('asha', 'POST', `/${id}/viva`)).body;
  assert.deepEqual(viva.questions.map((x: any) => [x.question, x.line, x.points]), [['Why?', 2, []], ['What if xs is empty?', 5, []]]);
  assert.doesNotMatch(JSON.stringify(await get()), /SECRET POINT/);
  assert.equal((await call('asha', 'POST', `/${id}/viva/answers`, { answers: [' ', ''] })).status, 400);

  answers.push({ marks: [{ number: 2, feedback: 'Yes, it divides by zero.', verdict: 'good' }] });
  const marked = (await call('asha', 'POST', `/${id}/viva/answers`, { answers: ['', 'It crashes'] })).body.viva;
  assert.deepEqual(marked.questions.map((x: any) => [x.verdict, x.points[0]]), [['missed', 'SECRET POINT'], ['good', 'SECRET POINT']]);
  assert.doesNotMatch(asked.at(-1)!.prompt, /Answer 1:/); // an empty answer costs nothing to mark
  answers.push({ questions: [q('total = 0')] });
  assert.deepEqual((await call('asha', 'POST', `/${id}/viva`)).body.viva.earlier.map((e: any) => [e.good, e.total]), [[1, 2]]);
});

test('assignment: invented requirements are dropped, and "met" needs code to point at', async (t) => {
  const { call, answers, id } = await start(t);
  const r = (quote: string, status: string, codeQuote: string) => ({ quote, task: quote, note: 'n', fileName: codeQuote ? 'a.py' : '', line: 1, codeQuote, status });
  answers.push({ requirements: [
    r('Compute the average', 'met', 'return total / len(xs)'), r('handle an empty list', 'missing', ''), r('Write clean code', 'met', 'xs.sort()'), r('Add a menu', 'missing', ''),
  ] });
  const brief = 'Compute the  average of a list,\nhandle an empty\nlist. Write clean code. Password = "hunter2hunter2"';
  const { assignment } = (await call('asha', 'POST', `/${id}/assignment`, { brief })).body;
  assert.deepEqual(assignment.items.map((i: any) => [i.status, i.proof?.line ?? null]), [['met', 5], ['missing', null], ['unclear', null]]);
  assert.equal(assignment.dropped, 1);
  assert.doesNotMatch(assignment.brief, /hunter2/);
  assert.equal((await call('asha', 'POST', `/${id}/assignment`, { brief: 'short' })).status, 400);
});

test('tests and bug reproductions have to call the code; the owner alone can ask', async (t) => {
  const { call, answers, id, get } = await start(t);
  answers.push({ cases: [ONE, { ...ONE, call: 'sum([5])' }, { ...ONE, expected: ' ' }] });
  const { tests } = (await call('asha', 'POST', `/${id}/tests`, { fileName: 'a.py' })).body;
  assert.deepEqual([tests.cases.length, tests.dropped], [1, 2]);
  assert.equal((await call('asha', 'POST', `/${id}/tests`, { fileName: 'b.py' })).status, 404);

  const finding = (await get()).findings.find((f: any) => f.source === 'ai');
  assert.equal(finding.hint, 'Where does it start?');
  answers.push({ possible: true, reason: '', test: ONE }, { possible: true, reason: '', test: { ...ONE, call: '1 + 1' } }, { possible: false, reason: 'It needs a server.', test: { ...ONE, call: '' } });
  const repro = async () => (await call('asha', 'POST', `/${id}/repro`, { findingId: finding.id })).body.repro;
  assert.equal((await repro()).test.call, 'average([5])');
  assert.equal((await repro()).test, null);
  assert.deepEqual([(await repro()).reason, (await get()).ai.learn.repros[finding.id].reason], ['It needs a server.', 'It needs a server.']);
  assert.ok((await get()).ai.learn.tests['a.py']); // one result does not erase another

  for (const [path, body] of [['viva', {}], ['assignment', { brief: 'x'.repeat(30) }], ['tests', { fileName: 'a.py' }], ['repro', { findingId: finding.id }], ['practice', { findingId: finding.id }]] as const) {
    assert.equal((await call('ravi', 'POST', `/${id}/${path}`, body)).status, 404, path);
  }
});

test('practice: made from a finding, listed, and solved once', async (t) => {
  const { call, answers, id, get } = await start(t);
  const findingId = (await get()).findings.find((f: any) => f.source === 'ai').id;
  answers.push({ title: 'Bus stops', task: 't', start: 'def f(): return 1', solution: 'def f(): return 2', cases: [{ ...ONE, call: 'f()', expected: '2' }], hint: 'h', explanation: 'e' });
  const { exercise } = (await call('asha', 'POST', `/${id}/practice`, { findingId })).body;
  assert.deepEqual([exercise.kind, exercise.state, exercise.language], ['fix', 'new', 'python']);
  assert.equal((await call('ravi', 'PUT', `/${id}/practice/${exercise.id}`, { state: 'solved' })).status, 404);
  assert.equal((await call('asha', 'PUT', `/${id}/practice/nope`, { state: 'solved' })).status, 404);
  await call('asha', 'PUT', `/${id}/practice/${exercise.id}`, { state: 'solved' });
  await call('asha', 'PUT', `/${id}/practice/${exercise.id}`, { state: 'ready' });
  const learning = (await call('asha', 'GET', '/learning')).body;
  assert.deepEqual(learning.practice.map((p: any) => [p.title, p.state, p.solution]), [['Bus stops', 'solved', undefined]]);
  assert.deepEqual((await call('ravi', 'GET', '/learning')).body, { reviews: 0, habits: [], practice: [] });
});

test('Java practice asks for the faulty line, which has to be there', async (t) => {
  const { call, answers, id, get } = await start(t, { files: [{ fileName: 'A.java', content: 'class A {\n  int f(int[] a) {\n    return a[a.length];\n  }\n}\n' }] });
  const findingId = (await get()).findings.find((f: any) => f.source === 'ai').id;
  const made = (faultyLine: string) => ({ title: 'x', task: 't', code: 'class B {\n  int g(int[] b) {\n    return b[b.length];\n  }\n}', faultyLine, hint: 'h', explanation: 'e' });
  answers.push(made('return b[b.length];'), made('return c;'));
  const { exercise } = (await call('asha', 'POST', `/${id}/practice`, { findingId })).body;
  assert.deepEqual([exercise.kind, exercise.line, exercise.state], ['spot', 3, 'ready']);
  assert.equal((await call('asha', 'POST', `/${id}/practice`, { findingId })).status, 503);
  assert.equal((await call('asha', 'POST', `/${id}/repro`, { findingId })).status, 409);
});

test('without the AI review nothing is sent, and "ai: false" does not get around the daily share', async (t) => {
  const none = await start(t, { ai: false });
  assert.equal((await none.call('asha', 'POST', `/${none.id}/viva`)).status, 409);
  assert.equal(none.asked.length, 0);
  const { call, answers, id } = await start(t, { perDay: 2 });
  answers.push({ cases: [ONE] });
  assert.equal((await call('asha', 'POST', `/${id}/tests`, { fileName: 'a.py' })).status, 200);
  assert.equal((await call('asha', 'POST', `/${id}/viva`, { ai: false })).status, 429);
});

test('preparing code: types and modules go, top-level names are listed, nothing runs', () => {
  const [a, b] = prepare([
    { fileName: 'a.ts', language: 'typescript', content: "import { x } from './b';\nenum Kind { A }\nexport const add = (n: number): number => n + x;\nfunction hidden<T>(v: T) { return v }\nconst { p, q: [r] } = { p: 1, q: [2] };\ninterface Shape { a: 1 }\n" },
    { fileName: 'b.js', language: 'javascript', content: "throw new Error('this must not run')\n" },
  ]);
  assert.deepEqual(a.names, ['Kind', 'add', 'hidden', 'p', 'r']);
  assert.match(a.code, /require\("\.\/b"\)/);
  assert.doesNotMatch(a.code, /interface|: number|<T>/);
  assert.match(b.code, /must not run/);
  assert.doesNotMatch(b.code, /use strict/); // plain scripts keep their own rules
});

test('habits: new code only, and a review the AI never read says nothing about AI findings', () => {
  let n = 0;
  const review = (over: Partial<ReviewDigest>, ...found: [string, 'static' | 'ai'][]): ReviewDigest => ({
    id: `r${(n += 1)}`, project: { id: 'p', name: 'P', teamId: null, assignmentId: null }, author: { id: 'asha', name: 'Asha' }, requirements: null, createdAt: `2026-12-0${n}`, files: [], score: 90, previousId: null, hasAi: true, practice: [], codeLines: 100,
    findings: found.map(([category, source], i) => ({ id: `r${n}f${i}`, source, category, severity: 'high', issue: 'x', fileName: 'a.py', line: 1, fix: null, opinion: null })), ...over,
  });
  const oldestFirst = [
    review({}, ['bug', 'ai'], ['unused', 'static'], ['style', 'static']), review({}, ['bug', 'ai'], ['unused', 'static'], ['unused', 'static']),
    review({ previousId: 'r2' }, ['bug', 'ai']), // the same code again
    review({ hasAi: false }), review({}), review({}, ['bug', 'ai'], ['bug', 'ai'], ['bug', 'ai'], ['bug', 'ai']),
  ];
  const { reviews, habits: list } = habits(oldestFirst.toReversed());
  assert.equal(reviews, 5);
  assert.deepEqual(list.map((h) => [h.category, h.seen, h.of, h.trend]), [['bug', 3, 4, 'worse'], ['unused', 2, 5, 'gone']]); // style came once
  assert.deepEqual(list[0].strip.map((s) => s.count), [1, 1, 0, 4]);
  assert.deepEqual([list[0].example.reviewId, list[0].example.canPractise], ['r6', true]);
});

test('running the AI review again keeps what was learned', async (t) => {
  const { call, answers, id, get } = await start(t);
  answers.push({ cases: [ONE] });
  await call('asha', 'POST', `/${id}/tests`, { fileName: 'a.py' });
  answers.push({ summary: 'again', findings: [] });
  assert.ok((await call('asha', 'POST', `/${id}/ai`)).status < 300);
  for (let i = 0; i < 100 && (await get()).ai.summary !== 'again'; i += 1) await new Promise((r) => setTimeout(r, 20));
  const { ai } = await get();
  assert.deepEqual([ai.summary, ai.learn.tests['a.py'].cases.length], ['again', 1]);
});
