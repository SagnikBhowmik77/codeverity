// For teachers: criteria and draft marks, different versions of an assignment, and who may need help.
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import { criteriaQuestion, marksQuestion, variantsQuestion, type Criterion } from '../ai/planning.ts';
import { chooseFiles } from '../ai/prompts.ts';
import { cut, place, plain, said } from '../ai/toolkit.ts';
import { HttpError } from '../errors.ts';
import { currentUser } from '../middleware.ts';
import type { Review } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import { struggling } from '../struggling.ts';
import { orElse, type Tables } from '../tables.ts';
import type { Team } from '../teams.ts';
import { explained } from './reviews.ts';
import type { TeamworkDeps } from './teamwork.ts';

export type Variant = { title: string; brief: string; changed: string };
type Mark = { name: string; of: number; points: number; note: string; proof: { fileName: string; line: number; evidence: string } | null; sure: boolean };
export type MarkData = { model: string | null; marks: Mark[]; comment: string };
type MarkRow = { review_id: string; assignment_id: string; student_id: string; data: MarkData; sent_at: string | null; updated_at: string };
type Rubric = { assignment_id: string; criteria: Criterion[] };
type Variants = { assignment_id: string; variants: Variant[] };
type Given = { assignment_id: string; user_id: string; number: number };

const criterion = z.strictObject({ name: said(120), points: z.int().min(1, 'A criterion is worth at least 1 point').max(1000), how: plain(1000).default('') });

// The version of an assignment that this student has. The first time somebody asks, they get one of
// those that the fewest others have. Null when everybody has the same.
export async function variantFor(tables: Tables | null, assignmentId: string, userId: string): Promise<Variant | null> {
  if (!tables) return null;
  const [row] = await orElse(tables.rows<Variants>('assignment_variants', { assignment_id: assignmentId }, { order: 'updated_at', limit: 1 }), []);
  if (!row?.variants.length) return null;
  const mine = async () => (await tables.rows<Given>('variant_students', { assignment_id: assignmentId, user_id: userId }, { limit: 1 }))[0];
  let given = await mine();
  if (!given || given.number >= row.variants.length) {
    const all = await tables.rows<Given>('variant_students', { assignment_id: assignmentId }, { limit: 1000 });
    const count = row.variants.map((_, n) => all.filter((g) => g.number === n && g.user_id !== userId).length);
    const number = count.indexOf(Math.min(...count));
    // Two requests at once must not give two versions, so the first one stays.
    if (given) await tables.change('variant_students', { assignment_id: assignmentId, user_id: userId }, { number });
    else await tables.add('variant_students', { assignment_id: assignmentId, user_id: userId, number }, { on: 'assignment_id,user_id', keep: true });
    given = (await mine())!;
  }
  return row.variants[given.number];
}
// What a student reads as the text of the assignment.
export async function briefFor<A extends { id: string; brief: string }>(tables: Tables | null, a: A, userId: string): Promise<A> {
  const v = await variantFor(tables, a.id, userId);
  return v ? { ...a, brief: v.brief } : a;
}
// A student sees a mark only after it was sent.
export async function markOf(tables: Tables | null, reviewId: string, teacher: boolean): Promise<{ data: MarkData; sentAt: string | null } | null> {
  const [m] = tables ? await orElse(tables.rows<MarkRow>('marks', { review_id: reviewId }, { order: 'updated_at', limit: 1 }), []) : [];
  return m && (teacher || m.sent_at) ? { data: m.data, sentAt: m.sent_at } : null;
}

