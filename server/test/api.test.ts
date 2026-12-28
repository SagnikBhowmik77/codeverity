import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { createApp } from '../src/app.ts';
import { createTokenVerifier } from '../src/auth.ts';
import { config } from '../src/config.ts';
import type { AuthDeps } from '../src/middleware.ts';
import { memoryProfileStore, type Profile } from '../src/profiles.ts';

const ISSUER = 'https://test-project.supabase.co/auth/v1';
const closers: (() => void)[] = [];
let key: CryptoKey;
let otherKey: CryptoKey;
let base: string;

const person = (id: string, fullName: string): Profile => ({
  id, fullName, bio: '', role: 'user', explainLevel: 'beginner', explainLanguage: 'en', emailWhenDone: false, suspended: false, createdAt: '2026-12-22T00:00:00.000Z',
});

function listen(auth: AuthDeps, overrides: Partial<typeof config> = {}): Promise<string> {
  return new Promise((resolve) => {
    const server = createApp({ auth }, { ...config, ...overrides }).listen(0, () => {
      closers.push(() => { server.close(); server.closeAllConnections(); });
      resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    });
  });
}

type Claims = { sub?: string; iss?: string; aud?: string; exp?: string; signWith?: CryptoKey };
const token = (c: Claims = {}) =>
  new SignJWT({ email: 'asha@example.com' })
    .setProtectedHeader({ alg: 'ES256', kid: 'k1' })
    .setSubject(c.sub ?? 'u1')
    .setIssuer(c.iss ?? ISSUER)
    .setAudience(c.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(c.exp ?? '1h')
    .sign(c.signWith ?? key);

async function call(path: string, opts: { token?: string; method?: string; body?: unknown; raw?: string; url?: string } = {}) {
  const res = await fetch((opts.url ?? base) + path, {
    method: opts.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
  });
  return { status: res.status, body: await res.json(), headers: res.headers };
}

before(async () => {
  const pair = await generateKeyPair('ES256');
  key = pair.privateKey;
  otherKey = (await generateKeyPair('ES256')).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'ES256' };
  base = await listen({
    verifyToken: createTokenVerifier({ getKey: createLocalJWKSet({ keys: [jwk] }), issuer: ISSUER }),
    profiles: memoryProfileStore([person('u1', 'Asha'), person('u2', 'Ravi')]),
  });
});
after(() => closers.forEach((close) => close()));

test('health answers and says whether Supabase is set up', async () => {
  assert.deepEqual((await call('/api/health')).body, { ok: true, service: 'codeverity-api', supabase: true, ai: false, backupAi: null, mail: false });
  const bare = await listen(null);
  assert.equal((await call('/api/health', { url: bare })).body.supabase, false);
});

test('without Supabase, signed-in routes say so instead of pretending', async () => {
  const bare = await listen(null);
  const r = await call('/api/me', { url: bare, token: await token() });
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'auth_not_configured');
});

test('bad tokens are refused', async () => {
  const cases: [string, string | undefined, string][] = [
    ['none', undefined, 'unauthorized'],
    ['garbage', 'not-a-token', 'bad_token'],
    ['another key', await token({ signWith: otherKey }), 'bad_token'],
    ['another project', await token({ iss: 'https://evil.supabase.co/auth/v1' }), 'bad_token'],
    ['another audience', await token({ aud: 'anon' }), 'bad_token'],
    ['expired', await token({ exp: '-1h' }), 'token_expired'],
  ];
  for (const [name, t, code] of cases) {
    const r = await call('/api/me', { token: t });
    assert.equal(r.status, 401, name);
    assert.equal(r.body.error.code, code, name);
  }
});

test('a valid token for an account without a profile is refused', async () => {
  const r = await call('/api/me', { token: await token({ sub: 'ghost' }) });
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'no_profile');
});

test('people read and change only their own profile', async () => {
  const t1 = await token();
  assert.equal((await call('/api/me', { token: t1 })).body.user.fullName, 'Asha');
  const saved = await call('/api/me', { token: t1, method: 'PATCH', body: { fullName: '  Asha Roy ', explainLanguage: 'bn' } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.user.fullName, 'Asha Roy');
  assert.equal(saved.body.user.explainLanguage, 'bn');
  assert.equal(saved.body.user.email, 'asha@example.com');
  assert.equal((await call('/api/me', { token: await token({ sub: 'u2' }) })).body.user.fullName, 'Ravi');
});

test('invalid profile changes are refused, including making yourself an admin', async () => {
  const t = await token({ sub: 'u2' });
  const bad = [{ role: 'admin' }, { id: 'u1' }, { fullName: '   ' }, { fullName: 'x'.repeat(81) }, { explainLevel: 'guru' }, { bio: 5 }, {}];
  for (const body of bad) {
    assert.equal((await call('/api/me', { token: t, method: 'PATCH', body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('/api/me', { token: t })).body.user.role, 'user');
});

test('broken JSON, unknown routes and oversized bodies get clear errors', async () => {
  const t = await token();
  assert.equal((await call('/api/me', { token: t, method: 'PATCH', raw: '{oops' })).body.error.code, 'bad_json');
  assert.equal((await call('/api/nope')).status, 404);
  assert.equal((await call('/api/me', { token: t, method: 'PATCH', body: { bio: 'x'.repeat(300_000) } })).status, 413);
});

test('only the web app origin is allowed by CORS', async () => {
  const origin = async (o: string) => (await fetch(`${base}/api/health`, { headers: { origin: o } })).headers.get('access-control-allow-origin');
  assert.equal(await origin(config.clientOrigins[0]), config.clientOrigins[0]);
  assert.equal(await origin('https://evil.example'), null);
});

test('too many requests are slowed down, but health checks are not', async () => {
  const url = await listen(null, { requestsPerMinute: 3 });
  const statuses = [];
  for (let i = 0; i < 4; i++) statuses.push((await call('/api/me', { url })).status);
  assert.deepEqual(statuses, [503, 503, 503, 429]);
  // Somebody else at the same address is not held up, but made-up logins end at the address's limit.
  const as = async (login: string) => (await fetch(`${url}/api/me`, { headers: { authorization: `Bearer ${login}` } })).status;
  for (const expected of [503, 503, 503, 429]) assert.equal(await as('asha'), expected);
  assert.equal(await as('ravi'), 503);
  const flood: number[] = [];
  for (let i = 0; i < 25; i += 1) flood.push(await as(`made-up-${i}`));
  assert.equal(flood.filter((s) => s === 503).length, 21); // 30 for the address, 9 were used above
  assert.equal((await call('/api/health', { url })).status, 200);
});
