// Work before and beside a review: your own reviewers, plans and checklists, checking while you
// type, the quick look before a deadline, spreadsheets, saved comments, and your own AI use.
import express, { type RequestHandler, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { Ai } from '../ai/gemini.ts';
import { edgesQuestion, planQuestion, sheetQuestion, tasksQuestion } from '../ai/planning.ts';
import { styleSchema } from '../ai/style.ts';
import { cut, plain, said } from '../ai/toolkit.ts';
import { quickCheck } from '../analysis/quick.ts';
import { checkSheet, type Cell } from '../analysis/sheet.ts';
import type { Checker } from '../analysis/checker.ts';
import { HttpError } from '../errors.ts';
import { languageOf } from '../languages.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import type { MaskedSecret } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import { orElse, type Row, type Tables } from '../tables.ts';
import { spending } from '../spending.ts';
import { explained, sentFiles } from './reviews.ts';

export type StudioDeps = { tables: Tables | null; ai: Ai | null; checker: Checker | null; limiter: Limiter };
type Saved = { id: string; kind: 'plan' | 'tasks' | 'edges'; title: string; data: Row; created_at: string; updated_at: string };
type Bank = { id: string; body: string; category: string; used: number; created_at: string };
const MAX = { reviewers: 12, plans: 60, bank: 300, cells: 20_000, explained: 60_000 };

const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
  return parsed.data;
};
const me = (res: Response) => currentUser(res).id;
const wordingOf = (res: Response) => { const { explainLevel: level, explainLanguage: language } = currentUser(res).profile; return { level, language }; };
const asked = <T>(work: Promise<T>): Promise<T> => work.catch((err) => { throw explained(err); });
const often = (limit: number, words: string): RequestHandler => rateLimit({ windowMs: 60_000, limit, keyGenerator: (_req, res) => me(res as Response), standardHeaders: 'draft-8', legacyHeaders: false, handler: (_req, _res, next) => next(new HttpError(429, 'too_many_requests', words)) });
const squash = (s: string) => s.toLowerCase().replace(/[“”„"'’`*_]/g, '').replace(/\s+/g, ' ').trim();
// Only words that really stand in the text count as a quote.
const quoted = (text: string, quote: string) => { const q = squash(quote); return q.length >= 3 && squash(text).includes(q) ? cut(quote, 400) : ''; };

export function maskAll(sent: { fileName: string; content: string }[]) {
  const secrets: MaskedSecret[] = [];
  const files = sent.map((f) => { const m = maskSecrets(f.content); secrets.push(...m.found.map((s) => ({ fileName: f.fileName, ...s }))); return { fileName: f.fileName, language: languageOf(f.fileName)!, content: m.code }; });
  return { files, secrets };
}

// These read more than the small limit allows, so app.ts puts them before it. The login is checked first.
export function largeStudioRoutes(router: Router, d: StudioDeps, guard: RequestHandler) {
  const checker = () => { if (!d.checker) throw new HttpError(503, 'db_not_configured', 'Checking code is not set up on this server yet'); return d.checker; };

  // Nothing is saved. The AI is not asked.
  router.post('/tools/quick', guard, often(20, 'You are checking very quickly. Please wait a minute.'), express.json({ limit: '6mb' }), async (req, res) => {
    const { files: sent, wanted } = parse(z.strictObject({ files: sentFiles, wanted: z.array(plain(120)).max(20).default([]) }), req.body);
    const { files, secrets } = maskAll(sent);
    const analysis = await checker().analyse(files, secrets);
    res.json({ score: analysis.report.score, checks: quickCheck(files, analysis, secrets, wanted.filter(Boolean)) });
  });
  router.post('/tools/live', guard, often(60, 'Too many checks in one minute. They go on by themselves in a moment.'), express.json({ limit: '300kb' }), async (req, res) => {
    const sent = parse(z.strictObject({ fileName: z.string().max(260), content: z.string().max(60_000, 'Live checking is for files of up to 60,000 characters. Submit larger ones.') }), req.body);
    if (!languageOf(sent.fileName)) throw new HttpError(400, 'invalid', 'Not a supported kind of file');
    if (!sent.content.trim()) return void res.json({ score: null, findings: [] });
    const { files, secrets } = maskAll([{ ...sent, content: sent.content.replace(/\r\n?/g, '\n') }]);
    const { findings, report } = await checker().analyse(files, secrets);
    res.json({ score: report.score, findings: findings.slice(0, 80).map(({ line, severity, category, issue, explanation, suggestedFix }) => ({ line, severity, category, issue, explanation, suggestedFix })) });
  });

  // ── spreadsheets: the browser opens the file and sends the cells ──
  const value = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);
  const sheetBody = z.strictObject({
    name: plain(160).default(''), ai: z.boolean().default(false),
    cells: z.array(z.strictObject({ sheet: z.string().max(60), ref: z.string().regex(/^[A-Z]{1,3}\d{1,7}$/), f: z.string().max(8000).optional(), v: value })).min(1, 'This sheet is empty').max(MAX.cells, `A file can have at most ${MAX.cells.toLocaleString('en')} filled cells`),
  });
  router.post('/tools/sheet', guard, often(20, 'You are checking very quickly. Please wait a minute.'), express.json({ limit: '4mb' }), d.limiter.use('ai', (req) => req.body?.ai !== true), async (req, res) => {
    const { name, cells, ai } = parse(sheetBody, req.body);
    const report = checkSheet(cells as Cell[]);
    if (!ai) return void res.json({ report });
    if (!d.ai) throw new HttpError(503, 'not_configured', 'The AI is not set up on this server yet');
    if (!report.formulas) throw new HttpError(409, 'nothing_here', 'There are no formulas in this file');
    // Formulas first, then the labels and numbers around them, as many as fit.
    const line = (c: Cell) => `${c.sheet}!${c.ref}: ${c.f ? `=${c.f} => ${JSON.stringify(c.v)}` : JSON.stringify(typeof c.v === 'string' ? c.v.slice(0, 120) : c.v)}`;
    let room = MAX.explained;
    const chosen = new Set([...cells.filter((c) => c.f), ...cells.filter((c) => !c.f)].filter((c) => (room -= line(c as Cell).length + 1) > 0));
    const { data, model } = await asked(d.ai.ask(sheetQuestion(name, maskSecrets(cells.filter((c) => chosen.has(c)).map((c) => line(c as Cell)).join('\n')).code, report.hits.slice(0, 40).map((h) => `${h.sheet}!${h.ref}: ${h.title}`).join('\n'), wordingOf(res))));
    const byName = new Map(cells.map((c) => [`${c.sheet}!${c.ref}`.toLowerCase(), c]));
    const items = data.items.flatMap((i) => { const c = byName.get(i.cell.replace(/['$]/g, '').trim().toLowerCase()); return c && i.issue.trim() ? [{ sheet: c.sheet, ref: c.ref, formula: c.f ? `=${c.f}`.slice(0, 300) : String(c.v).slice(0, 100), issue: cut(i.issue, 300), why: cut(i.why, 900), better: cut(i.better, 1200) }] : []; }).slice(0, 10);
    res.json({ report, ai: { model, summary: cut(data.summary, 1200), items, dropped: data.items.length - items.length, partial: chosen.size < cells.length } });
  });
}

export function addStudioRoutes(router: Router, d: StudioDeps) {
  const t = () => { if (!d.tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return d.tables; };
  const idOf = (v: unknown, what: string) => { if (!z.uuid().safeParse(v).success) throw new HttpError(404, 'not_found', `${what} does not exist`); return v as string; };

  // ── reviewers of your own ──
  type Reviewer = { id: string; name: string; style: Row; created_at: string };
  const reviewer = (r: Reviewer) => ({ id: r.id, ...r.style, name: r.name });
  const named = styleSchema.refine((s) => s.name !== '', 'Give your reviewer a name');
  router.get('/reviewers', async (_req, res) => { res.json({ reviewers: (await orElse(t().rows<Reviewer>('reviewers', { user_id: me(res) }, { limit: MAX.reviewers }), [])).map(reviewer) }); });
  router.post('/reviewers', async (req, res) => {
    const { name, ...style } = parse(named, req.body);
    if ((await t().count('reviewers', { user_id: me(res) })) >= MAX.reviewers) throw new HttpError(409, 'too_many', `You can keep at most ${MAX.reviewers} reviewers`);
    res.status(201).json({ reviewer: reviewer((await t().add<Reviewer>('reviewers', { user_id: me(res), name, style }))!) });
  });
  router.put('/reviewers/:id', async (req, res) => {
    const { name, ...style } = parse(named, req.body);
    const [row] = await t().change<Reviewer>('reviewers', { id: idOf(req.params.id, 'That reviewer'), user_id: me(res) }, { name, style });
    if (!row) throw new HttpError(404, 'not_found', 'That reviewer does not exist');
    res.json({ reviewer: reviewer(row) });
  });
  router.delete('/reviewers/:id', async (req, res) => { await t().remove('reviewers', { id: idOf(req.params.id, 'That reviewer'), user_id: me(res) }); res.status(204).end(); });

  // ── plans, tasks, tricky inputs ──
  const shown = (p: Saved) => ({ id: p.id, kind: p.kind, title: p.title, createdAt: p.created_at, ...p.data });
  router.get('/plans', async (_req, res) => { res.json({ plans: (await orElse(t().rows<Saved>('plans', { user_id: me(res) }, { limit: MAX.plans }), [])).map(shown) }); });
  router.post('/plans', (_req, _res, next) => { next(d.ai ? undefined : new HttpError(503, 'not_configured', 'The AI is not set up on this server yet')); }, d.limiter.use('ai'), async (req, res) => {
    const { kind, text: sent } = parse(z.strictObject({ kind: z.enum(['plan', 'tasks', 'edges']), text: said(20_000).refine((s) => s.length >= 30, 'Write a little more, so there is something to work with') }), req.body);
    const text = maskSecrets(sent.replace(/\r\n?/g, '\n')).code;
    const w = wordingOf(res);
    let title: string;
    let data: Row;
    if (kind === 'plan') {
      const a = await asked(d.ai!.ask(planQuestion(text, w)));
      title = text.split('\n').find((l) => l.trim())!.replace(/^[#\s*-]+/, '').split(/(?<=[.!?])\s/)[0].slice(0, 100); // the first sentence says what it is about
      data = { model: a.model, summary: cut(a.data.summary, 1200), ready: a.data.ready, good: a.data.good.map((s) => cut(s, 400)).slice(0, 4), questions: a.data.questions.map((s) => cut(s, 400)).slice(0, 5), steps: a.data.steps.map((s) => cut(s, 400)).slice(0, 8), simpler: cut(a.data.simpler, 1200),
        // A point with made-up words is still about something the plan leaves out.
        points: a.data.points.filter((p) => p.problem.trim()).slice(0, 8).map((p) => ({ quote: quoted(text, p.quote), weight: p.weight, problem: cut(p.problem, 400), why: cut(p.why, 800), better: cut(p.better, 1200) })) };
    } else if (kind === 'tasks') {
      const a = await asked(d.ai!.ask(tasksQuestion(text, w)));
      title = a.data.title;
      let left = 40;
      const groups = a.data.groups.slice(0, 8).map((g) => ({ title: cut(g.title, 120), tasks: g.tasks.filter((x) => x.text.trim()).slice(0, left).map((x) => { left -= 1; return { text: cut(x.text, 400), quote: quoted(text, x.quote), size: x.size, done: cut(x.done, 400) }; }) })).filter((g) => g.tasks.length);
      if (!groups.length) throw new HttpError(422, 'no_tasks', 'No tasks were found in this text. Is it the description of a project?');
      data = { model: a.model, groups, unclear: a.data.unclear.filter((u) => u.question.trim()).slice(0, 6).map((u) => ({ quote: quoted(text, u.quote), question: cut(u.question, 400) })) };
    } else {
      const a = await asked(d.ai!.ask(edgesQuestion(text, w)));
      title = a.data.title;
      const seen = new Set<string>();
      data = { model: a.model, first: cut(a.data.first, 600), cases: a.data.cases.filter((c) => c.input.trim() && !seen.has(squash(c.input)) && seen.add(squash(c.input))).slice(0, 16).map((c) => ({ input: cut(c.input, 400), kind: c.kind, why: cut(c.why, 600), expect: cut(c.expect, 600), risk: c.risk })) };
      if (!(data.cases as unknown[]).length) throw new HttpError(503, 'ai_unreadable', 'The AI could not give a complete answer. Please try again.');
    }
    const full = { ...data, text, ticked: [] };
    // Without room or without the newest tables the answer is still worth showing.
    const room = d.tables && (await orElse(t().count('plans', { user_id: me(res) }), MAX.plans)) < MAX.plans;
    const saved = room ? await t().add<Saved>('plans', { user_id: me(res), kind, title: cut(title, 160) || 'Untitled', data: full }) : null;
    res.status(201).json({ plan: saved ? shown(saved) : { id: null, kind, title: cut(title, 160), createdAt: new Date().toISOString(), ...full } });
  });
  // Ticks are the numbers of tasks or cases, counted through all groups.
  router.patch('/plans/:id', async (req, res) => {
    const { ticked } = parse(z.strictObject({ ticked: z.array(z.int().min(0).max(60)).max(60) }), req.body);
    const id = idOf(req.params.id, 'That plan');
    const [row] = await t().rows<Saved>('plans', { id, user_id: me(res) }, { limit: 1 });
    if (!row) throw new HttpError(404, 'not_found', 'That plan does not exist');
    await t().change('plans', { id, user_id: me(res) }, { data: { ...row.data, ticked: [...new Set(ticked)] }, updated_at: new Date().toISOString() });
    res.status(204).end();
  });
  router.delete('/plans/:id', async (req, res) => { await t().remove('plans', { id: idOf(req.params.id, 'That plan'), user_id: me(res) }); res.status(204).end(); });

  // ── your best comments ──
  const comment = (b: Bank) => ({ id: b.id, body: b.body, category: b.category, used: b.used });
  router.get('/feedback', async (_req, res) => { res.json({ comments: (await orElse(t().rows<Bank>('feedback_bank', { user_id: me(res) }, { order: 'used', limit: MAX.bank }), [])).map(comment) }); });
  router.post('/feedback', async (req, res) => {
    const c = parse(z.strictObject({ body: said(2000), category: plain(40).default('') }), req.body);
    if ((await t().count('feedback_bank', { user_id: me(res) })) >= MAX.bank) throw new HttpError(409, 'too_many', `You can keep at most ${MAX.bank} comments`);
    const body = maskSecrets(c.body).code;
    const [same] = await t().rows<Bank>('feedback_bank', { user_id: me(res), body }, { limit: 1 });
    res.status(201).json({ comment: comment(same ?? (await t().add<Bank>('feedback_bank', { user_id: me(res), body, category: c.category }))!) });
  });
  router.post('/feedback/:id/used', async (req, res) => {
    const id = idOf(req.params.id, 'That comment');
    const [row] = await t().rows<Bank>('feedback_bank', { id, user_id: me(res) }, { limit: 1 });
    if (row) await t().change('feedback_bank', { id, user_id: me(res) }, { used: row.used + 1 });
    res.status(204).end();
  });
  router.delete('/feedback/:id', async (req, res) => { await t().remove('feedback_bank', { id: idOf(req.params.id, 'That comment'), user_id: me(res) }); res.status(204).end(); });

  router.get('/ai-use', async (_req, res) => { res.json({ use: await spending(d.tables, 30, me(res)) }); });
}
