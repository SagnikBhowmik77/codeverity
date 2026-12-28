// The third round of features, through the real routes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AiError, type Ai } from '../src/ai/gemini.ts';
import { bugOf } from '../src/hunt.ts';
import { conflictsOf } from '../src/routes/toolbox.ts';
import { createStarter } from '../src/starter.ts';
import { asha, mina, ravi, start } from './helper.ts';

const CART = 'def total(items):\n    result = 0\n    for i in range(1, len(items)):\n        result += items[i]\n    return result\n\ndef unused(x):\n    return x\n\ndef mean(items):\n    try:\n        return total(items) / len(items)\n    except:\n        pass\n\nprint(total([1, 2]))\n';
const JS = 'export function add(a, b) {\n  return a - b;\n}\nexport async function load(id) {\n  const res = await fetch(`/api/${id}`);\n  return res.json();\n}\nlet stock = 1;\n';
const SECRET = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const at = (fileName: string, line: number, quote: string) => ({ fileName, line, quote });

test('AI tools about AI-written code and careers keep only what the code proves', async (t) => {
  const { ok, refused, submit, answers, prompts, review } = await start(t);
  const id = await submit(asha, { 'a.py': CART });
  const tool = async (name: string, body: object, ...reply: unknown[]) => { answers.push(...reply); return (await ok(asha, 'POST', `/reviews/${id}/tools/${name}`, body)).result; };

  const p = await tool('prompt', { text: `Add all items. Round to two places. ${SECRET}` }, { parts: [
    { quote: 'Add all items', want: 'sum', status: 'done', note: '', fileName: 'a.py', line: 4, code: '        result += items[i]' },
    { quote: 'Round to two places', want: 'round', status: 'done', note: '', fileName: 'a.py', line: 5, code: 'round(result, 2)' },
    { quote: 'Send an email', want: 'mail', status: 'missing', note: '', fileName: '', line: 0, code: '' }], extras: [{ ...at('a.py', 7, 'def unused(x):'), what: 'Nobody asked' }] });
  assert.deepEqual(p.parts.map((x: { status: string }) => x.status), ['done', 'unsure']);
  assert.equal(p.dropped, 1);
  assert.equal(p.extras.length, 1);
  assert.ok(!prompts.join('').includes(SECRET));

  const c = await tool('promptCoach', { text: 'Add all items' }, { lessons: [{ number: 1, gap: 'g', add: 'a' }, { number: 99, gap: 'g', add: 'a' }], better: 'Better', note: 'n' });
  assert.ok(c.lessons[0].finding.id);
  assert.equal(c.lessons[1].finding, null);

  const over = await tool('over', {}, { summary: 's', items: [{ ...at('a.py', 7, 'def unused(x):'), issue: 'One use', why: '', better: '' }, { ...at('a.py', 1, 'class Factory:'), issue: 'x', why: '', better: '' }] });
  assert.deepEqual([over.items.length, over.dropped, 'extra' in over], [1, 1, false]);
  await refused('nothing_here', asha, 'POST', `/reviews/${id}/tools/inject`, {});
  await refused('one_model', asha, 'POST', `/reviews/${id}/tools/fixes`, { findingId: (await review(asha, id)).review.findings[0].id });

  const s = await tool('statement', { text: 'I asked an AI for the loop' }, { statement: 'I used AI', unclear: ['Which one?'] });
  assert.ok(s.facts.length >= 1);
  const r = await tool('resume', { role: '' }, { title: 'Cart', leave: [], bullets: [
    { ...at('a.py', 1, 'def total(items):'), text: 'Built a cart total' }, { ...at('a.py', 1, 'def total(items):'), text: 'Cut costs by 45%' }, { ...at('a.py', 1, 'import kafka'), text: 'Used Kafka' }] });
  assert.deepEqual(r.bullets.map((b: { text: string }) => b.text), ['Built a cart total']);
  assert.equal(r.dropped, 2);

  const st = await tool('style', { style: 'strict' }, { summary: 's', items: [], extra: { verdict: 'changes', good: ['Short'] } });
  assert.deepEqual([st.verdict, st.good, st.style], ['changes', ['Short'], 'strict']);
  const rep = await tool('report', {}, { title: 't', abstract: 'a', problem: 'p', objectives: ['o'], modules: [{ name: 'Cart', fileName: 'a.py', text: 'x' }, { name: 'Ghost', fileName: 'b.py', text: 'x' }], tests: [{ what: 'w', input: 'i', expected: 'e' }], limits: [], future: [] });
  assert.equal(rep.modules.length, 1);
  const part = { seconds: 999, title: 't', show: 's', say: 'x' };
  assert.equal((await tool('demo', {}, { parts: [part, part, part], questions: [], ready: [] })).parts[0].seconds, 90);
  // Answers are kept.
  assert.equal((await review(asha, id)).review.ai.learn.tools.style.strict.verdict, 'changes');
});

