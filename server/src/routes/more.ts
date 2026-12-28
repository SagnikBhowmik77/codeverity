// The third round of what a review page can do without the AI: diagrams, readiness checks, and
// changes that can be taken back.
import express, { type Request, type RequestHandler, type Response, type Router } from 'express';
import { z } from 'zod';
import type { Checker } from '../analysis/checker.ts';
import { takeBack, undoEdits, without, type FileEdit } from '../changes.ts';
import { HttpError } from '../errors.ts';
import type { Review, ReviewStore } from '../reviews.ts';
import { orElse, type Tables } from '../tables.ts';
import type { TeamStore } from '../teams.ts';
import type { Wording } from '../ai/types.ts';

export type Change = { id: string; user_id: string; project_id: string; review_id: string | null; kind: 'fix' | 'rename' | 'remove' | 'undo'; title: string; edits: FileEdit[]; undone_at: string | null; created_at: string };
type Files = Review['files'];
type More = {
  store: () => ReviewStore; tables: Tables | null; checker: () => Checker; teams: TeamStore | null; aiOn: boolean; limit: RequestHandler;
  me(res: Response): string; own(res: Response): Wording; added(id: string): void;
  parse<T>(schema: z.ZodType<T>, body: unknown): T;
  checkedReview(req: Request, res: Response): Promise<Review>;
};
const MAX_EDITS = 200_000; // characters kept to take one change back

