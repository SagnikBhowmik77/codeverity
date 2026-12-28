import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { AiError } from '../ai/gemini.ts';
import { asker } from '../ai/meter.ts';
import type { Reviewer } from '../ai/reviewer.ts';
import { styleSchema } from '../ai/style.ts';
import { fieldsOf } from '../ai/studioTools.ts';
import type { AiProblem } from '../ai/types.ts';
import type { Checker } from '../analysis/checker.ts';
import { isChanged, type Github, type PullInfo } from '../github.ts';
import type { Config } from '../config.ts';
import { HttpError } from '../errors.ts';
import { LANGUAGE_LIST, languageOf } from '../languages.ts';
import { currentUser } from '../middleware.ts';
import type { Limiter } from '../limits.ts';
import type { Notices } from '../notices.ts';
import type { PackageCheck } from '../packages.ts';
import { outcome } from '../progress.ts';
import type { Tables } from '../tables.ts';
import { parseForgeUrl, type Forges } from '../forges.ts';
import type { Hub } from '../connections.ts';
import type { Ai } from '../ai/gemini.ts';
import { addToolRoutes, notChecked } from './tools.ts';
import { EXPLAIN_LANGUAGES, EXPLAIN_LEVELS } from '../profiles.ts';
import { compare } from '../compare.ts';
import { effortOf, priorityOf } from '../priority.ts';
import { SEVERITIES } from '../analysis/types.ts';
import type { CodeFile, MaskedSecret, Review, ReviewStore } from '../reviews.ts';
import { REASONS } from '../dismissals.ts';
import { maskSecrets } from '../secrets.ts';
import type { Access, TeamStore } from '../teams.ts';
import { addLearnRoutes, forAccess, hideAnswers } from './learn.ts';
import { addStructureRoutes } from './structure.ts';
import { briefFor, markOf } from './marking.ts';

// client/lib/files.ts shows the same limits before anything is sent.
export const MAX_FILES = 60;
export const MAX_FILE_BYTES = 200_000;
export const MAX_TOTAL_BYTES = 2_000_000;

const fileName = z
  .string()
  .trim()
  .transform((name) => name.replaceAll('\\', '/').replace(/^(?:\.\/)+/, ''))
  .pipe(
    z.string().min(1).max(260)
      // It is only a label (nothing is written to disk), but keep it an ordinary relative path.
      .refine((name) => !/[\p{Cc}\p{Cf}\p{Surrogate}<>:"|?*]/u.test(name) && !name.startsWith('/') && !name.split('/').some((part) => part === '..' || part === ''), 'Not a valid file name')
      .refine((name) => languageOf(name) !== null, `Not a supported language. Use ${LANGUAGE_LIST}.`),
  );

const content = z
  .string()
  .refine((code) => code.trim() !== '', 'The file is empty')
  .refine((code) => !/[\0\p{Surrogate}]/u.test(code), 'This is not a text file')
  .refine((code) => Buffer.byteLength(code) <= MAX_FILE_BYTES, `A file can be at most ${MAX_FILE_BYTES / 1000} KB`)
  // One kind of line ending, so line numbers mean the same to every tool.
  .transform((code) => code.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));

// The files of a request that is not a submission, under the same rules.
export const sentFiles = z.array(z.strictObject({ fileName, content })).min(1, 'Add some code first').max(MAX_FILES, `Send at most ${MAX_FILES} files`)
  .refine((s) => new Set(s.map((f) => f.fileName)).size === s.length, 'Two files have the same name')
  .refine((s) => s.reduce((n, f) => n + Buffer.byteLength(f.content), 0) <= MAX_TOTAL_BYTES, `All files together can be at most ${MAX_TOTAL_BYTES / 1_000_000} MB`);

const PULL_HELP = 'Paste the address of a pull request, like https://github.com/owner/project/pull/12. GitLab and Bitbucket work too.';
const sentFile = z.strictObject({ fileName, content });
const submission = z
  .strictObject({
    projectId: z.uuid().optional(),
    projectName: z.string().trim().min(1, 'Name the project').max(120).optional(),
    // The team a new project belongs to, or the class assignment this is for.
    teamId: z.uuid().optional(),
    assignmentId: z.uuid().optional(),
    // The review whose problems this version is meant to fix. It has to be in the same project.
    previousId: z.uuid().optional(),
    // False keeps the code away from Google.
    ai: z.boolean().default(true),
    // True: no AI, and the code is thrown away as soon as the checks have finished.
    private: z.boolean().default(false),
    // What the AI should look at, and how it should say it.
    style: styleSchema.optional(),
    // The code itself, or the address of a public pull request on GitHub to read it from.
    files: z.array(sentFile).min(1, 'Add some code first').max(MAX_FILES, `Send at most ${MAX_FILES} files`).default([]),
    pullUrl: z.string().max(500).optional(),
  })
  .refine((s) => (s.files.length > 0) !== (s.pullUrl !== undefined), { path: ['files'], message: 'Add some code first' })
  .refine((s) => s.pullUrl === undefined || parseForgeUrl(s.pullUrl) !== null, { path: ['pullUrl'], message: PULL_HELP })
  .refine((s) => [s.projectId, s.projectName, s.assignmentId].filter((x) => x !== undefined).length === 1, { path: ['projectName'], message: 'Choose a project or name a new one' })
  .refine((s) => s.teamId === undefined || s.projectName !== undefined, { path: ['teamId'], message: 'A team can only be chosen for a new project' })
  .refine((s) => new Set(s.files.map((f) => f.fileName)).size === s.files.length, { path: ['files'], message: 'Two files have the same name' })
  .refine((s) => s.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) <= MAX_TOTAL_BYTES, { path: ['files'], message: `All files together can be at most ${MAX_TOTAL_BYTES / 1_000_000} MB` });

