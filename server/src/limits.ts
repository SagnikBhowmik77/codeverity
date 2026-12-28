// How much each person may use in a day. The free AI limits are shared by everybody on this server.
import type { Request, RequestHandler, Response } from 'express';
import { HttpError, } from './errors.ts';
import { currentUser } from './middleware.ts';
import { asker } from './ai/meter.ts';
import { orElse, type Tables } from './tables.ts';

export const PLANS = ['free', 'student', 'pro'] as const;
export type Plan = (typeof PLANS)[number];
type What = 'ai' | 'reviews';
export type Usage = { plan: Plan; used: Record<What, number>; most: Record<What, number> };

// ai comes from the settings of the server; the other plans are multiples of it.
export const planLimits = (aiPerDay: number): Record<Plan, Record<What, number>> => ({
  free: { ai: aiPerDay, reviews: 100 }, student: { ai: aiPerDay * 2, reviews: 200 }, pro: { ai: aiPerDay * 5, reviews: 1000 },
});

export interface Limiter {
  usage(userId: string): Promise<Usage>;
  // skip: requests that do not use any of it.
  use(what: What, skip?: (req: Request) => boolean): RequestHandler;
}

export function createLimiter(tables: Tables | null, aiPerDay: number): Limiter {
  const limits = planLimits(aiPerDay);
  const today = () => new Date().toISOString().slice(0, 10);
  // Until the database has been updated the counting happens here, and a restart forgets it.
  const memory = new Map<string, number>();
  // Requests that are still being answered, so many at once cannot slip under the limit.
  const open = new Map<string, number>();

  async function usage(userId: string): Promise<Usage> {
    const [settings, days] = tables ? await Promise.all([
      orElse(tables.rows<{ plan: Plan }>('user_settings', { user_id: userId }, { order: 'updated_at', limit: 1 }), []),
      orElse<{ ai: number; reviews: number }[] | null>(tables.rows('usage_days', { user_id: userId, day: today() }, { order: 'day', limit: 1 }), null),
    ]) : [[], null];
    const plan = settings[0]?.plan ?? 'free';
    const of = (what: What) => (days ? days[0]?.[what] ?? 0 : memory.get(`${userId} ${what} ${today()}`) ?? 0);
    return { plan, used: { ai: of('ai'), reviews: of('reviews') }, most: limits[plan] };
  }
  async function count(userId: string, what: What) {
    const saved = tables && await orElse(tables.call<number | null>('use_one', { who: userId, what, most: 1_000_000 }), null);
    if (saved !== null) return;
    if (memory.size > 50_000) memory.clear();
    const key = `${userId} ${what} ${today()}`;
    memory.set(key, (memory.get(key) ?? 0) + 1);
  }

  return {
    usage,
    use: (what, skip = () => false) => async (req: Request, res: Response, next) => {
      if (skip(req)) return next();
      const me = currentUser(res).id;
      const key = `${me} ${what}`;
      open.set(key, (open.get(key) ?? 0) + 1);
      let settled = false;
      const settle = () => {
        if (settled) return;
        settled = true;
        const left = (open.get(key) ?? 1) - 1;
        if (left) open.set(key, left); else open.delete(key);
      };
      // Only what worked is counted.
      res.once('finish', () => { if (res.statusCode < 400) void count(me, what).catch((err) => console.warn(`[limits] ${err.message}`)).finally(settle); else settle(); });
      res.once('close', settle);
      const { used, most } = await usage(me);
      if (used[what] + open.get(key)! > most[what]) {
        throw what === 'ai'
          ? new HttpError(429, 'ai_share_used', `You have used your ${most.ai} AI requests for today. You can still submit code without the AI review.`)
          : new HttpError(429, 'reviews_used', `You have had ${most.reviews} versions checked today. You can submit more tomorrow.`);
      }
      if (what !== 'ai') return next();
      // Everything the AI is asked from here on is counted for this person, review and tool.
      const reviewId = /\/reviews$/.test(req.baseUrl) && /^[0-9a-f-]{36}$/.test(String(req.params.id ?? '')) ? String(req.params.id) : null;
      const tool = req.path.split('/').filter((p) => p && !/^[0-9a-f-]{36}$/.test(p) && p !== 'tools').join(' ');
      asker.run({ userId: me, reviewId, tool }, () => next());
    },
  };
}