test('AI tools for understanding, changing and being ready', async (t) => {
  const { ok, refused, submit, answers } = await start(t);
  const id = await submit(asha, { 'a.py': CART, 'b.js': JS, 'c.java': 'class C { int f() { return 1; } }\n', 'bot.js': 'const r = await openai.chat.completions.create({ messages: [{ role: "user", content: text }] });\n' });
  const tool = async (name: string, body: object, ...reply: unknown[]) => { answers.push(...reply); return (await ok(asha, 'POST', `/reviews/${id}/tools/${name}`, body)).result; };

  const w = await tool('where', { message: 'Where is the sum?' }, { answer: 'There', places: [{ ...at('a.py', 9, '        result += items[i]'), what: 'adds' }, { ...at('a.py', 1, 'nope()'), what: '' }] });
  assert.deepEqual(w.places.map((x: { line: number }) => x.line), [4]);
  const e = await tool('error', { text: 'IndexError' }, { meaning: 'm', cause: 'c', steps: ['s'], avoid: 'a', ...at('', 0, ''), better: 'x' });
  assert.deepEqual([e.place, e.better], [null, '']);
  assert.equal((await tool('inject', {}, { summary: 's', items: [{ ...at('bot.js', 1, 'content: text'), issue: 'Raw', why: '', better: '' }, { ...at('bot.js', 1, 'content: text'), issue: 'Something else', why: '', better: '', offTopic: true }] })).items.length, 1);

  const cases = [{ name: 'n', oldSetup: '', oldCall: 'total([1, 2]);', newSetup: '', newCall: 'total([1, 2])' }, { name: 'n', oldSetup: '', oldCall: 'other()', newSetup: '', newCall: 'other()' }];
  const conv = await tool('convert', { fileName: 'a.py', to: 'javascript' }, { code: '```js\nfunction total() {}\n```', notes: [], cases });
  assert.deepEqual([conv.code, conv.cases.length, conv.cases[0].oldCall], ['function total() {}\n', 1, 'total([1, 2])']);
  await refused('same_language', asha, 'POST', `/reviews/${id}/tools/convert`, { fileName: 'a.py', to: 'python' });
  await refused('cannot_run', asha, 'POST', `/reviews/${id}/tools/convert`, { fileName: 'c.java', to: 'python' });
  assert.equal((await tool('upgrade', { text: 'Python 3.14' }, { summary: '', items: [], extra: { from: '3.8', steps: ['a'] } })).from, '3.8');

  const n = await tool('names', {}, { items: [{ fileName: 'a.py', line: 3, old: 'result', new: 'sum_of_items', why: '' }, { fileName: 'a.py', line: 1, old: 'gone', new: 'x', why: '' }, { fileName: 'a.py', line: 1, old: 'items', new: 'bad name', why: '' }] });
  assert.deepEqual(n.items.map((i: { line: number; new: string }) => [i.line, i.new]), [[2, 'sum_of_items']]);
  const sm = await tool('samples', { text: '' }, { sets: [{ name: 'items', fields: [{ name: 'price', kind: 'integer', choices: [], min: 9, max: 1, optional: false }, { name: 'kind', kind: 'choice', choices: [], min: 0, max: 0, optional: false }] }] });
  assert.deepEqual(sm.sets[0].fields.map((f: { kind: string; min: number }) => [f.kind, f.min]), [['integer', 1], ['word', 0]]);

  const net = await tool('network', { fileName: 'b.js', name: 'load' }, { possible: true, reason: '', setup: '', call: 'load(1)', reply: '{ "id": 1 }' });
  assert.deepEqual(net.test, { setup: '', call: 'load(1)', reply: '{"id":1}' });
  const users = await tool('users', {}, { summary: '', items: [], extra: { race: { possible: true, fileName: 'b.js', setup: 'let stock = 5;\nconst own = 2;', first: 'await add(1, 2);', second: 'add(2, 3)', check: 'add(1, 1)' } } });
  assert.equal(users.race.first, 'add(1, 2)');
  assert.equal(users.race.setup, 'stock = 5;\nconst own = 2;');
  for (const name of ['region', 'logging']) assert.deepEqual((await tool(name, {}, { summary: 'fine', items: [] })).items, []);
  assert.equal((await tool('simple', {}, { name: 'Cart', what: 'w', who: 'w', how: [], compare: '', good: [], risks: [], words: [] })).name, 'Cart');
});

