// The fourth round of features, through the real routes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAi } from '../src/ai/setup.ts';
import { config } from '../src/config.ts';
import { asha, boss, mina, ravi, start } from './helper.ts';

const CODE = 'def total(items):\n    result = 0\n    for i in range(1, len(items)):\n        result += items[i]\n    return result\n';
const SECRET = 'AKIA' + 'ABCDEFGHIJKLMNOP';

test('a reviewer of your own: saved, used for a review, and kept when it runs again', async (t) => {
  const { ok, refused, submit, prompts, review, settle } = await start(t);
  await refused('invalid', asha, 'POST', '/me/reviewers', { name: '' });
  await refused('invalid', asha, 'POST', '/me/reviewers', { name: 'X', focus: ['money'] });
  const { reviewer } = await ok(asha, 'POST', '/me/reviewers', { name: 'Hard one', focus: ['security'], strictness: 'strict', tone: 'direct', note: `Look at loops ${SECRET}` });
  assert.ok(!reviewer.note.includes(SECRET));
  assert.equal((await ok(asha, 'GET', '/me/reviewers')).reviewers[0].strictness, 'strict');
  assert.equal((await ok(ravi, 'GET', '/me/reviewers')).reviewers.length, 0);
  await refused('not_found', ravi, 'PUT', `/me/reviewers/${reviewer.id}`, { name: 'Mine' });

  const { id: _, ...style } = reviewer;
  const id = await submit(asha, { 'a.py': CODE }, { projectName: 'Work', style });
  assert.match(prompts.at(-1)!, /Be strict/);
  assert.equal((await review(asha, id)).review.ai.style.name, 'Hard one');
  await ok(asha, 'POST', `/reviews/${id}/ai`);
  await settle();
  assert.match(prompts.at(-1)!, /Be strict/);
  await ok(asha, 'POST', `/reviews/${id}/ai`, { style: null });
  await settle();
  assert.doesNotMatch(prompts.at(-1)!, /Be strict/);
  await ok(asha, 'DELETE', `/me/reviewers/${reviewer.id}`);
  assert.equal((await ok(asha, 'GET', '/me/reviewers')).reviewers.length, 0);
});

test('plans, tasks and tricky inputs: quotes have to be real, ticks are kept, nobody else sees them', async (t) => {
  const { ok, refused, answers, prompts } = await start(t);
  const text = 'Build a shop. Users must be able to log in. The file must be called shop.py.';
  answers.push({ title: 'Shop', groups: [{ title: 'Start', tasks: [{ text: 'Write the login', quote: 'must be able to log in', size: 'medium', done: 'd' }, { text: 'Set up', quote: 'use Docker', size: 'small', done: 'd' }] }, { title: 'Empty', tasks: [] }], unclear: [{ quote: 'a shop', question: 'Which?' }] });
  const { plan } = await ok(asha, 'POST', '/me/plans', { kind: 'tasks', text: `${text} ${SECRET}` });
  assert.ok(!prompts.join('').includes(SECRET));
  assert.deepEqual([plan.groups.length, plan.groups[0].tasks.map((x: { quote: string }) => x.quote)], [1, ['must be able to log in', '']]);
  await ok(asha, 'PATCH', `/me/plans/${plan.id}`, { ticked: [1, 1] });
  assert.deepEqual((await ok(asha, 'GET', '/me/plans')).plans[0].ticked, [1]);
  await refused('not_found', ravi, 'PATCH', `/me/plans/${plan.id}`, { ticked: [0] });
  assert.equal((await ok(ravi, 'GET', '/me/plans')).plans.length, 0);

  answers.push({ summary: 's', ready: 'fix_first', good: ['g'], points: [{ quote: 'Users must be able to log in', weight: 'must', problem: 'p', why: 'w', better: 'b' }, { quote: 'made up', weight: 'could', problem: 'q', why: 'w', better: 'b' }], questions: [], steps: ['1'], simpler: '' });
  const p = (await ok(asha, 'POST', '/me/plans', { kind: 'plan', text: `# My plan\n${text}` })).plan;
  assert.deepEqual([p.title, p.points.map((x: { quote: string }) => Boolean(x.quote))], ['My plan', [true, false]]);
  answers.push({ title: 'Sum', first: 'f', cases: [{ input: '[]', kind: 'empty', why: 'w', expect: 'e', risk: 'likely' }, { input: '[]', kind: 'empty', why: 'again', expect: 'e', risk: 'rare' }] });
  assert.equal((await ok(asha, 'POST', '/me/plans', { kind: 'edges', text })).plan.cases.length, 1);
  await refused('invalid', asha, 'POST', '/me/plans', { kind: 'plan', text: 'short' });
  await ok(asha, 'DELETE', `/me/plans/${plan.id}`);
  assert.equal((await ok(asha, 'GET', '/me/plans')).plans.length, 2);
});

