// AI tools that need no review: an error message, a merge conflict, a photo, a resume, a coding round.
import express, { type RequestHandler, type Response, type Router } from 'express';
import { z } from 'zod';
import type { Ai } from '../ai/gemini.ts';
import { errorAnswer, errorQuestion, mergeQuestion, photoQuestion, roundMarks, roundQuestion, skillsQuestion, type Conflict } from '../ai/moreTools.ts';
import { chooseFiles } from '../ai/prompts.ts';
import { cut, place, said } from '../ai/toolkit.ts';
import type { SourceFile } from '../analysis/types.ts';
import { HttpError } from '../errors.ts';
import { languageOf } from '../languages.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import { record } from '../progress.ts';
import type { ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import type { Tables } from '../tables.ts';
import { explained } from './reviews.ts';

type Deps = { ai: Ai | null; limiter: Limiter; reviews: ReviewStore | null; tables: Tables | null };
const MAX_PHOTO = 3_000_000; // bytes, as base64
const MAX_CONFLICTS = 8;
const PROJECTS = 8; // read for the resume check
const PER_PROJECT = 45_000;

// Splits a file at Git's marks. Null when there are none.
export function conflictsOf(text: string): { blocks: Conflict[]; names: [string, string] } | null {
  const lines = text.replaceAll('\r\n', '\n').split('\n');
  const blocks: Conflict[] = [];
  let names: [string, string] | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^<{7}( |$)/.test(lines[i])) continue;
    const middle = lines.findIndex((l, j) => j > i && /^={7}$/.test(l));
    const end = lines.findIndex((l, j) => j > middle && /^>{7}( |$)/.test(l));
    if (middle < 0 || end < 0) break;
    const base = lines.findIndex((l, j) => j > i && j < middle && /^\|{7}/.test(l));
    names ??= [lines[i].slice(8).trim() || 'yours', lines[end].slice(8).trim() || 'theirs'];
    blocks.push({ before: lines.slice(Math.max(0, i - 6), i).join('\n'), ours: lines.slice(i + 1, base < 0 ? middle : base).join('\n'), base: base < 0 ? '' : lines.slice(base + 1, middle).join('\n'), theirs: lines.slice(middle + 1, end).join('\n'), after: lines.slice(end + 1, end + 7).join('\n') });
    i = end;
  }
  return names ? { blocks, names } : null;
}

const needAi = (ai: Ai | null): RequestHandler => (_req, _res, next) => { next(ai ? undefined : new HttpError(503, 'not_configured', 'The AI is not set up on this server yet')); };
const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
  return parsed.data;
};
const wordingOf = (res: Response) => { const { explainLevel: level, explainLanguage: language } = currentUser(res).profile; return { level, language }; };
const asked = <T>(work: Promise<T>): Promise<T> => work.catch((err) => { throw explained(err); });

// A photo is larger than anything else people send, so this one has its own limit. The login is
// checked before the photo is read.
export function photoRoute({ ai, limiter }: Deps, guard: RequestHandler): RequestHandler[] {
  return [guard, needAi(ai), limiter.use('ai'), express.json({ limit: '3200kb' }), async (req, res) => {
    const image = parse(z.strictObject({ mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().max(MAX_PHOTO, 'The photo is too large').regex(/^[A-Za-z0-9+/]+={0,2}$/, 'This is not a photo') }), req.body);
    const { data, model } = await asked(ai!.ask(photoQuestion(image, wordingOf(res))));
    if (!data.found || !data.code.trim()) throw new HttpError(422, 'no_code', 'No code was found in this photo. Take it from straight above, with good light, and fill the picture with the code.');
    const code = maskSecrets(data.code.replace(/^```\w*\n|\n?```$/g, '')).code.slice(0, 60_000);
    const name = data.fileName.split(/[/\\]/).pop()!.replace(/[^\w.-]/g, '_').slice(0, 80);
    const rows = code.split('\n').length;
    res.json({ model, fileName: languageOf(name) ? name : 'photo.py', code: code.endsWith('\n') ? code : `${code}\n`, unsure: data.unsure.filter((u) => u.line >= 1 && u.line <= rows).slice(0, 20).map((u) => ({ line: u.line, note: cut(u.note, 300) })) });
  }];
}

