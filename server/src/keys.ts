// Keys for the public API. A key is shown once, when it is made; only its hash is kept.
import { createHash, randomBytes } from 'node:crypto';
import type { RequestHandler } from 'express';
import { bearerToken } from './auth.ts';
import { HttpError } from './errors.ts';
import type { AuthDeps, CurrentUser } from './middleware.ts';
import type { Tables } from './tables.ts';

export type KeyRow = { id: string; user_id: string; name: string; start: string; hash: string; used_at: string | null; created_at: string };
const hash = (key: string) => createHash('sha256').update(key).digest('hex');

export async function makeKey(tables: Tables, userId: string, name: string): Promise<{ key: string; row: KeyRow }> {
  const key = `cv_${randomBytes(30).toString('base64url')}`;
  return { key, row: (await tables.add<KeyRow>('api_keys', { user_id: userId, name, start: key.slice(0, 9), hash: hash(key) }))! };
}

// For the public API only: a key never opens the rest of the server, and a sign-in is not needed.
export function requireKey(auth: AuthDeps, tables: Tables | null): RequestHandler {
  return async (req, res, next) => {
    if (!auth || !tables) throw new HttpError(503, 'auth_not_configured', 'The API is not set up on this server yet');
    const key = bearerToken(req.headers.authorization) ?? '';
    const row = /^cv_[\w-]{40}$/.test(key) ? (await tables.rows<KeyRow>('api_keys', { hash: hash(key) }, { limit: 1 }))[0] : undefined;
    if (!row) throw new HttpError(401, 'bad_key', 'This key does not work. Send "Authorization: Bearer cv_…" with a key from your settings.');
    const profile = await auth.profiles.get(row.user_id);
    if (!profile || profile.suspended) throw new HttpError(403, 'suspended', 'This account cannot use the API');
    // Once a minute is exact enough for "last used".
    if (!row.used_at || Date.now() - Date.parse(row.used_at) > 60_000) void tables.change('api_keys', { id: row.id }, { used_at: new Date().toISOString() }).catch(() => {});
    res.locals.user = { id: row.user_id, email: '', profile } satisfies CurrentUser;
    next();
  };
}
