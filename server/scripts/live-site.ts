// Checks the site that is online: pages, CORS, sign-in and one review, using a throwaway
// account that it deletes again. Reads server/.env for the Supabase project.
// Run: node scripts/live-site.ts [--ai]   (the AI part can take three minutes)
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { config } from '../src/config.ts';

const web = 'https://codeverity.vercel.app';
const api = 'https://codeverity-api.onrender.com';
const withAi = process.argv.includes('--ai');
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(config.supabaseUrl, config.supabaseSecretKey, options);
let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  if (!ok) failed += 1;
  console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : detail);
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const health = await (await fetch(`${api}/api/health`)).json();
check('the API has its database, AI and email', health.supabase && health.ai && health.mail, health);
for (const [path, want] of [['/', 200], ['/login', 200], ['/signup', 200], ['/accuracy', 200], ['/no-such-page', 404]] as const) {
  const res = await fetch(web + path);
  check(`page ${path} answers ${want}`, res.status === want, res.status);
}
const guarded = await fetch(`${web}/dashboard`, { redirect: 'manual' });
check('the dashboard sends visitors to the login', guarded.status >= 300 && guarded.status < 400 && /login/.test(guarded.headers.get('location') ?? ''), guarded.status);
const allowed = async (origin: string) => (await fetch(`${api}/api/reviews`, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'POST' } })).headers.get('access-control-allow-origin');
check('the web app may call the API', (await allowed(web)) === web, await allowed(web));
check('another site may not', (await allowed('https://example.com')) !== 'https://example.com');
check('without signing in there are no reviews', (await fetch(`${api}/api/reviews`)).status === 401);

const email = `cv-live-${randomUUID()}@example.com`;
const password = randomBytes(18).toString('base64url');
const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
if (made.error) throw made.error;
try {
  const signIn = await createClient(config.supabaseUrl, config.supabaseSecretKey, options).auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  const headers = { authorization: `Bearer ${signIn.data.session.access_token}`, 'content-type': 'application/json', origin: web };
  const started = Date.now();
  const seconds = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
  const content = readFileSync(new URL('../test/samples/bad.py.txt', import.meta.url), 'utf8');
  const sent = await fetch(`${api}/api/reviews`, { method: 'POST', headers, body: JSON.stringify({ projectName: 'Live site check', ai: withAi, files: [{ fileName: 'bad.py', content }] }) });
  const { id } = await sent.json();
  check('code is accepted', sent.status === 201, sent.status);
  let review;
  for (let i = 0; i < 240; i += 1) {
    review = (await (await fetch(`${api}/api/reviews/${id}`, { headers })).json()).review;
    const ai = review?.metrics?.ai?.status;
    if (review?.status === 'failed' || (review?.status === 'done' && (!withAi || ai === 'done' || ai === 'failed'))) break;
    await wait(1000);
  }
  check(`the checks finish (${seconds()})`, review?.status === 'done', review?.status);
  check('the score is the one in docs/TEST-CASES.md', review?.score === 29, review?.score);
  if (withAi) check('the AI review finishes', review?.metrics?.ai?.status === 'done', review?.metrics?.ai?.problem);
} finally {
  const { error } = await admin.auth.admin.deleteUser(made.data.user.id);
  check('the throwaway account is deleted', !error, error?.message);
}
process.exit(failed ? 1 : 0);
