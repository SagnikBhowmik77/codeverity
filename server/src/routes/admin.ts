import { Router } from 'express';
import { z } from 'zod';
import type { AdminStore } from '../admin.ts';
import { HttpError } from '../errors.ts';
import type { Ai } from '../ai/gemini.ts';
import { PLANS } from '../limits.ts';
import { spending } from '../spending.ts';
import { orElse, type Tables } from '../tables.ts';
import { currentUser, requireAuth, type AuthDeps } from '../middleware.ts';

const PAGE = 25;
const query = z.object({ search: z.string().trim().max(100).default(''), page: z.coerce.number().int().min(1).max(10_000).default(1) });
const change = z.union([z.strictObject({ suspended: z.boolean() }), z.strictObject({ role: z.enum(['user', 'admin']) })]);
const planChange = z.strictObject({ plan: z.enum(PLANS) });

// Figures and accounts. Admins cannot read anybody's code here.
export function adminRouter(auth: AuthDeps, admin: AdminStore | null, services: Record<string, boolean>, tables: Tables | null, ai: Ai | null = null) {
  const router = Router();
  router.use(requireAuth(auth));
  router.use((_req, res, next) => {
    if (currentUser(res).profile.role !== 'admin') throw new HttpError(403, 'not_admin', 'This page is for admins');
    next(admin ? undefined : new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'));
  });

  router.get('/stats', async (_req, res) => { res.json({ stats: await admin!.stats(), services }); });

  // What the AI costs, per person and review, and which models can answer now.
  router.get('/ai', async (req, res) => {
    const days = z.coerce.number().pipe(z.union([z.literal(7), z.literal(30), z.literal(90)])).safeParse(req.query.days ?? 30);
    if (!days.success) throw new HttpError(400, 'invalid', 'Choose 7, 30 or 90 days');
    res.json({ use: await spending(tables, days.data), models: ai?.state?.() ?? [] });
  });

  router.get('/people', async (req, res) => {
    const q = query.safeParse(req.query);
    if (!q.success) throw new HttpError(400, 'invalid', 'That search is not valid');
    res.json({ ...(await admin!.people(q.data.search, PAGE, (q.data.page - 1) * PAGE)), pageSize: PAGE });
  });

  // Which plan somebody has. No money changes hands here: an admin gives a plan out.
  router.get('/plans', async (_req, res) => {
    const rows = tables ? await orElse(tables.rows<{ user_id: string; plan: string }>('user_settings', { plan: ['student', 'pro'] }, { order: 'updated_at', limit: 1000 }), []) : [];
    res.json({ plans: Object.fromEntries(rows.map((r) => [r.user_id, r.plan])) });
  });
  router.put('/people/:id/plan', async (req, res) => {
    const wanted = planChange.safeParse(req.body ?? {});
    if (!wanted.success || !tables || !z.uuid().safeParse(req.params.id).success) throw new HttpError(400, 'invalid', 'Choose one of the plans');
    await tables.add('user_settings', { user_id: req.params.id, plan: wanted.data.plan, updated_at: new Date().toISOString() }, { on: 'user_id' });
    console.log(`[admin] ${currentUser(res).id} set the plan ${wanted.data.plan} for ${req.params.id}`);
    res.status(204).end();
  });

  router.patch('/people/:id', async (req, res) => {
    const wanted = change.safeParse(req.body ?? {});
    if (!wanted.success) throw new HttpError(400, 'invalid', 'Change either the role or whether the account is suspended');
    // So there is always an admin left who can undo things.
    if (req.params.id === currentUser(res).id) throw new HttpError(409, 'yourself', 'You cannot change your own account here');
    if (!z.uuid().safeParse(req.params.id).success || !(await admin!.change(req.params.id, wanted.data))) throw new HttpError(404, 'no_person', 'That account does not exist');
    console.log(`[admin] ${currentUser(res).id} set ${JSON.stringify(wanted.data)} for ${req.params.id}`);
    res.status(204).end();
  });
  return router;
}
