// The second round of features, through the real routes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asha, boss, mina, ravi, start } from './helper.ts';

const CART = 'def total(items):\n    result = 0\n    for i in range(1, len(items)):\n        result += items[i]\n    return result\n\ndef mean(items):\n    try:\n        return total(items) / len(items)\n    except:\n        pass\n';
const SQL = 'import sqlite3\ndef find(db, name):\n    return db.execute("SELECT * FROM users WHERE name = \'" + name + "\'")\n';

test('private reviews: no AI, and the code is gone afterwards', async (t) => {
  const { submit, review, refused, prompts, store } = await start(t);
  const id = await submit(asha, { 'a.py': CART }, { projectName: 'Secret', private: true });
  const { review: r } = await review(asha, id);
  assert.equal(r.private, true);
  assert.equal(r.ai, null);
  assert.ok(r.findings.length > 0);
  assert.ok(!JSON.stringify(await store.any(id)).includes('result += items'));
  assert.equal(prompts.length, 0);
  await refused('private', asha, 'POST', `/reviews/${id}/ai`, {});
});

test('AI tools: invented code is dropped, answers are kept, and only the right people see them', async (t) => {
  const { ok, refused, submit, review, answers, prompts, group } = await start(t);
  const team = await group('team', ravi);
  const id = await submit(asha, { 'a.py': CART }, { projectName: 'Cart', teamId: team });
  const tool = (name: string, body: object, as = asha) => ok(as, 'POST', `/reviews/${id}/tools/${name}`, body).then((b) => b.result);

  answers.push({ cases: [
    { name: 'one', setup: '', call: 'total([5])', outcome: 'returns', expected: '5', why: 'starts at 1' },
    { name: 'other', setup: '', call: 'nothing(1)', outcome: 'returns', expected: '5', why: '' }] });
  assert.deepEqual((await tool('break', { fileName: 'a.py', name: 'total' })).cases.map((c: { call: string }) => c.call), ['total([5])']);
  await refused('no_function', asha, 'POST', `/reviews/${id}/tools/break`, { fileName: 'a.py', name: 'nope' });

  const place = { fileName: 'a.py', line: 3, quote: '    for i in range(1, len(items)):' };
  answers.push({ charges: [{ ...place, claim: 'Skips the first', argument: 'x' }, { fileName: 'a.py', line: 1, quote: 'import antigravity', claim: 'no', argument: '' }] }, { replies: [{ number: 1, reply: 'True', admits: true }] });
  const debate = await tool('debate', {});
  assert.equal(debate.charges.length, 1);
  assert.equal(debate.charges[0].admits, true);
  await ok(asha, 'POST', `/reviews/${id}/debate`, { charge: 0, side: 'attack' });
  assert.equal((await review(asha, id)).review.ai.learn.tools.debate[''].charges[0].verdict, 'attack');

  // A finding that is taken back is dismissed, and counts against CodeVerity.
  const finding = (await review(asha, id)).review.findings.find((f: { severity: string }) => f.severity !== 'info');
  answers.push({ answer: 'You are right', input: '', verdict: 'withdrawn' });
  await tool('dispute', { findingId: finding.id, reason: 'It is meant like this' });
  assert.ok((await review(asha, id)).review.findings.find((f: { id: string }) => f.id === finding.id).dismissed);
  assert.deepEqual((await ok('', 'GET', '/public/accuracy')).people, [{ band: 'automatic', held: 0, total: 1 }]);

  answers.push({ answer: 'What is items[0]?' }, { answer: 'Good' });
  const secret = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  await tool('chat', { findingId: null, message: `why? ${secret}`, socratic: true });
  assert.equal((await tool('chat', { findingId: null, message: 'ok', socratic: true })).turns.length, 4);
  assert.ok(!prompts.join('').includes(secret));

  answers.push({ subject: 'Add the cart', body: '' });
  assert.equal((await tool('commit', {})).first, true);
  // A teammate sees the commit message and the debate, but not the talk.
  const seen = (await review(ravi, id)).review.ai.learn.tools;
  assert.deepEqual(Object.keys(seen).sort(), ['commit', 'debate']);
  await refused('not_yours', ravi, 'POST', `/reviews/${id}/tools/commit`, {});
  await refused('no_tool', asha, 'POST', `/reviews/${id}/tools/constructor`, {});
});

