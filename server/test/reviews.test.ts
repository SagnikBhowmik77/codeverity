import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { HttpError } from '../src/errors.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { memoryReviewStore } from '../src/reviews.ts';
import { MASK } from '../src/secrets.ts';

const person = (id: string): Profile => ({ id, fullName: id, bio: '', role: 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: '2026-12-22T00:00:00.000Z' });
const closers: (() => void)[] = [];
let base: string;

// Token checking has its own tests (api.test.ts). Here the token is simply the person's id.
function listen(submissionsPerMinute = 1000): Promise<string> {
  const auth = {
    verifyToken: async (id: string) => {
      if (!/^(asha|ravi)$/.test(id)) throw new HttpError(401, 'bad_token', 'Invalid sign-in token');
      return { id, email: `${id}@example.com` };
    },
    profiles: memoryProfileStore([person('asha'), person('ravi')]),
  };
  return new Promise((resolve) => {
    const server = createApp({ auth, reviews: memoryReviewStore() }, { ...config, submissionsPerMinute, requestsPerMinute: 10_000 }).listen(0, () => {
      closers.push(() => { server.close(); server.closeAllConnections(); });
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });
  });
}

async function call(as: string, path = '', body?: unknown, url = base) {
  const res = await fetch(`${url}/api/reviews${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
const file = (fileName: string, content = 'x = 1') => ({ fileName, content });

before(async () => { base = await listen(); });
after(() => closers.forEach((close) => close()));

test('submitted code is stored with its language, and secrets are masked first', async () => {
  const sent = await call('asha', '', { projectName: ' Lab 1 ', files: [file('src/app.ts', 'let a = 1;\r\nconst password = "hunter2";\r\n'), file('main.py')] });
  assert.equal(sent.status, 201);
  assert.deepEqual(sent.body.maskedSecrets, [{ fileName: 'src/app.ts', line: 2, kind: 'Password' }]);
  const { review } = (await call('asha', `/${sent.body.id}`)).body;
  assert.equal(review.project.name, 'Lab 1');
  assert.equal(review.status, 'queued');
  assert.equal(review.score, null);
  assert.deepEqual(review.files[0], { fileName: 'src/app.ts', language: 'typescript', content: `let a = 1;\nconst password = "${MASK}";\n` });
  assert.equal(review.files[1].language, 'python');
  assert.ok(!JSON.stringify(sent.body).includes('hunter2'));
});

test('a second submission can go into the same project', async () => {
  await call('asha', '', { projectName: 'Lab 2', files: [file('a.py')] });
  const lab2 = (await call('asha', '/projects')).body.projects[0];
  assert.equal(lab2.name, 'Lab 2');
  assert.equal((await call('asha', '', { projectId: lab2.id, files: [file('a.py')] })).status, 201);
  assert.equal((await call('asha')).body.reviews.filter((r: { project: { id: string } }) => r.project.id === lab2.id).length, 2);
});

test('nobody can see or add to another person\'s work', async () => {
  const { id } = (await call('asha', '', { projectName: 'Private', files: [file('a.py')] })).body;
  const project = (await call('asha', '/projects')).body.projects[0];
  assert.equal((await call('ravi', `/${id}`)).status, 404);
  assert.equal((await call('ravi', '', { projectId: project.id, files: [file('a.py')] })).status, 404);
  assert.deepEqual((await call('ravi')).body.reviews, []);
  assert.deepEqual((await call('ravi', '/projects')).body.projects, []);
  assert.equal((await call('stranger')).status, 401);
  assert.equal((await call('stranger', '', { projectName: 'x', files: [file('a.py')] })).status, 401);
});

test('every supported extension is recognised', async () => {
  const names = { javascript: ['a.js', 'a.jsx', 'a.mjs', 'a.cjs'], typescript: ['a.ts', 'a.tsx'], python: ['a.py'], java: ['A.JAVA'], cpp: ['a.cpp', 'a.h', 'a.hpp', 'a.cc'] };
  const { id } = (await call('asha', '', { projectName: 'All', files: Object.values(names).flat().map((n) => file(n)) })).body;
  for (const f of (await call('asha', `/${id}`)).body.review.files) {
    assert.ok(names[f.language as keyof typeof names].includes(f.fileName), f.fileName);
  }
});

test('submissions that cannot be reviewed are refused with a reason', async () => {
  const cases: [string, unknown, RegExp][] = [
    ['no files', { projectName: 'x', files: [] }, /Add some code/],
    ['no project', { files: [file('a.py')] }, /project/],
    ['two projects', { projectName: 'x', projectId: crypto.randomUUID(), files: [file('a.py')] }, /project/],
    ['empty file', { projectName: 'x', files: [file('a.py', ' \n ')] }, /a\.py: The file is empty/],
    ['binary file', { projectName: 'x', files: [file('a.py', 'a\0b')] }, /not a text file/],
    ['half a character', { projectName: 'x', files: [file('a.py', 'a\ud800b')] }, /not a text file/],
    ['wrong type', { projectName: 'x', files: [file('notes.txt')] }, /notes\.txt: Not a supported language/],
    ['no extension', { projectName: 'x', files: [file('Makefile')] }, /supported language/],
    ['same name twice', { projectName: 'x', files: [file('a.py'), file('./a.py')] }, /same name/],
    ['path outside', { projectName: 'x', files: [file('../../etc/a.py')] }, /valid file name/],
    ['absolute path', { projectName: 'x', files: [file('/etc/a.py')] }, /valid file name/],
    ['too many', { projectName: 'x', files: Array.from({ length: 61 }, (_, i) => file(`${i}.py`)) }, /at most 60/],
    ['file too large', { projectName: 'x', files: [file('a.py', 'é'.repeat(100_001))] }, /200 KB/],
    ['total too large', { projectName: 'x', files: Array.from({ length: 11 }, (_, i) => file(`${i}.py`, 'x'.repeat(190_000))) }, /2 MB/],
    ['unknown field', { projectName: 'x', userId: 'ravi', files: [file('a.py')] }, /userId/],
  ];
  for (const [name, body, reason] of cases) {
    const r = await call('asha', '', body);
    assert.equal(r.status, 400, name);
    assert.match(r.body.error.message, reason, name);
  }
});

test('the largest allowed submission is accepted, even when JSON doubles its size', async () => {
  const files = Array.from({ length: 5 }, (_, i) => file(`${i}.py`, '"\n'.repeat(100_000)));
  assert.equal((await call('asha', '', { projectName: 'Big', files })).status, 201);
});

test('an id that is not an id is simply not found', async () => {
  assert.equal((await call('asha', '/not-a-uuid')).status, 404);
  assert.equal((await call('asha', `/${crypto.randomUUID()}`)).status, 404);
});

test('submissions are limited per person, not for everyone', async () => {
  const url = await listen(2);
  const send = async (as: string) => (await call(as, '', { projectName: 'x', files: [file('a.py')] }, url)).status;
  assert.deepEqual([await send('asha'), await send('asha'), await send('asha'), await send('ravi')], [201, 201, 429, 201]);
});