// Names the file a problem is about, instead of "files.3.content".
function explain(error: z.ZodError, body: unknown): string {
  const issue = error.issues[0];
  const [top, index] = issue.path;
  if (top === 'files' && typeof index === 'number') {
    const name = (body as { files?: { fileName?: unknown }[] }).files?.[index]?.fileName;
    return `${typeof name === 'string' && name ? name.slice(0, 80) : `File ${index + 1}`}: ${issue.message}`;
  }
  return issue.message;
}

const MAX_COMMENTS = 300;
export const plain = (max: number) => z.string().trim().max(max, `Use at most ${max} characters`).refine((s) => !/[\0\p{Surrogate}]/u.test(s), 'This is not plain text');

const wording = z.strictObject({ level: z.enum(EXPLAIN_LEVELS), language: z.enum(EXPLAIN_LANGUAGES) });

export const AI_PROBLEMS: Record<AiProblem, string> = {
  quota: 'The free AI limit is used up for now. Please try again later.',
  busy: 'The AI is very busy right now. Please try again in a minute.',
  refused: 'The AI did not answer for this code.',
  unreadable: 'The AI could not give a complete answer. Very large files can cause this.',
  offline: 'The AI service could not be reached.',
  setup: 'The AI service refused the request. Its settings on this server need attention.',
  internal: 'Something went wrong while reading the AI\'s answer.',
};
export const explained = (err: unknown) => (err instanceof AiError ? new HttpError(503, `ai_${err.problem}`, AI_PROBLEMS[err.problem]) : err);