test('teaching and interviews count for the understanding score', async (t) => {
  const { ok, submit, answers } = await start(t);
  const id = await submit(asha, { 'a.py': CART });
  const say = (extra = {}) => answers.push({ say: 'Why?', understood: [], missing: [], score: 0, ...extra });
  say();
  await ok(asha, 'POST', `/reviews/${id}/tools/teach`, { message: '', restart: true });
  for (let i = 0; i < 3; i += 1) { say(); await ok(asha, 'POST', `/reviews/${id}/tools/teach`, { message: 'because', restart: false }); }
  say({ score: 90, understood: ['loops'] });
  const { result } = await ok(asha, 'POST', `/reviews/${id}/tools/teach`, { message: 'because', restart: false });
  assert.deepEqual([result.finished, result.score], [true, 90]);

  answers.push({ questions: ['design', 'debugging'].map((kind) => ({ question: 'Q', kind, minutes: 3 })) });
  await ok(asha, 'POST', `/reviews/${id}/tools/interview`, {});
  answers.push({ marks: [{ number: 1, feedback: 'ok', points: 5 }, { number: 2, feedback: 'ignored', points: 5 }], advice: 'a' });
  const { result: marked } = await ok(asha, 'POST', `/reviews/${id}/tools/interview`, { answers: ['mine', ''] });
  assert.deepEqual(marked.questions.map((q: { points: number }) => q.points), [5, 0]); // nothing for no answer

  await ok(asha, 'POST', `/reviews/${id}/activity`, { kind: 'predict', points: 1 });
  const { understanding } = await ok(asha, 'GET', '/me/progress');
  assert.equal(understanding.from, 3);
  assert.ok(understanding.value > 60 && understanding.value < 90, String(understanding.value));
});

test('spotting bugs, revision cards, shared fixes and plain estimates', async (t) => {
  const { ok, submit, review, call } = await start(t);
  const id = await submit(asha, { 'a.py': CART, 'b.py': SQL });
  const { review: r, notChecked } = await review(asha, id);
  assert.ok(notChecked.length >= 2);
  const real = r.findings.filter((f: any) => f.line && !['info', 'low'].includes(f.severity));
  const marks = real.map((f: any) => ({ fileName: f.fileName, line: f.line }));
  assert.equal((await ok(asha, 'POST', `/reviews/${id}/spot`, { marks })).points, 1);
  assert.equal((await call(asha, 'POST', `/reviews/${id}/spot`, { marks: [] })).status, 400);

  await ok(asha, 'POST', `/reviews/${id}/cards`, { findingIds: [real[0].id] });
  assert.equal((await ok(asha, 'POST', `/reviews/${id}/cards`, { findingIds: [real[0].id] })).added, 0);
  const { due } = await ok(asha, 'GET', '/me/cards');
  assert.equal(due.length, 1);
  assert.ok(due[0].front.code.length > 5);
  await ok(asha, 'POST', `/me/cards/${due[0].id}`, { grade: 'good' });
  assert.equal((await ok(asha, 'GET', '/me/cards')).due.length, 0);
  assert.equal((await call(ravi, 'POST', `/me/cards/${due[0].id}`, { grade: 'good' })).status, 404);

  const h = await ok(asha, 'GET', `/reviews/${id}/health`);
  assert.ok(h.debt.minutes > 0);
  assert.equal(h.roadmap[0].title, 'Stop the damage');
  assert.equal(h.forecast.length, 2);
  assert.ok(h.health.items.some((i: { check: string }) => i.check === 'database'));
  assert.equal((await ok(asha, 'GET', `/reviews/${id}/ripple?function=${r.report.functions.findIndex((f: { name: string }) => f.name === 'total')}`)).reached[0].name, 'mean');
  assert.ok((await ok(asha, 'GET', `/reviews/${id}/mutants?fileName=a.py`)).mutants.length > 3);
  assert.equal((await call(mina, 'GET', `/reviews/${id}/health`)).status, 404);
  const traced = await ok(asha, 'POST', '/reviews/prepare', { files: [{ fileName: 'a.js', content: 'const a = 1;\n' }], trace: true });
  assert.deepEqual(traced.files[0].lines, [1]);
});