test('before a deadline, while typing, and spreadsheets: nothing is saved, and the login comes first', async (t) => {
  const { ok, refused, call, answers, prompts } = await start(t);
  for (const path of ['quick', 'live', 'sheet']) assert.equal((await call('', 'POST', `/me/tools/${path}`, {})).status, 401);
  const q = await ok(asha, 'POST', '/me/tools/quick', { files: [{ fileName: 'a.py', content: `key = "${SECRET}"\n${CODE}` }], wanted: ['report.pdf'] });
  assert.deepEqual(q.checks.filter((c: { status: string }) => c.status === 'bad').map((c: { id: string }) => c.id).sort(), ['files', 'secrets']);
  assert.ok(!JSON.stringify(q).includes(SECRET));
  const l = await ok(asha, 'POST', '/me/tools/live', { fileName: 'a.py', content: 'def f(:\n' });
  assert.equal(l.findings[0].severity, 'critical');
  assert.deepEqual(await ok(asha, 'POST', '/me/tools/live', { fileName: 'a.py', content: ' ' }), { score: null, findings: [] });
  assert.equal((await ok(asha, 'GET', '/reviews')).reviews.length, 0);
  assert.equal(prompts.length, 0);

  const cells = [{ sheet: 'S', ref: 'A1', v: 1 }, { sheet: 'S', ref: 'A2', v: 2 }, { sheet: 'S', ref: 'A3', f: 'SUM(A1:A1)', v: 1 }];
  assert.equal((await ok(asha, 'POST', '/me/tools/sheet', { cells })).report.hits[0].ref, 'A3');
  answers.push({ summary: 's', items: [{ cell: 'S!A3', issue: 'i', why: 'w', better: 'b' }, { cell: 'S!Z9', issue: 'i', why: 'w', better: 'b' }] });
  const s = await ok(asha, 'POST', '/me/tools/sheet', { cells, ai: true });
  assert.deepEqual([s.ai.items.length, s.ai.dropped, s.ai.items[0].formula], [1, 1, '=SUM(A1:A1)']);
  await refused('invalid', asha, 'POST', '/me/tools/sheet', { cells: [{ sheet: 'S', ref: '1A', v: 1 }] });
});

test('praise, patterns and special reviewers show only what is in the code; layers are kept for a project', async (t) => {
  const { ok, refused, submit, answers, review } = await start(t);
  const id = await submit(asha, { 'services/a.py': `from models import b\n${CODE}`, 'models/b.py': 'from services import a\nx = 1\n', 'run.sh': '#!/bin/bash\nrm -r "$OUT"\n' });
  const tool = async (name: string, reply: unknown) => { answers.push(reply); return (await ok(asha, 'POST', `/reviews/${id}/tools/${name}`, {})).result; };
  const real = { fileName: 'services/a.py', line: 2, quote: 'def total(items):' };
  const p = await tool('praise', { summary: 's', next: 'n', items: [{ ...real, title: 'Clear name', why: 'w', skill: 'naming' }, { ...real, quote: 'def gone(x):', title: 't', why: 'w', skill: 's' }] });
  assert.deepEqual([p.items.length, p.dropped], [1, 1]);
  const d = await tool('patterns', { summary: 's', used: [{ ...real, pattern: 'Factory', does: 'd', verdict: 'fits', why: 'w', simpler: 'code' }], tempting: [], missing: [] });
  assert.equal(d.used[0].simpler, '');
  await refused('nothing_here', asha, 'POST', `/reviews/${id}/tools/react`, {});
  const r = await ok(asha, 'GET', `/reviews/${id}`) as { fields: string[]; review: { findings: { issue: string; fileName: string }[] } };
  assert.deepEqual(r.fields, ['shellCheck']);
  assert.ok(r.review.findings.some((f) => f.fileName === 'run.sh' && f.issue.includes('$OUT')));
  assert.deepEqual((await review(asha, id)).notChecked.filter((n) => n.includes('could not run')), []);

  const s = await ok(asha, 'GET', `/reviews/${id}/structure`);
  assert.deepEqual([s.saved, s.report.broken.map((b: { fileName: string }) => b.fileName)], [false, ['models/b.py']]);
  const mine = { layers: [{ name: 'Models', match: ['models'] }, { name: 'Services', match: ['services'] }], skip: true };
  assert.deepEqual((await ok(asha, 'POST', `/reviews/${id}/structure`, { ...mine, save: true })).report.broken.map((b: { fileName: string }) => b.fileName), ['services/a.py']);
  assert.equal((await ok(asha, 'GET', `/reviews/${id}/structure`)).saved, true);
  await refused('no_review', ravi, 'GET', `/reviews/${id}/structure`);
});

