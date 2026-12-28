import { createRemoteJWKSet, errors as joseErrors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { HttpError } from './errors.ts';
import { orElse, type Tables } from './tables.ts';

// Who is calling, as proven by a Supabase access token.
// sessionId names the sign-in on one device. aal2: the second step was done too.
export type TokenUser = { id: string; email: string; sessionId?: string; aal?: string };
export type VerifyToken = (token: string) => Promise<TokenUser>;

// Checks the token's signature against the project's public keys, plus issuer, audience and expiry.
export function createTokenVerifier(opts: { getKey: JWTVerifyGetKey; issuer: string }): VerifyToken {
  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, opts.getKey, {
        issuer: opts.issuer,
        audience: 'authenticated',
        clockTolerance: 5,
      });
      if (!payload.sub) throw new HttpError(401, 'bad_token', 'Invalid sign-in token');
      return { id: payload.sub, email: typeof payload.email === 'string' ? payload.email : '', ...(typeof payload.session_id === 'string' && { sessionId: payload.session_id }), ...(typeof payload.aal === 'string' && { aal: payload.aal }) };
    } catch (err) {
      if (err instanceof HttpError) throw err;
      if (err instanceof joseErrors.JWTExpired) throw new HttpError(401, 'token_expired', 'Your sign-in has expired');
      // Supabase being unreachable is not the visitor's fault, so it must not look like a bad token.
      if (err instanceof joseErrors.JWKSTimeout || err instanceof TypeError) {
        throw new HttpError(503, 'auth_unavailable', 'The sign-in service cannot be reached right now');
      }
      throw new HttpError(401, 'bad_token', 'Invalid sign-in token');
    }
  };
}

export function supabaseTokenVerifier(supabaseUrl: string): VerifyToken {
  return createTokenVerifier({
    getKey: createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`)),
    issuer: `${supabaseUrl}/auth/v1`,
  });
}

// A token stays valid for up to an hour after its session was ended, and it is given out before the
// second step of signing in. Both are looked up here, at most every half minute for each device.
export type SessionGate = (who: TokenUser) => Promise<void>;
const REMEMBER = 30_000;
export function createSessionGate(tables: Tables, now = Date.now): SessionGate & { forget(sessionId: string): void } {
  const known = new Map<string, { at: number; state: { mfa: boolean; ended: boolean } }>();
  const gate = async ({ id, sessionId, aal }: TokenUser) => {
    if (!sessionId) return;
    let found = known.get(sessionId);
    if (!found || now() - found.at > REMEMBER) {
      if (known.size > 20_000) known.clear();
      found = { at: now(), state: await orElse(tables.call('session_state', { who: id, session: sessionId }), { mfa: false, ended: false }) };
      known.set(sessionId, found);
    }
    if (found.state.ended) throw new HttpError(401, 'session_ended', 'This device was signed out. Please sign in again.');
    if (found.state.mfa && aal !== 'aal2') throw new HttpError(401, 'mfa_needed', 'Enter the code from your authenticator app to finish signing in.');
  };
  return Object.assign(gate, { forget: (sessionId: string) => { known.delete(sessionId); } });
}

export function bearerToken(header: string | undefined): string | null {
  return /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1] ?? null;
}
