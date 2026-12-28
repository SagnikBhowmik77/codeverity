// What a team or class can do besides sharing reviews: roles, history, decisions, and what its
// work as a whole says.
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { Ai } from '../ai/gemini.ts';
import { lessonsQuestion, rulesQuestion, tourQuestion } from '../ai/tools.ts';
import type { Wording } from '../ai/types.ts';
import { HttpError } from '../errors.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import type { Notices } from '../notices.ts';
import type { Review, ReviewDigest, ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import { ownership, similar, type Ownership } from '../similarity.ts';
import { orElse, type Row, type Tables } from '../tables.ts';
import { ROLES, type Team, type TeamStore } from '../teams.ts';
import { explained, plain } from './reviews.ts';

export type TeamworkDeps = {
  teams: () => TeamStore; reviews: () => ReviewStore; tables: Tables | null; ai: Ai | null; limiter: Limiter; notices: Notices | null;
  parse<T>(schema: z.ZodType<T>, body: unknown): T;
  mine(req: Request, res: Response): Promise<Team>;
  // The owner, or somebody the owner made an admin.
  managed(req: Request, res: Response): Promise<Team>;
  owned(req: Request, res: Response): Promise<Team>;
};
type Decision = { id: string; author_id: string | null; review_id: string | null; title: string; why: string; instead_of: string; file_name: string; created_at: string };
const VERSIONS = 60; // of all projects together, newest first
const cut = (s: string, max: number) => s.trim().slice(0, max);

export function addTeamworkRoutes(router: Router, { teams, reviews, tables, ai, limiter, notices, parse, mine, managed, owned }: TeamworkDeps) {
  const t = () => { if (!tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return tables; };
  const me = (res: Response) => currentUser(res).id;
  const wording = (res: Response): Wording => ({ level: currentUser(res).profile.explainLevel, language: currentUser(res).profile.explainLanguage });
  const only = (team: Team, kind: Team['kind']) => { if (team.kind !== kind) throw new HttpError(409, 'wrong_kind', kind === 'class' ? 'Only a class has this' : 'Only a team has this'); return team; };
  const nameIn = (team: Team, id: string | null) => team.members.find((m) => m.id === id)?.name ?? 'Somebody who left';

  // ── roles and history ──
  router.get('/:id/roles', async (req, res) => {
    const team = await mine(req, res);
    // The owner is written down on the team itself, not among the roles.
    res.json({ roles: { ...(await teams().roles(team.id)), [team.ownerId]: 'owner' } });
  });
  router.put('/:id/members/:user/role', async (req, res) => {
    const { role } = parse(z.strictObject({ role: z.enum(ROLES) }), req.body);
    const team = await owned(req, res);
    const who = String(req.params.user);
    if (who === team.ownerId) throw new HttpError(409, 'owner', 'The owner can always do everything');
    if (!team.members.some((m) => m.id === who)) throw new HttpError(404, 'no_member', 'That person is not a member');
    if (team.kind === 'class' && role !== 'admin' && role !== 'member') throw new HttpError(409, 'wrong_kind', 'In a class somebody is a student or a second teacher');
    await teams().setRole(team.id, who, role);
    await notices?.log(team.id, me(res), 'role', `${nameIn(team, who)} is now ${role}`);
    await notices?.tell([who], { kind: 'team', body: `Your role in ${team.name} is now ${team.kind === 'class' ? (role === 'admin' ? 'second teacher' : 'student') : role}`, link: `/teams/${team.id}` });
    res.status(204).end();
  });
  router.get('/:id/log', async (req, res) => {
    const team = await mine(req, res);
    if (team.kind === 'class') await managed(req, res);
    const rows = await orElse(t().rows<{ id: string; actor_id: string | null; action: string; detail: string; created_at: string }>('team_log', { team_id: team.id }, { limit: 200 }), []);
    res.json({ log: rows.map((r) => ({ id: r.id, who: nameIn(team, r.actor_id), action: r.action, detail: r.detail, createdAt: r.created_at })) });
  });

  // ── decisions ──
  const shown = (team: Team, d: Decision) => ({ id: d.id, author: nameIn(team, d.author_id), authorId: d.author_id, reviewId: d.review_id, title: d.title, why: d.why, insteadOf: d.instead_of, fileName: d.file_name, createdAt: d.created_at });
  router.get('/:id/decisions', async (req, res) => {
    const team = only(await mine(req, res), 'team');
    res.json({ decisions: (await t().rows<Decision>('decisions', { team_id: team.id }, { limit: 500 })).map((d) => shown(team, d)) });
  });
  router.post('/:id/decisions', async (req, res) => {
    const d = parse(z.strictObject({ title: plain(160).refine((s) => s.length >= 3, 'Say what was decided'), why: plain(3000).refine((s) => s !== '', 'Say why. That is what people ask later.'), insteadOf: plain(1000).default(''), fileName: plain(260).default(''), reviewId: z.uuid().nullable().default(null) }), req.body);
    const team = only(await mine(req, res), 'team');
    if ((await teams().role(team.id, me(res))) === 'viewer') throw new HttpError(403, 'viewer', 'Viewers can read, but not change anything');
    if (d.reviewId && (await reviews().get(me(res), d.reviewId))?.project.teamId !== team.id) throw new HttpError(404, 'no_review', 'That review is not in this team');
    const row = await t().add<Decision>('decisions', { team_id: team.id, author_id: me(res), review_id: d.reviewId, title: d.title, why: maskSecrets(d.why).code, instead_of: maskSecrets(d.insteadOf).code, file_name: d.fileName });
    await notices?.log(team.id, me(res), 'decision', d.title);
    res.status(201).json({ decision: shown(team, row!) });
  });
  router.delete('/:id/decisions/:decision', async (req, res) => {
    const team = await mine(req, res);
    const id = String(req.params.decision);
    const [d] = z.uuid().safeParse(id).success ? await t().rows<Decision>('decisions', { id, team_id: team.id }) : [];
    if (!d) throw new HttpError(404, 'not_found', 'That decision does not exist');
    if (d.author_id !== me(res)) await managed(req, res);
    await t().remove('decisions', { id: d.id });
    await notices?.log(team.id, me(res), 'decision removed', d.title);
    res.status(204).end();
  });

  // ── who wrote what ──
  router.get('/:id/ownership', async (req, res) => {
    const team = only(await mine(req, res), 'team');
    const list = (await reviews().teamList(team.id)).filter((r) => r.status === 'done').slice(0, VERSIONS);
    const full: Review[] = [];
    for (let i = 0; i < list.length; i += 8) full.push(...(await Promise.all(list.slice(i, i + 8).map((r) => reviews().get(me(res), r.id)))).filter((r): r is Review => r !== null && !r.private));
    const projects = Map.groupBy(full, (r) => r.project.id);
    const all: (Ownership & { id: string; name: string; versions: number })[] = [...projects.values()].map((versions) => ({ id: versions[0].project.id, name: versions[0].project.name, versions: versions.length, ...ownership(versions.reverse()) }));
    res.json({
      projects: all,
      // Files only one person ever wrote: if they are away, nobody knows them.
      alone: all.flatMap((p) => p.files.filter((f) => f.lines >= 10 && f.people[0].lines / f.lines >= 0.9 && team.members.length > 1).map((f) => ({ project: p.name, fileName: f.fileName, lines: f.lines, person: nameIn(team, f.people[0].id) }))).sort((a, b) => b.lines - a.lines).slice(0, 40),
      partial: list.length >= VERSIONS,
    });
  });

  // ── the class as a whole ──
  const newestWork = (digests: ReviewDigest[], team: Team, assignment?: string) => {
    const latest = new Map<string, ReviewDigest>();
    for (const d of digests) if (d.author.id !== team.ownerId && d.project.assignmentId && (!assignment || d.project.assignmentId === assignment) && team.members.some((m) => m.id === d.author.id)) latest.set(`${d.author.id} ${d.project.assignmentId}`, latest.get(`${d.author.id} ${d.project.assignmentId}`) ?? d);
    return [...latest.values()];
  };
  router.get('/:id/similar/:assignment', async (req, res) => {
    const team = only(await managed(req, res), 'class');
    const work = newestWork(await reviews().digests({ teamId: team.id }), team, String(req.params.assignment));
    const full: Review[] = [];
    for (let i = 0; i < work.length; i += 8) full.push(...(await Promise.all(work.slice(i, i + 8).map((d) => reviews().get(me(res), d.id)))).filter((r): r is Review => r !== null && !r.private));
    const { pairs, compared, tooShort } = similar(full.map((r) => ({ userId: r.author.id, reviewId: r.id, files: r.files })));
    res.json({ compared, tooShort: tooShort.map((id) => nameIn(team, id)), pairs: pairs.map((p) => ({ ...p, a: nameIn(team, p.a), b: nameIn(team, p.b) })) });
  });

  // ── what the AI makes of it, kept until somebody asks again ──
  const note = async (team: Team, kind: string) => { const [n] = await orElse(t().rows<{ data: Row; created_at: string }>('team_notes', { team_id: team.id, kind }), []); return n ? { ...n.data, createdAt: n.created_at } : null; };
  const keep = async (team: Team, kind: string, data: Row) => { const created_at = new Date().toISOString(); await t().add('team_notes', { team_id: team.id, kind, data, created_at }, { on: 'team_id,kind' }); return { ...data, createdAt: created_at }; };
  const NOTES = { lessons: 'class', rules: 'team', tour: 'team' } as const;
  router.get('/:id/notes/:kind', async (req, res) => {
    const kind = String(req.params.kind) as keyof typeof NOTES;
    if (!Object.hasOwn(NOTES, kind)) throw new HttpError(404, 'not_found', 'There is no such note');
    const team = only(await (kind === 'tour' ? mine : managed)(req, res), NOTES[kind]);
    res.json({ note: await note(team, kind) });
  });
  router.post('/:id/notes/:kind', limiter.use('ai'), async (req, res) => {
    const kind = String(req.params.kind) as keyof typeof NOTES;
    if (!Object.hasOwn(NOTES, kind)) throw new HttpError(404, 'not_found', 'There is no such note');
    if (!ai) throw new HttpError(503, 'ai_not_configured', 'The AI is not set up on this server yet');
    const team = only(await managed(req, res), NOTES[kind]);
    const digests = await reviews().digests({ teamId: team.id });
    const ask = <T>(q: Parameters<Ai['ask']>[0]) => ai.ask(q).then((r) => r as { data: T; model: string }, (err) => { throw explained(err); });

    if (kind === 'lessons') {
      const work = newestWork(digests, team);
      const kinds = new Map<string, { students: Set<string>; examples: string[] }>();
      for (const d of work) for (const f of d.findings) {
        if (f.severity === 'info' || f.opinion?.verdict === 'disagree') continue;
        const k = kinds.get(f.category) ?? { students: new Set(), examples: [] };
        k.students.add(d.author.id);
        if (k.examples.length < 4 && !k.examples.includes(f.issue)) k.examples.push(f.issue.slice(0, 200));
        kinds.set(f.category, k);
      }
      const students = new Set(work.map((d) => d.author.id)).size;
      const list = [...kinds].map(([category, k]) => ({ category, students: k.students.size, examples: k.examples })).sort((a, b) => b.students - a.students).slice(0, 8);
      if (students < 2 || !list.length) throw new HttpError(409, 'too_early', 'At least two students have to hand in work with something to improve first');
      const { data, model } = await ask<z.infer<ReturnType<typeof lessonsQuestion>['schema']>>(lessonsQuestion(list, students, wording(res)));
      return void res.json({ note: await keep(team, kind, {
        model, students, kinds: list,
        misconceptions: data.misconceptions.flatMap((m) => { const k = list[m.number - 1]; return k ? [{ category: k.category, students: k.students, belief: cut(m.belief, 400), sign: cut(m.sign, 400) }] : []; }).slice(0, 8),
        lessons: data.lessons.slice(0, 3).map((l) => ({ title: cut(l.title, 160), minutes: Math.max(5, Math.min(120, l.minutes)), goal: cut(l.goal, 500), start: cut(l.start, 1200), exercise: cut(l.exercise, 1200), check: cut(l.check, 600) })),
      }) });
    }
    if (kind === 'rules') {
      const issues = [...new Set(digests.slice(0, 60).flatMap((d) => d.findings.filter((f) => f.severity !== 'info').map((f) => `[${f.category}] ${f.issue}`)))].slice(0, 150);
      if (digests.length < 3 || !issues.length) throw new HttpError(409, 'too_early', 'The team needs at least three checked reviews with findings first');
      const recent = await Promise.all(digests.slice(0, 5).map((d) => reviews().get(me(res), d.id)));
      const dismissed = [...new Set(recent.flatMap((r) => r?.findings.filter((f) => f.dismissed).map((f) => f.issue) ?? []))].slice(0, 30);
      const { data, model } = await ask<z.infer<ReturnType<typeof rulesQuestion>['schema']>>(rulesQuestion(issues, dismissed, team.rules.map((r) => r.text)));
      return void res.json({ note: await keep(team, kind, { model, reviews: digests.length, rules: data.rules.map((r) => ({ rule: cut(r.rule.replace(/\s+/g, ' '), 300), because: cut(r.because, 400) })).filter((r) => r.rule.length >= 5 && !team.rules.some((x) => x.text.toLowerCase() === r.rule.toLowerCase())).slice(0, 5) }) });
    }
    // tour: the newest version of each project, the rules and the decisions
    const newest = [...Map.groupBy(digests, (d) => d.project.id).values()].map((l) => l[0]).slice(0, 5);
    const full = (await Promise.all(newest.map((d) => reviews().get(me(res), d.id)))).filter((r): r is Review => r !== null);
    if (!full.length) throw new HttpError(409, 'too_early', 'The team needs a checked review first');
    const decisions = await orElse(t().rows<Decision>('decisions', { team_id: team.id }, { limit: 20 }), []);
    const parts = [
      ...full.map((r) => `Project ${JSON.stringify(r.project.name)}${r.ai?.summary ? `: ${r.ai.summary.slice(0, 600)}` : ''}\n${r.files.slice(0, 40).map((f) => `- ${f.fileName}: ${r.report!.functions.filter((x) => x.fileName === f.fileName).slice(0, 12).map((x) => x.name).join(', ') || 'no functions'}`).join('\n')}`),
      team.rules.length ? `The rules of the team:\n${team.rules.map((r) => `- ${r.text}`).join('\n')}` : '',
      decisions.length ? `Decisions they wrote down:\n${decisions.map((d) => `- ${d.title}. Why: ${d.why.slice(0, 300)}`).join('\n')}` : '',
    ].filter(Boolean).join('\n\n');
    const { data, model } = await ask<z.infer<ReturnType<typeof tourQuestion>['schema']>>(tourQuestion(parts, wording(res)));
    const files = new Map(full.flatMap((r) => r.files.map((f) => [f.fileName, r.id] as const)));
    res.json({ note: await keep(team, kind, { model, welcome: cut(data.welcome, 1000), stops: data.stops.slice(0, 8).map((s) => ({ title: cut(s.title, 160), text: cut(s.text, 1500), fileName: files.has(s.fileName) ? s.fileName : '', reviewId: files.get(s.fileName) ?? null })), first: data.first.slice(0, 3).map((f) => cut(f, 400)) }) });
  });
}
