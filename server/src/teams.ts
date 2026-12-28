import { randomInt, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './errors.ts';
import { tableError } from './tables.ts';

// team: everybody sees the shared projects. class: a submission is seen by its student and by the
// owner, who is the teacher.
export const TEAM_KINDS = ['team', 'class'] as const;
export type TeamKind = (typeof TEAM_KINDS)[number];
export type Membership = { kind: TeamKind; owner: boolean };
export const ROLES = ['admin', 'reviewer', 'member', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export type Rule = { id: string; text: string };
export type Assignment = { id: string; title: string; brief: string; dueAt: string | null; createdAt: string };
export type Member = { id: string; name: string; onBoard: boolean; joinedAt: string };
export type LiveFile = { fileName: string; content: string };
export type RoomInfo = { id: string; name: string; reviewId: string | null; updatedAt: string };
export type Room = RoomInfo & { teamId: string; files: LiveFile[] };
export type Team = {
  id: string; name: string; kind: TeamKind; ownerId: string; joinCode: string; createdAt: string;
  members: Member[]; rules: Rule[]; assignments: Assignment[]; rooms: RoomInfo[];
};
export type TeamSummary = { id: string; name: string; kind: TeamKind; ownerId: string; members: number };
export type Comment = { id: string; author: { id: string; name: string }; body: string; fileName: string | null; line: number | null; createdAt: string };

// Only stores and finds things. Who may do what is decided in routes/teams.ts and by accessTo().
export interface TeamStore {
  membership(teamId: string, userId: string): Promise<Membership | null>;
  // What each member may do, the owner left out. Null for somebody who is not in it.
  role(teamId: string, userId: string): Promise<Role | 'owner' | null>;
  roles(teamId: string): Promise<Record<string, Role>>;
  setRole(teamId: string, userId: string, role: Role): Promise<void>;
  mine(userId: string): Promise<TeamSummary[]>;
  get(id: string): Promise<Team | null>;
  byCode(code: string): Promise<(TeamSummary & { ownerName: string }) | null>;
  create(ownerId: string, name: string, kind: TeamKind): Promise<string>;
  rename(id: string, name: string): Promise<void>;
  newCode(id: string): Promise<string>;
  remove(id: string): Promise<void>;
  // Joining twice changes nothing.
  addMember(id: string, userId: string): Promise<void>;
  removeMember(id: string, userId: string): Promise<void>;
  setBoard(id: string, userId: string, on: boolean): Promise<void>;
  rules(teamId: string): Promise<Rule[]>;
  addRule(teamId: string, text: string): Promise<Rule>;
  removeRule(teamId: string, id: string): Promise<void>;
  assignment(id: string): Promise<(Assignment & { teamId: string }) | null>;
  // Without an id it is a new one.
  saveAssignment(teamId: string, id: string | null, a: Pick<Assignment, 'title' | 'brief' | 'dueAt'>): Promise<string | null>;
  removeAssignment(teamId: string, id: string): Promise<void>;
  addRoom(teamId: string, room: { name: string; reviewId: string | null; files: LiveFile[] }): Promise<string>;
  room(id: string): Promise<Room | null>;
  saveRoom(id: string, files: LiveFile[]): Promise<void>;
  removeRoom(teamId: string, id: string): Promise<void>;
  comments(reviewId: string): Promise<Comment[]>;
  addComment(reviewId: string, authorId: string, c: Pick<Comment, 'body' | 'fileName' | 'line'>): Promise<void>;
  // Only its author can. False when there is no such comment of theirs.
  removeComment(reviewId: string, authorId: string, id: string): Promise<boolean>;
}

// No letters or digits that look alike. 59 bits, so a code cannot be guessed.
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const LENGTH = 12;
export const joinCode = () => Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');

export type Access = 'own' | 'team' | 'teacher';
// The one place that says who can read a review.
export async function accessTo(teams: TeamStore, userId: string, review: { authorId: string; teamId: string | null }): Promise<Access | null> {
  if (review.authorId === userId) return 'own';
  const member = review.teamId ? await teams.membership(review.teamId, userId) : null;
  if (!member) return null;
  if (member.kind === 'team') return 'team';
  // In a class an admin is a second teacher.
  return member.owner || (await teams.role(review.teamId!, userId)) === 'admin' ? 'teacher' : null;
}
// And who can add a version to a project.
export async function canPost(teams: TeamStore, userId: string, project: { userId: string; teamId: string | null }): Promise<boolean> {
  if (!project.teamId) return project.userId === userId;
  const member = await teams.membership(project.teamId, userId);
  if (!member) return false;
  if (member.kind === 'class') return project.userId === userId;
  return mayWrite(await teams.role(project.teamId, userId));
}

// Reviewers judge and viewers read; neither adds code.
export const mayWrite = (role: Role | 'owner' | null) => role !== null && role !== 'viewer' && role !== 'reviewer';

const fail = (action: string, error: { message: string }): never => {
  console.error(`[db] ${action}: ${error.message}`);
  throw new HttpError(502, 'db_error', `Could not ${action}`);
};

type AssignmentRow = { id: string; title: string; brief: string; due_at: string | null; created_at: string };
const fromAssignment = (a: AssignmentRow): Assignment => ({ id: a.id, title: a.title, brief: a.brief, dueAt: a.due_at, createdAt: a.created_at });
type RoomRow = { id: string; name: string; review_id: string | null; updated_at: string };
const fromRoom = (r: RoomRow): RoomInfo => ({ id: r.id, name: r.name, reviewId: r.review_id, updatedAt: r.updated_at });

export function supabaseTeamStore(db: SupabaseClient): TeamStore {
  const done = async (action: string, work: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await work;
    if (error) fail(action, error);
  };
  return {
    async membership(teamId, userId) {
      const { data, error } = await db.from('team_members').select('teams!inner(kind, owner_id)').eq('team_id', teamId).eq('user_id', userId).maybeSingle();
      if (error) fail('check your team', error);
      if (!data) return null;
      const team = data.teams as unknown as { kind: TeamKind; owner_id: string };
      return { kind: team.kind, owner: team.owner_id === userId };
    },
    async role(teamId, userId) {
      const member = await this.membership(teamId, userId);
      return member && (member.owner ? 'owner' : (await this.roles(teamId))[userId] ?? 'member');
    },
    async roles(teamId) {
      const { data, error } = await db.from('team_members').select('user_id, role').eq('team_id', teamId);
      // Before db/004_everything.sql has been run everybody is an ordinary member.
      if (error?.code === '42703') return {};
      if (error) fail('load the roles', error);
      return Object.fromEntries(data!.map((m) => [m.user_id, m.role as Role]));
    },
    async setRole(teamId, userId, role) {
      const { error } = await db.from('team_members').update({ role }).eq('team_id', teamId).eq('user_id', userId);
      if (error) throw tableError('change the role', error);
    },
    async mine(userId) {
      const own = await db.from('team_members').select('team_id').eq('user_id', userId).limit(200);
      if (own.error) fail('load your teams', own.error);
      const { data, error } = await db.from('teams').select('id, name, kind, owner_id, team_members(count)').in('id', own.data!.map((m) => m.team_id)).order('created_at', { ascending: false });
      if (error) fail('load your teams', error);
      return data!.map((t) => ({ id: t.id, name: t.name, kind: t.kind, ownerId: t.owner_id, members: t.team_members[0].count }));
    },
    async get(id) {
      const { data, error } = await db.from('teams')
        .select('id, name, kind, owner_id, join_code, created_at, team_members(user_id, on_board, joined_at, profiles!user_id(full_name)), team_rules(id, rule), team_assignments(id, title, brief, due_at, created_at), live_rooms(id, name, review_id, updated_at)')
        .eq('id', id)
        .order('joined_at', { referencedTable: 'team_members' })
        .order('created_at', { referencedTable: 'team_rules' })
        .order('created_at', { referencedTable: 'team_assignments', ascending: false })
        .order('updated_at', { referencedTable: 'live_rooms', ascending: false })
        .maybeSingle();
      if (error) fail('load the team', error);
      if (!data) return null;
      return {
        id: data.id, name: data.name, kind: data.kind, ownerId: data.owner_id, joinCode: data.join_code, createdAt: data.created_at,
        members: data.team_members.map((m) => ({ id: m.user_id, name: (m.profiles as unknown as { full_name: string }).full_name, onBoard: m.on_board, joinedAt: m.joined_at })),
        rules: data.team_rules.map((r) => ({ id: r.id, text: r.rule })),
        assignments: data.team_assignments.map(fromAssignment),
        rooms: data.live_rooms.map(fromRoom),
      };
    },
    async byCode(code) {
      const { data, error } = await db.from('teams').select('id, name, kind, owner_id, team_members(count), owner:profiles!owner_id(full_name)').eq('join_code', code).maybeSingle();
      if (error) fail('look up the invitation', error);
      return data && { id: data.id, name: data.name, kind: data.kind, ownerId: data.owner_id, members: data.team_members[0].count, ownerName: (data.owner as unknown as { full_name: string }).full_name };
    },
    async create(ownerId, name, kind) {
      const id = randomUUID();
      await done('create the team', db.from('teams').insert({ id, owner_id: ownerId, name, kind, join_code: joinCode() }));
      const member = await db.from('team_members').insert({ team_id: id, user_id: ownerId });
      if (member.error) {
        await db.from('teams').delete().eq('id', id);
        fail('create the team', member.error);
      }
      return id;
    },
    rename: (id, name) => done('rename the team', db.from('teams').update({ name }).eq('id', id)),
    async newCode(id) {
      const code = joinCode();
      await done('change the invitation', db.from('teams').update({ join_code: code }).eq('id', id));
      return code;
    },
    remove: (id) => done('delete the team', db.from('teams').delete().eq('id', id)),
    addMember: (id, userId) => done('join the team', db.from('team_members').upsert({ team_id: id, user_id: userId }, { onConflict: 'team_id,user_id', ignoreDuplicates: true })),
    removeMember: (id, userId) => done('remove the member', db.from('team_members').delete().eq('team_id', id).eq('user_id', userId)),
    setBoard: (id, userId, on) => done('save your choice', db.from('team_members').update({ on_board: on }).eq('team_id', id).eq('user_id', userId)),
    async rules(teamId) {
      const { data, error } = await db.from('team_rules').select('id, rule').eq('team_id', teamId).order('created_at');
      if (error) fail('load the rules', error);
      return data!.map((r) => ({ id: r.id, text: r.rule }));
    },
    async addRule(teamId, text) {
      const id = randomUUID();
      await done('save the rule', db.from('team_rules').insert({ id, team_id: teamId, rule: text }));
      return { id, text };
    },
    removeRule: (teamId, id) => done('delete the rule', db.from('team_rules').delete().eq('team_id', teamId).eq('id', id)),
    async assignment(id) {
      const { data, error } = await db.from('team_assignments').select('id, team_id, title, brief, due_at, created_at').eq('id', id).maybeSingle();
      if (error) fail('load the assignment', error);
      return data && { ...fromAssignment(data), teamId: data.team_id };
    },
    async saveAssignment(teamId, id, a) {
      const values = { title: a.title, brief: a.brief, due_at: a.dueAt };
      const { data, error } = await (id ? db.from('team_assignments').update(values).eq('id', id).eq('team_id', teamId) : db.from('team_assignments').insert({ ...values, team_id: teamId })).select('id').maybeSingle();
      if (error) fail('save the assignment', error);
      return data?.id ?? null;
    },
    removeAssignment: (teamId, id) => done('delete the assignment', db.from('team_assignments').delete().eq('team_id', teamId).eq('id', id)),
    async addRoom(teamId, { name, reviewId, files }) {
      const id = randomUUID();
      await done('open the room', db.from('live_rooms').insert({ id, team_id: teamId, name, review_id: reviewId, files }));
      return id;
    },
    async room(id) {
      const { data, error } = await db.from('live_rooms').select('id, team_id, name, review_id, updated_at, files').eq('id', id).maybeSingle();
      if (error) fail('load the room', error);
      return data && { ...fromRoom(data), teamId: data.team_id, files: data.files as LiveFile[] };
    },
    saveRoom: (id, files) => done('save the room', db.from('live_rooms').update({ files, updated_at: new Date().toISOString() }).eq('id', id)),
    removeRoom: (teamId, id) => done('delete the room', db.from('live_rooms').delete().eq('team_id', teamId).eq('id', id)),
    async comments(reviewId) {
      const { data, error } = await db.from('review_comments').select('id, author_id, body, file_name, line_number, created_at, author:profiles!author_id(full_name)').eq('review_id', reviewId).order('created_at').limit(500);
      if (error) fail('load the comments', error);
      return data!.map((c) => ({ id: c.id, author: { id: c.author_id, name: (c.author as unknown as { full_name: string }).full_name }, body: c.body, fileName: c.file_name, line: c.line_number, createdAt: c.created_at }));
    },
    addComment: (reviewId, authorId, c) => done('save the comment', db.from('review_comments').insert({ review_id: reviewId, author_id: authorId, body: c.body, file_name: c.fileName, line_number: c.line })),
    async removeComment(reviewId, authorId, id) {
      const { data, error } = await db.from('review_comments').delete().eq('id', id).eq('review_id', reviewId).eq('author_id', authorId).select('id');
      if (error) fail('delete the comment', error);
      return data!.length > 0;
    },
  };
}

// For tests. People are called by their ids.
export function memoryTeamStore(): TeamStore {
  const teams = new Map<string, Team>();
  const rooms = new Map<string, Room>();
  const roles = new Map<string, Role>();
  const comments: (Comment & { reviewId: string })[] = [];
  const now = () => new Date().toISOString();
  const brief = (t: Team): TeamSummary => ({ id: t.id, name: t.name, kind: t.kind, ownerId: t.ownerId, members: t.members.length });
  const change = async (id: string, work: (t: Team) => void) => { const t = teams.get(id); if (t) work(t); };
  return {
    async membership(teamId, userId) {
      const t = teams.get(teamId);
      return t?.members.some((m) => m.id === userId) ? { kind: t.kind, owner: t.ownerId === userId } : null;
    },
    async role(teamId, userId) {
      const t = teams.get(teamId);
      if (!t?.members.some((m) => m.id === userId)) return null;
      return t.ownerId === userId ? 'owner' : roles.get(`${teamId} ${userId}`) ?? 'member';
    },
    roles: async (teamId) => Object.fromEntries((teams.get(teamId)?.members ?? []).map((m) => [m.id, roles.get(`${teamId} ${m.id}`) ?? 'member'])),
    async setRole(teamId, userId, role) { roles.set(`${teamId} ${userId}`, role); },
    mine: async (userId) => [...teams.values()].filter((t) => t.members.some((m) => m.id === userId)).map(brief).reverse(),
    async get(id) {
      const t = teams.get(id);
      return t ? structuredClone({ ...t, rooms: [...rooms.values()].filter((r) => r.teamId === id).map(({ files: _, teamId: __, ...r }) => r) }) : null;
    },
    async byCode(code) {
      const t = [...teams.values()].find((x) => x.joinCode === code);
      return t ? { ...brief(t), ownerName: t.ownerId } : null;
    },
    async create(ownerId, name, kind) {
      const id = randomUUID();
      teams.set(id, { id, name, kind, ownerId, joinCode: joinCode(), createdAt: now(), members: [{ id: ownerId, name: ownerId, onBoard: false, joinedAt: now() }], rules: [], assignments: [], rooms: [] });
      return id;
    },
    rename: (id, name) => change(id, (t) => { t.name = name; }),
    async newCode(id) {
      const code = joinCode();
      await change(id, (t) => { t.joinCode = code; });
      return code;
    },
    async remove(id) { teams.delete(id); for (const r of rooms.values()) if (r.teamId === id) rooms.delete(r.id); },
    addMember: (id, userId) => change(id, (t) => { if (!t.members.some((m) => m.id === userId)) t.members.push({ id: userId, name: userId, onBoard: false, joinedAt: now() }); }),
    removeMember: (id, userId) => change(id, (t) => { t.members = t.members.filter((m) => m.id !== userId); }),
    setBoard: (id, userId, on) => change(id, (t) => { for (const m of t.members) if (m.id === userId) m.onBoard = on; }),
    rules: async (id) => [...(teams.get(id)?.rules ?? [])],
    async addRule(id, text) {
      const rule = { id: randomUUID(), text };
      await change(id, (t) => { t.rules.push(rule); });
      return rule;
    },
    removeRule: (id, rule) => change(id, (t) => { t.rules = t.rules.filter((r) => r.id !== rule); }),
    async assignment(id) {
      for (const t of teams.values()) {
        const found = t.assignments.find((a) => a.id === id);
        if (found) return { ...found, teamId: t.id };
      }
      return null;
    },
    async saveAssignment(teamId, id, a) {
      const t = teams.get(teamId);
      const old = t?.assignments.find((x) => x.id === id);
      if (!t || (id && !old)) return null;
      if (old) { Object.assign(old, a); return old.id; }
      const added = { id: randomUUID(), createdAt: now(), ...a };
      t.assignments.unshift(added);
      return added.id;
    },
    removeAssignment: (teamId, id) => change(teamId, (t) => { t.assignments = t.assignments.filter((a) => a.id !== id); }),
    async addRoom(teamId, room) {
      const id = randomUUID();
      rooms.set(id, { id, teamId, updatedAt: now(), ...room });
      return id;
    },
    room: async (id) => structuredClone(rooms.get(id) ?? null),
    async saveRoom(id, files) { const r = rooms.get(id); if (r) Object.assign(r, { files, updatedAt: now() }); },
    async removeRoom(teamId, id) { if (rooms.get(id)?.teamId === teamId) rooms.delete(id); },
    comments: async (reviewId) => comments.filter((c) => c.reviewId === reviewId).map(({ reviewId: _, ...c }) => c),
    async addComment(reviewId, authorId, c) { comments.push({ id: randomUUID(), reviewId, author: { id: authorId, name: authorId }, createdAt: now(), ...c }); },
    async removeComment(reviewId, authorId, id) {
      const at = comments.findIndex((c) => c.id === id && c.reviewId === reviewId && c.author.id === authorId);
      if (at >= 0) comments.splice(at, 1);
      return at >= 0;
    },
  };
}
