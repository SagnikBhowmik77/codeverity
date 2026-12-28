import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { BOARD_DAYS, improvement } from '../improvement.ts';
import type { LiveRooms } from '../live.ts';
import { currentUser, requireAuth, type AuthDeps } from '../middleware.ts';
import { TEAM_LIMIT, type ReviewDigest, type ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import { TEAM_KINDS, type Team, type TeamStore } from '../teams.ts';
import { plain } from './reviews.ts';
import { addMarkingRoutes, briefFor } from './marking.ts';
import { addTeamworkRoutes, type TeamworkDeps } from './teamwork.ts';

// Enough for real use, and small enough to stay inside the free database.
const MAX = { teams: 20, members: 200, rules: 20, assignments: 50, rooms: 20 };
const name = plain(80).refine((s) => s !== '', 'Give it a name');
const full = (what: string, n: number) => new HttpError(409, 'too_many', `A team can have at most ${n} ${what}`);

export type TeamsDeps = { auth: AuthDeps; teams: TeamStore | null; reviews: ReviewStore | null; live: LiveRooms | null } & Pick<TeamworkDeps, 'tables' | 'ai' | 'limiter' | 'notices'>;
export function teamsRouter({ auth, teams, reviews, live, tables, ai, limiter, notices }: TeamsDeps) {
  const router = Router();
  router.use(requireAuth(auth));
  router.use((_req, _res, next) => {
    next(teams && reviews ? undefined : new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'));
  });

  const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
    return parsed.data;
  };
  const isId = (value: unknown): value is string => z.uuid().safeParse(value).success;
  // The team, if the person asking is in it. The same answer for "not yours" and "does not exist".
  async function mine(req: Request, res: Response): Promise<Team> {
    const team = isId(req.params.id) ? await teams!.get(req.params.id) : null;
    if (!team?.members.some((m) => m.id === currentUser(res).id)) throw new HttpError(404, 'no_team', 'That team does not exist, or you are not in it');
    return team;
  }
  async function owned(req: Request, res: Response): Promise<Team> {
    const team = await mine(req, res);
    if (team.ownerId !== currentUser(res).id) throw new HttpError(403, 'not_owner', team.kind === 'class' ? 'Only the teacher can do that' : 'Only the owner of the team can do that');
    return team;
  }

  async function managed(req: Request, res: Response): Promise<Team> {
    const team = await mine(req, res);
    const role = await teams!.role(team.id, currentUser(res).id);
    if (role !== 'owner' && role !== 'admin') throw new HttpError(403, 'not_owner', team.kind === 'class' ? 'Only the teacher can do that' : 'Only the owner or an admin of the team can do that');
    return team;
  }
  const log = (res: Response, team: { id: string }, action: string, detail = '') => notices?.log(team.id, currentUser(res).id, action, detail);

  router.get('/', async (_req, res) => {
    res.json({ teams: await teams!.mine(currentUser(res).id) });
  });
  router.post('/', async (req, res) => {
    const wanted = parse(z.strictObject({ name, kind: z.enum(TEAM_KINDS) }), req.body);
    const me = currentUser(res).id;
    if ((await teams!.mine(me)).filter((t) => t.ownerId === me).length >= MAX.teams) throw new HttpError(409, 'too_many', `You can own at most ${MAX.teams} teams and classes`);
    res.status(201).json({ id: await teams!.create(me, wanted.name, wanted.kind) });
  });

  // An invitation says what it is for before anybody joins.
  const invited = async (req: Request) => {
    const code = String(req.params.code);
    const team = /^[a-z2-9]{12}$/.test(code) ? await teams!.byCode(code) : null;
    if (!team) throw new HttpError(404, 'no_invitation', 'This invitation does not work. Ask for a new one.');
    return team;
  };
  router.get('/join/:code', async (req, res) => {
    const team = await invited(req);
    const member = await teams!.membership(team.id, currentUser(res).id);
    res.json({ team: { name: team.name, kind: team.kind, ownerName: team.ownerName, members: team.members }, joined: member ? team.id : null });
  });
  router.post('/join/:code', async (req, res) => {
    const team = await invited(req);
    const me = currentUser(res).id;
    if (team.members >= MAX.members && !(await teams!.membership(team.id, me))) throw full('members', MAX.members);
    const isNew = !(await teams!.membership(team.id, me));
    await teams!.addMember(team.id, me);
    if (isNew) {
      await log(res, team, 'joined');
      await notices?.tell([team.ownerId], { kind: 'team', body: `${currentUser(res).profile.fullName || 'Somebody'} joined ${team.name}`, link: `/teams/${team.id}` });
    }
    res.json({ id: team.id });
  });

  router.get('/:id', async (req, res) => {
    const { joinCode, members, ...team } = await mine(req, res);
    const me = currentUser(res).id;
    const role = await teams!.role(team.id, me);
    // Each student reads their own version of an assignment, and does not learn that there are others.
    if (team.kind === 'class' && role === 'member') team.assignments = await Promise.all(team.assignments.map((a) => briefFor(tables, a, me)));
    res.json({
      team: {
        ...team,
        role,
        // Only the owner invites people, and each person sees only their own leaderboard choice.
        joinCode: role === 'owner' || role === 'admin' ? joinCode : null,
        members: members.map(({ onBoard: _, ...m }) => m),
        onBoard: members.find((m) => m.id === me)!.onBoard,
        rooms: team.rooms.map((r) => ({ ...r, people: live?.people(r.id) ?? 0 })),
      },
    });
  });
  router.patch('/:id', async (req, res) => {
    const wanted = parse(z.strictObject({ name }), req.body);
    await teams!.rename((await owned(req, res)).id, wanted.name);
    res.status(204).end();
  });
  router.post('/:id/code', async (req, res) => {
    res.json({ joinCode: await teams!.newCode((await managed(req, res)).id) });
  });
  router.delete('/:id', async (req, res) => {
    const team = await owned(req, res);
    await teams!.remove(team.id);
    for (const r of team.rooms) live?.close(r.id);
    res.status(204).end();
  });
  router.put('/:id/board', async (req, res) => {
    const { on } = parse(z.strictObject({ on: z.boolean() }), req.body);
    await teams!.setBoard((await mine(req, res)).id, currentUser(res).id, on);
    res.json({ on });
  });
  // The owner removes somebody, or a member leaves.
  router.delete('/:id/members/:user', async (req, res) => {
    const team = await mine(req, res);
    const [me, who] = [currentUser(res).id, String(req.params.user)];
    if (who !== me) await managed(req, res);
    if (who === team.ownerId) throw new HttpError(409, 'owner', 'The owner cannot leave. Delete it instead.');
    if (!team.members.some((m) => m.id === who)) throw new HttpError(404, 'no_member', 'That person is not a member');
    await teams!.removeMember(team.id, who);
    for (const r of team.rooms) live?.close(r.id, who);
    await log(res, team, who === me ? 'left' : 'removed', who === me ? '' : team.members.find((m) => m.id === who)!.name);
    res.status(204).end();
  });

  router.post('/:id/rules', async (req, res) => {
    const { text } = parse(z.strictObject({ text: plain(300).refine((s) => s.length >= 5, 'Write the rule as a sentence') }), req.body);
    const team = await managed(req, res);
    if (team.rules.length >= MAX.rules) throw full('rules', MAX.rules);
    await log(res, team, 'rule added', text);
    res.status(201).json({ rule: await teams!.addRule(team.id, maskSecrets(text.replace(/\s+/g, ' ')).code) });
  });
  router.delete('/:id/rules/:rule', async (req, res) => {
    const team = await managed(req, res);
    const rule = team.rules.find((r) => r.id === req.params.rule);
    if (rule) await log(res, team, 'rule removed', rule.text);
    if (rule) await teams!.removeRule(team.id, String(req.params.rule));
    res.status(204).end();
  });

  const assignment = z.strictObject({ title: plain(120).refine((s) => s !== '', 'Give the assignment a title'), brief: plain(12_000), dueAt: z.iso.datetime().nullable() });
  const saveAssignment = async (req: Request, res: Response) => {
    const a = parse(assignment, req.body);
    const team = await managed(req, res);
    const id = (req.params.assignment as string | undefined) ?? null;
    if (team.kind !== 'class') throw new HttpError(409, 'not_a_class', 'Only a class has assignments');
    if (id && !team.assignments.some((x) => x.id === id)) throw new HttpError(404, 'no_assignment', 'That assignment does not exist');
    if (!id && team.assignments.length >= MAX.assignments) throw full('assignments', MAX.assignments);
    res.status(id ? 200 : 201).json({ id: await teams!.saveAssignment(team.id, id, { ...a, brief: maskSecrets(a.brief.replace(/\r\n?/g, '\n')).code }) });
  };
  router.post('/:id/assignments', saveAssignment);
  router.put('/:id/assignments/:assignment', saveAssignment);
  router.delete('/:id/assignments/:assignment', async (req, res) => {
    const team = await managed(req, res);
    if (team.assignments.some((a) => a.id === req.params.assignment)) await teams!.removeAssignment(team.id, String(req.params.assignment));
    res.status(204).end();
  });

  // What people did: shared reviews, or the submissions of a class, and the leaderboard.
  router.get('/:id/work', async (req, res) => {
    const team = await mine(req, res);
    const me = currentUser(res).id;
    const teacher = ['owner', 'admin'].includes((await teams!.role(team.id, me))!);
    const [digests, list] = await Promise.all([reviews!.digests({ teamId: team.id }), team.kind === 'team' ? reviews!.teamList(team.id) : null]);
    const standings = improvement(digests);
    const taking = team.members.filter((m) => m.onBoard);
    res.json({
      reviews: list,
      submissions: team.kind === 'class' ? submissions(digests, team).filter((s) => teacher || s.userId === me) : null,
      common: team.kind === 'class' && teacher ? common(digests, team) : null,
      board: {
        days: BOARD_DAYS,
        people: taking.map((m) => ({ id: m.id, name: m.name, points: 0, fixed: 0, versions: 0, ...standings.get(m.id) })).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name)),
        others: team.members.length - taking.length,
      },
      partial: digests.length >= TEAM_LIMIT,
    });
  });

  router.post('/:id/rooms', async (req, res) => {
    const wanted = parse(z.strictObject({ name, reviewId: z.uuid().nullable() }), req.body);
    const team = await mine(req, res);
    // In a class only the teacher opens rooms, and never from a student's submission.
    if (team.kind === 'class') await managed(req, res);
    if ((await teams!.role(team.id, currentUser(res).id)) === 'viewer') throw new HttpError(403, 'viewer', 'Viewers can read, but not change anything');
    if (team.rooms.length >= MAX.rooms) throw full('rooms', MAX.rooms);
    const review = wanted.reviewId && team.kind === 'team' ? await reviews!.get(currentUser(res).id, wanted.reviewId) : null;
    if (wanted.reviewId && review?.project.teamId !== team.id) throw new HttpError(404, 'no_review', 'That review is not in this team');
    const files = review?.files.map((f) => ({ fileName: f.fileName, content: f.content })) ?? [{ fileName: 'main.py', content: '' }];
    res.status(201).json({ id: await teams!.addRoom(team.id, { name: wanted.name, reviewId: wanted.reviewId, files }) });
  });
  const roomOf = async (req: Request, res: Response) => {
    const team = await mine(req, res);
    const info = team.rooms.find((r) => r.id === req.params.room);
    if (!info) throw new HttpError(404, 'no_room', 'That room does not exist');
    return { team, info };
  };
  // The code as it is now, to have it checked.
  router.get('/:id/rooms/:room', async (req, res) => {
    const { info } = await roomOf(req, res);
    const files = live?.files(info.id) ?? (await teams!.room(info.id))?.files ?? [];
    const review = info.reviewId ? await reviews!.get(currentUser(res).id, info.reviewId) : null;
    res.json({ room: { ...info, files, projectId: review?.project.id ?? null } });
  });
  router.delete('/:id/rooms/:room', async (req, res) => {
    const { team, info } = await roomOf(req, res);
    if (team.kind === 'class' || (await teams!.role(team.id, currentUser(res).id)) === 'viewer') await managed(req, res);
    await teams!.removeRoom(team.id, info.id);
    live?.close(info.id);
    await log(res, team, 'room deleted', info.name);
    res.status(204).end();
  });
  const shared = { teams: () => teams!, reviews: () => reviews!, tables, ai, limiter, notices, parse, mine, managed, owned };
  addTeamworkRoutes(router, shared);
  addMarkingRoutes(router, shared);
  return router;
}

