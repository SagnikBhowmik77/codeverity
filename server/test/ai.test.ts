import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { z } from 'zod';
import { applyEdits, locate } from '../src/ai/evidence.ts';
import { AiError, createGemini, type Ai, type Question } from '../src/ai/gemini.ts';
import { chooseFiles } from '../src/ai/prompts.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import type { Wording } from '../src/ai/types.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { memoryProfileStore } from '../src/profiles.ts';
import { memoryReviewStore } from '../src/reviews.ts';

const CODE = 'def average(xs):\n    total = 0\n    for i in range(1, len(xs)):\n        total += xs[i]\n    return total / len(xs)\n';
const plain: Wording = { level: 'beginner', language: 'en' };
const claim = (over: object = {}) => ({
  fileName: 'a.py', line: 3, rule: 0, quote: '    for i in range(1, len(xs)):', category: 'bug', severity: 'high', issue: 'Skips the first number', explanation: 'e', suggestedFix: 's', hint: 'Which item comes first?',
  edits: [{ find: 'range(1, len(xs))', replace: 'range(len(xs))' }], ...over,
});

// Answers in order; a function sees the question, an error is thrown.
function fakeAi(...answers: unknown[]) {
  const asked: Question<unknown>[] = [];
  const ai: Ai = {
    async ask(q) {
      asked.push(q as Question<unknown>);
      const answer = answers[asked.length - 1];
      if (answer instanceof Error) throw answer;
      return { data: q.schema.parse(answer), model: q.avoid ? 'second' : 'first' };
    },
  };
  return { ai, asked };
}
async function reviewed(t: TestContext, ai: Ai, content = CODE) {
  const store = memoryReviewStore();
  const checker = createChecker(store, { onDone: (id) => reviewer.add(id) });
  const reviewer = createReviewer(store, checker, ai);
  t.after(() => checker.close());
  const id = await store.create('asha', { project: { name: 'P' }, files: [{ fileName: 'a.py', language: 'python', content }], maskedSecrets: [], ai: plain });
  checker.add(id);
  await checker.idle();
  await reviewer.idle();
  return { store, reviewer, id, review: (await store.get('asha', id))! };
}

test('a quote is found by its text, not by the line the AI claims', () => {
  assert.equal(locate(CODE, 'for i in range(1, len(xs)):', 99)?.line, 3);
  assert.equal(locate(CODE, '3|     for i in range(1, len(xs)):\n4|         total += xs[i]', 1)?.text, '    for i in range(1, len(xs)):\n        total += xs[i]');
  assert.equal(locate('a = 1\nb = 2\na = 1\n', 'a = 1', 3)?.line, 3); // the nearest of two
  assert.equal(locate(CODE, 'for i in range(2, len(xs)):', 3), null);
  assert.equal(locate(CODE, 'total = 0\nreturn total', 2), null); // both exist, but not together
  assert.equal(locate('}\n}\n', '}', 1), null);
});

test('an edit has to fit exactly one place', () => {
  assert.equal(applyEdits('a = 1\n', [{ find: 'a = 1', replace: 'a = 2' }]), 'a = 2\n');
  assert.equal(applyEdits('x\nx\n', [{ find: 'x', replace: 'y' }]), null);
  assert.equal(applyEdits('x\n', [{ find: 'z', replace: 'y' }]), null);
  assert.equal(applyEdits('x\n', [{ find: '', replace: 'y' }]), null);
  assert.equal(applyEdits('x\n', []), null);
  assert.equal(applyEdits('cost\n', [{ find: 'cost', replace: '$& $1' }]), '$& $1\n');
});

test('files that do not fit are named', () => {
  const file = (fileName: string, size: number) => ({ fileName, language: 'python' as const, content: 'x'.repeat(size) });
  const { chosen, skipped } = chooseFiles([file('big.py', 90), file('a.py', 10), file('b.py', 20)], 50);
  assert.deepEqual([chosen.map((f) => f.fileName), skipped], [['a.py', 'b.py'], ['big.py']]);
});