test('fixes of several models: the next one steps in, and an edit that does not fit is marked', async (t) => {
  const asked: string[] = [];
  const ai: Ai = { models: ['one', 'two', 'three', 'four'], ask: async (q) => {
    if (!q.only) return { data: (q.prompt.includes('tests') ? { cases: [{ name: 'n', setup: '', call: 'total([5])', outcome: 'returns', expected: '5', why: '' }] } : { summary: '', findings: [], verdicts: [] }) as never, model: 'one' };
    asked.push(q.only);
    if (q.only === 'one') throw new AiError('quota');
    return { data: { idea: 'i', edits: [{ find: q.only === 'two' ? 'range(1, len(items))' : 'range(7)', replace: 'range(len(items))' }] } as never, model: q.only };
  } };
  const { ok, submit, review } = await start(t, () => ({ ai }));
  const id = await submit(asha, { 'a.py': CART });
  const findingId = (await review(asha, id)).review.findings[0].id;
  const { result } = await ok(asha, 'POST', `/reviews/${id}/tools/fixes`, { findingId });
  assert.deepEqual(result.versions.map((v: { model: string; fits: boolean }) => [v.model, v.fits]), [['two', true], ['three', false], ['four', false]]);
  assert.deepEqual(result.failed, ['one']);
  assert.equal(asked.length, 4);
});

test('changes make a new version, and can be taken back once', async (t) => {
  const { ok, refused, submit, review, settle, group } = await start(t);
  const team = await group('team', ravi);
  const id = await submit(asha, { 'a.py': CART }, { projectName: 'Cart', teamId: team });
  const { review: r } = await review(asha, id);
  const fn = (name: string) => r.report.functions.findIndex((f: { name: string }) => f.name === name);

  const { flow } = await ok(asha, 'GET', `/reviews/${id}/flow?function=${fn('total')}`);
  assert.deepEqual(flow.steps.map((s: { kind: string }) => s.kind), ['do', 'loop', 'end']);
  await refused('no_function', asha, 'GET', `/reviews/${id}/flow?function=99`);
  assert.deepEqual((await ok(asha, 'GET', `/reviews/${id}/tables`)).model, { tables: [], links: [] });
  assert.equal((await ok(asha, 'GET', `/reviews/${id}/ready`)).ready.launch.find((c: { id: string }) => c.id === 'debug').state, 'look');

  // Looking changes nothing.
  const wishes = [{ fileName: 'a.py', line: 2, old: 'result', new: 'running_total' }];
  const look = await ok(asha, 'POST', `/reviews/${id}/rename`, { wishes, save: false });
  assert.equal(look.done[0].places, 3);
  assert.deepEqual((await ok(asha, 'GET', `/reviews/${id}/changes`)).changes, []);
  const second = (await ok(asha, 'POST', `/reviews/${id}/rename`, { wishes, save: true })).id;
  await settle();
  await refused('no_change', asha, 'POST', `/reviews/${second}/rename`, { wishes, save: true });

  const at2 = (await review(asha, second)).review;
  const unused = at2.report.functions.findIndex((f: { name: string }) => f.name === 'unused');
  assert.equal((await ok(asha, 'GET', `/reviews/${second}/removal?function=${unused}`)).evidence.verdict, 'safe');
  await refused('in_use', asha, 'POST', `/reviews/${second}/removal`, { function: at2.report.functions.findIndex((f: { name: string }) => f.name === 'total') });
  const third = (await ok(asha, 'POST', `/reviews/${second}/removal`, { function: unused })).id;
  await settle();
  assert.ok(!(await review(asha, third)).review.files[0].content.includes('unused'));

  // The older change can be taken back although a newer one came after it.
  const { changes } = await ok(asha, 'GET', `/reviews/${third}/changes`);
  assert.deepEqual(changes.map((c: { kind: string; fits: boolean }) => [c.kind, c.fits]), [['remove', true], ['rename', true]]);
  const fourth = (await ok(asha, 'POST', `/reviews/${third}/changes/${changes[1].id}/undo`)).id;
  await settle();
  const content = (await review(asha, fourth)).review.files[0].content;
  assert.ok(content.includes('result += items[i]') && !content.includes('unused'));
  await refused('undone', asha, 'POST', `/reviews/${fourth}/changes/${changes[1].id}/undo`);
  await refused('no_fit', asha, 'POST', `/reviews/${id}/changes/${changes[0].id}/undo`);
  await refused('no_review', mina, 'GET', `/reviews/${id}/changes`);
  // Of another project.
  const other = await submit(asha, { 'a.py': CART }, { projectName: 'Other' });
  await refused('not_found', asha, 'POST', `/reviews/${other}/changes/${changes[0].id}/undo`);
  // A viewer may look, not change.
  await ok(asha, 'PUT', `/teams/${team}/members/${ravi}/role`, { role: 'viewer' });
  await refused('viewer', ravi, 'POST', `/reviews/${id}/rename`, { wishes, save: true });
});

