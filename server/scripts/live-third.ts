// Checks features 111 to 150 against the real Supabase project in server/.env, using throwaway
// accounts that it deletes again. The API must be running and db/005_community.sql must have been
// run. It uses no AI and posts nothing anywhere. Run: node scripts/live-third.ts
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
async function submit(who: Person, files: Record<string, string>) {
  const sent = await call(who, 'POST', '/reviews', { projectName: `Live ${randomUUID().slice(0, 8)}`, ai: false, files: Object.entries(files).map(([fileName, content]) => ({ fileName, content })) });
  if (sent.status !== 201) throw new Error(`submit: ${JSON.stringify(sent.body)}`);
  return settled(who, sent.body.id);
}
const CODE = 'import os\n\ndef total(items):\n    result = 0\n    for i in range(1, len(items)):\n        result += items[i]\n    return result\n\ndef unused(x):\n    return x + 1\n\ndef save(email):\n    try:\n        print("saved", email)\n    except:\n        pass\n';
const MODELS = 'model User {\n  id Int @id\n  email String\n  orders Order[]\n}\nmodel Order {\n  id Int @id\n  userId Int\n  user User @relation(fields: [userId], references: [id])\n}\n';

async function access(a: Person) {
  const env = readFileSync(new URL('../../client/.env.local', import.meta.url), 'utf8');
  const publicKey = /^NEXT_PUBLIC_SUPABASE_ANON_KEY=(.+)$/m.exec(env)![1].trim();
  const tables = ['applied_fixes', 'exchange_posts', 'mentors', 'mentor_requests', 'bug_hunts'];
  const missing: string[] = [];
  const open: string[] = [];
  const signedIn = createClient(config.supabaseUrl, publicKey, { ...options, global: { headers: { authorization: `Bearer ${a.token}` } } });
  await Promise.all(tables.map(async (t) => {
    if ((await admin.from(t).select('*').limit(1)).error) missing.push(t);
    if (!(await signedIn.from(t).select('*').limit(1)).error) open.push(t);
  }));
  check('the five new tables are there', missing.length === 0, missing);
  check('a signed-in browser can read none of them', open.length === 0, open);
}

async function reading(a: Person) {
  const { id } = await submit(a, { 'a.py': CODE, 'schema.prisma': MODELS, 'README.md': '# Shop\n' });
  const flow = await call(a, 'GET', `/reviews/${id}/flow?function=0`);
  check('a flowchart', flow.status === 200, flow);
  const tables = await call(a, 'GET', `/reviews/${id}/tables`);
  check('the database diagram', tables.body?.model?.tables.length === 2 && tables.body.model.links.length === 1, tables);
  const ready = await call(a, 'GET', `/reviews/${id}/ready`);
  const r = ready.body?.ready;
  check('launch, project, privacy and region checks', Boolean(r?.launch.length && r.readiness.length && r.region.length && r.privacy.data.length), ready);

  const renamed = await call(a, 'POST', `/reviews/${id}/rename`, { wishes: [{ fileName: 'a.py', line: 3, old: 'total', new: 'add_all' }], save: true });
  check('a new name is saved as a version', Boolean(renamed.body?.id), renamed);
  if (!renamed.body?.id) return;
  const second = await settled(a, renamed.body.id);
  check('and the code has it', second.files.some((f: any) => f.content.includes('def add_all')), second.files);
  const list = await call(a, 'GET', `/reviews/${second.id}/changes`);
  check('the history shows it', list.body?.changes?.length === 1, list);
  const undone = await call(a, 'POST', `/reviews/${second.id}/changes/${list.body?.changes?.[0]?.id}/undo`);
  check('undo makes a version', Boolean(undone.body?.id), undone);
  if (undone.body?.id) check('with the old name', (await settled(a, undone.body.id)).files.some((f: any) => f.content.includes('def total')), '');
}