export function addMarkingRoutes(router: Router, { teams, reviews, tables, ai, limiter, notices, parse, mine, managed }: TeamworkDeps) {
  const t = () => { if (!tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return tables; };
  const me = (res: Response) => currentUser(res).id;
  const wording = (res: Response) => ({ level: currentUser(res).profile.explainLevel, language: currentUser(res).profile.explainLanguage });
  const asked = <T>(work: Promise<T>) => work.catch((err) => { throw explained(err); });
  const model = () => { if (!ai) throw new HttpError(503, 'ai_not_configured', 'The AI is not set up on this server yet'); return ai; };
  const now = () => new Date().toISOString();
  async function aClass(req: Request, res: Response) {
    const team = await managed(req, res);
    if (team.kind !== 'class') throw new HttpError(409, 'wrong_kind', 'Only a class has this');
    return team;
  }
  async function assignmentOf(req: Request, res: Response) {
    const team = await aClass(req, res);
    const a = team.assignments.find((x) => x.id === req.params.assignment);
    if (!a) throw new HttpError(404, 'no_assignment', 'That assignment does not exist');
    return { team, a };
  }
  const rubricOf = async (id: string) => (await t().rows<Rubric>('rubrics', { assignment_id: id }, { order: 'updated_at', limit: 1 }))[0]?.criteria ?? null;
  // A submission of this class, with its assignment.
  async function submission(req: Request, res: Response, team: Team) {
    const id = String(req.params.review);
    const review = z.uuid().safeParse(id).success ? await reviews().get(me(res), id) : null;
    const a = review?.project.teamId === team.id ? team.assignments.find((x) => x.id === review.project.assignmentId) : undefined;
    if (!review?.report || !a) throw new HttpError(404, 'no_review', 'That is not a checked submission of this class');
    const criteria = await rubricOf(a.id);
    if (!criteria?.length) throw new HttpError(409, 'no_rubric', 'Write the marking criteria of this assignment first');
    return { review: review as Review, a, criteria };
  }
  const shown = (m: MarkRow) => ({ reviewId: m.review_id, assignmentId: m.assignment_id, studentId: m.student_id, ...m.data, total: m.data.marks.reduce((n, x) => n + x.points, 0), of: m.data.marks.reduce((n, x) => n + x.of, 0), sentAt: m.sent_at });

  // Everything about marking on the page of a class. Students get only what was sent to them.
  router.get('/:id/marking', async (req, res) => {
    const team = await mine(req, res);
    const role = await teams().role(team.id, me(res));
    if (role !== 'owner' && role !== 'admin') {
      const marks = await orElse(t().rows<MarkRow>('marks', { team_id: team.id, student_id: me(res) }, { order: 'updated_at', limit: 500 }), []);
      return void res.json({ marks: marks.filter((m) => m.sent_at).map(shown) });
    }
    const [marks, rubrics, variants] = await Promise.all([
      orElse(t().rows<MarkRow>('marks', { team_id: team.id }, { order: 'updated_at', limit: 1000 }), []), orElse(t().rows<Rubric>('rubrics', { team_id: team.id }, { order: 'updated_at' }), []), orElse(t().rows<Variants>('assignment_variants', { team_id: team.id }, { order: 'updated_at' }), []),
    ]);
    const given = variants.length ? await t().rows<Given>('variant_students', { assignment_id: variants.map((v) => v.assignment_id) }, { limit: 1000 }) : [];
    res.json({
      marks: marks.map(shown), rubrics: Object.fromEntries(rubrics.map((r) => [r.assignment_id, r.criteria])),
      variants: Object.fromEntries(variants.map((v) => [v.assignment_id, { variants: v.variants, students: Object.fromEntries(given.filter((g) => g.assignment_id === v.assignment_id).map((g) => [g.user_id, g.number])) }])),
    });
  });

  // ── criteria ──
  router.put('/:id/assignments/:assignment/rubric', async (req, res) => {
    const { criteria } = parse(z.strictObject({ criteria: z.array(criterion).max(15, 'Use at most 15 criteria') }), req.body);
    const { team, a } = await assignmentOf(req, res);
    if (criteria.length) await t().add('rubrics', { assignment_id: a.id, team_id: team.id, criteria, updated_at: now() }, { on: 'assignment_id' });
    else await t().remove('rubrics', { assignment_id: a.id });
    res.json({ criteria });
  });
  router.post('/:id/assignments/:assignment/rubric/suggest', limiter.use('ai'), async (req, res) => {
    const { text } = parse(z.strictObject({ text: plain(8000).default('') }), req.body);
    const { a } = await assignmentOf(req, res);
    const from = maskSecrets(text).code || a.brief;
    if (from.trim().length < 20) throw new HttpError(400, 'invalid', 'Paste how you mark, or write a text for the assignment first');
    const { data, model: by } = await asked(model().ask(criteriaQuestion(a.title, from, wording(res))));
    const criteria = data.criteria.filter((c) => c.name.trim() && c.points >= 1).slice(0, 10).map((c) => ({ name: cut(c.name, 120), points: Math.min(1000, Math.round(c.points)), how: cut(c.how, 1000) }));
    if (!criteria.length) throw new HttpError(422, 'no_criteria', 'No criteria were found in this text');
    res.json({ model: by, criteria });
  });

  // ── marks: the AI writes a draft, the teacher decides ──
  router.post('/:id/marks/:review/draft', limiter.use('ai'), async (req, res) => {
    const team = await aClass(req, res);
    const { review, a, criteria } = await submission(req, res, team);
    const [old] = await t().rows<MarkRow>('marks', { review_id: review.id }, { order: 'updated_at', limit: 1 });
    if (old?.sent_at) throw new HttpError(409, 'sent', 'These marks were sent already. Take them back before you make a new draft.');
    const files = chooseFiles(review.files, 160_000).chosen;
    if (review.private || !files.length) throw new HttpError(409, 'no_code', 'There is no code here that the AI can read');
    const { brief } = await briefFor(tables, a, review.author.id);
    const known = review.findings.filter((f) => f.severity !== 'info' && !f.dismissed).slice(0, 40).map((f) => `- ${f.fileName}:${f.line ?? '?'} [${f.severity}] ${f.issue}`);
    const { data, model: by } = await asked(model().ask(marksQuestion(a.title, brief, criteria, files, known, wording(res))));
    const marks = criteria.map((c, i): Mark => {
      const m = data.marks.find((x) => x.number === i + 1);
      const proof = m?.quote.trim() ? place(files, m) : null;
      const points = m ? Math.round(Math.max(0, Math.min(c.points, m.points)) * 2) / 2 : 0;
      // Points without a line that shows why are for the teacher to check.
      return { name: c.name, of: c.points, points, note: m ? cut(m.note, 1000) : '', proof, sure: Boolean(m?.sure && (proof || !m.quote.trim())) };
    });
    const row = await t().add<MarkRow>('marks', { review_id: review.id, assignment_id: a.id, team_id: team.id, student_id: review.author.id, data: { model: by, marks, comment: cut(data.comment, 1500) }, sent_at: null, updated_at: now() }, { on: 'review_id' });
    res.json({ mark: shown(row!) });
  });
  router.put('/:id/marks/:review', async (req, res) => {
    const wanted = parse(z.strictObject({ marks: z.array(z.strictObject({ points: z.number().min(0), note: plain(1000) })).max(15), comment: plain(2000), send: z.boolean() }), req.body);
    const team = await aClass(req, res);
    const { review, a, criteria } = await submission(req, res, team);
    const [old] = await t().rows<MarkRow>('marks', { review_id: review.id }, { order: 'updated_at', limit: 1 });
    // Marks belong to the criteria they were given for, even if those change later.
    const base: Mark[] = old?.data.marks.length === wanted.marks.length ? old.data.marks : criteria.map((c) => ({ name: c.name, of: c.points, points: 0, note: '', proof: null, sure: true }));
    if (base.length !== wanted.marks.length) throw new HttpError(409, 'changed', 'The criteria have changed. Load the page again.');
    const marks = base.map((m, i) => ({ ...m, points: Math.min(m.of, wanted.marks[i].points), note: maskSecrets(wanted.marks[i].note).code, sure: true }));
    const row = await t().add<MarkRow>('marks', { review_id: review.id, assignment_id: a.id, team_id: team.id, student_id: review.author.id, data: { model: old?.data.model ?? null, marks, comment: maskSecrets(wanted.comment).code }, sent_at: wanted.send ? now() : null, updated_at: now() }, { on: 'review_id' });
    if (wanted.send) await notices?.tell([review.author.id], { kind: 'team', body: `Your marks for “${a.title}” are here: ${marks.reduce((n, m) => n + m.points, 0)} of ${marks.reduce((n, m) => n + m.of, 0)}`, link: `/reviews/${review.id}` });
    res.json({ mark: shown(row!) });
  });
  router.delete('/:id/marks/:review', async (req, res) => {
    const team = await aClass(req, res);
    if (z.uuid().safeParse(req.params.review).success) await t().remove('marks', { review_id: String(req.params.review), team_id: team.id });
    res.status(204).end();
  });

  // ── a different task for each student ──
  router.post('/:id/assignments/:assignment/variants/suggest', limiter.use('ai'), async (req, res) => {
    const { count, wish } = parse(z.strictObject({ count: z.int().min(2).max(6), wish: plain(500).default('') }), req.body);
    const { a } = await assignmentOf(req, res);
    if (a.brief.trim().length < 40) throw new HttpError(409, 'no_brief', 'Write the text of the assignment first. The versions are made from it.');
    const { data, model: by } = await asked(model().ask(variantsQuestion(a.title, a.brief, count, maskSecrets(wish).code, wording(res))));
    const variants = data.variants.filter((v) => v.brief.trim().length >= 40).slice(0, count).map((v) => ({ title: cut(v.title, 120), brief: cut(v.brief, 12_000), changed: cut(v.changed, 1000) }));
    if (variants.length < 2) throw new HttpError(503, 'ai_unreadable', 'The AI could not give a complete answer. Please try again.');
    res.json({ model: by, variants });
  });
  router.put('/:id/assignments/:assignment/variants', async (req, res) => {
    const { variants } = parse(z.strictObject({ variants: z.array(z.strictObject({ title: said(120), brief: said(12_000), changed: plain(1000).default('') })).max(6) }).refine((v) => v.variants.length !== 1, 'Keep at least two versions, or none'), req.body);
    const { team, a } = await assignmentOf(req, res);
    if (variants.length) await t().add('assignment_variants', { assignment_id: a.id, team_id: team.id, variants: variants.map((v) => ({ ...v, brief: maskSecrets(v.brief).code })), updated_at: now() }, { on: 'assignment_id' });
    else { await t().remove('assignment_variants', { assignment_id: a.id }); await t().remove('variant_students', { assignment_id: a.id }); }
    res.json({ variants });
  });

  router.get('/:id/struggling', async (req, res) => {
    const team = await aClass(req, res);
    const roles = await teams().roles(team.id);
    const teachers = new Set([team.ownerId, ...Object.entries(roles).filter(([, r]) => r === 'admin').map(([id]) => id)]);
    res.json(struggling(team, await reviews().digests({ teamId: team.id }), teachers));
  });
}
