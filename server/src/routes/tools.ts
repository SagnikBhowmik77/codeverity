// Everything a review page can do beyond showing the review.
import type { Request, RequestHandler, Response, Router } from 'express';
import express from 'express';
import { z } from 'zod';
import { applyEdits } from '../ai/evidence.ts';
import type { Ai } from '../ai/gemini.ts';
import { chooseFiles } from '../ai/prompts.ts';
import { isTool, toolOf } from '../ai/tools.ts';
import type { Wording } from '../ai/types.ts';
import type { Checker } from '../analysis/checker.ts';
import type { Health } from '../analysis/health.ts';
import { HttpError } from '../errors.ts';
import { debt, forecast, ripple, roadmap } from '../estimates.ts';
import { isProgram, LANGUAGE_NAMES, runs } from '../languages.ts';
import { currentUser } from '../middleware.ts';
import type { Notices } from '../notices.ts';
import type { PackageCheck } from '../packages.ts';
import { activityOf, bandOf, outcome, record, understanding } from '../progress.ts';
import type { Review, ReviewStore, SavedFinding } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import type { Row, Tables } from '../tables.ts';
import { orElse } from '../tables.ts';
import { addMoreRoutes } from './more.ts';
import type { Access, TeamStore } from '../teams.ts';

type Tools = {
  store: () => ReviewStore; tables: Tables | null; checker: Checker | null; ai: Ai | null; teams: TeamStore | null; packages: PackageCheck | null; notices: Notices | null;
  aiLimit: RequestHandler; limit: RequestHandler;
  ready(req: Request, res: Response, who?: Access[]): Promise<Review>;
  readable(req: Request, res: Response): Promise<Review>;
  parse<T>(schema: z.ZodType<T>, body: unknown): T;
  own(res: Response): Wording;
  answer<T>(work: Promise<T>): Promise<T>;
  added(id: string): void; // a new review was saved
};
const MAX_KEPT = 40; // answers of one tool in one review

// What the person should not take for granted, in plain words.
export function notChecked(review: Review): string[] {
  const { report, ai } = review;
  if (!report) return [];
  const languages = new Set(review.files.map((f) => f.language));
  const named = (l: typeof languages) => [...l].map((x) => LANGUAGE_NAMES[x]).join(', ');
  const unread = [...languages].filter((l) => !['javascript', 'typescript', 'python'].includes(l) && isProgram(l));
  const outside = review.pull?.leftOut.length ?? 0;
  return [
    'Your code was read, not run. Mistakes that only show while it runs may be missed. You can run it in the tabs Tests and Run.',
    ...(unread.length ? [`${named(new Set(unread))}: the checks read the text and structure. They do not know types, so your compiler finds more.`] : []),
    ...(languages.has('typescript') ? ['TypeScript: the types were not checked against your packages. Run tsc for that.'] : []),
    ...report.notes,
    ...(report.hiddenFindings ? [`${report.hiddenFindings} more findings of the same kinds are counted in the score, but not listed.`] : []),
    ...(report.unclearCalls ? [`${report.unclearCalls} calls go to a name that several functions share, so the maps leave them out.`] : []),
    ...(!ai ? ['No AI looked at this code, so mistakes in its logic were not searched for.'] : ai.status !== 'done' ? ['The AI review has not finished.'] : []),
    ...(ai?.skippedFiles.length ? [`Too large for the AI, so it did not read: ${ai.skippedFiles.join(', ')}.`] : []),
    ...(ai?.dropped ? [`${ai.dropped} claims of the AI were thrown away, because the code they quoted is not there.`] : []),
    ...(ai?.secondOpinion.status === 'unavailable' ? ['The second AI was not available, so nobody double-checked the serious findings.'] : []),
    ...(review.maskedSecrets.length ? [`${review.maskedSecrets.length} secrets were replaced before anything was read, so whether they still work was not checked.`] : []),
    ...(outside || review.pull?.moreFiles ? [`${outside + (review.pull?.moreFiles ?? 0)} files of the pull request were left out.`] : []),
    'Files you did not send, your settings on the server and the packages you use were not looked at. The Health tab can look up the packages.',
  ];
}

