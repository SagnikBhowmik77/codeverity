import type { RequestHandler, Response, Router } from 'express';
import express from 'express';
import { z } from 'zod';
import type { Reviewer } from '../ai/reviewer.ts';
import type { AiState, Wording } from '../ai/types.ts';
import type { Checker } from '../analysis/checker.ts';
import { HttpError } from '../errors.ts';
import { habits } from '../habits.ts';
import { languageOf, runs } from '../languages.ts';
import { isTool, toolOf } from '../ai/tools.ts';
import { currentUser } from '../middleware.ts';
import type { Review, ReviewStore } from '../reviews.ts';
import type { Access } from '../teams.ts';
import { record } from '../progress.ts';
import type { Tables } from '../tables.ts';
import { maskSecrets } from '../secrets.ts';

type Tools = {
  store: () => ReviewStore;
  checker: Checker | null;
  tables: Tables | null;
  reviewer: Reviewer | null;
  aiLimit: RequestHandler;
  // A checked review whose author allowed the AI to read it. Only for its author, or also for
  // the teacher.
  ready(req: express.Request, res: Response, who?: Access[]): Promise<Review>;
  parse<T>(schema: z.ZodType<T>, body: unknown): T;
  own(res: Response): Wording;
  answer<T>(work: Promise<T>): Promise<T>;
};

const MAX_RUN = 2_000_000;
const text = (max: number) => z.string().max(max).refine((s) => !/[\0\p{Surrogate}]/u.test(s), 'This is not plain text');

// The points a viva answer should mention are kept back until the answers are marked.
export function hideAnswers(ai: AiState | null): AiState | null {
  const viva = ai?.learn?.viva;
  if (!ai || !viva || viva.marked) return ai;
  return { ...ai, learn: { ...ai.learn, viva: { ...viva, questions: viva.questions.map((q) => ({ ...q, points: [] })) } } };
}

// What somebody else may see of the learning tools: a teacher sees the viva, teammates do not,
// and practice is nobody else's business.
export function forAccess(ai: AiState | null, access: Access): AiState | null {
  if (!ai?.learn || access === 'own') return ai;
  const { practice: _, viva, tools, ...rest } = ai.learn;
  const shared = Object.fromEntries(Object.entries(tools ?? {}).filter(([name]) => isTool(name) && toolOf(name).shared));
  return { ...ai, learn: { ...rest, tools: shared, ...(access === 'teacher' && viva && { viva }) } };
}