test('findings need proof, fixes are tested, serious ones get a second opinion', async (t) => {
  const { ai, asked } = fakeAi({
    summary: 'Averages numbers.',
    findings: [
      claim(),
      claim({ issue: 'Invented', quote: 'xs.sort(reverse=True)' }),
      claim({ issue: 'Wrong file', fileName: 'b.py' }),
      claim({ issue: 'Bad fix', line: 5, quote: 'return total / len(xs)', severity: 'medium', edits: [{ find: 'return total / len(xs)', replace: 'return totl / len(xs)' }] }),
      claim({ issue: 'No fix', line: 2, quote: 'total = 0', category: 'naming', severity: 'low', edits: [] }),
    ],
  }, { verdicts: [{ number: 1, reason: 'range starts at 1', verdict: 'agree' }, { number: 9, reason: 'x', verdict: 'agree' }] });
  const { review } = await reviewed(t, ai);
  assert.equal(review.ai!.status, 'done');
  assert.equal(review.ai!.dropped, 2);
  assert.deepEqual(review.ai!.secondOpinion, { status: 'done', model: 'second' });
  const by = Object.fromEntries(review.findings.filter((f) => f.source === 'ai').map((f) => [f.issue, f]));
  assert.deepEqual(Object.keys(by).sort(), ['Bad fix', 'No fix', 'Skips the first number']);
  assert.equal(by['Skips the first number'].fix!.status, 'checked');
  assert.equal(by['Skips the first number'].opinion!.verdict, 'agree');
  const bad = by['Bad fix'].fix!;
  assert.ok(bad.status === 'rejected' && /totl/.test(bad.reason), JSON.stringify(bad));
  assert.equal(by['No fix'].fix, null);
  assert.equal(asked.length, 2);
  assert.equal(asked[1].avoid, 'first');
});

test('without serious findings there is no second request, and a missing one is admitted', async (t) => {
  const one = fakeAi({ summary: 's', findings: [claim({ severity: 'low' })] });
  assert.deepEqual((await reviewed(t, one.ai)).review.ai!.secondOpinion, { status: 'not_needed' });
  assert.equal(one.asked.length, 1);
  const two = fakeAi({ summary: 's', findings: [claim()] }, new AiError('busy'));
  const { review } = await reviewed(t, two.ai);
  assert.deepEqual([review.ai!.status, review.ai!.secondOpinion], ['done', { status: 'unavailable' }]);
});

test('a failed AI review keeps the automatic report and can be run again', async (t) => {
  const { ai } = fakeAi(new AiError('quota'), { summary: 's', findings: [claim({ severity: 'low' })] });
  const { store, reviewer, id, review } = await reviewed(t, ai);
  assert.deepEqual([review.status, review.ai!.status, review.ai!.problem], ['done', 'failed', 'quota']);
  assert.ok(review.report);
  assert.equal(await store.requestAi('ravi', id, plain), false);
  assert.equal(await store.requestAi('asha', id, plain), true);
  assert.equal(await store.requestAi('asha', id, plain), false); // already waiting
  await reviewer.resume();
  await reviewer.idle();
  assert.equal((await store.get('asha', id))!.ai!.status, 'done');
});

test('explanation, documentation and refactoring are checked against the code and saved', async (t) => {
  const { ai } = fakeAi(
    { summary: 's', findings: [] },
    { overview: 'o', files: [{ fileName: 'a.py', purpose: 'p', parts: [{ startLine: 1, endLine: 500, title: 't', text: 'x' }, { startLine: 90, endLine: 95, title: 'nowhere', text: 'x' }] }, { fileName: 'ghost.py', purpose: 'p', parts: [] }], findings: [{ number: 7, issue: 'i', why: 'w', fix: 'f' }] },
    { items: [{ name: 'average', kind: 'function' }, { name: 'median', kind: 'function' }].map((i) => ({ fileName: 'a.py', signature: '', description: 'd', params: [], returns: '', errors: '', example: '', ...i })) },
    { summary: 's', changes: [
      { title: 'Use sum', reason: 'r', edits: [{ find: '    total = 0\n    for i in range(1, len(xs)):\n        total += xs[i]\n    return total / len(xs)', replace: '    return sum(xs) / len(xs)' }] },
      { title: 'Broken', reason: 'r', edits: [{ find: 'return sum(xs)', replace: 'return sum(xs' }] },
      { title: 'Rename', reason: 'r', edits: [{ find: 'def average(', replace: 'def mean(' }] },
    ] },
  );
  const { store, reviewer, id, review } = await reviewed(t, ai);
  const wording: Wording = { level: 'expert', language: 'bn' };
  const e = await reviewer.explain(review, wording);
  assert.deepEqual(e.files.map((f) => [f.fileName, f.parts.map((p) => p.endLine)]), [['a.py', [6]]]);
  assert.deepEqual(e.findings, []);
  const d = await reviewer.document(review);
  assert.deepEqual([d.items.map((i) => i.name), d.dropped, d.missing], [['average'], 1, []]);
  const r = await reviewer.refactor(review, 'a.py', wording);
  assert.equal(r.content, 'def mean(xs):\n    return sum(xs) / len(xs)\n');
  assert.deepEqual([r.changes.map((c) => c.title), r.rejected.map((c) => c.title), r.removedNames], [['Use sum', 'Rename'], ['Broken'], ['average']]);
  assert.ok(r.after.complexity < r.before.complexity);
  const saved = (await store.get('asha', id))!.ai!;
  assert.deepEqual([Object.keys(saved.explanations), saved.docs!.items.length, Object.keys(saved.refactors)], [['bn-expert'], 1, ['a.py']]);
});

