import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import type { Ai } from '../src/ai/gemini.ts';
import { createReviewer } from '../src/ai/reviewer.ts';
import { createChecker } from '../src/analysis/checker.ts';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { dismissedBy, type Dismissal } from '../src/dismissals.ts';
import { improvement } from '../src/improvement.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';
import { memoryReviewStore, type ReviewDigest, type SavedFinding } from '../src/reviews.ts';
import { MASK } from '../src/secrets.ts';
import { memoryTeamStore } from '../src/teams.ts';

const PEOPLE = ['asha', 'ravi', 'mina', 'outsider'];
const profile = (id: string): Profile => ({ id, fullName: id, bio: '', role: 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: '' });
const BAD = 'import os\ndef f(a):\n    try:\n        return a\n    except:\n        pass\n';
const GOOD = 'def f(a):\n    return a\n';

async function start(t: TestContext) {
  const teams = memoryTeamStore();
  const store = memoryReviewStore(teams);
  const prompts: string[] = [];
  const answers: unknown[] = [];
  const ai: Ai = { ask: async (q) => { prompts.push(q.prompt); return { data: (answers.shift() ?? { summary: 's', findings: [], verdicts: [] }) as never, model: 'fake' }; } };
  const checker = createChecker(store, { onDone: (id) => reviewer.add(id) });
  const reviewer = createReviewer(store, checker, ai);
  const app = createApp({ auth: { verifyToken: async (id) => ({ id, email: `${id}@private.example` }), profiles: memoryProfileStore(PEOPLE.map(profile)) }, reviews: store, teams, checker, reviewer }, { ...config, requestsPerMinute: 10_000, submissionsPerMinute: 1000, aiRequestsPerDay: 1000 });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  t.after(async () => { server.close(); server.closeAllConnections(); });
  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, { method, headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  };
  const ok = async (...args: Parameters<typeof call>) => {
    const r = await call(...args);
    assert.ok(r.status < 300, `${args.slice(0, 3).join(' ')}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const submit = async (as: string, where: object, code = BAD, useAi = false) => {
    const { id } = await ok(as, 'POST', '/reviews', { ...where, ai: useAi, files: [{ fileName: 'a.py', content: code }] });
    await checker.idle();
    await reviewer.idle();
    return id as string;
  };
  const group = async (kind: 'team' | 'class', ...members: string[]) => {
    const { id } = await ok('asha', 'POST', '/teams', { name: 'Group', kind });
    const { joinCode } = (await ok('asha', 'GET', `/teams/${id}`)).team;
    for (const m of members) await ok(m, 'POST', `/teams/join/${joinCode}`);
    return { id: id as string, joinCode: joinCode as string };
  };
  return { call, ok, submit, group, prompts, answers };
}

test('joining: the code works until it is changed, and only the owner sees it', async (t) => {
  const { call, ok, group } = await start(t);
  const { id, joinCode } = await group('team', 'ravi');
  assert.deepEqual(await ok('mina', 'GET', `/teams/join/${joinCode}`), { team: { name: 'Group', kind: 'team', ownerName: 'asha', members: 2 }, joined: null });
  assert.equal((await ok('ravi', 'GET', `/teams/${id}`)).team.joinCode, null);
  assert.equal((await call('mina', 'GET', `/teams/${id}`)).status, 404);
  const { joinCode: next } = await ok('asha', 'POST', `/teams/${id}/code`);
  assert.equal((await call('mina', 'POST', `/teams/join/${joinCode}`)).status, 404);
  await ok('mina', 'POST', `/teams/join/${next}`);
  await ok('mina', 'POST', `/teams/join/${next}`); // twice changes nothing
  const { team } = await ok('mina', 'GET', `/teams/${id}`);
  assert.deepEqual(team.members.map((m: { id: string }) => m.id), ['asha', 'ravi', 'mina']);
  assert.ok(!JSON.stringify(team).includes('private.example'));
});

test('only the owner manages a team; members can leave', async (t) => {
  const { call, ok, group } = await start(t);
  const { id } = await group('team', 'ravi', 'mina');
  const { rule } = await ok('asha', 'POST', `/teams/${id}/rules`, { text: 'Every function has a docstring' });
  const forbidden: [string, string, unknown?][] = [['PATCH', '', { name: 'Mine' }], ['DELETE', ''], ['POST', '/code'], ['POST', '/rules', { text: 'No rules at all' }], ['DELETE', `/rules/${rule.id}`], ['DELETE', '/members/mina']];
  for (const [method, path, body] of forbidden) {
    assert.equal((await call('ravi', method, `/teams/${id}${path}`, body)).status, 403, `${method} ${path}`);
    assert.equal((await call('outsider', method, `/teams/${id}${path}`, body)).status, 404, `${method} ${path}`);
  }
  assert.equal((await call('asha', 'DELETE', `/teams/${id}/members/asha`)).status, 409);
  await ok('ravi', 'DELETE', `/teams/${id}/members/ravi`);
  assert.equal((await call('ravi', 'GET', `/teams/${id}`)).status, 404);
  await ok('asha', 'DELETE', `/teams/${id}/members/mina`);
  assert.deepEqual((await ok('mina', 'GET', '/teams')).teams, []);
});

test('team projects: members read everything and add versions, but only the author changes a review', async (t) => {
  const { call, ok, submit, group } = await start(t);
  const { id: teamId } = await group('team', 'ravi');
  const first = await submit('asha', { projectName: 'Shop', teamId }, BAD, true);
  const secret = await submit('asha', { projectName: 'Diary' });
  assert.equal((await call('ravi', 'GET', `/reviews/${secret}`)).status, 404);
  assert.equal((await call('outsider', 'GET', `/reviews/${first}`)).status, 404);
  const seen = await ok('ravi', 'GET', `/reviews/${first}`);
  assert.deepEqual([seen.review.access, seen.review.author.name, seen.team.name], ['team', 'asha', 'Group']);

  for (const [method, path, body] of [['DELETE', '', undefined], ['PUT', '/share', { code: true }]] as const) assert.equal((await call('ravi', method, `/reviews/${first}${path}`, body)).status, 404, path);
  for (const [path, body] of [['ai', {}], ['docs', {}], ['viva', {}], ['tests', { fileName: 'a.py' }], ['assignment', { brief: 'x'.repeat(30) }]] as const) assert.equal((await call('ravi', 'POST', `/reviews/${first}/${path}`, body)).status, 403, path);
  await ok('asha', 'PUT', `/reviews/${first}/share`, { code: true });
  assert.equal((await ok('ravi', 'GET', `/reviews/${first}`)).review.share, null);

  const projectId = seen.review.project.id;
  assert.deepEqual((await ok('ravi', 'GET', '/reviews/projects')).projects.map((p: { name: string }) => p.name), ['Shop']);
  const second = await submit('ravi', { projectId, previousId: first }, GOOD);
  const { review, comparison } = await ok('asha', 'GET', `/reviews/${second}`);
  assert.equal(review.author.id, 'ravi');
  assert.ok(comparison.fixed.length >= 2);
  // The dashboard stays personal, the team page shows both.
  assert.equal((await ok('ravi', 'GET', '/reviews')).reviews.length, 1);
  assert.deepEqual((await ok('asha', 'GET', `/teams/${teamId}/work`)).reviews.map((r: { id: string }) => r.id), [second, first]);

  assert.equal((await call('outsider', 'POST', '/reviews', { projectId, ai: false, files: [{ fileName: 'a.py', content: GOOD }] })).status, 404);
  assert.equal((await call('outsider', 'POST', '/reviews', { projectName: 'x', teamId, ai: false, files: [{ fileName: 'a.py', content: GOOD }] })).status, 404);
  await ok('ravi', 'DELETE', `/teams/${teamId}/members/ravi`);
  assert.equal((await call('ravi', 'GET', `/reviews/${first}`)).status, 404);
  await ok('ravi', 'GET', `/reviews/${second}`); // their own work stays theirs
});

test('comments: everybody in the team, secrets masked, only your own can be deleted', async (t) => {
  const { call, ok, submit, group } = await start(t);
  const { id: teamId } = await group('team', 'ravi');
  const id = await submit('asha', { projectName: 'Shop', teamId });
  await ok('ravi', 'POST', `/reviews/${id}/comments`, { body: 'Use password = "hunter2xyz" here?', fileName: 'a.py', line: 5 });
  const { comments } = await ok('asha', 'GET', `/reviews/${id}/comments`);
  assert.deepEqual([comments.length, comments[0].author.name, comments[0].line], [1, 'ravi', 5]);
  assert.ok(comments[0].body.includes(MASK) && !comments[0].body.includes('hunter2'));
  assert.equal((await call('asha', 'DELETE', `/reviews/${id}/comments/${comments[0].id}`)).status, 404);
  assert.equal((await call('outsider', 'GET', `/reviews/${id}/comments`)).status, 404);
  assert.equal((await call('ravi', 'POST', `/reviews/${id}/comments`, { body: ' ', fileName: null, line: null })).status, 400);
  assert.equal((await call('ravi', 'POST', `/reviews/${id}/comments`, { body: 'x', fileName: 'other.py', line: 1 })).status, 404);
  await ok('ravi', 'DELETE', `/reviews/${id}/comments/${comments[0].id}`);
  assert.deepEqual((await ok('asha', 'GET', `/reviews/${id}/comments`)).comments, []);
});

test('classroom: a student sees only their own work, the teacher sees everyone\'s', async (t) => {
  const { call, ok, submit, group } = await start(t);
  const { id: classId } = await group('class', 'ravi', 'mina');
  const brief = 'Write a function f that returns its argument.';
  assert.equal((await call('ravi', 'POST', `/teams/${classId}/assignments`, { title: 'x', brief, dueAt: null })).status, 403);
  const { id: assignmentId } = await ok('asha', 'POST', `/teams/${classId}/assignments`, { title: 'Lab 1', brief, dueAt: '2026-12-31T18:00:00.000Z' });
  const ravi1 = await submit('ravi', { assignmentId }, BAD, true);
  const ravi2 = await submit('ravi', { assignmentId }, `${BAD}\n# again\n`, true);
  const mina = await submit('mina', { assignmentId });
  assert.equal((await call('outsider', 'POST', '/reviews', { assignmentId, ai: false, files: [{ fileName: 'a.py', content: GOOD }] })).status, 404);

  const opened = await ok('asha', 'GET', `/reviews/${ravi2}`);
  assert.deepEqual([opened.review.access, opened.review.previousId, opened.review.project.name, opened.assignment.brief], ['teacher', ravi1, 'Lab 1', brief]);
  assert.equal((await call('mina', 'GET', `/reviews/${ravi2}`)).status, 404);
  assert.equal((await call('ravi', 'GET', `/reviews/${mina}`)).status, 404);
  for (const other of ['mina', 'asha']) assert.equal((await call(other, 'POST', '/reviews', { projectId: opened.review.project.id, ai: false, files: [{ fileName: 'a.py', content: GOOD }] })).status, 404);

  // The teacher may compare the code with the brief, and use no other AI tool on it.
  assert.notEqual((await call('asha', 'POST', `/reviews/${ravi2}/assignment`, { brief })).status, 403);
  assert.equal((await call('asha', 'POST', `/reviews/${ravi2}/viva`)).status, 403);

  const teacher = await ok('asha', 'GET', `/teams/${classId}/work`);
  assert.equal(teacher.reviews, null);
  assert.deepEqual(teacher.submissions.map((s: { userId: string; reviewId: string; versions: number }) => [s.userId, s.reviewId, s.versions]), [['mina', mina, 1], ['ravi', ravi2, 2]]);
  assert.deepEqual([teacher.common.of, teacher.common.kinds[0].students], [2, 2]);
  const student = await ok('ravi', 'GET', `/teams/${classId}/work`);
  assert.deepEqual([student.submissions.map((s: { userId: string }) => s.userId), student.common], [['ravi'], null]);
  assert.ok(!JSON.stringify(student).includes(mina));
  // Rooms are seen by the whole class, so a submission never goes into one.
  assert.equal((await call('ravi', 'POST', `/teams/${classId}/rooms`, { name: 'x', reviewId: null })).status, 403);
  assert.equal((await call('asha', 'POST', `/teams/${classId}/rooms`, { name: 'x', reviewId: ravi2 })).status, 404);
});

test('team rules reach the AI, and its findings name the rule', async (t) => {
  const { ok, submit, group, prompts, answers } = await start(t);
  const { id: teamId } = await group('team');
  await ok('asha', 'POST', `/teams/${teamId}/rules`, { text: 'Never use a bare except' });
  await ok('asha', 'POST', `/teams/${teamId}/rules`, { text: 'Every function has a docstring' });
  const found = (over: object) => ({ fileName: 'a.py', line: 2, quote: 'def f(a):', category: 'practice', severity: 'low', issue: 'No docstring', explanation: 'e', suggestedFix: 's', hint: 'h', rule: 2, edits: [], ...over });
  answers.push({ summary: 's', findings: [found({}), found({ issue: 'Bad name', category: 'naming', rule: 0 }), found({ quote: 'not in the code', rule: 1 }), found({ line: 4, quote: 'return a', rule: 9, issue: 'No such rule' })] });
  const id = await submit('asha', { projectName: 'Shop', teamId }, BAD, true);
  assert.match(prompts[0], /Rule 1: Never use a bare except\nRule 2: Every function has a docstring/);
  const { review } = await ok('asha', 'GET', `/reviews/${id}`);
  assert.deepEqual(review.findings.filter((f: SavedFinding) => f.source === 'ai').map((f: SavedFinding) => [f.issue, f.category, f.rule]), [
    ['No docstring', 'rule', 'Every function has a docstring'], ['Bad name', 'naming', undefined], ['No such rule', 'practice', undefined],
  ]);
  await submit('asha', { projectName: 'Private' }, BAD, true);
  assert.ok(!prompts.at(-1)!.includes('Rule 1'));
});

test('a dismissed finding stays dismissed in the next version, and can come back', async (t) => {
  const { call, ok, submit, group, prompts } = await start(t);
  const { id: teamId } = await group('team', 'ravi');
  const first = await submit('asha', { projectName: 'Shop', teamId });
  const get = async (id: string) => (await ok('asha', 'GET', `/reviews/${id}`)) as { review: { score: number; project: { id: string }; findings: SavedFinding[] }; comparison: { open: { issue: string }[] } };
  const { review } = await get(first);
  const target = review.findings.find((f) => f.evidence.includes('except:'))!;
  const how = { findingId: target.id, everywhere: false, reason: 'intended', note: 'We log it elsewhere' };
  assert.equal((await call('outsider', 'POST', `/reviews/${first}/dismissals`, how)).status, 404);
  await ok('ravi', 'POST', `/reviews/${first}/dismissals`, how);
  assert.equal((await call('asha', 'POST', `/reviews/${first}/dismissals`, how)).status, 409);

  const second = await submit('asha', { projectId: review.project.id, previousId: first }, `# moved down\n\n${BAD}`, true);
  const later = await get(second);
  const same = later.review.findings.find((f) => f.issue === target.issue)!;
  assert.deepEqual([same.dismissed!.by, same.dismissed!.reason, same.dismissed!.note], ['ravi', 'intended', 'We log it elsewhere']);
  assert.equal(later.review.score, review.score); // dismissing cannot raise a score
  assert.ok(!later.comparison.open.some((f) => f.issue === target.issue) && later.comparison.open.length > 0);
  assert.match(prompts[0], /no problem[\s\S]*it is on purpose\. They wrote: "We log it elsewhere"/);
  const stats = await ok('asha', 'GET', '/reviews/stats');
  assert.ok(!stats.fixFirst.some((f: { issue: string }) => f.issue === target.issue));

  await ok('asha', 'DELETE', `/reviews/${second}/dismissals/${same.dismissed!.id}`);
  assert.equal((await get(first)).review.findings.find((f) => f.id === target.id)!.dismissed, null);
});

test('what a dismissal covers', () => {
  const f = { source: 'static' as const, category: 'unused', issue: '`os` imported but unused', fileName: 'a.py', evidence: 'import os' };
  const d = (over: Partial<Dismissal> = {}): Dismissal => ({ ...f, id: 'd', everywhere: false, reason: 'minor', note: '', by: 'asha', createdAt: '', ...over });
  const covered = (x: Dismissal, over: object) => dismissedBy([x], { ...f, ...over }) !== null;
  assert.ok(covered(d(), { evidence: '  import  os' }));
  assert.ok(!covered(d(), { fileName: 'b.py' }));
  assert.ok(!covered(d(), { issue: '`sys` imported but unused', evidence: 'import sys' }));
  assert.ok(covered(d({ everywhere: true }), { issue: '`sys` imported but unused', evidence: 'import sys', fileName: 'b.py' }));
  assert.ok(!covered(d({ everywhere: true }), { issue: 'Something else', evidence: 'x' }));
  const ai = { source: 'ai' as const, category: 'bug', issue: 'Crashes on empty input', evidence: 'return total / n' };
  assert.ok(covered(d(ai), { ...ai, issue: 'Divides by zero', evidence: 'if x:\n    return total / n' }));
  assert.ok(!covered(d(ai), { ...ai, evidence: 'return total / (n + 1)' })); // the code changed: look again
  assert.ok(!covered(d(ai), { ...ai, category: 'security' }));
});

test('the leaderboard counts improvement, once, and only for those who joined it', async (t) => {
  const { ok, submit, group } = await start(t);
  const { id: teamId } = await group('team', 'ravi', 'mina');
  const first = await submit('asha', { projectName: 'Shop', teamId });
  const { id: projectId } = (await ok('asha', 'GET', `/reviews/${first}`)).review.project;
  await submit('ravi', { projectId, previousId: first }, GOOD);
  await submit('ravi', { projectId, previousId: first }, GOOD); // the same fix again
  const board = async () => (await ok('mina', 'GET', `/teams/${teamId}/work`)).board;
  assert.deepEqual([(await board()).people, (await board()).others], [[], 3]);
  await ok('ravi', 'PUT', `/teams/${teamId}/board`, { on: true });
  await ok('asha', 'PUT', `/teams/${teamId}/board`, { on: true });
  const { people, others } = await board();
  assert.deepEqual([people.map((p: { id: string }) => p.id), others, people[0].versions, people[1].points], [['ravi', 'asha'], 1, 1, 0]);
  assert.ok(people[0].points > 0 && people[0].fixed >= 2);

  // Putting a problem back and fixing it again earns nothing.
  const digest = (id: string, previousId: string | null, problems: number, files = ['a.py']): ReviewDigest => ({ id, previousId, project: { id: 'p', name: '', teamId, assignmentId: null }, author: { id: 'x', name: '' }, createdAt: new Date().toISOString(), score: 1, codeLines: 1, hasAi: false, practice: [], requirements: null, files: files.map((fileName) => ({ fileName, language: 'python' })), findings: Array.from({ length: problems }, (_, i) => ({ id: `${i}`, source: 'static', category: 'runtime', severity: 'high', issue: 'bad', fileName: 'a.py', line: 1, fix: null, opinion: null })) });
  const cycle = [digest('d', 'c', 0), digest('c', 'b', 2), digest('b', 'a', 0), digest('a', null, 2)];
  assert.equal(improvement(cycle).get('x')!.points, 12);
  assert.equal(improvement([digest('b', 'a', 0, ['new.py']), digest('a', null, 2)]).get('x')!.points, 0); // deleting a file fixes nothing
});