test('the toolbox: errors, conflicts, photos, resumes and coding rounds', async (t) => {
  const { ok, refused, submit, answers, prompts, call } = await start(t);
  answers.push({ meaning: 'm', cause: 'c', steps: ['a'], avoid: 'x' });
  assert.equal((await ok(asha, 'POST', '/me/tools/error', { text: `KeyError ${SECRET}` })).result.meaning, 'm');
  assert.ok(!prompts.join('').includes(SECRET));

  const conflict = 'a\n<<<<<<< HEAD\nx = 1\n||||||| base\nx = 0\n=======\nx = 2\n>>>>>>> feature\nb\n<<<<<<< HEAD\ny\n=======\n>>>>>>> feature\n';
  assert.deepEqual(conflictsOf(conflict)!.blocks.map((b) => [b.ours, b.base, b.theirs]), [['x = 1', 'x = 0', 'x = 2'], ['y', '', '']]);
  assert.equal(conflictsOf('=======\n'), null);
  const block = { ours: 'o', theirs: 't', clash: 'c', sure: true, ask: '' };
  answers.push({ blocks: [{ number: 1, code: 'x = 3', ...block }, { number: 2, code: '<<<<<<< HEAD\ny', ...block }] });
  const merge = (await ok(asha, 'POST', '/me/tools/merge', { text: conflict })).result;
  assert.deepEqual(merge.blocks.map((b: { code: string | null; sure: boolean }) => [b.code, b.sure]), [['x = 3', true], [null, false]]);
  assert.deepEqual(merge.names, ['HEAD', 'feature']);
  await refused('no_conflict', asha, 'POST', '/me/tools/merge', { text: 'hello' });

  const photo = { mimeType: 'image/jpeg', data: 'A'.repeat(1_000_000) };
  answers.push({ found: true, fileName: '../x y.py', code: 'a = 1\n', unsure: [{ line: 1, note: 'n' }, { line: 9, note: 'n' }] });
  const read = await ok(asha, 'POST', '/me/tools/photo', photo);
  assert.deepEqual([read.fileName, read.unsure.length], ['x_y.py', 1]);
  answers.push({ found: false, fileName: '', code: '', unsure: [] });
  await refused('no_code', asha, 'POST', '/me/tools/photo', photo);
  assert.equal((await call('', 'POST', '/me/tools/photo', photo)).status, 401);
  assert.equal((await call(asha, 'POST', '/me/tools/photo', { ...photo, data: 'A'.repeat(4_000_000) })).status, 413);
  await refused('invalid', asha, 'POST', '/me/tools/photo', { ...photo, mimeType: 'image/svg+xml' });

  await refused('no_code', asha, 'POST', '/me/tools/resume', { text: 'Python, Kafka' });
  await submit(asha, { 'a.py': CART }, { projectName: 'Cart' });
  const skill = { note: '', todo: '' };
  answers.push({ skills: [{ skill: 'Python', status: 'shown', ...at('1/a.py', 1, 'def total(items):'), ...skill }, { skill: 'Kafka', status: 'shown', ...at('1/a.py', 1, 'import kafka'), ...skill }, { skill: 'Rust', status: 'none', ...at('', 0, ''), ...skill }] });
  const { result } = await ok(asha, 'POST', '/me/tools/resume', { text: 'Python, Kafka' });
  assert.deepEqual(result.skills.map((s: { skill: string; status: string }) => [s.skill, s.status]), [['Python', 'shown'], ['Kafka', 'none']]);
  assert.deepEqual([result.skills[0].proof.fileName, result.skills[0].proof.project], ['a.py', 'Cart']);

  const one = { call: 'f(1)', expected: '1', edge: false };
  answers.push({ title: 'T', task: 't', name: 'f', start: 'def f(x):', solution: 'def f(x):\n    return x', cases: [one, one, { ...one, edge: true }, { ...one, call: 'g(1)' }] });
  const { round } = await ok(asha, 'POST', '/me/tools/round', { language: 'python', level: 2 });
  assert.deepEqual([round.minutes, round.cases.length], [25, 3]);
  answers.push({ clarity: 8, edges: 50, speed: 5, cost: 'O(1)', good: [], better: [], ask: '' });
  const { marks } = await ok(asha, 'POST', '/me/tools/round/marks', { title: 'T', task: 't', solution: round.solution, code: 'def f(x): return x', passed: 2, of: 3, edgePassed: 0, edgeOf: 1, minutes: 5 });
  assert.equal(marks.total, 33 + 16 + 20 + 5);
  assert.equal((await ok(asha, 'GET', '/me/progress')).recent[0].kind, 'round');
});

