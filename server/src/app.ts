import cors from 'cors';
import express from 'express';
import { createHash } from 'node:crypto';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { config as defaultConfig, type Config } from './config.ts';
import { errorHandler, HttpError, notFound } from './errors.ts';
import type { AdminStore } from './admin.ts';
import type { Github } from './github.ts';
import { adminRouter } from './routes/admin.ts';
import { communityRouter } from './routes/community.ts';
import { photoRoute } from './routes/toolbox.ts';
import { largeStudioRoutes } from './routes/studio.ts';
import type { Starter } from './starter.ts';
import type { Checker } from './analysis/checker.ts';
import type { Reviewer } from './ai/reviewer.ts';
import { requireAuth, type AuthDeps } from './middleware.ts';
import type { Ai } from './ai/gemini.ts';
import type { Hub } from './connections.ts';
import type { Forges } from './forges.ts';
import { requireKey } from './keys.ts';
import { createLimiter } from './limits.ts';
import type { Notices } from './notices.ts';
import type { PackageCheck } from './packages.ts';
import type { Push } from './push.ts';
import type { Tables } from './tables.ts';
import { connectionsRouter, hooksRouter, type Google } from './routes/connections.ts';
import { publicRouter } from './routes/public.ts';
import type { LiveRooms } from './live.ts';
import type { ReviewStore } from './reviews.ts';
import type { TeamStore } from './teams.ts';
import { meRouter } from './routes/me.ts';
import { reviewsRouter } from './routes/reviews.ts';
import { sharedRouter } from './routes/shared.ts';
import { teamsRouter } from './routes/teams.ts';

export type AppDeps = {
  auth: AuthDeps; reviews?: ReviewStore | null; checker?: Checker | null; reviewer?: Reviewer | null; teams?: TeamStore | null; live?: LiveRooms | null; github?: Github | null; admin?: AdminStore | null; mail?: boolean;
  ai?: Ai | null; tables?: Tables | null; notices?: Notices | null; push?: Push | null; packages?: PackageCheck | null; forges?: Forges | null; hub?: Hub | null; google?: Google | null; starter?: Starter | null;
  forgetSession?: (id: string) => void; removeAccount?: ((id: string) => Promise<void>) | null;
};

export function createApp(deps: AppDeps, config: Config = defaultConfig) {
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', config.trustProxy);

  app.use(helmet());
  app.use(cors({ origin: config.clientOrigins }));

  // Before the rate limit, so uptime checks are never refused. "supabase" says whether the keys
  // are set, not that the database answered.
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'codeverity-api', supabase: Boolean(deps.auth), ai: Boolean(deps.reviewer), mail: Boolean(deps.mail), backupAi: deps.ai?.state?.().some((m) => m.backup) ? config.backupAiName || 'a second AI service' : null });
  });

  // Each login has its own allowance, because a whole class can share one address. The login is not
  // checked yet at this point, so the address has a limit too: made-up logins do not get around it.
  const address = (req: express.Request) => ipKeyGenerator(req.ip ?? '');
  const perMinute = (limit: number, keyGenerator: (req: express.Request) => string) => rateLimit({
    windowMs: 60_000,
    limit,
    keyGenerator,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'too_many_requests', 'Too many requests. Please wait a minute.')),
  });
  app.use(perMinute(config.requestsPerMinute * 10, address));
  app.use(perMinute(config.requestsPerMinute, (req) => (req.headers.authorization ? createHash('sha256').update(req.headers.authorization).digest('base64') : address(req))));
  const { auth, reviews = null, checker = null, reviewer = null, teams = null, live = null, github = null, admin = null, ai = null, tables = null, notices = null, push = null, packages = null, forges = null, hub = null, google = null, starter = null } = deps;
  const guard = requireAuth(auth);
  const limiter = createLimiter(tables, config.aiRequestsPerDay);
  const profiles = auth?.profiles ?? null;
  const connected = { tables, hub, forges, reviews, checker, profiles };
  const forReviews = { store: reviews, checker, reviewer, ai, teams, github, forges, hub, tables, notices, packages, limiter };
  // Before the small body limit below: they read their own, larger bodies, after checking who is asking.
  app.use('/api/hooks', hooksRouter({ ...connected, box: hub?.box ?? null, aiOn: Boolean(reviewer) }));
  app.use('/api/reviews', reviewsRouter({ ...forReviews, guard }, config));
  app.use('/api/v1/reviews', reviewsRouter({ ...forReviews, guard: requireKey(auth, tables) }, config, true));
  app.post('/api/me/tools/photo', ...photoRoute({ ai, limiter, reviews, tables }, guard));
  const large = express.Router();
  largeStudioRoutes(large, { tables, ai, checker, limiter }, guard);
  app.use('/api/me', large);
  app.use(express.json({ limit: '256kb' }));

  app.use('/api/shared', sharedRouter(reviews));
  app.use('/api/public', publicRouter({ tables, reviews, profiles, aiPerDay: config.aiRequestsPerDay }));
  app.use('/api/me', meRouter(auth, { tables, reviews, teams, ai, checker, limiter, push, mail: Boolean(deps.mail), forgetSession: deps.forgetSession, removeAccount: deps.removeAccount ?? null }));
  app.use('/api/community', communityRouter({ guard, tables, reviews, profiles, notices, limiter, starter }));
  app.use('/api/teams', teamsRouter({ auth, teams, reviews, live, tables, ai, limiter, notices }));
  app.use('/api/connections', connectionsRouter({ ...connected, guard, teams, notices, limiter, google, appUrl: config.appUrl, aiOn: Boolean(reviewer) }));
  app.use('/api/admin', adminRouter(auth, admin, { ai: Boolean(reviewer), mail: Boolean(deps.mail), githubToken: Boolean(config.githubToken), connections: Boolean(hub), notifications: Boolean(push), classroom: Boolean(google) }, tables, ai));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
