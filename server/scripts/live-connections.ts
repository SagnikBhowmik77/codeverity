// Checks pull requests, the email marker and the admin pages against the real Supabase project and
// the real GitHub, using throwaway accounts that it deletes again. It sends no email. The API must
// be running. Run: node scripts/live-connections.ts
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.ts';
import { supabaseReviewStore } from '../src/reviews.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const db = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const made: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail);
};
const call = async (token: string, method: string, path: string, body?: object) => {
  const res = await fetch(`http://localhost:${config.port}/api${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  return { status: res.status, body: res.status === 204 ? null : await res.json() };
};
async function account(metadata: object) {
  const email = `cv-live-${randomUUID()}@example.com`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: metadata });
  if (error) throw error;
  made.push(data.user.id);
  const signIn = await createClient(config.supabaseUrl, config.supabaseSecretKey, options).auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  return { id: data.user.id, email, token: signIn.data.session.access_token };
}

try {
  // The second one has the names GitHub sends.
  const [boss, person] = await Promise.all([account({ full_name: 'Live Admin' }), account({ name: 'Octo Cat', user_name: 'octo', role: 'admin' })]);
  const me = (await call(person.token, 'GET', '/me')).body.user;
  check('a GitHub name becomes the profile name, and nobody signs up as an admin', me?.fullName === 'Octo Cat' && me?.role === 'user' && me?.emailWhenDone === false, me);

  const url = 'https://github.com/expressjs/express/pull/7512';
  const look = await call(person.token, 'POST', '/reviews/pull', { url });
  check('a real pull request can be looked at', look.status === 200 && look.body.files.length === 2, look);
  const sent = await call(person.token, 'POST', '/reviews', { projectName: 'Pull', ai: false, pullUrl: url });
  check('and submitted', sent.status === 201, sent);
  let review;
  for (let i = 0; i < 60; i += 1) {
    review = (await call(person.token, 'GET', `/reviews/${sent.body.id}`)).body.review;
    if (review?.status === 'done' || review?.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 500));
  }
  check('its findings say whether the pull request changed that line', review?.status === 'done' && review.pull?.number === 7512 && review.findings.every((f: { inChange?: unknown }) => f.inChange !== undefined), review?.status);

  const store = supabaseReviewStore(db);
  check('no email for people who did not ask', (await store.claimEmail(sent.body.id)) === null);
  await db.from('profiles').update({ email_when_done: true }).eq('id', person.id);
  const claims = await Promise.all([store.claimEmail(sent.body.id), store.claimEmail(sent.body.id)]);
  check('an email is claimed once, even by two at the same time', claims.filter(Boolean).length === 1 && claims.find(Boolean)?.project === 'Pull', claims);

  check('others cannot open the admin pages', (await call(boss.token, 'GET', '/admin/stats')).status === 403);
  await db.from('profiles').update({ role: 'admin' }).eq('id', boss.id);
  const stats = await call(boss.token, 'GET', '/admin/stats');
  check('an admin sees the figures', stats.status === 200 && stats.body.stats.people >= 2 && stats.body.stats.reviews >= 1 && stats.body.stats.days.length === 30, stats);
  const found = await call(boss.token, 'GET', `/admin/people?search=${encodeURIComponent(person.email.toUpperCase())}`);
  check('and finds people by email', found.body.total === 1 && found.body.people[0].id === person.id && found.body.people[0].reviews === 1, found.body);
  await call(boss.token, 'PATCH', `/admin/people/${person.id}`, { suspended: true });
  check('a suspended account is locked out', (await call(person.token, 'GET', '/reviews')).body.error?.code === 'suspended');
  await call(boss.token, 'PATCH', `/admin/people/${person.id}`, { suspended: false });
  check('and let back in', (await call(person.token, 'GET', '/reviews')).status === 200);
} catch (err) {
  failed += 1;
  console.log('FAIL', err);
} finally {
  for (const id of made) {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) { failed += 1; console.log('FAIL could not delete a test account', error.message); }
  }
}
console.log(failed ? `${failed} failed` : 'All passed');
process.exitCode = failed ? 1 : 0;