export function addMoreRoutes(router: Router, t: More) {
  const small = express.json({ limit: '60kb' });
  const plainFiles = (review: Review) => review.files.map(({ fileName, language, content }) => ({ fileName, language, content }));
  const functionAt = (review: Review, value: unknown) => {
    const index = Number(value);
    if (!Number.isInteger(index) || !review.report!.functions[index]) throw new HttpError(404, 'no_function', 'That function is not in this review');
    return index;
  };
  const mayChange = async (req: Request, res: Response) => {
    const review = await t.checkedReview(req, res);
    if (review.access === 'teacher') throw new HttpError(403, 'not_yours', 'Only the person who submitted this code can do that');
    if (review.access === 'team' && t.teams && (await t.teams.role(review.project.teamId!, t.me(res))) === 'viewer') throw new HttpError(403, 'viewer', 'Viewers can read, but not change anything');
    return review;
  };
  // Saves a changed copy as the next version, and how to get back.
  async function save(res: Response, review: Review, files: Files, kind: Change['kind'], title: string): Promise<string> {
    const changed = files.filter((f) => f.content !== review.files.find((x) => x.fileName === f.fileName)?.content);
    const id = await t.store().create(t.me(res), { project: { id: review.project.id }, files, maskedSecrets: review.maskedSecrets, previousId: review.id, ...(review.ai && t.aiOn && { ai: t.own(res) }) });
    const edits = changed.flatMap((f) => undoEdits(f.fileName, review.files.find((x) => x.fileName === f.fileName)!.content, f.content));
    // Before the database update there is no history yet, but the change itself still works.
    if (t.tables && JSON.stringify(edits).length <= MAX_EDITS) await orElse(t.tables.add('applied_fixes', { user_id: t.me(res), project_id: review.project.id, review_id: id, kind, title: title.slice(0, 300), edits }), null);
    t.added(id);
    return id;
  }
  const syntaxErrors = async (files: Files) => (await t.checker().analyse(files, [])).findings.filter((f) => f.category === 'syntax').length;

  // ── pictures ──
  router.get('/:id/flow', async (req, res) => {
    const review = await t.checkedReview(req, res);
    const fn = review.report!.functions[functionAt(review, req.query.function)];
    const file = plainFiles(review).find((f) => f.fileName === fn.fileName);
    const flow = file ? await t.checker().flow(file, fn.name, fn.line) : null;
    if (!flow) throw new HttpError(409, 'no_flow', 'This function could not be drawn');
    res.json({ flow });
  });
  router.get('/:id/tables', async (req, res) => { res.json({ model: await t.checker().dataModel(plainFiles(await t.checkedReview(req, res))) }); });

  // ── ready for real people? ──
  router.get('/:id/ready', async (req, res) => {
    const review = await t.checkedReview(req, res);
    res.json({ ready: await t.checker().ready(plainFiles(review), review.maskedSecrets) });
  });

  // ── better names ──
  const name = z.string().regex(/^[\p{L}_$][\p{L}\p{N}_$]{0,79}$/u, 'That cannot be a name in code');
  router.post('/:id/rename', small, t.limit, async (req, res) => {
    const { wishes, save: keep } = t.parse(z.strictObject({ wishes: z.array(z.strictObject({ fileName: z.string().max(260), line: z.int().min(1), old: name, new: name })).min(1).max(12), save: z.boolean() }), req.body);
    const review = keep ? await mayChange(req, res) : await t.checkedReview(req, res);
    const found = await t.checker().rename(plainFiles(review), wishes);
    if (!keep) { res.json(found); return; }
    if (!found.files.length) throw new HttpError(409, 'no_change', 'None of these names can be changed safely');
    const files = review.files.map((f) => ({ ...f, content: found.files.find((x) => x.fileName === f.fileName)?.content ?? f.content }));
    if (await syntaxErrors(files) > await syntaxErrors(review.files)) throw new HttpError(409, 'would_break', 'With these names the code could not be read any more, so nothing was changed');
    res.status(201).json({ ...found, id: await save(res, review, files, 'rename', found.done.map((d) => `${d.old} → ${d.new}`).join(', ')) });
  });

  // ── safe to delete? ──
  router.get('/:id/removal', async (req, res) => {
    const review = await t.checkedReview(req, res);
    const { from: _, to: __, ...evidence } = await t.checker().removal(plainFiles(review), review.report!, functionAt(review, req.query.function));
    res.json({ evidence });
  });
  router.post('/:id/removal', small, t.limit, async (req, res) => {
    const { function: wanted } = t.parse(z.strictObject({ function: z.int().min(0) }), req.body);
    const review = await mayChange(req, res);
    const index = functionAt(review, wanted);
    const e = await t.checker().removal(plainFiles(review), review.report!, index);
    if (e.verdict === 'no') throw new HttpError(409, 'in_use', 'Other code still uses this function');
    const content = without(review.files.find((f) => f.fileName === e.fileName)!, review.report!, index, e.from, e.to);
    if (content === null) throw new HttpError(409, 'would_break', 'It shares its lines with other code, so please delete it by hand');
    const files = review.files.map((f) => (f.fileName === e.fileName ? { ...f, content } : { ...f }));
    if (!content.trim() || await syntaxErrors(files) > await syntaxErrors(review.files)) throw new HttpError(409, 'would_break', 'Without it the file could not be read any more, so nothing was changed');
    res.status(201).json({ id: await save(res, review, files, 'remove', `Removed ${e.name}`) });
  });

  // ── what was changed here, and taking it back ──
  router.get('/:id/changes', async (req, res) => {
    const review = await t.checkedReview(req, res);
    const rows = t.tables ? await t.tables.rows<Change>('applied_fixes', { project_id: review.project.id }, { limit: 100 }) : [];
    const now = new Map(review.files.map((f) => [f.fileName, f.content]));
    res.json({ changes: rows.map((c) => ({ id: c.id, kind: c.kind, title: c.title, reviewId: c.review_id, createdAt: c.created_at, undone: c.undone_at !== null, mine: c.user_id === t.me(res), edits: c.edits, fits: takeBack(now, c.edits) !== null })) });
  });
  router.post('/:id/changes/:change/undo', t.limit, async (req, res) => {
    const review = await mayChange(req, res);
    const id = z.uuid().safeParse(req.params.change).success ? String(req.params.change) : null;
    if (!t.tables || !id) throw new HttpError(404, 'not_found', 'That change does not exist');
    const [change] = await t.tables.rows<Change>('applied_fixes', { id, project_id: review.project.id });
    if (!change) throw new HttpError(404, 'not_found', 'That change does not exist');
    if (change.undone_at) throw new HttpError(409, 'undone', 'That change was taken back already');
    const files = takeBack(new Map(review.files.map((f) => [f.fileName, f.content])), change.edits);
    if (!files) throw new HttpError(409, 'no_fit', 'The code around it has changed since, so it cannot be taken back by itself');
    // Whoever is first takes it back; a second click finds it done.
    if (!(await t.tables.change('applied_fixes', { id, undone_at: null }, { undone_at: new Date().toISOString() })).length) throw new HttpError(409, 'undone', 'That change was taken back already');
    try {
      res.status(201).json({ id: await save(res, review, review.files.map((f) => ({ ...f, content: files.get(f.fileName) ?? f.content })), 'undo', `Took back: ${change.title}`) });
    } catch (err) {
      await t.tables.change('applied_fixes', { id }, { undone_at: null });
      throw err;
    }
  });
  return { save, mayChange };
}
