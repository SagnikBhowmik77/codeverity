import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createChecker } from '../src/analysis/checker.ts';
import { memoryReviewStore, type NewReview } from '../src/reviews.ts';

const review = (content: string): NewReview => ({ project: { name: 'P' }, files: [{ fileName: 'a.py', language: 'python', content }], maskedSecrets: [] });
const broken = (code: string) => new URL(`data:text/javascript,${encodeURIComponent(code)}`);

test('waiting reviews are checked, including ones from before a restart', async (t) => {
  const store = memoryReviewStore();
  const ids = [await store.create('asha', review('import os\n')), await store.create('asha', review('x = 1\nprint(x)\n'))];
  await store.start(ids[0]); // interrupted halfway
  const checker = createChecker(store);
  t.after(() => checker.close());
  await checker.resume();
  await checker.idle();
  const [a, b] = await Promise.all(ids.map((id) => store.get('asha', id)));
  assert.deepEqual([a!.status, a!.score, a!.findings.length], ['done', 99, 1]);
  assert.deepEqual([b!.status, b!.score, b!.findings.length], ['done', 100, 0]);
});

test('the largest allowed submission fits in the memory limit', async (t) => {
  const store = memoryReviewStore();
  const checker = createChecker(store);
  t.after(() => checker.close());
  const source = readFileSync(new URL('../src/analysis/javascript.ts', import.meta.url), 'utf8');
  const content = source.repeat(Math.ceil(190_000 / source.length)).slice(0, 190_000);
  const id = await store.create('asha', { project: { name: 'Big' }, maskedSecrets: [], files: ['a.ts', 'b.ts', 'c.js', 'd.js', 'e.ts'].map((fileName) => ({ fileName, language: 'typescript', content })) });
  checker.add(id);
  await checker.idle();
  assert.equal((await store.get('asha', id))!.status, 'done');
});

for (const [name, code] of [['never answers', 'import "node:worker_threads"; setInterval(() => {}, 1e3)'], ['crashes', 'throw new Error("boom")'], ['exits', 'process.exit(1)']]) {
  test(`a check that ${name} fails that review and can be tried again`, async (t) => {
    const store = memoryReviewStore();
    const checker = createChecker(store, { timeoutMs: 500, workerUrl: broken(code) });
    t.after(() => checker.close());
    const id = await store.create('asha', review('x = 1\n'));
    checker.add(id);
    await checker.idle();
    assert.equal((await store.get('asha', id))!.status, 'failed');
    assert.equal(await store.retry('ravi', id), false);
    assert.equal(await store.retry('asha', id), true);
    assert.equal(await store.retry('asha', id), false); // already waiting
  });
}