export function addToolRoutes(router: Router, t: Tools) {
  const small = express.json({ limit: '60kb' });
  const { parse } = t;
  const tables = () => { if (!t.tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return t.tables; };
  const checker = () => { if (!t.checker) throw new HttpError(503, 'db_not_configured', 'Checking code is not set up on this server yet'); return t.checker; };
  const me = (res: Response) => currentUser(res).id;
  const finding = (review: Review, id: string): SavedFinding => {
    const f = review.findings.find((x) => x.id === id);
    if (!f) throw new HttpError(404, 'no_finding', 'That finding is not in this review');
    return f;
  };
  const checkedReview = async (req: Request, res: Response, mine = false) => {
    const review = await t.readable(req, res);
    if (!review.report) throw new HttpError(409, 'not_checked', 'The checks have not finished yet');
    if (mine && review.access !== 'own') throw new HttpError(403, 'not_yours', 'Only the person who submitted this code can do that');
    return review;
  };
  // The versions before this one, newest first.
  async function before(res: Response, review: Review, most: number): Promise<Review[]> {
    const list: Review[] = [];
    for (let id = review.previousId; id && list.length < most;) {
      const r: Review | null = await t.store().get(me(res), id);
      if (!r || list.some((x) => x.id === r.id)) break;
      list.push(r);
      id = r.previousId;
    }
    return list;
  }

  const { save, mayChange } = addMoreRoutes(router, { store: t.store, tables: t.tables, checker, teams: t.teams, aiOn: Boolean(t.ai), limit: t.limit, me, own: t.own, added: t.added, parse, checkedReview: (req, res) => checkedReview(req, res) });

  // ── AI tools ──
  router.post('/:id/tools/:tool', small, t.aiLimit, async (req, res) => {
    const name = String(req.params.tool);
    if (!isTool(name)) throw new HttpError(404, 'no_tool', 'There is no such tool');
    const tool = toolOf(name);
    const input = parse(tool.input, req.body);
    // Text people type is saved and sent to the AI, so it is masked like code.
    for (const k of Object.keys(input)) if (typeof input[k] === 'string' && (k === 'message' || k === 'reason' || k === 'text')) input[k] = maskSecrets(input[k]).code;
    if (Array.isArray(input.answers)) input.answers = input.answers.map((a: string) => maskSecrets(a).code);
    const review = await t.ready(req, res, tool.who);
    const files = chooseFiles(review.files).chosen;
    if (!files.length) throw new HttpError(409, 'no_code', 'There is no code here that the AI can read');
    const key = tool.key(input);
    const old = key === null ? undefined : review.ai!.learn?.tools?.[name]?.[key];
    const [previous] = name === 'commit' || name === 'pr' ? await before(res, review, 1) : [];
    const result = { ...await t.answer(tool.run({ review, files, wording: t.own(res), old, previous: previous ?? null, ai: t.ai! }, input)), createdAt: new Date().toISOString() } as Record<string, any>;
    if (key !== null) await t.store().updateAi(review.id, (s) => {
      const kept = Object.entries(s.learn?.tools?.[name] ?? {}).filter(([k]) => k !== key).slice(-MAX_KEPT + 1);
      return { ...s, learn: { ...s.learn, tools: { ...s.learn?.tools, [name]: { ...Object.fromEntries(kept), [key]: result } } } };
    });
    if (name === 'sheet' && review.project.teamId) await orElse(tables().add('team_notes', { team_id: review.project.teamId, kind: `s:${review.id}`, data: result, created_at: result.createdAt }, { on: 'team_id,kind' }), null);
    if (name === 'teach' && result.finished) await record(t.tables, me(res), { kind: 'teach', reviewId: review.id, points: result.score / 100 });
    if (name === 'interview' && result.marked) await record(t.tables, me(res), { kind: 'interview', reviewId: review.id, points: result.questions.reduce((n: number, q: { points: number }) => n + q.points, 0) / (result.questions.length * 5) });
    if (name === 'dispute' && result.verdict === 'withdrawn') {
      const f = finding(review, input.findingId);
      await outcome(t.tables, review.id, f, false, 'withdrawn');
      if (!f.dismissed) await t.store().dismiss(review, { id: me(res), name: currentUser(res).profile.fullName }, f, { everywhere: false, reason: 'wrong', note: 'The AI took this back after a dispute.' });
    }
    res.json({ result });
  });
  // What the teacher prepared for a talk with this student.
  router.get('/:id/sheet', async (req, res) => {
    const review = await t.readable(req, res);
    if (review.access !== 'teacher') throw new HttpError(403, 'not_yours', 'Only the teacher can see this');
    const rows = await orElse(tables().rows<{ data: object }>('team_notes', { team_id: review.project.teamId!, kind: `s:${review.id}` }), []);
    res.json({ sheet: rows[0]?.data ?? null });
  });
  router.post('/:id/debate', small, async (req, res) => {
    const { charge, side } = parse(z.strictObject({ charge: z.int().min(0).max(10), side: z.enum(['attack', 'defence']) }), req.body);
    const review = await t.ready(req, res);
    if (!review.ai!.learn?.tools?.debate?.['']?.charges?.[charge]) throw new HttpError(404, 'no_debate', 'There is no such charge');
    await t.store().updateAi(review.id, (s) => {
      const debate = s.learn!.tools!.debate![''] as { charges: object[] };
      return { ...s, learn: { ...s.learn, tools: { ...s.learn!.tools, debate: { '': { ...debate, charges: debate.charges.map((c, i) => (i === charge ? { ...c, verdict: side } : c)) } } } } };
    });
    res.status(204).end();
  });

  // ── running code: the server only prepares it, the browser runs it ──
  router.get('/:id/mutants', t.limit, async (req, res) => {
    const review = await checkedReview(req, res);
    const file = review.files.find((f) => f.fileName === req.query.fileName);
    if (!file) throw new HttpError(404, 'no_file', 'That file is not in this review');
    if (!runs(file.language)) throw new HttpError(409, 'cannot_run', 'Only JavaScript, TypeScript and Python can run in the browser');
    res.json({ mutants: await checker().mutants(file) });
  });
  router.get('/:id/history', async (req, res) => {
    const review = await t.readable(req, res);
    const all = [review, ...await before(res, review, 11)].reverse();
    res.json({ versions: all.map((r) => ({ id: r.id, createdAt: r.createdAt, author: r.author, score: r.score, findings: r.findings.filter((f) => !f.dismissed && f.severity !== 'info').length, files: r.files })) });
  });

  // ── health and estimates ──
  const healths = new Map<string, Promise<Health>>();
  const healthOf = (review: Review) => {
    const known = healths.get(review.id) ?? checker().health(review.files.map(({ fileName, language, content }) => ({ fileName, language, content })));
    healths.delete(review.id);
    healths.set(review.id, known);
    known.catch(() => healths.delete(review.id));
    if (healths.size > 30) healths.delete(healths.keys().next().value!);
    return known;
  };
  router.get('/:id/health', async (req, res) => {
    const review = await checkedReview(req, res);
    const [health, versions] = await Promise.all([healthOf(review), before(res, review, 5)]);
    res.json({ health, debt: debt(review), forecast: forecast(review, versions), versions: versions.length, roadmap: roadmap(review, health) });
  });
  router.get('/:id/packages', t.limit, async (req, res) => {
    const review = await checkedReview(req, res);
    if (!t.packages) throw new HttpError(503, 'not_configured', 'Looking up packages is not set up on this server yet');
    res.json(await t.packages(review.files));
  });
  router.get('/:id/ripple', async (req, res) => {
    const review = await checkedReview(req, res);
    const index = Number(req.query.function);
    if (!Number.isInteger(index) || !review.report!.functions[index]) throw new HttpError(404, 'no_function', 'That function is not in this review');
    res.json({ reached: ripple(review.report!, index) });
  });

  // ── learning ──
  router.get('/:id/understanding', async (req, res) => {
    const review = await checkedReview(req, res, true);
    res.json({ understanding: understanding(await activityOf(t.tables, me(res)), review.id) });
  });
  // What happens in the browser. Nobody else sees these numbers, so there is little to gain by lying.
  router.post('/:id/activity', small, async (req, res) => {
    const a = parse(z.strictObject({ kind: z.enum(['predict', 'rebuild', 'voice']), topic: z.string().max(80).default(''), points: z.number().min(0).max(1) }), req.body);
    const review = await checkedReview(req, res, true);
    await record(t.tables, me(res), { ...a, reviewId: review.id });
    res.status(204).end();
  });
  // The person marks where they think the mistakes are, before they see them.
  router.post('/:id/spot', small, async (req, res) => {
    const { marks } = parse(z.strictObject({ marks: z.array(z.strictObject({ fileName: z.string().max(260), line: z.int().min(1) })).min(1, 'Mark at least one line').max(40) }), req.body);
    const review = await checkedReview(req, res, true);
    const real = review.findings.filter((f) => f.line !== null && !f.dismissed && !['info', 'low'].includes(f.severity));
    const near = (m: { fileName: string; line: number }, f: SavedFinding) => m.fileName === f.fileName && Math.abs(m.line - f.line!) <= 2 + (f.evidence.split('\n').length - 1);
    const found = real.filter((f) => marks.some((m) => near(m, f))).map((f) => f.id);
    const wrong = marks.filter((m) => !real.some((f) => near(m, f)));
    // Marking every line finds everything, so wrong marks cost something.
    const points = real.length ? Math.max(0, found.length / real.length - Math.max(0, wrong.length - 1) * 0.1) : wrong.length ? 0 : 1;
    await record(t.tables, me(res), { kind: 'spot', reviewId: review.id, points, data: { found: found.length, of: real.length, wrong: wrong.length } });
    res.json({ found, missed: real.filter((f) => !found.includes(f.id)).map((f) => f.id), wrong, points });
  });
  router.post('/:id/cards', small, async (req, res) => {
    const { findingIds } = parse(z.strictObject({ findingIds: z.array(z.uuid()).min(1).max(30) }), req.body);
    const review = await checkedReview(req, res, true);
    let added = 0;
    for (const id of findingIds) {
      const f = finding(review, id);
      if (!f.evidence) continue;
      const lines = review.files.find((x) => x.fileName === f.fileName)?.content.split('\n') ?? [];
      const from = Math.max(0, (f.line ?? 1) - 5);
      const card = await tables().add('revision_cards', {
        user_id: me(res), review_id: review.id, finding_id: f.id, topic: f.category,
        due_at: new Date().toISOString(), // not the database's clock: if that one is ahead, the card is not due yet
        front: { fileName: f.fileName, language: review.files.find((x) => x.fileName === f.fileName)?.language ?? 'config', firstLine: from + 1, line: f.line, code: lines.slice(from, (f.line ?? 1) + 8).join('\n') || f.evidence, hint: f.hint ?? '' },
        back: { issue: f.issue, why: f.explanation, fix: f.suggestedFix },
      }, { on: 'user_id,finding_id', keep: true });
      if (card) added += 1;
    }
    res.status(201).json({ added });
  });

  // ── was CodeVerity right? ──
  router.post('/:id/outcomes', small, async (req, res) => {
    const { findingId, held, how } = parse(z.strictObject({ findingId: z.uuid(), held: z.boolean(), how: z.enum(['reproduced', 'judged']) }), req.body);
    const review = await checkedReview(req, res, true);
    await outcome(t.tables, review.id, finding(review, findingId), held, how);
    res.status(204).end();
  });

  // ── the same mistake, fixed by somebody else ──
  router.get('/:id/twins/:finding', async (req, res) => {
    const review = await checkedReview(req, res);
    const f = finding(review, String(req.params.finding));
    const language = review.files.find((x) => x.fileName === f.fileName)?.language ?? '';
    const words = new Set(f.issue.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu));
    const rows = await tables().rows<{ id: string; user_id: string; finding_id: string; issue: string; before_code: string; after_code: string; created_at: string }>('fix_examples', { category: f.category, language }, { limit: 200 });
    const others = rows.filter((r) => r.user_id !== me(res)).map((r) => ({ r, same: (r.issue.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).filter((w) => words.has(w)).length })).sort((a, b) => b.same - a.same).slice(0, 3);
    res.json({ mine: rows.some((r) => r.finding_id === f.id), twins: others.map(({ r }) => ({ id: r.id, issue: r.issue, before: r.before_code, after: r.after_code })) });
  });
  // Nobody learns who shared it. The names in the code itself stay, so the page shows it first.
  router.post('/:id/twins/:finding', async (req, res) => {
    const review = await checkedReview(req, res, true);
    const f = finding(review, String(req.params.finding));
    if (f.fix?.status !== 'checked') throw new HttpError(409, 'no_fix', 'Only findings with a tested fix can be shared');
    const file = review.files.find((x) => x.fileName === f.fileName)!;
    await tables().add('fix_examples', { user_id: me(res), finding_id: f.id, category: f.category, language: file.language, issue: f.issue.slice(0, 300), before_code: f.fix.edits.map((e) => e.find).join('\n…\n').slice(0, 4000), after_code: f.fix.edits.map((e) => e.replace).join('\n…\n').slice(0, 4000) }, { on: 'finding_id', keep: true });
    res.status(201).json({ shared: true });
  });
  router.delete('/:id/twins/:finding', async (req, res) => {
    const id = String(req.params.finding);
    if (z.uuid().safeParse(id).success) await tables().remove('fix_examples', { finding_id: id, user_id: me(res) });
    res.status(204).end();
  });

  // ── one-click fixes: a new version with the tested changes ──
  router.post('/:id/apply', small, t.limit, async (req, res) => {
    const { findingIds } = parse(z.strictObject({ findingIds: z.array(z.uuid()).min(1).max(40) }), req.body);
    const review = await mayChange(req, res);
    const files = review.files.map((f) => ({ ...f }));
    const titles: string[] = [];
    const skipped: string[] = [];
    let done = 0;
    for (const id of findingIds) {
      const f = finding(review, id);
      const file = files.find((x) => x.fileName === f.fileName);
      const next = file && f.fix?.status === 'checked' ? applyEdits(file.content, f.fix.edits) : null;
      if (next === null) skipped.push(f.issue);
      else { file!.content = next; done += 1; titles.push(f.issue); }
    }
    if (!done) throw new HttpError(409, 'no_fix', 'None of these fixes fits the code any more');
    const id = await save(res, review, files, 'fix', titles.join(' · '));
    res.status(201).json({ id, applied: done, skipped });
  });

  // ── who fixes what, and by when ──
  const teamReview = async (req: Request, res: Response) => {
    const review = await checkedReview(req, res);
    const team = review.project.teamId && t.teams ? await t.teams.get(review.project.teamId) : null;
    if (!team || team.kind !== 'team') throw new HttpError(409, 'no_team', 'Only reviews in a team have tasks');
    return { review, team };
  };
  type Task = { id: string; finding_id: string; assignee_id: string | null; due_on: string | null; status: string; ticket: string };
  router.get('/:id/tasks', async (req, res) => {
    const { review, team } = await teamReview(req, res);
    const rows = await tables().rows<Task>('finding_tasks', { review_id: review.id });
    res.json({ people: team.members.map((m) => ({ id: m.id, name: m.name })), tasks: rows.map((r) => ({ findingId: r.finding_id, assigneeId: r.assignee_id, dueOn: r.due_on, status: r.status, ticket: r.ticket })) });
  });
  router.put('/:id/tasks/:finding', small, async (req, res) => {
    const wanted = parse(z.strictObject({ assigneeId: z.uuid().nullable(), dueOn: z.iso.date().nullable(), status: z.enum(['todo', 'doing', 'done']) }), req.body);
    const { review, team } = await teamReview(req, res);
    const f = finding(review, String(req.params.finding));
    if ((await t.teams!.role(team.id, me(res))) === 'viewer') throw new HttpError(403, 'viewer', 'Viewers can read, but not change anything');
    if (wanted.assigneeId && !team.members.some((m) => m.id === wanted.assigneeId)) throw new HttpError(404, 'no_member', 'That person is not in the team');
    const [old] = await tables().rows<Task>('finding_tasks', { review_id: review.id, finding_id: f.id });
    const values: Row = { assignee_id: wanted.assigneeId, due_on: wanted.dueOn, status: wanted.status, updated_at: new Date().toISOString() };
    if (old) await tables().change('finding_tasks', { id: old.id }, values);
    else await tables().add('finding_tasks', { ...values, review_id: review.id, finding_id: f.id, issue: f.issue.slice(0, 300), created_by: me(res) });
    if (wanted.assigneeId && wanted.assigneeId !== old?.assignee_id && wanted.assigneeId !== me(res)) await t.notices?.tell([wanted.assigneeId], { kind: 'task', body: `${currentUser(res).profile.fullName} asked you to fix: ${f.issue}`, link: `/reviews/${review.id}` });
    await t.notices?.log(team.id, me(res), 'task', `${f.issue} → ${team.members.find((m) => m.id === wanted.assigneeId)?.name ?? 'nobody'}, ${wanted.status}`);
    res.json({ task: { findingId: f.id, ...wanted, ticket: old?.ticket ?? '' } });
  });
}
export { bandOf };
