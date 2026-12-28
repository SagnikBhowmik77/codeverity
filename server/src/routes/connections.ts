// Connecting other services, the web hooks they call, and Google Classroom.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import type { Checker } from '../analysis/checker.ts';
import { isRoomAddress, sendOutside, type Box, type Connection, type ConnectionKind, type ForgeSecret, type Hub } from '../connections.ts';
import { HttpError } from '../errors.ts';
import { FORGE_NAMES, isRepo, type ForgeKind, type Forges, type Where } from '../forges.ts';
import type { PullInfo } from '../github.ts';
import { languageOf } from '../languages.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import type { Notices } from '../notices.ts';
import type { ProfileStore } from '../profiles.ts';
import type { CodeFile, MaskedSecret, ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import type { Tables } from '../tables.ts';
import type { TeamStore } from '../teams.ts';
import { plain } from './reviews.ts';

export type Google = { id: string; secret: string; redirect: string };
export type ConnectionDeps = {
  guard: RequestHandler; tables: Tables | null; hub: Hub | null; forges: Forges | null; teams: TeamStore | null; reviews: ReviewStore | null; checker: Checker | null; profiles: ProfileStore | null; notices: Notices | null; limiter: Limiter;
  google: Google | null; appUrl: string; aiOn: boolean; fetch?: typeof fetch;
};
const MAX = 20;
const NAMES: Record<ConnectionKind, string> = { webhook: 'Web hook', slack: 'Slack', discord: 'Discord', msteams: 'Microsoft Teams', github: 'GitHub', gitlab: 'GitLab', bitbucket: 'Bitbucket', jira: 'Jira', linear: 'Linear', classroom: 'Google Classroom' };
const equal = (a: string, b: string) => { const [x, y] = [Buffer.from(a), Buffer.from(b)]; return x.length === y.length && timingSafeEqual(x, y); };
const isForge = (k: string): k is ForgeKind => k === 'github' || k === 'gitlab' || k === 'bitbucket';
const secret = z.string().trim().min(8, 'That key is too short').max(4000).regex(/^[\x21-\x7e]+$/, 'A key has no spaces');
const teamId = z.uuid().nullable().default(null);
const forge = (kind: ForgeKind) => z.strictObject({ kind: z.literal(kind), repo: z.string().trim().max(200).refine((r) => isRepo(kind, r), `Write it as on ${FORGE_NAMES[kind]}: owner/name`), token: secret, comment: z.boolean(), auto: z.boolean() });
const wanted = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('webhook'), teamId, url: z.url({ protocol: /^https$/, message: 'The address has to start with https://' }).max(500) }),
  ...(['slack', 'discord', 'msteams'] as const).map((kind) => z.strictObject({ kind: z.literal(kind), teamId, url: z.string().trim().max(1000).refine((u) => isRoomAddress(kind, u), `That is not a web hook address of ${NAMES[kind]}`) })),
  forge('github'), forge('gitlab'), forge('bitbucket'),
  z.strictObject({ kind: z.literal('jira'), teamId, site: z.string().trim().toLowerCase().transform((s) => s.replace(/^https?:\/\//, '').replace(/\/.*$/, '')).pipe(z.string().regex(/^[a-z0-9-]+\.atlassian\.net$/, 'The site looks like yourteam.atlassian.net')), project: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,30}$/, 'The project key is the short code in front of each ticket'), email: z.email('Enter the email address of your Jira account').max(200), type: plain(40).default('Task'), token: secret }),
  z.strictObject({ kind: z.literal('linear'), teamId, team: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,10}$/, 'The team key is the short code in front of each issue'), token: secret }),
]);