export function addLearnRoutes(router: Router, { store, checker, tables, reviewer, aiLimit, ready, parse, own, answer }: Tools) {
  const small = express.json({ limit: '100kb' });
  const tutor = () => reviewer!.tutor;

  router.get('/learning', async (_req, res) => {
    const digests = await store().digests({ userId: currentUser(res).id });
    res.json({
      ...habits(digests),
      practice: digests.flatMap((d) => d.practice.map(({ id, createdAt, title, category, language, kind, state }) => ({ id, reviewId: d.id, project: d.project.name, createdAt, title, category, language, kind, state })))
        .filter((e) => e.state !== 'broken').sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  });

  // Turns JavaScript and TypeScript into plain scripts that the browser's sandbox can run.
  router.post('/prepare', express.json({ limit: '6mb' }), async (req, res) => {
    // The same file can come several times, as when small mistakes are planted in it.
    const { files, trace } = parse(z.strictObject({ files: z.array(z.strictObject({ fileName: z.string().min(1).max(260), content: z.string().max(MAX_RUN) })).min(1).max(90), trace: z.boolean().default(false) }), req.body);
    if (files.reduce((n, f) => n + f.content.length, 0) > MAX_RUN) throw new HttpError(413, 'too_large', 'That is too much code to run at once');
    const known = files.map((f) => ({ ...f, language: languageOf(f.fileName) }));
    const scripts = known.flatMap((f) => (f.language === 'javascript' || f.language === 'typescript' ? [{ ...f, language: f.language }] : []));
    if (!checker) throw new HttpError(503, 'db_not_configured', 'Running code is not set up on this server yet');
    res.json({ files: scripts.length ? await checker.prepare(scripts, trace) : [] });
  });

  router.post('/:id/viva', small, aiLimit, async (req, res) => {
    const review = await ready(req, res);
    const viva = await answer(tutor().askViva(review, own(res)));
    res.json({ viva: hideAnswers({ ...review.ai!, learn: { viva } })!.learn!.viva });
  });
  router.post('/:id/viva/answers', small, aiLimit, async (req, res) => {
    const { answers } = parse(z.strictObject({ answers: z.array(text(3000)).min(1).max(5) }), req.body);
    if (!answers.some((a) => a.trim())) throw new HttpError(400, 'invalid', 'Answer at least one question first');
    const review = await ready(req, res);
    const viva = review.ai!.learn?.viva;
    if (!viva || viva.marked) throw new HttpError(409, 'no_viva', 'There is no viva waiting for answers');
    const marked = await answer(tutor().markViva(review, answers.map((a) => maskSecrets(a).code), own(res)));
    await record(tables, currentUser(res).id, { kind: 'viva', reviewId: review.id, points: marked.questions.reduce((n, q) => n + (q.verdict === 'good' ? 1 : q.verdict === 'partly' ? 0.5 : 0), 0) / marked.questions.length });
    res.json({ viva: marked });
  });

  router.post('/:id/assignment', small, aiLimit, async (req, res) => {
    const { brief } = parse(z.strictObject({ brief: text(12_000).refine((s) => s.trim().length >= 20, 'Paste the text of the assignment first') }), req.body);
    const review = await ready(req, res, ['own', 'teacher']);
    res.json({ assignment: await answer(tutor().match(review, maskSecrets(brief.replace(/\r\n?/g, '\n').trim()).code, own(res))) });
  });

  router.post('/:id/tests', small, aiLimit, async (req, res) => {
    const { fileName } = parse(z.strictObject({ fileName: z.string() }), req.body);
    const review = await ready(req, res);
    if (!review.files.some((f) => f.fileName === fileName)) throw new HttpError(404, 'no_file', 'That file is not in this review');
    if (!review.report!.functions.some((f) => f.fileName === fileName)) throw new HttpError(409, 'no_functions', 'This file has no functions, so there is nothing a test could call');
    res.json({ tests: await answer(tutor().writeTests(review, fileName)) });
  });

  const aboutFinding = async (req: express.Request, res: Response) => {
    const { findingId } = parse(z.strictObject({ findingId: z.uuid() }), req.body);
    const review = await ready(req, res);
    const finding = review.findings.find((f) => f.id === findingId);
    if (!finding) throw new HttpError(404, 'no_finding', 'That finding is not in this review');
    return { review, finding };
  };
  router.post('/:id/repro', small, aiLimit, async (req, res) => {
    const { review, finding } = await aboutFinding(req, res);
    const { language } = review.files.find((f) => f.fileName === finding.fileName)!;
    if (!runs(language)) throw new HttpError(409, 'cannot_run', 'Only JavaScript, TypeScript and Python can run in the browser');
    res.json({ repro: await answer(tutor().reproduce(review, finding)) });
  });
  router.post('/:id/practice', small, aiLimit, async (req, res) => {
    const { review, finding } = await aboutFinding(req, res);
    res.json({ exercise: await answer(tutor().practise(review, finding, own(res))) });
  });
  router.put('/:id/practice/:exercise', small, async (req, res) => {
    const { state } = parse(z.strictObject({ state: z.enum(['ready', 'broken', 'solved']) }), req.body);
    const review = await ready(req, res);
    if (!review.ai!.learn?.practice?.some((e) => e.id === req.params.exercise)) throw new HttpError(404, 'no_exercise', 'That exercise does not exist');
    const exercise = review.ai!.learn.practice.find((e) => e.id === req.params.exercise)!;
    await tutor().setPractice(review, req.params.exercise as string, state);
    if (state === 'solved' && exercise.state !== 'solved') await record(tables, currentUser(res).id, { kind: 'practice', reviewId: review.id, topic: exercise.category, points: 1 });
    res.json({ state });
  });
}