test('marking: a draft is only for the teacher, and a student sees what was sent', async (t) => {
  const { ok, refused, group, submit, answers, prompts, tables } = await start(t);
  const team = await group('class', ravi, mina);
  const brief = 'Write a function that adds all numbers in a list. Name it total.';
  const { id: work } = await ok(asha, 'POST', `/teams/${team}/assignments`, { title: 'Sums', brief, dueAt: null });
  const at = `/teams/${team}/assignments/${work}`;
  const id = await submit(ravi, { 'a.py': CODE }, { assignmentId: work });
  await refused('no_rubric', asha, 'POST', `/teams/${team}/marks/${id}/draft`, {});
  answers.push({ criteria: [{ name: 'Works', points: 60, how: 'h' }, { name: 'Style', points: 40, how: 'h' }, { name: '', points: 5, how: '' }] });
  const { criteria } = await ok(asha, 'POST', `${at}/rubric/suggest`, {});
  assert.equal(criteria.length, 2);
  await ok(asha, 'PUT', `${at}/rubric`, { criteria });
  await refused('not_owner', ravi, 'PUT', `${at}/rubric`, { criteria });
  await refused('not_owner', ravi, 'POST', `/teams/${team}/marks/${id}/draft`, {});

  answers.push({ comment: 'Good start', marks: [{ number: 1, points: 900, note: 'n', fileName: 'a.py', line: 3, quote: 'for i in range(1, len(items)):', sure: true }, { number: 2, points: 20.3, note: 'n', fileName: 'a.py', line: 1, quote: 'made up line here', sure: true }] });
  const { mark } = await ok(asha, 'POST', `/teams/${team}/marks/${id}/draft`, {});
  assert.deepEqual([mark.total, mark.of, mark.marks[0].proof.line, mark.marks[1].proof, mark.marks[1].sure, mark.sentAt], [80.5, 100, 3, null, false, null]);
  assert.match(prompts.at(-1)!, /Name it total/);
  assert.deepEqual((await ok(ravi, 'GET', `/teams/${team}/marking`)), { marks: [] });
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}`)).marks, null);
  assert.equal((await ok(asha, 'GET', `/reviews/${id}`)).marks.sentAt, null);

  await ok(asha, 'PUT', `/teams/${team}/marks/${id}`, { marks: [{ points: 30, note: 'Off by one' }, { points: 99, note: '' }], comment: 'Well done', send: true });
  const seen = await ok(ravi, 'GET', `/teams/${team}/marking`);
  assert.deepEqual([seen.marks[0].total, seen.marks[0].comment, 'rubrics' in seen], [70, 'Well done', false]);
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}`)).marks.data.marks[0].note, 'Off by one');
  assert.equal((await ok(mina, 'GET', `/teams/${team}/marking`)).marks.length, 0);
  assert.match((await tables.rows<{ body: string }>('notifications', { user_id: ravi, kind: 'team' }))[0].body, /70 of 100/);
  await refused('sent', asha, 'POST', `/teams/${team}/marks/${id}/draft`, {});
  await ok(asha, 'PUT', `/teams/${team}/marks/${id}`, { marks: [{ points: 30, note: '' }, { points: 40, note: '' }], comment: '', send: false });
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}`)).marks, null);
});

test('versions of an assignment: shared out evenly, and a student reads only their own', async (t) => {
  const { ok, refused, group, submit, answers } = await start(t);
  const team = await group('class', ravi, mina, boss);
  const { id: work } = await ok(asha, 'POST', `/teams/${team}/assignments`, { title: 'Sums', brief: 'Write a function that adds all numbers in a list, and test it.', dueAt: null });
  const at = `/teams/${team}/assignments/${work}`;
  const v = (n: number) => ({ title: `Version ${n}`, brief: `Text number ${n}: write a function for the shop, and test it well.`, changed: 'topic' });
  answers.push({ variants: [v(1), v(2)] });
  const { variants } = await ok(asha, 'POST', `${at}/variants/suggest`, { count: 2 });
  await ok(asha, 'PUT', `${at}/variants`, { variants });
  await refused('invalid', asha, 'PUT', `${at}/variants`, { variants: [v(1)] });
  const read = async (who: string) => (await ok(who, 'GET', `/teams/${team}`)).team.assignments[0].brief as string;
  const got = [await read(ravi), await read(mina), await read(boss)];
  assert.equal(await read(ravi), got[0]);
  assert.notEqual(got[0], got[1]);
  assert.ok(got.every((b) => b.startsWith('Text number')));
  assert.match(await read(asha), /adds all numbers/);
  const id = await submit(ravi, { 'a.py': CODE }, { assignmentId: work });
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}`)).assignment.brief, got[0]);
  assert.equal((await ok(asha, 'GET', `/reviews/${id}`)).assignment.brief, got[0]);
  const all = (await ok(asha, 'GET', `/teams/${team}/marking`)).variants[work];
  assert.deepEqual(Object.values(all.students).sort().length, 3);
  assert.equal('variants' in (await ok(ravi, 'GET', `/teams/${team}/marking`)), false);
  await ok(asha, 'PUT', `${at}/variants`, { variants: [] });
  assert.match(await read(ravi), /adds all numbers/);
});