test('one-click fixes make a new version, and only tested ones are used', async (t) => {
  const { ok, submit, review, refused, answers, settle } = await start(t);
  const finding = (line: number, quote: string, replace: string) => ({ fileName: 'a.py', line, quote, category: 'bug', severity: 'high', issue: 'Skips the first item', explanation: 'e', suggestedFix: 's', hint: 'h', rule: 0, edits: [{ find: quote, replace }], fix: { edits: [{ find: quote, replace }] } });
  answers.push({ summary: 's', findings: [finding(3, '    for i in range(1, len(items)):', '    for i in range(len(items)):')] });
  const id = await submit(asha, { 'a.py': CART });
  const { review: r } = await review(asha, id);
  const f = r.findings.find((x: { source: string }) => x.source === 'ai');
  assert.equal(f?.fix?.status, 'checked', JSON.stringify(r.ai));
  await refused('no_fix', asha, 'POST', `/reviews/${id}/apply`, { findingIds: [r.findings.find((x: { source: string }) => x.source === 'static').id] });
  const { id: next, applied } = await ok(asha, 'POST', `/reviews/${id}/apply`, { findingIds: [f.id] });
  await settle();
  assert.equal(applied, 1);
  const after = (await review(asha, next)).review;
  assert.ok(after.files[0].content.includes('range(len(items))'));
  assert.equal(after.previousId, id);
  // The fix can be shown to others, without a name.
  await ok(asha, 'POST', `/reviews/${id}/twins/${f.id}`);
  answers.push({ summary: 's', findings: [finding(3, '    for i in range(1, len(items)):', '    for i in range(len(items)):')] });
  const other = await submit(ravi, { 'a.py': CART });
  const theirs = (await review(ravi, other)).review.findings.find((x: { source: string }) => x.source === 'ai');
  const { twins } = await ok(ravi, 'GET', `/reviews/${other}/twins/${theirs.id}`);
  assert.equal(twins.length, 1);
  assert.ok(!JSON.stringify(twins).includes(asha));
  const { versions } = await ok(asha, 'GET', `/reviews/${next}/history`);
  assert.deepEqual(versions.map((v: { id: string }) => v.id), [id, next]);
});

test('roles: viewers only read, reviewers judge, admins manage, and it is all in the history', async (t) => {
  const { ok, refused, submit, group, review } = await start(t);
  const team = await group('team', ravi, mina);
  const id = await submit(asha, { 'a.py': CART }, { projectName: 'Cart', teamId: team });
  const { project, findings } = (await review(asha, id)).review;
  await refused('not_owner', ravi, 'PUT', `/teams/${team}/members/${mina}/role`, { role: 'viewer' });
  await ok(asha, 'PUT', `/teams/${team}/members/${mina}/role`, { role: 'viewer' });
  await ok(asha, 'PUT', `/teams/${team}/members/${ravi}/role`, { role: 'reviewer' });
  assert.deepEqual((await ok(ravi, 'GET', `/teams/${team}/roles`)).roles, { [asha]: 'owner', [ravi]: 'reviewer', [mina]: 'viewer' });
  const comment = { body: 'Hello @Asha and @Mina', fileName: 'a.py', line: 3 };
  await refused('viewer', mina, 'POST', `/reviews/${id}/comments`, comment);
  await refused('viewer', mina, 'POST', `/reviews/${id}/dismissals`, { findingId: findings[0].id, everywhere: false, reason: 'wrong', note: '' });
  await ok(ravi, 'POST', `/reviews/${id}/comments`, comment);
  for (const who of [mina, ravi]) await refused('no_project', who, 'POST', '/reviews', { projectId: project.id, ai: false, files: [{ fileName: 'a.py', content: CART }] });
  assert.deepEqual((await ok(asha, 'GET', '/me/notifications')).notifications.filter((n: any) => n.kind === 'mention').length, 1);
  assert.match((await ok(mina, 'GET', '/me/notifications')).notifications[0].body, /mentioned you/);

  // Tasks
  await ok(ravi, 'PUT', `/reviews/${id}/tasks/${findings[0].id}`, { assigneeId: asha, dueOn: '2027-01-05', status: 'todo' });
  assert.equal((await ok(asha, 'GET', '/me/tasks')).tasks[0].dueOn, '2027-01-05');
  await refused('viewer', mina, 'PUT', `/reviews/${id}/tasks/${findings[0].id}`, { assigneeId: null, dueOn: null, status: 'done' });

  await ok(asha, 'PUT', `/teams/${team}/members/${ravi}/role`, { role: 'admin' });
  await ok(ravi, 'POST', `/teams/${team}/rules`, { text: 'Always write tests' });
  await refused('not_owner', ravi, 'DELETE', `/teams/${team}`);
  const { log } = await ok(mina, 'GET', `/teams/${team}/log`);
  assert.deepEqual(log.slice(0, 3).map((l: any) => [l.who, l.action]), [['Ravi', 'rule added'], ['Asha', 'role'], ['Ravi', 'task']]);
});