export type ReviewDeps = {
  guard: express.RequestHandler; store: ReviewStore | null; checker: Checker | null; reviewer: Reviewer | null; ai: Ai | null; teams: TeamStore | null; github: Github | null;
  forges: Forges | null; hub: Hub | null; tables: Tables | null; notices: Notices | null; packages: PackageCheck | null; limiter: Limiter;
};
// The public API has only these.
const PUBLIC = [['GET', /^\/$/], ['POST', /^\/$/], ['GET', /^\/[0-9a-f-]{36}$/]] as const;
export function reviewsRouter({ guard, store, checker, reviewer, ai, teams, github, forges, hub, tables, notices, packages, limiter }: ReviewDeps, { submissionsPerMinute }: Pick<Config, 'submissionsPerMinute'>, publicApi = false) {
  const router = Router();
  router.use(guard);
  if (publicApi) router.use((req, _res, next) => { next(PUBLIC.some(([method, path]) => method === req.method && path.test(req.path)) ? undefined : new HttpError(404, 'not_found', 'The API has no such address')); });
  router.use((_req, _res, next) => {
    next(store ? undefined : new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'));
  });

  router.get('/', async (_req, res) => {
    res.json({ reviews: await store!.list(currentUser(res).id) });
  });

  router.get('/projects', async (_req, res) => {
    res.json({ projects: await store!.projects(currentUser(res).id) });
  });

  // What the charts and the "fix first" list are made of.
  router.get('/stats', async (_req, res) => {
    const digests = await store!.digests({ userId: currentUser(res).id });
    const count = (keys: string[]) => keys.reduce<Record<string, number>>((all, k) => ({ ...all, [k]: (all[k] ?? 0) + 1 }), {});
    const newest = new Map(digests.toReversed().map((d) => [d.project.id, d]));
    const ranked = [...newest.values()].flatMap((d) => d.findings.map((f) => ({
      reviewId: d.id, project: d.project.name, id: f.id, source: f.source, category: f.category, severity: f.severity, issue: f.issue, fileName: f.fileName, line: f.line, effort: effortOf(f), priority: priorityOf(f),
    })));
    res.json({
      reviews: digests.map((d) => ({
        id: d.id, project: d.project, createdAt: d.createdAt, score: d.score,
        severities: Object.fromEntries(SEVERITIES.map((s) => [s, d.findings.filter((f) => f.severity === s).length])),
        categories: count(d.findings.map((f) => f.category)),
      })),
      fixFirst: ranked.filter((f) => f.severity !== 'info').sort((a, b) => b.priority - a.priority).slice(0, 6),
    });
  });

  // Below the paths with a fixed name.
  const getOne: express.RequestHandler<{ id: string }> = async (req, res) => {
    const review = z.uuid().safeParse(req.params.id).success ? await store!.get(currentUser(res).id, req.params.id) : null;
    // The same answer for "not yours" and "does not exist".
    if (!review) throw new HttpError(404, 'no_review', 'That review does not exist');
    const previous = review.previousId && review.report && !review.private ? await store!.get(currentUser(res).id, review.previousId) : null;
    const { teamId, assignmentId } = review.project;
    const [team, original, marks] = await Promise.all([teamId && teams ? teams.get(teamId) : null, assignmentId && teams ? teams.assignment(assignmentId) : null, assignmentId ? markOf(tables, review.id, review.access === 'teacher') : null]);
    // Students can have different versions of an assignment.
    const assignment = original && await briefFor(tables, original, review.author.id);
    // Dismissed findings are neither open nor fixed.
    const kept = <R extends Review>(r: R): R => ({ ...r, findings: r.findings.filter((f) => !f.dismissed) });
    res.json({
      team: team && { id: team.id, name: team.name, kind: team.kind },
      assignment: assignment && { id: assignment.id, title: assignment.title, brief: assignment.brief, dueAt: assignment.dueAt },
      review: { ...review, share: review.access === 'own' ? review.share : null, ai: hideAnswers(forAccess(review.ai, review.access)), findings: review.findings.map((f) => ({ ...f, effort: effortOf(f), priority: priorityOf(f), ...(review.pull && { inChange: isChanged(review.pull.changed, f.fileName, f.line) }) })) },
      notChecked: notChecked(review),
      marks,
      fields: fieldsOf(review.files), // the special reviewers that fit this code
      role: teamId && teams ? await teams.role(teamId, currentUser(res).id) : null,
      comparison: previous?.report && !previous.private ? compare(kept(previous), kept(review)) : null,
    });
  };

  router.delete('/:id', async (req, res) => {
    const { id } = req.params;
    if (!z.uuid().safeParse(id).success || !(await store!.remove(currentUser(res).id, id))) throw new HttpError(404, 'no_review', 'That review does not exist');
    res.status(204).end();
  });

  // The public link: PUT makes it or changes what it shows, DELETE turns it off for good.
  router.put('/:id/share', express.json({ limit: '1kb' }), async (req, res) => {
    const wanted = z.strictObject({ code: z.boolean() }).safeParse(req.body ?? {});
    if (!wanted.success) throw new HttpError(400, 'invalid', 'Say whether the code is included');
    res.json(await share(req, res, wanted.data));
  });
  router.delete('/:id/share', async (req, res) => { res.json(await share(req, res, null)); });
  async function share(req: express.Request, res: express.Response, wanted: { code: boolean } | null) {
    const saved = z.uuid().safeParse(req.params.id).success ? await store!.setShare(currentUser(res).id, req.params.id as string, wanted) : null;
    if (!saved) throw new HttpError(404, 'no_review', 'That review does not exist');
    return saved;
  }

  const limit = rateLimit({
    windowMs: 60_000,
    limit: submissionsPerMinute,
    keyGenerator: (_req, res) => currentUser(res as express.Response).id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'too_many_requests', 'You are submitting very quickly. Please wait a minute.')),
  });

  // Only a submission can do without the AI.
  const aiLimit = limiter.use('ai', (req) => !reviewer || (req.path === '/' && (req.body?.ai === false || req.body?.private === true)));

  // A pull request's files under the same rules as submitted ones. What breaks them is left out.
  // Somebody's own connection opens their private repositories. Otherwise only public ones can be read.
  async function readPull(url: string, userId: string): Promise<{ files: { fileName: string; content: string }[]; pull: PullInfo }> {
    const where = parseForgeUrl(url);
    if (!where) throw new HttpError(400, 'invalid', PULL_HELP);
    const mine = await hub?.tokenFor(userId, where.kind, where.repo);
    if (!(where.kind === 'github' ? github : forges)) throw new HttpError(503, 'github_not_configured', 'Pull requests cannot be read on this server yet');
    const { info, files } = mine || where.kind !== 'github' ? await forges!.pull(where, mine?.token ?? null) : await github!.pull(url);
    const checked = files.map((f) => ({ f, ok: sentFile.safeParse(f) }));
    const fine = checked.flatMap(({ f, ok }) => (ok.success && ok.data.fileName === f.fileName ? [ok.data] : []));
    if (!fine.length) throw new HttpError(422, 'no_code', 'None of the code files in this pull request could be read.');
    const names = new Set(fine.map((f) => f.fileName));
    return { files: fine, pull: { ...info, changed: Object.fromEntries(Object.entries(info.changed).filter(([name]) => names.has(name))), leftOut: [...info.leftOut, ...files.filter((f) => !names.has(f.fileName)).map((f) => ({ fileName: f.fileName, why: 'not a text file' }))] } };
  }

  // What a pull request holds, before it is submitted.
  router.post('/pull', limit, express.json({ limit: '2kb' }), async (req, res) => {
    const { files, pull } = await readPull(parse(z.strictObject({ url: z.string().max(500) }), req.body).url, currentUser(res).id);
    const lines = (name: string) => pull.changed[name]?.reduce((n, [from, to]) => n + to - from + 1, 0) ?? null;
    const { changed: _, ...about } = pull;
    res.json({ pull: about, files: files.map((f) => ({ fileName: f.fileName, changedLines: lines(f.fileName) })) });
  });

  // One review that the automatic checks have finished. Others can read some reviews, but these
  // tools use up someone's AI share and write into the report, so they are for its author.
  async function checked(req: express.Request, res: express.Response, who: Access[] = ['own']): Promise<Review> {
    if (!reviewer) throw new HttpError(503, 'ai_not_configured', 'AI reviews are not set up on this server yet');
    const review = z.uuid().safeParse(req.params.id).success ? await store!.get(currentUser(res).id, req.params.id as string) : null;
    if (!review?.report || review.status !== 'done') throw new HttpError(404, 'no_review', 'There is no checked review with that id');
    if (review.private) throw new HttpError(409, 'private', 'This was a private review: its code is gone, and the AI never sees private code');
    if (!who.includes(review.access)) throw new HttpError(403, 'not_yours', 'Only the person who submitted this code can do that');
    return review;
  }
  function parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
    return parsed.data;
  }
  const small = express.json({ limit: '10kb' });
  const own = (res: express.Response) => {
    const { explainLevel: level, explainLanguage: language } = currentUser(res).profile;
    return { level, language };
  };
  // Results are saved inside the review's AI part, so it has to have one.
  function needsAi(review: Review) {
    if (!review.ai) throw new HttpError(409, 'ai_not_requested', 'Run the AI review first');
  }

  addLearnRoutes(router, {
    store: () => store!, checker, tables, reviewer, aiLimit, parse, own,
    async ready(req, res, who) {
      const review = await checked(req, res, who);
      needsAi(review);
      return review;
    },
    answer: (work) => work.catch((err) => { throw explained(err); }),
  });
  const mayJudge = async (res: express.Response, review: Review) => {
    if (review.access === 'team' && teams && (await teams.role(review.project.teamId!, currentUser(res).id)) === 'viewer') throw new HttpError(403, 'viewer', 'Viewers can read, but not change anything');
  };
  addToolRoutes(router, {
    store: () => store!, tables, checker, ai, teams, packages, notices, aiLimit, limit, parse, own, readable,
    async ready(req, res, who) {
      const review = await checked(req, res, who);
      needsAi(review);
      return review;
    },
    answer: (work) => work.catch((err) => { throw explained(err); }),
    added: (id) => checker?.add(id),
  });
  addStructureRoutes(router, { tables, parse, readable });
  router.get('/:id', getOne);

  // Anybody who can read a review.
  async function readable(req: express.Request, res: express.Response): Promise<Review> {
    const review = z.uuid().safeParse(req.params.id).success ? await store!.get(currentUser(res).id, req.params.id as string) : null;
    if (!review) throw new HttpError(404, 'no_review', 'That review does not exist');
    return review;
  }
  router.post('/:id/dismissals', small, async (req, res) => {
    const { findingId, ...how } = parse(z.strictObject({ findingId: z.uuid(), everywhere: z.boolean(), reason: z.enum(REASONS), note: plain(300) }), req.body);
    const review = await readable(req, res);
    await mayJudge(res, review);
    const finding = review.findings.find((f) => f.id === findingId);
    if (!finding) throw new HttpError(404, 'no_finding', 'That finding is not in this review');
    if (finding.dismissed) throw new HttpError(409, 'dismissed', 'That finding is already dismissed');
    const me = currentUser(res);
    const dismissed = await store!.dismiss(review, { id: me.id, name: me.profile.fullName }, finding, { ...how, note: maskSecrets(how.note).code });
    // "Wrong" says that CodeVerity made a mistake. "Intended" and "minor" do not.
    if (how.reason === 'wrong') await outcome(tables, review.id, finding, false, 'dismissed');
    if (review.project.teamId && !review.project.assignmentId) await notices?.log(review.project.teamId, me.id, 'dismissed', finding.issue);
    res.status(201).json({ dismissed });
  });
  router.delete('/:id/dismissals/:dismissal', async (req, res) => {
    const review = await readable(req, res);
    await mayJudge(res, review);
    const id = req.params.dismissal;
    if (!z.uuid().safeParse(id).success || !(await store!.undismiss(review.project.id, id))) throw new HttpError(404, 'no_dismissal', 'That finding was not dismissed');
    res.status(204).end();
  });

  const discussed = async (req: express.Request, res: express.Response) => {
    const review = await readable(req, res);
    if (!teams || !review.project.teamId) throw new HttpError(409, 'no_team', 'Only reviews in a team have comments');
    return review;
  };
  router.get('/:id/comments', async (req, res) => {
    res.json({ comments: await teams!.comments((await discussed(req, res)).id) });
  });
  router.post('/:id/comments', small, async (req, res) => {
    const c = parse(z.strictObject({ body: plain(2000).refine((s) => s !== '', 'Write something first'), fileName: z.string().nullable(), line: z.int().min(1).nullable() }), req.body);
    const review = await discussed(req, res);
    await mayJudge(res, review);
    if (c.fileName !== null && !review.files.some((f) => f.fileName === c.fileName)) throw new HttpError(404, 'no_file', 'That file is not in this review');
    if ((await teams!.comments(review.id)).length >= MAX_COMMENTS) throw new HttpError(409, 'too_many', `A review can have at most ${MAX_COMMENTS} comments`);
    await teams!.addComment(review.id, currentUser(res).id, { body: maskSecrets(c.body).code, fileName: c.fileName, line: c.fileName === null ? null : c.line });
    await announce(res, review, c.body, c.fileName && c.line ? `${c.fileName}:${c.line}` : '');
    res.status(201).json({ comments: await teams!.comments(review.id) });
  });
  // Tells the people who were named with @, and otherwise the author of the code.
  async function announce(res: express.Response, review: Review, body: string, place: string) {
    const team = notices && await teams!.get(review.project.teamId!);
    if (!team) return;
    const me = currentUser(res);
    // Only people who can open the review hear about it.
    const people = team.kind === 'team' ? team.members : team.members.filter((m) => m.id === review.author.id || m.id === team.ownerId);
    let rest = body.toLowerCase();
    const named: string[] = [];
    for (const m of people.toSorted((a, b) => b.name.length - a.name.length)) {
      const tag = `@${m.name.toLowerCase()}`;
      if (m.name && rest.includes(tag)) { rest = rest.replaceAll(tag, ' '); named.push(m.id); }
    }
    const link = `/reviews/${review.id}`;
    const text = `${me.profile.fullName || 'Somebody'}`;
    await notices!.tell(named.filter((id) => id !== me.id), { kind: 'mention', body: `${text} mentioned you in ${review.project.name}${place && ` (${place})`}`, link });
    if (review.author.id !== me.id && !named.includes(review.author.id)) await notices!.tell([review.author.id], { kind: 'comment', body: `${text} commented on ${review.project.name}${place && ` (${place})`}`, link });
  }
  router.delete('/:id/comments/:comment', async (req, res) => {
    const review = await discussed(req, res);
    const id = req.params.comment;
    if (!z.uuid().safeParse(id).success || !(await teams!.removeComment(review.id, currentUser(res).id, id))) throw new HttpError(404, 'no_comment', 'That comment does not exist');
    res.status(204).end();
  });

  const again = (yes: boolean) => { const who = asker.getStore(); if (who && yes) who.fresh = true; };
  // Starts an AI review, or runs it again.
  router.post('/:id/ai', small, aiLimit, async (req, res) => {
    const wanted = parse(z.strictObject({ style: styleSchema.nullable().optional() }), req.body);
    const { id, ai: old } = await checked(req, res);
    const style = wanted.style === undefined ? old?.style : wanted.style ?? undefined;
    // Somebody who asks again about a finished review wants a new answer, not the saved one.
    if (!(await store!.requestAi(currentUser(res).id, id, { ...own(res), ...(style && { style }), ...(old?.status === 'done' && { fresh: true }) }))) throw new HttpError(409, 'ai_running', 'The AI review is already on its way');
    reviewer!.add(id);
    res.status(202).json({ id });
  });
  router.post('/:id/explanation', small, aiLimit, async (req, res) => {
    const choice = parse(wording, req.body);
    const review = await checked(req, res);
    needsAi(review);
    again(Boolean(review.ai!.explanations[`${choice.language}-${choice.level}`]));
    res.json({ explanation: await reviewer!.explain(review, choice).catch((err) => { throw explained(err); }) });
  });
  router.post('/:id/docs', small, aiLimit, async (req, res) => {
    const review = await checked(req, res);
    needsAi(review);
    again(Boolean(review.ai!.docs));
    res.json({ docs: await reviewer!.document(review).catch((err) => { throw explained(err); }) });
  });
  router.post('/:id/refactor', small, aiLimit, async (req, res) => {
    const { fileName: name } = parse(z.strictObject({ fileName: z.string() }), req.body);
    const review = await checked(req, res);
    needsAi(review);
    if (!review.files.some((f) => f.fileName === name)) throw new HttpError(404, 'no_file', 'That file is not in this review');
    res.json({ refactor: await reviewer!.refactor(review, name, own(res)).catch((err) => { throw explained(err); }) });
  });

  // Runs the checks again after they failed.
  router.post('/:id/retry', limit, async (req, res) => {
    const { id } = z.object({ id: z.uuid() }).safeParse(req.params).data ?? {};
    if (!id || !(await store!.retry(currentUser(res).id, id))) throw new HttpError(404, 'no_review', 'There is no failed review to check again');
    checker?.add(id);
    res.status(202).json({ id });
  });

  router.post(
    '/',
    limit,
    // Larger than the code itself, because JSON escapes every quote and line break.
    express.json({ limit: '6mb' }),
    aiLimit,
    limiter.use('reviews'),
    async (req, res) => {
      const parsed = submission.safeParse(req.body ?? {});
      if (!parsed.success) throw new HttpError(400, 'invalid', explain(parsed.error, req.body), z.treeifyError(parsed.error));

      const { projectId, projectName, teamId, assignmentId, previousId } = parsed.data;
      if (previousId) {
        const previous = await store!.get(currentUser(res).id, previousId);
        if (!previous || previous.project.id !== projectId) throw new HttpError(404, 'no_previous', 'The earlier review is not in this project');
      }

      const maskedSecrets: MaskedSecret[] = [];
      const { files: code, pull } = parsed.data.pullUrl ? await readPull(parsed.data.pullUrl, currentUser(res).id) : { files: parsed.data.files, pull: undefined };
      const files = code.map((f): CodeFile => {
        const masked = maskSecrets(f.content);
        maskedSecrets.push(...masked.found.map((s) => ({ fileName: f.fileName, ...s })));
        return { fileName: f.fileName, language: languageOf(f.fileName)!, content: masked.code };
      });
      // The command line and the editors only know a name, so the same name means the same project.
      const same = publicApi && projectName && !teamId ? (await store!.projects(currentUser(res).id)).find((p) => p.name === projectName && !p.teamId)?.id : undefined;
      const id = await store!.create(currentUser(res).id, { project: assignmentId ? { assignmentId } : same ? { id: same } : projectId ? { id: projectId } : { name: projectName!, teamId }, files, maskedSecrets, previousId, pull, ...(parsed.data.private && { private: true }), ...(reviewer && parsed.data.ai && !parsed.data.private && { ai: { ...own(res), ...(parsed.data.style && { style: parsed.data.style }) } }) });
      checker?.add(id);
      res.status(201).json({ id, maskedSecrets });
    },
  );

  return router;
}