export function connectionsRouter(d: ConnectionDeps) {
  const router = Router();
  router.use(d.guard);
  const t = () => { if (!d.tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return d.tables; };
  const hub = () => { if (!d.hub) throw new HttpError(503, 'not_configured', 'Connections are not set up on this server yet. Its owner has to set SECRETS_KEY.'); return d.hub; };
  const me = (res: Response) => currentUser(res).id;
  const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
    return parsed.data;
  };
  const manages = async (team: string, user: string) => ['owner', 'admin'].includes((await d.teams?.role(team, user)) ?? '');
  // Never the secret, and not the email address behind somebody else's connection.
  const shown = (c: Connection, user: string) => ({ id: c.id, kind: c.kind, name: c.name, teamId: c.team_id, mine: c.user_id === user, lastOk: c.last_ok, lastNote: c.last_note, lastAt: c.last_at, settings: c.user_id === user ? c.settings : { repo: c.settings.repo, project: c.settings.project, team: c.settings.team } });
  async function one(id: unknown, user: string): Promise<Connection> {
    const [c] = z.uuid().safeParse(id).success ? await t().rows<Connection>('connections', { id: id as string }) : [];
    if (!c || (c.user_id !== user && !(c.team_id && await manages(c.team_id, user)))) throw new HttpError(404, 'not_found', 'That connection does not exist');
    return c;
  }

  router.get('/', async (_req, res) => {
    const teams = d.teams ? (await d.teams.mine(me(res))).map((x) => x.id) : [];
    const [own, shared] = await Promise.all([t().rows<Connection>('connections', { user_id: me(res) }), teams.length ? t().rows<Connection>('connections', { team_id: teams }) : []]);
    res.json({ ready: Boolean(d.hub), classroom: Boolean(d.google && d.hub), connections: [...own, ...shared.filter((c) => c.user_id !== me(res))].map((c) => shown(c, me(res))) });
  });
  router.post('/', async (req, res) => {
    const w = parse(wanted, req.body);
    const user = me(res);
    const { box } = hub();
    if ((await t().count('connections', { user_id: user })) >= MAX) throw new HttpError(409, 'too_many', `You can have at most ${MAX} connections`);
    const team = 'teamId' in w ? w.teamId : null;
    if (team && !(await manages(team, user))) throw new HttpError(403, 'not_owner', 'Only the owner or an admin of the team can connect it');
    const once: { signingKey?: string; hookUrl?: string; hookSecret?: string } = {};
    let row: { name: string; settings: object; secret: string };
    if (w.kind === 'webhook') {
      once.signingKey = `whsec_${randomBytes(24).toString('base64url')}`;
      row = { name: new URL(w.url).hostname, settings: { url: w.url }, secret: box.seal({ key: once.signingKey }) };
    } else if ('url' in w) row = { name: NAMES[w.kind], settings: {}, secret: box.seal({ url: w.url }) };
    else if (isForge(w.kind)) {
      const f = w as { repo: string; token: string; comment: boolean; auto: boolean };
      // A token that does not work is told now, not when the first review ends.
      await d.forges!.check(w.kind, f.repo, f.token);
      const hook = randomBytes(24).toString('base64url');
      if (f.auto) once.hookSecret = hook;
      row = { name: f.repo, settings: { repo: f.repo, comment: f.comment, auto: f.auto }, secret: box.seal({ token: f.token, hook } satisfies ForgeSecret) };
    } else if (w.kind === 'jira') row = { name: `${w.site} ${w.project}`, settings: { site: w.site, project: w.project, email: w.email, type: w.type }, secret: box.seal({ token: w.token }) };
    else row = { name: `Linear ${(w as { team: string }).team}`, settings: { team: (w as { team: string }).team }, secret: box.seal({ token: (w as { token: string }).token }) };
    const c = (await t().add<Connection>('connections', { user_id: user, team_id: team, kind: w.kind, ...row, name: row.name.slice(0, 80) }))!;
    if (once.hookSecret) once.hookUrl = `/api/hooks/${w.kind}/${c.id}`;
    if (team) await d.notices?.log(team, user, 'connected', NAMES[w.kind]);
    res.status(201).json({ connection: shown(c, user), once });
  });
  router.post('/:id/test', async (req, res) => {
    const c = await one(req.params.id, me(res));
    if (c.kind === 'classroom') await courses(c);
    else await hub().test(c);
    res.status(204).end();
  });
  router.delete('/:id', async (req, res) => {
    const c = await one(req.params.id, me(res));
    await t().remove('connections', { id: c.id });
    if (c.team_id) await d.notices?.log(c.team_id, me(res), 'disconnected', NAMES[c.kind]);
    res.status(204).end();
  });
  // A ticket in Jira or Linear for one finding.
  router.post('/:id/tickets', async (req, res) => {
    const { reviewId, findingId } = parse(z.strictObject({ reviewId: z.uuid(), findingId: z.uuid() }), req.body);
    const [c] = z.uuid().safeParse(req.params.id).success ? await t().rows<Connection>('connections', { id: String(req.params.id) }) : [];
    const role = c?.team_id ? await d.teams?.role(c.team_id, me(res)) : null;
    if (!c || (c.user_id !== me(res) && (!role || role === 'viewer'))) throw new HttpError(404, 'not_found', 'That connection does not exist');
    const review = await d.reviews!.get(me(res), reviewId);
    const f = review?.findings.find((x) => x.id === findingId);
    if (!review || !f) throw new HttpError(404, 'no_finding', 'That finding does not exist');
    // A team's connection is for that team's reviews.
    if (c.team_id && c.team_id !== review.project.teamId) throw new HttpError(403, 'other_team', 'That connection belongs to another team');
    const url = await hub().ticket(c, { title: `${f.issue} (${f.fileName}${f.line ? `:${f.line}` : ''})`, text: `${f.explanation}\n${f.suggestedFix}`, link: `${d.appUrl}/reviews/${review.id}` });
    const [old] = await t().rows<{ id: string }>('finding_tasks', { review_id: review.id, finding_id: f.id });
    if (old) await t().change('finding_tasks', { id: old.id }, { ticket: url });
    else await t().add('finding_tasks', { review_id: review.id, finding_id: f.id, issue: f.issue.slice(0, 300), created_by: me(res), ticket: url });
    res.status(201).json({ url });
  });

  // ── Google Classroom: reads courses and assignments, and never changes anything there ──
  type Tokens = { refresh: string };
  const web = d.fetch ?? fetch;
  async function google(c: Connection, path: string): Promise<any> {
    if (!d.google) throw new HttpError(503, 'not_configured', 'Google Classroom is not set up on this server yet');
    const { refresh } = hub().box.open<Tokens>(c.secret);
    const ask = await web('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refresh, client_id: d.google.id, client_secret: d.google.secret }), signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const token = ask?.ok ? ((await ask.json()) as { access_token: string }).access_token : null;
    if (!token) throw new HttpError(422, 'reconnect', 'Google does not accept this connection any more. Remove it and connect again.');
    const answer = await web(`https://classroom.googleapis.com/v1${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (!answer?.ok) throw new HttpError(502, 'google_failed', 'Google Classroom could not be read right now.');
    return answer.json();
  }
  const courses = async (c: Connection) => ((await google(c, '/courses?teacherId=me&courseStates=ACTIVE&pageSize=50')).courses ?? []) as { id: string; name: string; section?: string }[];
  router.post('/classroom', (_req, res) => {
    if (!d.google) throw new HttpError(503, 'not_configured', 'Google Classroom is not set up on this server yet');
    const q = new URLSearchParams({ client_id: d.google.id, redirect_uri: d.google.redirect, response_type: 'code', access_type: 'offline', prompt: 'consent', scope: 'https://www.googleapis.com/auth/classroom.courses.readonly https://www.googleapis.com/auth/classroom.coursework.students.readonly', state: hub().box.seal({ user: me(res), until: Date.now() + 10 * 60_000 }) });
    res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` });
  });
  // Google sends the browser back to our page, which passes the code on, signed in as the person.
  router.post('/classroom/finish', async (req, res) => {
    const { code, state } = parse(z.strictObject({ code: z.string().max(1000), state: z.string().max(1000) }), req.body);
    if (!d.google) throw new HttpError(503, 'not_configured', 'Google Classroom is not set up on this server yet');
    const s = hub().box.open<{ user: string; until: number }>(state);
    if (s.user !== me(res) || s.until < Date.now()) throw new HttpError(400, 'bad_state', 'That took too long. Please connect again.');
    const ask = await web('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: d.google.id, client_secret: d.google.secret, redirect_uri: d.google.redirect }), signal: AbortSignal.timeout(15_000) }).catch(() => null);
    const refresh = ask?.ok ? ((await ask.json()) as { refresh_token?: string }).refresh_token : null;
    if (!refresh) throw new HttpError(422, 'google_failed', 'Google did not allow the connection. Please try again.');
    await t().remove('connections', { user_id: me(res), kind: 'classroom' });
    const c = (await t().add<Connection>('connections', { user_id: me(res), kind: 'classroom', name: NAMES.classroom, secret: hub().box.seal({ refresh } satisfies Tokens) }))!;
    res.status(201).json({ connection: shown(c, me(res)) });
  });
  const classroom = async (id: unknown, res: Response) => { const c = await one(id, me(res)); if (c.kind !== 'classroom' || c.user_id !== me(res)) throw new HttpError(404, 'not_found', 'That connection does not exist'); return c; };
  router.get('/:id/courses', async (req, res) => { res.json({ courses: (await courses(await classroom(req.params.id, res))).map((c) => ({ id: c.id, name: [c.name, c.section].filter(Boolean).join(', ') })) }); });
  router.get('/:id/courses/:course', async (req, res) => {
    if (!/^\d{1,30}$/.test(req.params.course)) throw new HttpError(404, 'not_found', 'That course does not exist');
    const { courseWork = [] } = await google(await classroom(req.params.id, res), `/courses/${req.params.course}/courseWork?pageSize=50&orderBy=updateTime%20desc`) as { courseWork?: { id: string; title: string; description?: string; dueDate?: { year: number; month: number; day: number }; dueTime?: { hours?: number; minutes?: number } }[] };
    res.json({ work: courseWork.map((w) => ({ id: w.id, title: w.title.slice(0, 120), brief: (w.description ?? '').slice(0, 12_000), dueAt: w.dueDate ? new Date(Date.UTC(w.dueDate.year, w.dueDate.month - 1, w.dueDate.day, w.dueTime?.hours ?? 23, w.dueTime?.minutes ?? 59)).toISOString() : null })) });
  });
  return router;
}