test('exchange: one credit to start, one for each review, and nobody learns names', async (t) => {
  let clock = Date.now();
  const { ok, refused, submit, group, tables } = await start(t);
  const id = await submit(asha, { 'a.py': CART });
  const post = async (as: string, reviewId: string) => (await ok(as, 'POST', '/community/exchange', { reviewId, ask: 'Is it readable?' })).id as string;
  const first = await post(asha, id);
  await refused('no_credit', asha, 'POST', '/community/exchange', { reviewId: id, ask: '' });
  await refused('own', asha, 'POST', `/community/exchange/${first}/take`);
  assert.equal((await ok(asha, 'GET', '/community/exchange')).open.length, 0);

  const seen = await ok(ravi, 'GET', '/community/exchange');
  assert.deepEqual([seen.credits, seen.open[0].languages, seen.open[0].ask], [1, ['python'], 'Is it readable?']);
  assert.ok(!JSON.stringify(seen).includes('Asha') && !JSON.stringify(seen).includes(asha));
  await refused('not_found', ravi, 'GET', `/community/exchange/${first}`); // not before taking it
  await ok(ravi, 'POST', `/community/exchange/${first}/take`);
  await refused('gone', mina, 'POST', `/community/exchange/${first}/take`);
  await refused('in_work', asha, 'DELETE', `/community/exchange/${first}`);
  const code = await ok(ravi, 'GET', `/community/exchange/${first}`);
  assert.equal(code.files[0].content, CART);
  assert.ok(!JSON.stringify(code).includes(asha));

  const answer = { good: 'The names are short and clear.', better: 'The loop starts at 1, so the first item is left out. Start at 0.', notes: [{ fileName: 'a.py', line: 3, text: 'Starts at 1 here' }] };
  await refused('invalid', ravi, 'POST', `/community/exchange/${first}/answer`, { ...answer, notes: [{ fileName: 'a.py', line: 300, text: 'Starts at 1 here' }] });
  await refused('invalid', ravi, 'POST', `/community/exchange/${first}/answer`, { ...answer, good: 'ok' });
  assert.equal((await ok(ravi, 'POST', `/community/exchange/${first}/answer`, answer)).credits, 2);
  await refused('not_found', ravi, 'GET', `/community/exchange/${first}`);
  const mineNow = (await ok(asha, 'GET', '/community/exchange')).mine[0];
  assert.equal(mineNow.answer.notes[0].line, 3);
  assert.ok(!JSON.stringify(mineNow).includes(ravi));
  assert.equal((await ok(asha, 'GET', '/me/notifications')).notifications[0].link, '/community?tab=exchange');
  await ok(asha, 'POST', `/community/exchange/${first}/useful`, { useful: false });
  await refused('answered', asha, 'POST', `/community/exchange/${first}/useful`, { useful: true });
  assert.equal((await ok(ravi, 'GET', '/community/exchange')).credits, 1);

  // Two clicks at once spend one credit.
  const raviCode = await submit(ravi, { 'r.js': JS });
  await tables.add('exchange_posts', { user_id: mina, review_id: id, reviewer_id: ravi, status: 'done' });
  const both = await Promise.allSettled([post(ravi, raviCode), post(ravi, raviCode)]);
  assert.equal(both.filter((b) => b.status === 'fulfilled').length, 1);
  // A forgotten review goes back after three days.
  const open = (await ok(mina, 'GET', '/community/exchange')).open[0].id;
  await ok(mina, 'POST', `/community/exchange/${open}/take`);
  clock -= 4 * 86_400_000;
  await tables.change('exchange_posts', { id: open }, { taken_at: new Date(clock).toISOString() });
  assert.equal((await ok(mina, 'GET', '/community/exchange')).inHand, null);
  await ok(ravi, 'DELETE', `/community/exchange/${open}`);

  const team = await group('team');
  const teamCode = await submit(asha, { 'a.py': CART }, { projectName: 'T', teamId: team });
  await refused('team_code', asha, 'POST', '/community/exchange', { reviewId: teamCode, ask: '' });
  await refused('no_review', mina, 'POST', '/community/exchange', { reviewId: id, ask: '' });
});