async function exchange(a: Person, b: Person) {
  const { id } = await submit(a, { 'a.py': CODE });
  const post = await call(a, 'POST', '/community/exchange', { reviewId: id, ask: 'Is it readable?' });
  check('code goes into the exchange', Boolean(post.body?.id), post);
  if (!post.body?.id) return;
  const seen = await call(b, 'GET', '/community/exchange');
  check('others see it without a name', seen.body?.open?.some((p: any) => p.id === post.body.id) && !JSON.stringify(seen.body).includes(a.id), seen);
  // One credit cannot be spent twice, also not by two clicks at once.
  const twice = await Promise.all([1, 2].map(() => call(a, 'POST', '/community/exchange', { reviewId: id, ask: '' })));
  check('one credit is spent once', twice.every((r) => r.status >= 400 && r.status < 500), twice);
  const take = await call(b, 'POST', `/community/exchange/${post.body.id}/take`);
  check('somebody takes it', take.status < 300, take);
  const answer = await call(b, 'POST', `/community/exchange/${post.body.id}/answer`, { good: 'The names are short and clear.', better: 'The loop starts at 1, so the first item is left out. Start at 0.', notes: [{ fileName: 'a.py', line: 5, text: 'Starts at 1 here' }] });
  check('the review earns a credit', answer.body?.credits === 2, answer);
  const mine = await call(a, 'GET', '/community/exchange');
  check('the author reads it', mine.body?.mine?.[0]?.answer?.notes.length === 1, mine);
  check('and rates it', (await call(a, 'POST', `/community/exchange/${post.body.id}/useful`, { useful: true })).status < 300);
}

async function mentors(a: Person, c: Person) {
  const review = await submit(a, { 'a.py': CODE });
  const me = await call(c, 'PUT', '/community/mentors/me', { active: true, about: 'A test account that helps with Python questions.', languages: ['python'] });
  check('somebody becomes a mentor', me.status < 300, me);
  const time = new Date(Date.now() + 86_400_000).toISOString();
  const ask = await call(a, 'POST', `/community/mentors/${c.id}/ask`, { reviewId: review.id, findingId: review.findings[0].id, message: 'Why is this a problem at all?', times: [time] });
  check('a question about one finding', ask.status < 300, ask);
  const got = await call(c, 'GET', '/community/mentors');
  const request = got.body?.got?.[0];
  check('reaches the mentor with the lines around it', Boolean(request?.finding.code), got);
  if (!request) return;
  const yes = await call(c, 'POST', `/community/mentors/requests/${request.id}`, { do: 'accept', meetAt: request.times[0], link: 'https://meet.example.com/x', reply: '' });
  check('who agrees to a time', yes.status < 300, yes);
  const asked = await call(a, 'GET', '/community/mentors');
  check('which the person sees', asked.body?.asked?.[0]?.status === 'accepted' && Boolean(asked.body.asked[0].meetAt), asked);
}

async function hunt(d: Person) {
  const first = await call(d, 'GET', '/community/hunt');
  check('the bug of the week, without its answer', first.status === 200 && first.body.answer === null, first);
  const lines = first.body.bug.code.trimEnd().split('\n').length;
  // Two guesses at the same moment: each is either counted or refused, so none is free.
  const both = await Promise.all([1, lines].map((line) => call(d, 'POST', '/community/hunt', { line })));
  const after = await call(d, 'GET', '/community/hunt');
  const counted = both.filter((r) => r.status === 200).length;
  check('two guesses at once give no free try', counted >= 1 && after.body.tries === counted && both.every((r) => r.status === 200 || r.body?.error?.code === 'again'), [both.map((r) => r.status), after.body.tries]);
  let state = after.body;
  for (let line = 2; line < lines && state.answer === null; line += 1) {
    const guess = await call(d, 'POST', '/community/hunt', { line });
    check(`guess ${state.tries + 1} is counted`, guess.body?.tries === state.tries + 1, guess);
    if (guess.status !== 200) return;
    state = guess.body;
  }
  check('the answer comes when it is over', state.answer !== null && (state.solved || state.tries === 3), state);
  check('and then nothing more can be guessed', (await call(d, 'POST', '/community/hunt', { line: 1 })).body?.error?.code === 'over');
}

try {
  const [a, b, c, d] = await Promise.all(['Asha Test', 'Ravi Test', 'Mina Test', 'Dev Test'].map(account));
  const parts: [string, () => Promise<void>][] = [['access', () => access(a)], ['reading', () => reading(a)], ['exchange', () => exchange(a, b)], ['mentors', () => mentors(a, c)], ['hunt', () => hunt(d)]];
  await Promise.all(parts.map(([name, run]) => run().catch((err) => { failed += 1; console.log('FAIL', name, 'stopped:', (err as Error).stack?.slice(0, 500)); })));
} finally {
  await Promise.all(made.map(async (id) => {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) { failed += 1; console.log('FAIL could not delete a test account', id, error.message); }
  }));
}
console.log(failed ? `${failed} FAILED` : 'All good');
process.exit(failed ? 1 : 0);