test('decisions, who wrote what, and the AI notes of a team', async (t) => {
  const { ok, refused, submit, group, review, answers } = await start(t);
  const team = await group('team', ravi);
  const first = await submit(asha, { 'a.py': CART }, { projectName: 'Cart', teamId: team });
  const { project } = (await review(asha, first)).review;
  const { decision } = await ok(ravi, 'POST', `/teams/${team}/decisions`, { title: 'Use SQLite', why: 'No server needed', fileName: 'a.py' });
  await refused('no_team', mina, 'GET', `/teams/${team}/decisions`);
  assert.equal((await ok(asha, 'GET', `/teams/${team}/decisions`)).decisions[0].author, 'Ravi');
  await submit(ravi, { 'a.py': `${CART}\ndef extra(x):\n    y = x + 1\n    return y\n` }, { projectId: project.id, previousId: first });
  const own = await ok(asha, 'GET', `/teams/${team}/ownership`);
  assert.deepEqual(own.projects[0].people.map((p: any) => [p.name.slice(-2), p.now]), [[asha.slice(-2), 10], [ravi.slice(-2), 3]]);
  await submit(ravi, { 'a.py': SQL }, { projectId: project.id });
  answers.push({ rules: [{ rule: 'Never catch every error', because: 'twice' }] });
  assert.equal((await ok(asha, 'POST', `/teams/${team}/notes/rules`)).note.rules.length, 1);
  await refused('not_owner', ravi, 'POST', `/teams/${team}/notes/tour`);
  answers.push({ welcome: 'Hi', stops: [{ title: 'Start', text: 't', fileName: 'a.py' }, { title: 'No', text: 't', fileName: 'ghost.py' }], first: ['x'] });
  await ok(asha, 'POST', `/teams/${team}/notes/tour`);
  const { note } = await ok(ravi, 'GET', `/teams/${team}/notes/tour`);
  assert.deepEqual(note.stops.map((s: any) => s.fileName), ['a.py', '']);
  await ok(asha, 'DELETE', `/teams/${team}/decisions/${decision.id}`);
});

test('a class: copies are found, lessons are planned, and a viva sheet stays with the teacher', async (t) => {
  const { ok, refused, submit, group, review, answers } = await start(t);
  const team = await group('class', ravi, mina);
  const { id: work } = await ok(asha, 'POST', `/teams/${team}/assignments`, { title: 'Cart', brief: 'Write it', dueAt: null });
  const long = Array.from({ length: 6 }, (_, i) => `def step${i}(values):\n    found = []\n    for v in values:\n        if v % ${i + 2} == 0 and v > ${i}:\n            found.append(v * ${i + 3} - 1)\n    return found\n`).join('\n') + CART;
  const r1 = await submit(ravi, { 'a.py': long }, { assignmentId: work });
  await submit(mina, { 'b.py': long.replaceAll('found', 'result2').replaceAll('values', 'nums').replaceAll('v ', 'n ') }, { assignmentId: work });
  const { pairs } = await ok(asha, 'GET', `/teams/${team}/similar/${work}`);
  assert.equal(pairs.length, 1);
  assert.ok(pairs[0].share > 60, String(pairs[0].share));
  await refused('not_owner', ravi, 'GET', `/teams/${team}/similar/${work}`);
  answers.push({ misconceptions: [{ number: 1, belief: 'b', sign: 's' }, { number: 99, belief: 'x', sign: '' }], lessons: [{ title: 'L', minutes: 400, goal: 'g', start: 's', exercise: 'e', check: 'c' }] });
  const { note } = await ok(asha, 'POST', `/teams/${team}/notes/lessons`);
  assert.deepEqual([note.misconceptions.length, note.lessons[0].minutes], [1, 120]);
  answers.push({ questions: [{ fileName: 'a.py', line: 1, quote: 'def step0(values):', question: 'Why?', good: 'g', worry: 'w' }] });
  await ok(asha, 'POST', `/reviews/${r1}/tools/sheet`, {});
  assert.equal((await ok(asha, 'GET', `/reviews/${r1}/sheet`)).sheet.questions.length, 1);
  await refused('not_yours', ravi, 'GET', `/reviews/${r1}/sheet`);
  await refused('not_yours', ravi, 'POST', `/reviews/${r1}/tools/sheet`, {});
  assert.ok(!JSON.stringify(await review(ravi, r1)).includes('"worry"'));
  // A second teacher sees the work too.
  await refused('no_review', mina, 'GET', `/reviews/${r1}`);
  await ok(asha, 'PUT', `/teams/${team}/members/${mina}/role`, { role: 'admin' });
  assert.equal((await review(mina, r1)).review.access, 'teacher');
});

