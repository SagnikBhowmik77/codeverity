// Checks features 151 to 175 against the real Supabase project in server/.env, using throwaway
// accounts that it deletes again. The API must be running and db/006_studio.sql must have been run.
// It asks the AI nothing, unless you add --ai. Run: node scripts/live-fourth.ts [--ai]
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const base = `http://localhost:${config.port}`;
const made: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(detail)?.slice(0, 600));
};
type Person = { id: string; token: string };
async function account(name: string): Promise<Person> {
  const email = `cv-live-${randomUUID()}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (error) throw error;
  made.push(data.user.id);
  const client = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, token: signIn.data.session.access_token };
}
const call = async (who: Person, method: string, path: string, body?: object) => {
  const res = await fetch(`${base}/api${path}`, { method, headers: { authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: res.status === 204 ? null : await res.json().catch(() => null) };
};
async function settled(who: Person, id: string): Promise<any> {
  for (let i = 0; i < 90; i += 1) {
    const { body } = await call(who, 'GET', `/reviews/${id}`);
    if (body?.review && ['done', 'failed'].includes(body.review.status)) return body.review;
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error('the review did not finish');
}
async function submit(who: Person, body: object) {
  const sent = await call(who, 'POST', '/reviews', { ai: false, ...body });
  if (sent.status !== 201) throw new Error(`submit: ${JSON.stringify(sent.body)}`);
  return settled(who, sent.body.id);
}
const file = (fileName: string, content: string) => ({ fileName, content });

async function access(a: Person) {
  const env = readFileSync(new URL('../../client/.env.local', import.meta.url), 'utf8');
  const publicKey = /^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m.exec(env)![1].trim();
  const tables = ['reviewers', 'plans', 'structures', 'rubrics', 'marks', 'assignment_variants', 'variant_students', 'feedback_bank', 'ai_calls', 'ai_cache'];
  const missing: string[] = [];
  const open: string[] = [];
  const signedIn = createClient(config.supabaseUrl, publicKey, { ...options, global: { headers: { authorization: `Bearer ${a.token}` } } });
  await Promise.all(tables.map(async (t) => {
    if ((await admin.from(t).select('*').limit(1)).error) missing.push(t);
    if (!(await signedIn.from(t).select('*').limit(1)).error) open.push(t);
  }));
  check('the ten new tables are there', missing.length === 0, missing);
  check('a signed-in browser can read none of them', open.length === 0, open);
}

async function own(a: Person, b: Person) {
  const style = { focus: ['security'], strictness: 'strict', tone: 'direct', note: 'No libraries' };
  const saved = await call(a, 'POST', '/me/reviewers', { name: 'Senior', ...style });
  check('a reviewer is saved', saved.status === 201, saved);
  const list = await call(a, 'GET', '/me/reviewers');
  check('and read again', list.body?.reviewers?.[0]?.strictness === 'strict' && list.body.reviewers[0].name === 'Senior', list);
  check('nobody else sees it', (await call(b, 'GET', '/me/reviewers')).body?.reviewers?.length === 0);
  await call(b, 'DELETE', `/me/reviewers/${saved.body?.reviewer?.id}`);
  check('or can delete it', (await call(a, 'GET', '/me/reviewers')).body?.reviewers?.length === 1);

  const c = await call(a, 'POST', '/me/feedback', { body: 'Name things after what they hold.', category: 'Naming' });
  check('a comment goes into the bank', c.status === 201, c);
  await call(a, 'POST', `/me/feedback/${c.body?.comment?.id}/used`);
  const bank = await call(a, 'GET', '/me/feedback');
  check('which counts how often it is used', bank.body?.comments?.[0]?.used === 1, bank);

  const r = await submit(a, { projectName: 'Live layers', files: [file('src/components/view.js', "import { x } from '../services/x.js';\nexport const v = x;\n"), file('src/services/x.js', "import { v } from '../components/view.js';\nexport const x = 1;\nconsole.log(v);\n")] });
  const layers = { layers: [{ name: 'Screens', match: ['components'] }, { name: 'Rules', match: ['services'] }], skip: true };
  const s = await call(a, 'POST', `/reviews/${r.id}/structure`, { ...layers, save: true });
  check('a structure is saved', s.body?.saved === true, s);
  const again = await call(a, 'GET', `/reviews/${r.id}/structure`);
  check('and finds the import that breaks it', again.body?.saved === true && JSON.stringify(again.body.report).includes('src/services/x.js'), again);

  const add = await admin.from('ai_calls').insert({ user_id: a.id, review_id: r.id, tool: 'review', model: 'gemini-3.5-flash-lite', tokens_in: 1000, tokens_out: 100, outcome: 'ok' });
  check('a request to the AI is counted', !add.error, add.error);
  const use = await call(a, 'GET', '/me/ai-use');
  check('and adds up for the person who asked', use.body?.use?.total.calls === 1 && use.body.use.total.cost > 0, use);
  check('but not for others', (await call(b, 'GET', '/me/ai-use')).body?.use?.total.calls === 0);
  check('people who are not admins cannot see all costs', (await call(a, 'GET', '/admin/ai')).status === 403);
}

async function quick(d: Person) {
  const before = await call(d, 'POST', '/me/tools/quick', { files: [file('main.py', 'breakpoint()\n')], wanted: ['README.md'] });
  check('the check before handing in', before.status === 200 && JSON.stringify(before.body.checks).includes('README.md'), before);
  const live = await call(d, 'POST', '/me/tools/live', { fileName: 'a.py', content: 'def f(x=[]):\n    return x\n' });
  check('checking while typing', live.body?.findings?.length > 0, live);
  const sheet = await call(d, 'POST', '/me/tools/sheet', { name: 'a.xlsx', cells: [{ sheet: 'A', ref: 'A1', f: 'B1/0', v: '#DIV/0!' }] });
  check('checking formulas', JSON.stringify(sheet.body).includes('#DIV/0!'), sheet);
}

async function marking(t: Person, students: Person[]) {
  const { id: team } = (await call(t, 'POST', '/teams', { name: 'Live class', kind: 'class' })).body;
  const { joinCode } = (await call(t, 'GET', `/teams/${team}`)).body.team;
  for (const s of students) await call(s, 'POST', `/teams/join/${joinCode}`);
  const set = (title: string, ms: number) => call(t, 'POST', `/teams/${team}/assignments`, { title, brief: 'Write a small program that adds up a list of numbers and prints the total.', dueAt: new Date(Date.now() + ms).toISOString() });
  const [a] = [await set('Sums', 86_400_000), await set('Early', 3000), await set('Early two', 3000)];
  const at = `/teams/${team}/assignments/${a.body?.id}`;
  const rubric = await call(t, 'PUT', `${at}/rubric`, { criteria: [{ name: 'Works', points: 10, how: 'The total is right' }] });
  check('criteria are saved', rubric.status === 200, rubric);
  const variants = await call(t, 'PUT', `${at}/variants`, { variants: ['Apples', 'Pears'].map((title) => ({ title, brief: `Add up a list of ${title} and print the total of them.`, changed: '' })) });
  check('versions are saved', variants.status === 200, variants);
  check('a student cannot change them', (await call(students[0], 'PUT', `${at}/variants`, { variants: [] })).status === 403);
  // Both open the class at the same moment, twice.
  const pages = await Promise.all([...students, ...students].map((s) => call(s, 'GET', `/teams/${team}`)));
  const briefs = pages.map((p) => p.body?.team?.assignments.find((x: any) => x.id === a.body.id)?.brief as string);
  check('each student keeps one version', briefs[0] === briefs[2] && briefs[1] === briefs[3] && briefs.every((b) => /Apples|Pears/.test(b)), briefs);

  const work = await submit(students[0], { assignmentId: a.body.id, files: [file('a.py', 'print(sum([1, 2]))\n')] });
  const give = (send: boolean) => call(t, 'PUT', `/teams/${team}/marks/${work.id}`, { marks: [{ points: 8, note: 'Right' }], comment: 'Good', send });
  const draft = await give(false);
  check('marks are saved as a draft', draft.status === 200, draft);
  const student = () => call(students[0], 'GET', `/teams/${team}/marking`);
  check('which the student does not see', (await student()).body?.marks?.length === 0);
  await give(true);
  const sent = await student();
  check('until they are sent', sent.body?.marks?.length === 1 && sent.body.rubrics === undefined, sent);
  check('other students never see them', (await call(students[1], 'GET', `/teams/${team}/marking`)).body?.marks?.length === 0);

  await new Promise((r) => setTimeout(r, 3000));
  const help = await call(t, 'GET', `/teams/${team}/struggling`);
  check('who may need help', help.body?.list?.length === 2, help);
  check('is for the teacher only', (await call(students[0], 'GET', `/teams/${team}/struggling`)).status === 403);
}

async function reuse(a: Person) {
  const code = [file('a.py', `def first(items):\n    return items[1]\n\nprint(first([]))  # ${randomUUID()}\n`)];
  const run = async () => {
    const { id } = await submit(a, { projectName: `Live ${randomUUID().slice(0, 8)}`, ai: true, files: code });
    for (let i = 0; i < 60; i += 1) { const r = (await call(a, 'GET', `/reviews/${id}`)).body.review; if (!['waiting', 'running'].includes(r.ai?.status)) return r; await new Promise((x) => setTimeout(x, 1000)); }
    throw new Error('the AI did not finish');
  };
  const one = await run();
  if (one.ai.status !== 'done') { console.log('SKIP reuse: the AI did not answer,', one.ai.problem); return; }
  const two = await run();
  check('unchanged code is not read twice', !one.ai.savedAt && Boolean(two.ai.savedAt), [one.ai.savedAt, two.ai.savedAt]);
}

try {
  const [a, b, c, d, e] = await Promise.all(['Asha Test', 'Ravi Test', 'Mina Test', 'Dev Test', 'Sara Test'].map(account));
  const parts: [string, () => Promise<void>][] = [['access', () => access(a)], ['own', () => own(a, b)], ['quick', () => quick(d)], ['marking', () => marking(c, [d, e])]];
  if (process.argv.includes('--ai')) parts.push(['reuse', () => reuse(b)]);
  await Promise.all(parts.map(([name, run]) => run().catch((err) => { failed += 1; console.log('FAIL', name, 'stopped:', (err as Error).stack?.slice(0, 500)); })));
} finally {
  await Promise.all(made.map(async (id) => {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) { failed += 1; console.log('FAIL could not delete a test account', id, error.message); }
  }));
}
console.log(failed ? `${failed} FAILED` : 'All good');
process.exit(failed ? 1 : 0);