test('two clicks at once send one request', async (t) => {
  const { ai, asked } = fakeAi({ summary: 's', findings: [] }, { items: [] });
  const { reviewer, review } = await reviewed(t, ai);
  await Promise.all([reviewer.document(review), reviewer.document(review)]);
  assert.equal(asked.length, 2);
});

test('Gemini: moves on to the next model, rests used-up ones, never leaks the key', async () => {
  let time = 0;
  const calls: string[] = [];
  const ok = (value: unknown) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'thinking', thought: true }, { text: JSON.stringify(value) }] } }] });
  const daily = () => Response.json({ error: { message: 'quota', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }, { status: 429 });
  const replies: (() => Response)[] = [daily, () => ok({ n: 'a\0b' }), () => ok({ n: 'c' }), () => ok({ n: 5 }), () => Response.json({ error: { message: 'no' } }, { status: 503 })];
  const gemini = createGemini({
    apiKey: 'top-secret', models: ['one', 'two'], now: () => time,
    fetch: (async (url: string, init: RequestInit) => {
      assert.ok(!url.includes('top-secret') && !String(init.body).includes('top-secret'));
      calls.push(/models\/(\w+)/.exec(url)![1]);
      return replies.shift()!();
    }) as typeof fetch,
  });
  const q = { system: 's', prompt: 'p', schema: z.object({ n: z.string() }) };
  assert.deepEqual(await gemini.ask(q), { data: { n: 'ab' }, model: 'two', used: { input: 0, output: 0 } });
  assert.equal((await gemini.ask(q)).model, 'two'); // "one" is resting for the hour
  await assert.rejects(gemini.ask({ ...q, avoid: 'two' }), (e: AiError) => e.problem === 'quota');
  time += 3_600_001;
  await assert.rejects(gemini.ask(q), (e: AiError) => e.problem === 'busy' && !e.message.includes('top-secret')); // wrong shape, then overloaded
  assert.deepEqual(calls, ['one', 'two', 'two', 'one', 'two']);
});

test('AI routes: only your own review, only when asked for, with a daily share', async (t) => {
  const profile = (id: string) => ({ id, fullName: id, bio: '', role: 'user' as const, explainLevel: 'expert' as const, explainLanguage: 'hi' as const, emailWhenDone: false, suspended: false, createdAt: '' });
  const store = memoryReviewStore();
  const { ai, asked } = fakeAi({ summary: 's', findings: [] }, { items: [] }, new AiError('busy'));
  const checker = createChecker(store, { onDone: (id) => reviewer.add(id) });
  const reviewer = createReviewer(store, checker, ai);
  const app = createApp({ auth: { verifyToken: async (id) => ({ id, email: '' }), profiles: memoryProfileStore([profile('asha'), profile('ravi')]) }, reviews: store, checker, reviewer }, { ...config, aiRequestsPerDay: 3, submissionsPerMinute: 100 });
  const server = app.listen(0);
  t.after(async () => { server.close(); server.closeAllConnections(); await checker.close(); });
  const call = async (as: string, path: string, body: object) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/reviews${path}`, { method: 'POST', headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const settle = async () => { await checker.idle(); await reviewer.idle(); };
  const files = [{ fileName: 'a.py', content: CODE }];

  const quiet = (await call('asha', '', { projectName: 'x', files, ai: false })).body.id;
  await settle();
  assert.equal((await store.get('asha', quiet))!.ai, null);
  assert.equal(asked.length, 0); // nothing was sent
  assert.equal((await call('asha', `/${quiet}/docs`, {})).status, 409);
  assert.equal((await call('ravi', `/${quiet}/ai`, {})).status, 404);

  assert.equal((await call('asha', `/${quiet}/ai`, {})).status, 202);
  await settle();
  assert.match(asked[0].system, /Hindi/);
  assert.equal((await call('asha', `/${quiet}/docs`, {})).status, 200);
  assert.equal((await call('asha', `/${quiet}/explanation`, { level: 'guru', language: 'en' })).status, 400);
  const busy = await call('asha', `/${quiet}/explanation`, { level: 'expert', language: 'en' });
  assert.deepEqual([busy.status, busy.body.error.code], [503, 'ai_busy']); // failures do not use up the share
  assert.equal((await call('asha', `/${quiet}/refactor`, { fileName: 'nope.py' })).status, 404);
  assert.equal((await call('asha', '', { projectName: 'x', files })).status, 201);
  assert.equal((await call('asha', '', { projectName: 'x', files })).body.error.code, 'ai_share_used');
  assert.equal((await call('asha', '', { projectName: 'x', files, ai: false })).status, 201);
  await settle();
});