// ── what GitHub, GitLab and Bitbucket call when a pull request changes ──────
export type HookDeps = Pick<ConnectionDeps, 'tables' | 'hub' | 'forges' | 'reviews' | 'checker' | 'profiles' | 'aiOn'> & { box: Box | null };
export function hooksRouter(d: HookDeps) {
  const router = Router();
  const busy = new Set<string>();
  router.post('/:kind/:id', express.raw({ type: () => true, limit: '3mb' }), async (req, res) => {
    const { kind, id } = req.params;
    const refuse = () => new HttpError(401, 'bad_signature', 'The signature does not fit');
    if (!isForge(kind) || !z.uuid().safeParse(id).success || !d.tables || !d.box || !Buffer.isBuffer(req.body)) throw refuse();
    const [c] = await d.tables.rows<Connection>('connections', { id, kind });
    if (!c?.settings.auto) throw refuse();
    const { token, hook } = d.box.open<ForgeSecret>(c.secret);
    const signature = `sha256=${createHmac('sha256', hook).update(req.body).digest('hex')}`;
    const given = kind === 'github' ? req.get('x-hub-signature-256') : kind === 'gitlab' ? req.get('x-gitlab-token') : req.get('x-hub-signature');
    if (!equal(given ?? '', kind === 'gitlab' ? hook : signature)) throw refuse();
    let event: any;
    try { event = JSON.parse(req.body.toString('utf8')); } catch { throw new HttpError(400, 'bad_json', 'The body is not JSON'); }
    // The answer comes at once: these services stop waiting after a few seconds.
    const number = changedPull(kind, req.get('x-github-event') ?? req.get('x-event-key') ?? '', event);
    res.status(202).json({ started: number !== null });
    if (number === null || busy.has(`${id} ${number}`)) return;
    busy.add(`${id} ${number}`);
    try { await check(c, { kind, repo: c.settings.repo, number }, token); } catch (err) {
      const note = err instanceof HttpError ? err.message : 'The pull request could not be checked.';
      if (!(err instanceof HttpError)) console.error(`[hooks] ${(err as Error).message}`);
      await d.tables.change('connections', { id: c.id }, { last_ok: false, last_note: note.slice(0, 300), last_at: new Date().toISOString() }).catch(() => {});
    } finally { busy.delete(`${id} ${number}`); }
  });

  async function check(c: Connection, where: Where, token: string) {
    const profile = await d.profiles!.get(c.user_id);
    if (!profile || profile.suspended) return;
    const { info, files } = await d.forges!.pull(where, token);
    const list = await d.reviews!.list(c.user_id);
    const name = `${where.repo} #${where.number}`.slice(0, 120);
    const last = list.find((r) => r.project.name === name && !r.project.teamId);
    const { id } = await saveReading(d.reviews!, c.user_id, { info, files }, { project: last ? { id: last.project.id } : { name }, previousId: last?.status === 'done' ? last.id : undefined, ai: d.aiOn ? { level: profile.explainLevel, language: profile.explainLanguage } : undefined });
    d.checker?.add(id);
  }
  return router;
}
function changedPull(kind: ForgeKind, event: string, e: any): number | null {
  const n = kind === 'github' ? (event === 'pull_request' && ['opened', 'synchronize', 'reopened'].includes(e?.action) ? e.number : null)
    : kind === 'gitlab' ? (e?.object_kind === 'merge_request' && (['open', 'reopen'].includes(e.object_attributes?.action) || (e.object_attributes?.action === 'update' && e.object_attributes?.oldrev)) ? e.object_attributes.iid : null)
      : ['pullrequest:created', 'pullrequest:updated'].includes(event) ? e?.pullrequest?.id : null;
  return Number.isInteger(n) && n > 0 ? n : null;
}

// Masks and saves the files of a pull request. Also used by the schedule.
export function maskAll(files: { fileName: string; content: string }[]): { files: CodeFile[]; maskedSecrets: MaskedSecret[] } {
  const maskedSecrets: MaskedSecret[] = [];
  return {
    maskedSecrets,
    files: files.flatMap((f): CodeFile[] => {
      const language = languageOf(f.fileName);
      if (!language || f.content.includes('\0')) return [];
      const masked = maskSecrets(f.content.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
      maskedSecrets.push(...masked.found.map((s) => ({ fileName: f.fileName, ...s })));
      return [{ fileName: f.fileName, language, content: masked.code }];
    }),
  };
}
async function saveReading(store: ReviewStore, userId: string, { info, files }: { info: PullInfo; files: { fileName: string; content: string }[] }, rest: { project: { id: string } | { name: string }; previousId?: string; ai?: { level: any; language: any } }) {
  const masked = maskAll(files);
  if (!masked.files.length) throw new HttpError(422, 'no_code', 'None of the code files in this pull request could be read.');
  return { id: await store.create(userId, { ...rest, ...masked, pull: info }) };
}
export { sendOutside };