test('help for students and saved comments are for the teacher alone', async (t) => {
  const { ok, refused, group, submit } = await start(t);
  const team = await group('class', ravi);
  const { id: work } = await ok(asha, 'POST', `/teams/${team}/assignments`, { title: 'Sums', brief: '', dueAt: null });
  await submit(ravi, { 'a.py': 'def f(:\n' }, { assignmentId: work });
  await refused('not_owner', ravi, 'GET', `/teams/${team}/struggling`);
  const { list, students } = await ok(asha, 'GET', `/teams/${team}/struggling`);
  assert.equal(students, 1);
  assert.ok(list.length <= 1);
  const { comment } = await ok(asha, 'POST', '/me/feedback', { body: 'Check the first item', category: 'Loops' });
  assert.equal((await ok(asha, 'POST', '/me/feedback', { body: 'Check the first item' })).comment.id, comment.id);
  await ok(asha, 'POST', `/me/feedback/${comment.id}/used`);
  await ok(ravi, 'POST', `/me/feedback/${comment.id}/used`);
  assert.deepEqual((await ok(asha, 'GET', '/me/feedback')).comments.map((c: { used: number }) => c.used), [1]);
  assert.equal((await ok(ravi, 'GET', '/me/feedback')).comments.length, 0);
});

test('what the AI costs: people see their own, admins see all, and nobody else does', async (t) => {
  const { ok, refused, submit } = await start(t, ({ tables }) => {
    const send = (async () => Response.json({ candidates: [{ content: { parts: [{ text: '{"title":"T","first":"f","cases":[{"input":"0","kind":"limit","why":"w","expect":"e","risk":"rare"}]}' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 } })) as unknown as typeof fetch;
    return { ai: createAi({ ...config, geminiApiKey: 'k', aiModels: ['gemini-3.1-flash-lite'], backupAiUrl: '' }, tables, send), admin: { stats: async () => ({}), people: async () => ({ people: [], total: 0 }), change: async () => true } as never };
  });
  await submit(asha, { 'a.py': CODE });
  await ok(asha, 'POST', '/me/plans', { kind: 'edges', text: 'A function that divides two numbers given by a person' });
  await new Promise((r) => setTimeout(r, 100));
  const { use } = await ok(asha, 'GET', '/me/ai-use');
  assert.deepEqual([use.total.calls, use.total.tokensIn, use.byTool[0].tool], [1, 10, 'plans']);
  assert.equal((await ok(ravi, 'GET', '/me/ai-use')).use.total.calls, 0);
  await refused('not_admin', asha, 'GET', '/admin/ai');
  const all = await ok(boss, 'GET', '/admin/ai?days=7');
  assert.deepEqual([all.use.byPerson[0].id, all.models[0].model], [asha, 'gemini-3.1-flash-lite']);
  await refused('invalid', boss, 'GET', '/admin/ai?days=5000');
});

test('before the new SQL file is run, old things work and new ones say what is missing', async (t) => {
  const { db, ok, refused, submit, group, answers } = await start(t);
  await db.exec('drop table reviewers, plans, structures, rubrics, marks, assignment_variants, variant_students, feedback_bank, ai_calls, ai_cache; drop function ai_spending');
  const team = await group('class', ravi);
  const { id: work } = await ok(asha, 'POST', `/teams/${team}/assignments`, { title: 'Sums', brief: 'b', dueAt: null });
  const id = await submit(ravi, { 'a.py': CODE }, { assignmentId: work });
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}`)).marks, null);
  assert.equal((await ok(ravi, 'GET', `/teams/${team}`)).team.assignments[0].brief, 'b');
  assert.deepEqual((await ok(asha, 'GET', `/teams/${team}/marking`)).marks, []);
  assert.equal((await ok(ravi, 'GET', `/reviews/${id}/structure`)).saved, false);
  assert.equal((await ok(asha, 'GET', '/me/ai-use')).use, null);
  assert.equal((await ok(asha, 'GET', '/me/settings')).can.database, false);
  answers.push({ title: 'T', first: 'f', cases: [{ input: '0', kind: 'limit', why: 'w', expect: 'e', risk: 'rare' }] });
  assert.equal((await ok(asha, 'POST', '/me/plans', { kind: 'edges', text: 'A function that divides two numbers' })).plan.id, null);
  await refused('needs_update', asha, 'POST', '/me/reviewers', { name: 'X' });
  await refused('needs_update', asha, 'POST', '/me/feedback', { body: 'X' });
});