export function addToolbox(router: Router, d: Deps) {
  const ai = [needAi(d.ai), d.limiter.use('ai')];

  router.post('/tools/error', ...ai, async (req, res) => {
    const text = maskSecrets(parse(z.strictObject({ text: said(8000) }), req.body).text).code;
    const { data, model } = await asked(d.ai!.ask(errorQuestion(text, wordingOf(res))));
    res.json({ result: { model, text, ...errorAnswer(data) } });
  });

  router.post('/tools/merge', ...ai, async (req, res) => {
    const text = maskSecrets(parse(z.strictObject({ text: said(60_000) }), req.body).text).code;
    const found = conflictsOf(text);
    if (!found) throw new HttpError(422, 'no_conflict', 'No conflict was found. Paste the part of the file from the line with <<<<<<< to the line with >>>>>>>, with a few lines around it.');
    if (found.blocks.length > MAX_CONFLICTS) throw new HttpError(422, 'too_many', `This has ${found.blocks.length} conflicts. Paste at most ${MAX_CONFLICTS} at once.`);
    const { data, model } = await asked(d.ai!.ask(mergeQuestion(found.blocks, found.names, wordingOf(res))));
    res.json({ result: { model, names: found.names, blocks: found.blocks.map((b, i) => {
      const a = data.blocks.find((x) => x.number === i + 1);
      const code = (a?.code ?? '').replace(/^```\w*\n|\n?```$/g, '');
      // An answer that still has marks in it solves nothing.
      const good = Boolean(a) && !/^(<{7}|={7}$|>{7}|\|{7})/m.test(code);
      return { ...b, wanted: { ours: cut(a?.ours ?? '', 600), theirs: cut(a?.theirs ?? '', 600) }, clash: cut(a?.clash ?? '', 600), code: good ? code.slice(0, 20_000) : null, sure: good && a!.sure, ask: cut(a?.ask ?? '', 500) };
    }) } });
  });

  // Reads the newest version of each of the person's own projects.
  router.post('/tools/resume', ...ai, async (req, res) => {
    const text = maskSecrets(parse(z.strictObject({ text: said(12_000) }), req.body).text).code;
    if (!d.reviews) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet');
    const newest = new Map<string, string>();
    for (const r of await d.reviews.list(currentUser(res).id)) if (r.status === 'done' && !newest.has(r.project.id)) newest.set(r.project.id, r.id);
    const files: SourceFile[] = [];
    const projects: { id: string; name: string; reviewId: string }[] = [];
    for (const [id, reviewId] of [...newest].slice(0, PROJECTS)) {
      const r = await d.reviews.get(currentUser(res).id, reviewId);
      if (!r || r.private || !r.files.some((f) => f.content)) continue;
      projects.push({ id, name: r.project.name, reviewId });
      files.push(...chooseFiles(r.files, PER_PROJECT).chosen.map(({ fileName, language, content }) => ({ fileName: `${projects.length}/${fileName}`, language, content })));
    }
    if (!projects.length) throw new HttpError(409, 'no_code', 'Submit some of your code first. The check compares your resume with it.');
    const { data, model } = await asked(d.ai!.ask(skillsQuestion(text, files, wordingOf(res))));
    const seen = new Set<string>();
    const skills = data.skills.flatMap((s) => {
      const key = s.skill.trim().toLowerCase();
      if (!key || seen.has(key) || !text.toLowerCase().includes(key)) return []; // not in the resume
      seen.add(key);
      const at = s.status === 'none' ? null : place(files, s);
      const n = at ? Number(at.fileName.split('/')[0]) - 1 : -1;
      // Without code to point at, "shown" is only a claim.
      return [{ skill: cut(s.skill, 80), status: at ? s.status : 'none' as const, note: cut(s.note, 600), todo: cut(s.todo, 400), proof: at ? { ...at, fileName: at.fileName.slice(at.fileName.indexOf('/') + 1), project: projects[n].name, reviewId: projects[n].reviewId } : null }];
    }).slice(0, 25);
    res.json({ result: { model, skills, projects: projects.map((p) => p.name) } });
  });

  // ── coding round ──
  const language = z.enum(['python', 'javascript']);
  router.post('/tools/round', ...ai, async (req, res) => {
    const q = parse(z.strictObject({ language, level: z.union([z.literal(1), z.literal(2), z.literal(3)]) }), req.body);
    const { data, model } = await asked(d.ai!.ask(roundQuestion(q.language, q.level, wordingOf(res))));
    const fence = (s: string) => s.replace(/^```\w*\n|\n?```$/g, '').trimEnd();
    const cases = data.cases.filter((c) => c.call.includes(data.name) && c.expected.trim()).slice(0, 10).map((c) => ({ call: cut(c.call, 600).replace(/;$/, ''), expected: cut(c.expected, 1000).replace(/;$/, ''), edge: c.edge }));
    if (cases.length < 3 || !data.solution.includes(data.name)) throw new HttpError(503, 'ai_unreadable', 'The AI could not write a good task. Please try again.');
    // The browser runs the solution against the tests before it shows the task.
    res.json({ round: { model, ...q, minutes: [15, 25, 40][q.level - 1], title: cut(data.title, 150), task: cut(data.task, 3000), name: cut(data.name, 80), start: `${fence(data.start).slice(0, 2000)}\n`, solution: `${fence(data.solution).slice(0, 6000)}\n`, cases } });
  });
  router.post('/tools/round/marks', ...ai, async (req, res) => {
    const a = parse(z.strictObject({ title: z.string().max(150), task: z.string().max(3000), solution: z.string().max(6100), code: said(20_000), passed: z.int().min(0).max(10), of: z.int().min(1).max(10), edgePassed: z.int().min(0).max(10), edgeOf: z.int().min(0).max(10), minutes: z.number().min(0).max(600) }).refine((x) => x.passed <= x.of && x.edgePassed <= x.edgeOf, 'Those results are not possible'), req.body);
    const code = maskSecrets(a.code).code;
    const { data, model } = await asked(d.ai!.ask(roundMarks(a, code, `${a.passed} of ${a.of} tests passed, ${a.edgePassed} of ${a.edgeOf} edge cases among them`, Math.round(a.minutes), wordingOf(res))));
    const ten = (n: number) => Math.max(0, Math.min(10, n));
    // Half of the marks come from the tests, which nobody can argue with.
    const parts = { answer: Math.round((a.passed / a.of) * 50), clarity: ten(data.clarity) * 2, edges: ten(data.edges) * 2, speed: ten(data.speed) };
    const total = parts.answer + parts.clarity + parts.edges + parts.speed;
    await record(d.tables, currentUser(res).id, { kind: 'round', points: total / 100, topic: '', data: { title: cut(a.title, 100) } });
    res.json({ marks: { model, total, parts, cost: cut(data.cost, 400), good: data.good.map((s) => cut(s, 400)).slice(0, 4), better: data.better.map((s) => cut(s, 500)).slice(0, 4), ask: cut(data.ask, 500) } });
  });
}