test('mentors: a question about one finding, a time, and only those two see it', async (t) => {
  const { ok, refused, submit, review } = await start(t);
  const id = await submit(asha, { 'a.py': CART + '# far away\n'.repeat(40) + 'KEEP_OUT = 1\n' });
  const findingId = (await review(asha, id)).review.findings.find((f: { line: number }) => f.line && f.line < 18).id;
  const soon = new Date(Date.now() + 86_400_000).toISOString();
  const ask = { reviewId: id, findingId, message: 'Why is this a problem here?', times: [soon] };
  await refused('no_mentor', asha, 'POST', `/community/mentors/${ravi}/ask`, ask);
  await refused('invalid', ravi, 'PUT', '/community/mentors/me', { active: true, about: 'short', languages: ['python'] });
  await ok(ravi, 'PUT', '/community/mentors/me', { active: true, about: 'Ten years of Python, happy to explain it.', languages: ['python'] });
  await refused('own', ravi, 'POST', `/community/mentors/${ravi}/ask`, ask);
  await refused('invalid', asha, 'POST', `/community/mentors/${ravi}/ask`, { ...ask, times: ['2020-01-01T00:00:00Z'] });
  assert.equal((await ok(asha, 'GET', '/community/mentors')).mentors[0].name, 'Ravi');
  const q = (await ok(asha, 'POST', `/community/mentors/${ravi}/ask`, ask)).id;
  const got = (await ok(ravi, 'GET', '/community/mentors')).got[0];
  assert.equal(got.with, 'Asha');
  assert.ok(got.finding.code && !got.finding.code.includes('KEEP_OUT'));
  assert.deepEqual((await ok(mina, 'GET', '/community/mentors')).got, []);
  await refused('not_found', mina, 'POST', `/community/mentors/requests/${q}`, { do: 'decline', reply: '' });
  await refused('invalid', ravi, 'POST', `/community/mentors/requests/${q}`, { do: 'accept', meetAt: soon, link: 'http://meet.example', reply: '' });
  await refused('invalid', ravi, 'POST', `/community/mentors/requests/${q}`, { do: 'accept', meetAt: new Date(Date.now() + 2 * 86_400_000).toISOString(), link: '', reply: '' });
  await ok(ravi, 'POST', `/community/mentors/requests/${q}`, { do: 'accept', meetAt: soon, link: 'https://meet.example/x', reply: 'See you' });
  await refused('answered', ravi, 'POST', `/community/mentors/requests/${q}`, { do: 'decline', reply: '' });
  const asked = (await ok(asha, 'GET', '/community/mentors')).asked[0];
  assert.deepEqual([asked.status, asked.link, Date.parse(asked.meetAt)], ['accepted', 'https://meet.example/x', Date.parse(soon)]);
  await ok(asha, 'POST', `/community/mentors/requests/${q}`, { do: 'cancel' });
  for (let i = 0; i < 3; i += 1) await ok(asha, 'POST', `/community/mentors/${ravi}/ask`, ask);
  await refused('too_many', asha, 'POST', `/community/mentors/${ravi}/ask`, ask);
  await ok(ravi, 'DELETE', '/community/mentors/me');
  assert.deepEqual((await ok(asha, 'GET', '/community/mentors')).mentors, []);
});