test('API keys: only the public addresses, only while they exist', async (t) => {
  const { ok, call, submit, settle } = await start(t);
  const { key, saved } = await ok(asha, 'POST', '/me/keys', { name: 'laptop' });
  assert.match(key, /^cv_[\w-]{40}$/);
  assert.ok(!JSON.stringify(await ok(asha, 'GET', '/me/keys')).includes(key));
  const { id } = await ok(key, 'POST', '/v1/reviews', { projectName: 'From the terminal', ai: false, files: [{ fileName: 'a.py', content: CART }] });
  await settle();
  const { review: first } = await ok(key, 'GET', `/v1/reviews/${id}`);
  assert.equal(first.status, 'done');
  // The same name again is the same project.
  const again = await ok(key, 'POST', '/v1/reviews', { projectName: 'From the terminal', ai: false, files: [{ fileName: 'a.py', content: CART }] });
  assert.equal((await ok(key, 'GET', `/v1/reviews/${again.id}`)).review.project.id, first.project.id);
  const other = await submit(ravi, { 'a.py': CART });
  assert.equal((await call(key, 'GET', `/v1/reviews/${other}`)).status, 404);
  assert.equal((await call(key, 'DELETE', `/v1/reviews/${id}`)).status, 404);
  assert.equal((await call(asha, 'GET', '/v1/reviews')).body.error.code, 'bad_key');
  await ok(asha, 'DELETE', `/me/keys/${saved.id}`);
  assert.equal((await call(key, 'GET', '/v1/reviews')).status, 401);
});

test('daily limits hold, also for many requests at once, and a plan raises them', async (t) => {
  const { ok, call, submit, answers } = await start(t, () => ({ admin: {} as never }), 3);
  const id = await submit(asha, { 'a.py': CART }); // 1
  for (let i = 0; i < 6; i += 1) answers.push({ better: 'b', tips: [], fine: true });
  const tried = await Promise.all(Array.from({ length: 6 }, () => call(asha, 'POST', `/reviews/${id}/tools/coach`, { text: 'bad code' })));
  assert.equal(tried.filter((r) => r.status === 200).length, 2);
  assert.ok(tried.filter((r) => r.status !== 200).every((r) => r.body.error.code === 'ai_share_used'));
  assert.equal((await call(ravi, 'PUT', `/admin/people/${asha}/plan`, { plan: 'pro' })).status, 403);
  await ok(boss, 'PUT', `/admin/people/${asha}/plan`, { plan: 'pro' });
  const { usage } = await ok(asha, 'GET', '/me/settings');
  assert.deepEqual([usage.plan, usage.used.ai, usage.most.ai], ['pro', 3, 15]);
  await ok(asha, 'POST', `/reviews/${id}/tools/coach`, { text: 'bad code' });
});

