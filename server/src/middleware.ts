import type { RequestHandler, Response } from 'express';
import { bearerToken, type SessionGate, type VerifyToken } from './auth.ts';
import { HttpError } from './errors.ts';
import type { Profile, ProfileStore } from './profiles.ts';

export type CurrentUser = { id: string; email: string; sessionId?: string; aal?: string; profile: Profile };

// Null while Supabase is not configured: every signed-in route then answers 503.
export type AuthDeps = { verifyToken: VerifyToken; profiles: ProfileStore; gate?: SessionGate } | null;

export function currentUser(res: Response): CurrentUser {
  const user = res.locals.user as CurrentUser | undefined;
  if (!user) throw new HttpError(401, 'unauthorized', 'Please sign in');
  return user;
}

export function requireAuth(deps: AuthDeps): RequestHandler {
  return async (req, res, next) => {
    if (!deps) throw new HttpError(503, 'auth_not_configured', 'Sign-in is not set up on this server yet');
    const token = bearerToken(req.headers.authorization);
    if (!token) throw new HttpError(401, 'unauthorized', 'Please sign in');
    const who = await deps.verifyToken(token);
    await deps.gate?.(who);
    // The sign-up trigger gives every account a profile. A missing one means the account was
    // deleted while its token was still valid, or the database script has not been run.
    const profile = await deps.profiles.get(who.id);
    if (!profile) throw new HttpError(403, 'no_profile', 'This account has no profile');
    if (profile.suspended) throw new HttpError(403, 'suspended', 'This account has been suspended by an admin');
    res.locals.user = { ...who, profile } satisfies CurrentUser;
    next();
  };
}