test('bug of the week: three tries, and the answer only afterwards', async (t) => {
  const { ok, refused, call } = await start(t);
  const bug = bugOf();
  const first = await ok(asha, 'GET', '/community/hunt');
  assert.equal(first.answer, null);
  assert.ok(!JSON.stringify(first).includes(bug.why.slice(0, 30)) && !('line' in first.bug));
  const wrong = [1, 2, 3, 4].filter((l) => l !== bug.line);
  assert.equal((await ok(asha, 'POST', '/community/hunt', { line: wrong[0] })).solved, false);
  await refused('same_line', asha, 'POST', '/community/hunt', { line: wrong[0] });
  const won = await ok(asha, 'POST', '/community/hunt', { line: bug.line });
  assert.deepEqual([won.solved, won.tries, won.answer.line, won.people], [true, 2, bug.line, { solved: 1, tried: 1 }]);
  await refused('over', asha, 'POST', '/community/hunt', { line: wrong[1] });
  assert.equal((await ok(asha, 'GET', '/me/progress')).recent[0].points, 0.7);
  // Clicking several lines at once does not give more than three tries.
  await Promise.all(Array.from({ length: 8 }, (_, i) => call(ravi, 'POST', '/community/hunt', { line: [...wrong, 5, 6, 7, 8, 9].filter((l) => l !== bug.line)[i] })));
  assert.ok((await ok(ravi, 'GET', '/community/hunt')).tries <= 3);
});

test('starter issues: only the language leaves the server, and GitHub is asked once an hour', async (t) => {
  const urls: string[] = [];
  let clock = 0;
  const item = (repo: string, n: number) => ({ title: `Issue ${n}`, html_url: `https://github.com/${repo}/issues/${n}`, repository_url: `https://api.github.com/repos/${repo}`, labels: [{ name: 'good first issue' }], comments: 0, created_at: '2026-12-01T00:00:00Z', body: '<!-- hidden -->Fix the **typo** [here](http://x)' });
  const fake = (async (url: string) => { urls.push(decodeURIComponent(url)); return new Response(JSON.stringify({ items: [item('a/b', 1), item('a/b', 2), item('a/b', 3), item('c/d', 4)] })); }) as unknown as typeof fetch;
  const starter = createStarter({ fetch: fake, now: () => clock });
  const { ok, submit, refused } = await start(t, () => ({ starter }));
  await submit(asha, { 'b.js': JS });
  const r = await ok(asha, 'GET', '/community/starter');
  assert.deepEqual([r.language, r.mine, r.issues.map((i: { url: string }) => i.url.split('/').pop())], ['javascript', ['javascript'], ['1', '2', '4']]);
  assert.equal(r.issues[0].about, 'Fix the typo here');
  await ok(ravi, 'GET', '/community/starter?language=javascript');
  assert.equal(urls.length, 1);
  assert.ok(urls[0].includes('language:"JavaScript"') && !/asha|a1@/i.test(urls[0]));
  clock += 3_700_000;
  await ok(asha, 'GET', '/community/starter');
  assert.equal(urls.length, 2);
  await refused('invalid', asha, 'GET', '/community/starter?language=css');
  const down = createStarter({ fetch: (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch });
  await assert.rejects(down('python'), { code: 'github_limit' });
});

test('a README is checked for being there, and is not counted as code', async (t) => {
  const { submit, review, ok } = await start(t);
  const id = await submit(asha, { 'a.py': CART, 'README.md': '# Cart\n\nTODO: write this. password = "hunter2hunter2"\n' });
  const { review: r } = await review(asha, id);
  assert.equal(r.report.files.find((f: { fileName: string }) => f.fileName === 'README.md').codeLines, 0);
  assert.ok(!r.findings.some((f: { fileName: string; category: string }) => f.fileName === 'README.md' && f.category !== 'security'));
  assert.equal((await ok(asha, 'GET', `/reviews/${id}/ready`)).ready.readiness[0].state, 'fix');
});