test('settings, portfolio, snippets, schedules, export and leaving', async (t) => {
  const removed: string[] = [];
  const { ok, call, refused, submit, group, review } = await start(t, () => ({ removeAccount: async (id) => { removed.push(id); } }));
  const id = await submit(asha, { 'a.py': CART }, { projectName: 'Shown' });
  const hidden = await submit(asha, { 'a.py': SQL }, { projectName: 'Hidden project' });
  const { project } = (await review(asha, id)).review;
  const portfolio = { on: true, headline: 'Hi', link: '', projects: [project.id] };
  await refused('invalid', asha, 'PATCH', '/me/settings', { portfolio });
  await ok(asha, 'PATCH', '/me/settings', { handle: 'asha-r', portfolio });
  await refused('taken', ravi, 'PATCH', '/me/settings', { handle: 'asha-r' });
  const page = await ok('', 'GET', '/public/people/asha-r');
  assert.deepEqual(page.person.projects.map((p: any) => p.name), ['Shown']);
  assert.ok(!/private\.example|Hidden|range\(/.test(JSON.stringify(page)));
  await ok(asha, 'PATCH', '/me/settings', { portfolio: { ...portfolio, on: false } });
  assert.equal((await call('', 'GET', '/public/people/asha-r')).status, 404);

  const team = await group('team', ravi);
  const s = await ok(asha, 'POST', '/me/snippets', { title: 'Loop', language: 'python', code: 'for x in y: pass', note: '', teamId: team });
  assert.equal((await ok(ravi, 'GET', '/me/snippets')).snippets.length, 1);
  assert.equal((await call(ravi, 'DELETE', `/me/snippets/${s.id}`)).status, 404);
  await ok(asha, 'POST', '/me/schedules', { reviewId: id, everyDays: 7 });
  await refused('no_review', ravi, 'POST', '/me/schedules', { reviewId: hidden, everyDays: 7 });

  const all = await ok(asha, 'GET', '/me/export');
  assert.equal(all.reviews.length, 2);
  assert.equal(all.snippets.length, 1);
  await refused('invalid', asha, 'POST', '/me/delete', { confirm: 'something' });
  await refused('owns_teams', asha, 'POST', '/me/delete', { confirm: 'a1@private.example' });
  await refused('admin', boss, 'POST', '/me/delete', { confirm: 'a4@private.example' });
  await ok(ravi, 'POST', '/me/delete', { confirm: 'A2@private.example' });
  assert.deepEqual(removed, [ravi]);
});

test('a device can be signed out, and two-step login is asked for on the server too', async (t) => {
  const { db, ok, call } = await start(t);
  const device = '00000000-0000-4000-8000-0000000000d1';
  await db.exec(`insert into auth.sessions (id, user_id, user_agent) values ('${device}', '${asha}', 'Phone')`);
  const token = `${asha}|${device}|aal1`;
  assert.equal((await ok(token, 'GET', '/me/sessions')).sessions[0].current, true);
  await db.exec(`insert into auth.mfa_factors (user_id, status) values ('${asha}', 'verified')`);
  assert.equal((await call(token, 'GET', '/me')).body.error.code, 'mfa_needed');
  const full = `${asha}|${device}|aal2`;
  await ok(full, 'GET', '/me');
  assert.equal((await call(ravi, 'DELETE', `/me/sessions/${device}`)).status, 404);
  await ok(full, 'DELETE', `/me/sessions/${device}`);
  assert.equal((await call(full, 'GET', '/me')).body.error.code, 'session_ended');
});

test('challenges count once a day, and the reading trainer never sends the answers', async (t) => {
  const { ok, call, answers } = await start(t);
  const { challenges } = await ok(asha, 'GET', '/me/challenges');
  assert.equal(challenges.length, 2);
  assert.ok(!('solution' in challenges[0]));
  for (let i = 0; i < 2; i += 1) await ok(asha, 'POST', '/me/activity', { kind: 'challenge', id: challenges[0].id, points: 1 });
  assert.equal((await ok(asha, 'GET', '/me/progress')).recent.length, 1);
  assert.equal((await ok(asha, 'GET', '/me/challenges')).challenges[0].done, true);
  assert.equal((await call(asha, 'POST', '/me/activity', { kind: 'viva', points: 1 })).status, 400);
  answers.push({ title: 'T', code: 'def f(x): return x', questions: [{ call: 'f(1)', setup: '', hint: 'h' }], explain: 'e' });
  assert.equal((await ok(asha, 'POST', '/me/reading', { language: 'python', level: 1 })).reading.questions.length, 1);
});
