// Everything that belongs to one person: progress, practice, snippets, devices, keys and settings.
import type { RequestHandler, Response, Router } from 'express';
import { z } from 'zod';
import type { Ai } from '../ai/gemini.ts';
import { readingQuestion } from '../ai/tools.ts';
import type { Checker } from '../analysis/checker.ts';
import { CHALLENGES, challengesOf } from '../challenges.ts';
import { HttpError } from '../errors.ts';
import { makeKey, type KeyRow } from '../keys.ts';
import { LANGUAGES } from '../languages.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import { activityOf, badges, GRADES, nextTime, record, skills, streak, understanding } from '../progress.ts';
import { isPushService, type Push } from '../push.ts';
import type { ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import type { Row, Tables } from '../tables.ts';
import { orElse } from '../tables.ts';
import type { TeamStore } from '../teams.ts';
import { explained, plain } from './reviews.ts';
import { addStudioRoutes } from './studio.ts';
import { addToolbox } from './toolbox.ts';

export type PeopleDeps = {
  tables: Tables | null; reviews: ReviewStore | null; teams: TeamStore | null; ai: Ai | null; checker: Checker | null; limiter: Limiter; push: Push | null; mail: boolean;
  forgetSession?: (id: string) => void;
  // Deletes the account and everything that belongs to it.
  removeAccount: ((id: string) => Promise<void>) | null;
};
export type Settings = { user_id: string; plan: string; weekly_email: boolean; weekly_sent_at: string | null; handle: string | null; portfolio: Portfolio; tour_done: boolean };
export type Portfolio = { on?: boolean; headline?: string; link?: string; projects?: string[] };
type Card = { id: string; review_id: string; finding_id: string; front: Row; back: Row; topic: string; step: number; due_at: string };
type Snippet = { id: string; user_id: string; team_id: string | null; title: string; language: string; code: string; note: string; created_at: string };

const MAX = { keys: 10, snippets: 500, devices: 10, schedules: 10, cards: 1000 };
const needed = (what: string) => new HttpError(503, 'not_configured', `${what} is not set up on this server yet`);
const NEW_CARDS = 20; // shown at once

export function addPeopleRoutes(router: Router, d: PeopleDeps) {
  const t = () => { if (!d.tables) throw needed('The database'); return d.tables; };
  const store = () => { if (!d.reviews) throw needed('The database'); return d.reviews; };
  const me = (res: Response) => currentUser(res).id;
  const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
    return parsed.data;
  };
  const idOf = (value: unknown, what: string) => { if (!z.uuid().safeParse(value).success) throw new HttpError(404, 'not_found', `${what} does not exist`); return value as string; };
  const settingsOf = async (id: string): Promise<Settings> => (await orElse(t().rows<Settings>('user_settings', { user_id: id }, { order: 'updated_at', limit: 1 }), []))[0]
    ?? { user_id: id, plan: 'free', weekly_email: false, weekly_sent_at: null, handle: null, portfolio: {}, tour_done: false };

  // ── settings ──
  router.get('/settings', async (_req, res) => {
    const [s, usage] = await Promise.all([settingsOf(me(res)), d.limiter.usage(me(res))]);
    // Whether db/004_everything.sql to db/006_studio.sql have been run, so the page can say why
    // something is missing.
    const ready = await Promise.all([t().count('user_settings', { user_id: me(res) }), t().count('bug_hunts', { user_id: me(res) }), t().count('plans', { user_id: me(res) })]).then(() => true, () => false);
    res.json({ settings: { weeklyEmail: s.weekly_email, handle: s.handle, portfolio: s.portfolio, tourDone: s.tour_done }, usage, can: { mail: d.mail, push: d.push?.publicKey ?? null, database: ready, removeAccount: Boolean(d.removeAccount) } });
  });
  router.patch('/settings', async (req, res) => {
    const wanted = parse(z.strictObject({
      weeklyEmail: z.boolean(), tourDone: z.boolean(),
      handle: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{2,29}$/, 'Use 3 to 30 small letters, digits or dashes').nullable(),
      portfolio: z.strictObject({ on: z.boolean(), headline: plain(160), link: z.union([z.literal(''), z.url({ protocol: /^https$/, message: 'The link has to start with https://' }).max(200)]), projects: z.array(z.uuid()).max(12) }),
    }).partial(), req.body);
    const old = await settingsOf(me(res));
    const handle = wanted.handle === undefined ? old.handle : wanted.handle;
    if ((wanted.portfolio ?? old.portfolio).on && !handle) throw new HttpError(400, 'invalid', 'Choose an address for your page first');
    await t().add('user_settings', {
      user_id: me(res), updated_at: new Date().toISOString(),
      ...(wanted.tourDone !== undefined && { tour_done: wanted.tourDone }), ...(wanted.handle !== undefined && { handle: wanted.handle }), ...(wanted.portfolio && { portfolio: wanted.portfolio }),
      // The first email comes a week after it was turned on.
      ...(wanted.weeklyEmail !== undefined && { weekly_email: wanted.weeklyEmail, ...(wanted.weeklyEmail && !old.weekly_email && { weekly_sent_at: new Date().toISOString() }) }),
    }, { on: 'user_id' }).catch((err) => { throw err instanceof HttpError && err.code === 'taken' ? new HttpError(409, 'taken', 'Somebody else already has that address') : err; });
    res.status(204).end();
  });

  // ── progress ──
  router.get('/progress', async (req, res) => {
    const offset = Math.max(-840, Math.min(840, Number(req.query.offset) || 0));
    const [digests, list, due] = await Promise.all([store().digests({ userId: me(res) }), activityOf(d.tables, me(res)), orElse(t().count('revision_cards', { user_id: me(res), due_at: { before: new Date().toISOString() } }), 0)]);
    const run = streak([...digests.map((x) => x.createdAt), ...list.map((a) => a.created_at)], offset);
    // Older scores next to newer ones, to see whether understanding keeps up with the code.
    res.json({
      understanding: understanding(list), code: digests.length ? Math.round(digests.slice(0, 5).reduce((n, x) => n + x.score, 0) / Math.min(5, digests.length)) : null,
      streak: run, badges: badges(digests, list, run.longest), skills: skills(digests, list), due,
      recent: list.slice(0, 20).map((a) => ({ id: a.id, kind: a.kind, reviewId: a.review_id, topic: a.topic, points: a.points, createdAt: a.created_at })),
    });
  });
  // How versions of a project followed each other, and what was learned in between.
  router.get('/replay/:project', async (req, res) => {
    const id = idOf(req.params.project, 'That project');
    const [digests, list] = await Promise.all([store().digests({ userId: me(res) }), activityOf(d.tables, me(res))]);
    const mine = digests.filter((x) => x.project.id === id).reverse();
    if (!mine.length) throw new HttpError(404, 'not_found', 'That project has no checked versions');
    res.json({ project: mine[0].project.name, versions: mine.map((x) => ({ id: x.id, createdAt: x.createdAt, score: x.score, codeLines: x.codeLines, findings: x.findings.filter((f) => f.severity !== 'info').map(({ issue, severity, category, fileName, line }) => ({ issue, severity, category, fileName, line })), did: list.filter((a) => a.review_id === x.id).map((a) => ({ kind: a.kind, points: a.points })) })) });
  });

  // ── daily challenge and reading ──
  router.get('/challenges', async (_req, res) => {
    const day = new Date().toISOString().slice(0, 10);
    const done = (await activityOf(d.tables, me(res), 200)).filter((a) => a.kind === 'challenge' && a.points === 1 && a.created_at.slice(0, 10) === day).map((a) => a.data.id);
    res.json({ day, challenges: challengesOf(day).map((c) => ({ ...c, done: done.includes(c.id) })) });
  });
  router.get('/challenges/:id/solution', (req, res) => {
    const c = [...CHALLENGES.python, ...CHALLENGES.javascript].find((x) => x.id === req.params.id);
    if (!c) throw new HttpError(404, 'not_found', 'That challenge does not exist');
    res.json({ solution: c.solution });
  });
  // The browser runs the tests, so it reports how it went.
  router.post('/activity', async (req, res) => {
    const a = parse(z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('challenge'), id: z.string().max(40), points: z.number().min(0).max(1) }),
      z.strictObject({ kind: z.literal('reading'), points: z.number().min(0).max(1) }),
    ]), req.body);
    if (a.kind === 'challenge') {
      const c = challengesOf(new Date().toISOString().slice(0, 10)).find((x) => x.id === a.id);
      if (!c) throw new HttpError(409, 'over', 'That was the challenge of another day');
      const before = (await activityOf(d.tables, me(res), 200)).some((x) => x.kind === 'challenge' && x.points === 1 && x.data.id === c.id && x.created_at.slice(0, 10) === new Date().toISOString().slice(0, 10));
      if (!before) await record(d.tables, me(res), { kind: 'challenge', topic: c.topic, points: a.points, data: { id: c.id } });
    } else await record(d.tables, me(res), { kind: 'reading', points: a.points });
    res.status(204).end();
  });
  const needAi: RequestHandler = (_req, _res, next) => { next(d.ai ? undefined : needed('The AI')); };
  router.post('/reading', needAi, d.limiter.use('ai'), async (req, res) => {
    const { language, level } = parse(z.strictObject({ language: z.enum(['python', 'javascript']), level: z.union([z.literal(1), z.literal(2), z.literal(3)]) }), req.body);
    const { explainLevel, explainLanguage } = currentUser(res).profile;
    const { data, model } = await d.ai!.ask(readingQuestion(language, level, { level: explainLevel, language: explainLanguage })).catch((err) => { throw explained(err); });
    const questions = data.questions.filter((q) => q.call.trim()).slice(0, 4).map((q) => ({ call: q.call.trim().slice(0, 500), setup: q.setup.trim().slice(0, 1000), hint: q.hint.trim().slice(0, 400) }));
    if (!questions.length || !data.code.trim()) throw new HttpError(503, 'ai_unreadable', 'The AI could not write a good exercise. Please try again.');
    res.json({ reading: { model, language, level, title: data.title.slice(0, 120), code: data.code.slice(0, 8000), questions, explain: data.explain.slice(0, 1500) } });
  });

  addToolbox(router, d);
  addStudioRoutes(router, d);

  // ── revision cards ──
  router.get('/cards', async (_req, res) => {
    const where = { user_id: me(res) };
    const now = new Date().toISOString();
    const [due, all, next] = await Promise.all([t().rows<Card>('revision_cards', { ...where, due_at: { before: now } }, { order: 'due_at', newest: false, limit: NEW_CARDS }), t().count('revision_cards', where), t().rows<Card>('revision_cards', { ...where, due_at: { after: now } }, { order: 'due_at', newest: false, limit: 1 })]);
    res.json({ due: due.map((c) => ({ id: c.id, reviewId: c.review_id, topic: c.topic, step: c.step, front: c.front, back: c.back })), all, nextAt: next[0]?.due_at ?? null });
  });
  router.post('/cards/:id', async (req, res) => {
    const { grade } = parse(z.strictObject({ grade: z.enum(GRADES) }), req.body);
    const [card] = await t().rows<Card>('revision_cards', { id: idOf(req.params.id, 'That card'), user_id: me(res) });
    if (!card) throw new HttpError(404, 'not_found', 'That card does not exist');
    const next = nextTime(card.step, grade);
    await t().change('revision_cards', { id: card.id }, next);
    await record(d.tables, me(res), { kind: 'revise', reviewId: card.review_id, topic: card.topic, points: grade === 'good' ? 1 : grade === 'hard' ? 0.5 : 0 });
    res.json({ dueAt: next.due_at });
  });
  router.delete('/cards/:id', async (req, res) => {
    await t().remove('revision_cards', { id: idOf(req.params.id, 'That card'), user_id: me(res) });
    res.status(204).end();
  });

  // ── notifications ──
  router.get('/notifications', async (_req, res) => {
    const rows = await orElse(t().rows<{ id: string; kind: string; body: string; link: string; read_at: string | null; created_at: string }>('notifications', { user_id: me(res) }, { limit: 50 }), []);
    res.json({ notifications: rows.map((n) => ({ id: n.id, kind: n.kind, body: n.body, link: n.link, read: n.read_at !== null, createdAt: n.created_at })) });
  });
  router.post('/notifications/read', async (_req, res) => {
    await orElse(t().change('notifications', { user_id: me(res), read_at: null }, { read_at: new Date().toISOString() }), []);
    res.status(204).end();
  });
  router.put('/devices', async (req, res) => {
    if (!d.push) throw needed('Notifications on this device');
    const s = parse(z.object({ endpoint: z.string().max(1000).refine(isPushService, 'This browser uses a service that is not known here'), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }), req.body);
    if ((await t().count('push_devices', { user_id: me(res) })) >= MAX.devices) await t().remove('push_devices', { user_id: me(res) });
    await t().add('push_devices', { user_id: me(res), endpoint: s.endpoint, keys: s.keys }, { on: 'endpoint' });
    await d.push.send(me(res), { title: 'CodeVerity', body: 'Notifications work on this device.', link: '/settings' });
    res.status(204).end();
  });
  router.delete('/devices', async (req, res) => {
    const { endpoint } = parse(z.strictObject({ endpoint: z.string().max(1000) }), req.body);
    await t().remove('push_devices', { user_id: me(res), endpoint });
    res.status(204).end();
  });

  // ── API keys ──
  const shown = (k: KeyRow) => ({ id: k.id, name: k.name, start: k.start, usedAt: k.used_at, createdAt: k.created_at });
  router.get('/keys', async (_req, res) => { res.json({ keys: (await t().rows<KeyRow>('api_keys', { user_id: me(res) })).map(shown) }); });
  router.post('/keys', async (req, res) => {
    const { name } = parse(z.strictObject({ name: plain(60).refine((s) => s !== '', 'Give the key a name') }), req.body);
    if ((await t().count('api_keys', { user_id: me(res) })) >= MAX.keys) throw new HttpError(409, 'too_many', `You can have at most ${MAX.keys} keys`);
    const { key, row } = await makeKey(t(), me(res), name);
    res.status(201).json({ key, saved: shown(row) });
  });
  router.delete('/keys/:id', async (req, res) => {
    if (!(await t().remove('api_keys', { id: idOf(req.params.id, 'That key'), user_id: me(res) }))) throw new HttpError(404, 'not_found', 'That key does not exist');
    res.status(204).end();
  });

  // ── snippets ──
  const teamsOf = async (id: string) => (d.teams ? (await d.teams.mine(id)).filter((x) => x.kind === 'team').map((x) => x.id) : []);
  router.get('/snippets', async (_req, res) => {
    const teams = await teamsOf(me(res));
    const [own, shared] = await Promise.all([t().rows<Snippet>('snippets', { user_id: me(res) }, { limit: MAX.snippets }), teams.length ? t().rows<Snippet>('snippets', { team_id: teams }, { limit: 200 }) : []]);
    res.json({ snippets: [...own, ...shared.filter((s) => s.user_id !== me(res))].map((s) => ({ id: s.id, mine: s.user_id === me(res), teamId: s.team_id, title: s.title, language: s.language, code: s.code, note: s.note, createdAt: s.created_at })) });
  });
  const snippet = z.strictObject({ title: plain(120).refine((s) => s !== '', 'Give it a title'), language: z.enum(LANGUAGES), code: z.string().min(1, 'Add some code').max(20_000, 'A snippet can have at most 20 000 characters').refine((s) => !/[\0\p{Surrogate}]/u.test(s), 'This is not plain text'), note: plain(500), teamId: z.uuid().nullable() });
  const saveSnippet = async (body: unknown, res: Response) => {
    const s = parse(snippet, body);
    if (s.teamId && !(await teamsOf(me(res))).includes(s.teamId)) throw new HttpError(404, 'no_team', 'You are not a member of that team');
    return { title: s.title, language: s.language, code: maskSecrets(s.code).code, note: s.note, team_id: s.teamId };
  };
  router.post('/snippets', async (req, res) => {
    const row = await saveSnippet(req.body, res);
    if ((await t().count('snippets', { user_id: me(res) })) >= MAX.snippets) throw new HttpError(409, 'too_many', `You can keep at most ${MAX.snippets} snippets`);
    res.status(201).json({ id: (await t().add<Snippet>('snippets', { ...row, user_id: me(res) }))!.id });
  });
  router.put('/snippets/:id', async (req, res) => {
    const row = await saveSnippet(req.body, res);
    if (!(await t().change('snippets', { id: idOf(req.params.id, 'That snippet'), user_id: me(res) }, row)).length) throw new HttpError(404, 'not_found', 'That snippet does not exist');
    res.status(204).end();
  });
  router.delete('/snippets/:id', async (req, res) => {
    if (!(await t().remove('snippets', { id: idOf(req.params.id, 'That snippet'), user_id: me(res) }))) throw new HttpError(404, 'not_found', 'That snippet does not exist');
    res.status(204).end();
  });

  // ── what others asked me to fix, and what repeats ──
  router.get('/tasks', async (_req, res) => {
    const rows = await orElse(t().rows<{ id: string; review_id: string; finding_id: string; issue: string; due_on: string | null; status: string; ticket: string }>('finding_tasks', { assignee_id: me(res), status: ['todo', 'doing'] }, { limit: 100 }), []);
    // A person who left the team still has the row, but may not see the review any more.
    const open = new Map<string, string | null>();
    for (const id of new Set(rows.map((r) => r.review_id))) open.set(id, (await store().get(me(res), id))?.project.name ?? null);
    res.json({ tasks: rows.filter((r) => open.get(r.review_id)).map((r) => ({ id: r.id, reviewId: r.review_id, findingId: r.finding_id, project: open.get(r.review_id), issue: r.issue, dueOn: r.due_on, status: r.status, ticket: r.ticket })) });
  });
  router.get('/schedules', async (_req, res) => {
    const rows = await orElse(t().rows<{ id: string; review_id: string; every_days: number; next_at: string }>('schedules', { user_id: me(res) }), []);
    const list = await store().list(me(res));
    res.json({ schedules: rows.map((s) => { const r = list.find((x) => x.id === s.review_id); return { id: s.id, reviewId: s.review_id, projectId: r?.project.id ?? null, project: r?.project.name ?? '', everyDays: s.every_days, nextAt: s.next_at }; }) });
  });
  router.post('/schedules', async (req, res) => {
    const { reviewId, everyDays } = parse(z.strictObject({ reviewId: z.uuid(), everyDays: z.int().min(1).max(90) }), req.body);
    const review = await store().get(me(res), reviewId);
    if (review?.access !== 'own' || review.status !== 'done') throw new HttpError(404, 'no_review', 'There is no checked review of yours with that id');
    if (review.private) throw new HttpError(409, 'private', 'The code of a private review is gone, so it cannot be checked again');
    if (review.project.assignmentId) throw new HttpError(409, 'assignment', 'Work for a class is not checked again on its own');
    const old = await t().rows<{ id: string; review_id: string }>('schedules', { user_id: me(res) });
    if (old.length >= MAX.schedules && !old.some((s) => s.review_id === reviewId)) throw new HttpError(409, 'too_many', `At most ${MAX.schedules} projects can be checked on a schedule`);
    await t().add('schedules', { user_id: me(res), review_id: reviewId, every_days: everyDays, next_at: new Date(Date.now() + everyDays * 86_400_000).toISOString() }, { on: 'user_id,review_id' });
    res.status(201).json({});
  });
  router.delete('/schedules/:id', async (req, res) => {
    await t().remove('schedules', { id: idOf(req.params.id, 'That schedule'), user_id: me(res) });
    res.status(204).end();
  });

  // ── signed-in devices ──
  router.get('/sessions', async (_req, res) => {
    const { id, sessionId } = currentUser(res);
    const rows = await t().call<{ id: string; created_at: string; used_at: string; user_agent: string }[]>('list_sessions', { who: id });
    res.json({ sessions: rows.map((s) => ({ id: s.id, createdAt: s.created_at, usedAt: s.used_at, device: s.user_agent, current: s.id === sessionId })) });
  });
  router.delete('/sessions/:id', async (req, res) => {
    const session = idOf(req.params.id, 'That device');
    if (!(await t().call<boolean>('end_session', { who: me(res), session }))) throw new HttpError(404, 'not_found', 'That device is not signed in any more');
    d.forgetSession?.(session);
    res.status(204).end();
  });

  // ── take everything along, or leave ──
  router.get('/export', async (_req, res) => {
    const { id, email, profile } = currentUser(res);
    const table = (name: string) => orElse(t().rows(name, { user_id: id }, { limit: 1000 }), []);
    const without = (rows: Row[], ...keys: string[]) => rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !keys.includes(k))));
    const [list, settings, activity, cards, snippets, keys, links] = await Promise.all([store().list(id), settingsOf(id), activityOf(d.tables, id), table('revision_cards'), table('snippets'), table('api_keys'), table('connections')]);
    res.set({ 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="codeverity-export.json"', 'cache-control': 'no-store' });
    const head = JSON.stringify({ exportedAt: new Date().toISOString(), account: { ...profile, email }, settings, activity, revisionCards: cards, snippets, apiKeys: without(keys, 'hash'), connections: without(links, 'secret'), teams: d.teams ? await d.teams.mine(id) : [] });
    res.write(`${head.slice(0, -1)},"reviews":[`);
    // One at a time, so a large account does not fill the memory.
    let first = true;
    for (const r of list) {
      if (res.destroyed) return;
      const review = await store().get(id, r.id).catch(() => null);
      if (!review) continue;
      res.write(`${first ? '' : ','}${JSON.stringify({ ...review, share: undefined })}`);
      first = false;
    }
    res.end(']}');
  });
  router.post('/delete', async (req, res) => {
    const { id, email, profile } = currentUser(res);
    const { confirm } = parse(z.strictObject({ confirm: z.string().max(320) }), req.body);
    if (!d.removeAccount) throw needed('Deleting accounts');
    if (confirm.trim().toLowerCase() !== email.toLowerCase()) throw new HttpError(400, 'invalid', 'That is not the email address of this account');
    if (profile.role === 'admin') throw new HttpError(409, 'admin', 'An admin account cannot be deleted here. Let another admin take that role away first.');
    // Deleting a team takes everybody's work in it along, so that is decided separately.
    const owned = d.teams ? (await d.teams.mine(id)).filter((x) => x.ownerId === id && x.members > 1) : [];
    if (owned.length) throw new HttpError(409, 'owns_teams', `Other people are still in ${owned.slice(0, 3).map((x) => `"${x.name}"`).join(', ')}. Delete ${owned.length === 1 ? 'it' : 'them'} first.`);
    await d.removeAccount(id);
    res.status(204).end();
  });
}