const students = (team: Team) => new Set(team.members.filter((m) => m.id !== team.ownerId).map((m) => m.id));

// Each person's newest version of each assignment. The digests come newest first.
function submissions(digests: ReviewDigest[], team: Team) {
  const people = students(team);
  const latest = new Map<string, { userId: string; assignmentId: string; reviewId: string; score: number; createdAt: string; versions: number; serious: number; requirements: ReviewDigest['requirements'] }>();
  for (const d of digests) {
    if (!d.project.assignmentId || !people.has(d.author.id)) continue;
    const key = `${d.author.id} ${d.project.assignmentId}`;
    const found = latest.get(key);
    if (found) found.versions += 1;
    else latest.set(key, { userId: d.author.id, assignmentId: d.project.assignmentId, reviewId: d.id, score: d.score, createdAt: d.createdAt, versions: 1, serious: d.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length, requirements: d.requirements });
  }
  return [...latest.values()];
}

// The kinds of problem that several students have in their newest versions.
function common(digests: ReviewDigest[], team: Team) {
  const newest = new Set(submissions(digests, team).map((s) => s.reviewId));
  const kinds = new Map<string, { students: Set<string>; count: number }>();
  const handedIn = new Set<string>();
  for (const d of digests) {
    if (!newest.has(d.id)) continue;
    handedIn.add(d.author.id);
    for (const f of d.findings) {
      if (f.severity === 'info' || f.opinion?.verdict === 'disagree') continue;
      const kind = kinds.get(f.category) ?? { students: new Set(), count: 0 };
      kind.students.add(d.author.id);
      kind.count += 1;
      kinds.set(f.category, kind);
    }
  }
  return {
    of: handedIn.size,
    kinds: [...kinds].map(([category, k]) => ({ category, students: k.students.size, count: k.count })).sort((a, b) => b.students - a.students || b.count - a.count).slice(0, 8),
  };
}
