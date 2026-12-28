// Checks accounts against the real Supabase project in server/.env, using throwaway accounts
// that it deletes again. The API must be running. Run: node scripts/live-auth.ts
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.ts';

const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
const api = `http://localhost:${config.port}`;
const app = config.clientOrigins[0];
const made: string[] = [];
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail);
};
const me = async (token: string, patch?: object) => {
  const res = await fetch(`${api}/api/me`, {
    method: patch ? 'PATCH' : 'GET',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: patch && JSON.stringify(patch),
  });
  return { status: res.status, body: await res.json() };
};

try {
  const people = [];
  for (const name of ['Live Test A', 'Live Test B']) {
    const email = `cv-live-${randomUUID()}@example.com`;
    const password = randomBytes(18).toString('base64url');
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, role: 'admin' } });
    if (error) throw error;
    made.push(data.user.id);
    const client = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
    const signIn = await client.auth.signInWithPassword({ email, password });
    if (signIn.error) throw signIn.error;
    people.push({ email, password, client, token: signIn.data.session.access_token });
  }
  const [a, b] = people;
  const first = await me(a.token);
  check('a new account has a profile with its name', first.status === 200 && first.body.user.fullName === 'Live Test A', first);
  check('asking for admin at sign-up is ignored', first.body.user?.role === 'user', first);
  const saved = await me(a.token, { fullName: 'Renamed', explainLanguage: 'bn' });
  check('a profile change is saved', saved.status === 200 && (await me(a.token)).body.user.fullName === 'Renamed', saved);
  check('another account is not affected', (await me(b.token)).body.user.fullName === 'Live Test B');
  check('nobody can make themselves an admin', (await me(a.token, { role: 'admin' })).status === 400);
  check('a tampered token is refused', (await me(`${a.token.slice(0, -6)}AAAAAA`)).status === 401);

  const next = randomBytes(18).toString('base64url');
  const changed = await a.client.auth.updateUser({ password: next });
  check('the password can be changed', !changed.error, changed.error?.message);
  const anon = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
  check('the old password stops working', Boolean((await anon.auth.signInWithPassword({ email: a.email, password: a.password })).error));
  check('the new password works', !(await anon.auth.signInWithPassword({ email: a.email, password: next })).error);

  // Creates the link without sending an email. An address that is not allowed is swapped for the Site URL.
  const wanted = `${app}/auth/callback?next=/reset-password`;
  const link = await admin.auth.admin.generateLink({ type: 'recovery', email: a.email, options: { redirectTo: wanted } });
  check('reset links come back to this app', link.data.properties?.redirect_to === wanted, link.error?.message ?? link.data.properties?.redirect_to);

  await admin.auth.admin.deleteUser(made[0]);
  const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('id', made[0]);
  check('deleting an account deletes its profile', count === 0, count);
  check('a deleted account is locked out at once', (await me(a.token)).status === 403);
} finally {
  for (const id of made) await admin.auth.admin.deleteUser(id);
}
const left = (await admin.auth.admin.listUsers()).data.users.filter((u) => made.includes(u.id)).length;
check('no test accounts left behind', left === 0, left);
process.exit(failed ? 1 : 0);
