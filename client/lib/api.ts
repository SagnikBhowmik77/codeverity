import type { Language } from './files';
import type { Field, MarkData, ReviewStyle } from './fourth';
import { API_URL } from './shared';
import { createClient } from './supabase/client';

export type Me = {
  id: string;
  email: string;
  fullName: string;
  bio: string;
  role: 'user' | 'admin';
  explainLevel: 'beginner' | 'intermediate' | 'expert';
  explainLanguage: 'en' | 'hi' | 'bn' | 'ta' | 'te' | 'mr';
  emailWhenDone: boolean;
  createdAt: string;
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// Calls the Express API as the signed-in person.
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { data } = await createClient().auth.getSession();
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method: init.method,
      cache: 'no-store',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${data.session?.access_token ?? ''}` },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, 'offline', 'Cannot reach the CodeVerity server. Check that it is running, then try again.');
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, body?.error?.code ?? 'error', body?.error?.message ?? `Request failed (${res.status})`);
  return body as T;
}

export const getMe = () => api<{ user: Me }>('/api/me').then((r) => r.user);
export const updateMe = (patch: Partial<Pick<Me, 'fullName' | 'bio' | 'explainLevel' | 'explainLanguage' | 'emailWhenDone'>>) =>
  api<{ user: Me }>('/api/me', { method: 'PATCH', body: patch }).then((r) => r.user);

export type Project = { id: string; name: string; createdAt: string; teamId: string | null };
export type ReviewStatus = 'queued' | 'running' | 'done' | 'failed';
export type ReviewSummary = {
  id: string;
  project: { id: string; name: string; teamId: string | null; assignmentId: string | null };
  author: { id: string; name: string };
  status: ReviewStatus;
  score: number | null;
  createdAt: string;
  files: { fileName: string; language: Language }[];
};
export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type Finding = {
  source: 'static' | 'ai';
  category: string;
  severity: Severity;
  issue: string;
  explanation: string;
  suggestedFix: string;
  fileName: string;
  line: number | null;
  evidence: string;
};
export type Level = Me['explainLevel'];
export type Tongue = Me['explainLanguage'];
export type SavedFinding = Finding & {
  id: string;
  fix: { status: 'checked'; edits: { find: string; replace: string }[] } | { status: 'rejected'; reason: string } | null;
  opinion: { verdict: 'agree' | 'disagree' | 'unsure'; reason: string } | null;
  hint?: string;
  rule?: string; // the team rule it breaks
  dismissed?: Dismissed | null;
  effort: Effort;
  priority: number; // higher: fix it sooner
  inChange?: boolean | null; // on a line the pull request changed; null: not known
};
export type Reason = 'wrong' | 'intended' | 'minor';
export type Dismissed = { id: string; everywhere: boolean; reason: Reason; note: string; by: string; createdAt: string };
export type Effort = 'quick' | 'medium' | 'large';
export type Share = { token: string; code: boolean };
type Compared = Pick<Finding, 'source' | 'category' | 'severity' | 'issue' | 'fileName' | 'line'>;
export type Comparison = {
  previousId: string; previousDate: string; scoreBefore: number;
  fixed: Compared[]; open: Compared[]; unclear: (Compared & { reason: string })[]; added: string[]; aiCompared: boolean;
};
export type Stats = {
  reviews: { id: string; project: { id: string; name: string }; createdAt: string; score: number; severities: Record<Severity, number>; categories: Record<string, number> }[];
  fixFirst: (Compared & { id: string; reviewId: string; project: string; effort: Effort; priority: number })[];
};
export type SharedReview = {
  project: { name: string }; createdAt: string; hasCode: boolean; dismissed: number;
  files: { fileName: string; language: Language; content: string | null }[];
  findings: Omit<SavedFinding, 'effort' | 'priority' | 'dismissed'>[];
  report: Pick<Report, 'score' | 'files' | 'notes' | 'hiddenFindings'>;
  ai: Pick<AiState, 'model' | 'summary' | 'language' | 'secondOpinion'> | null;
};
export type Explanation = {
  model: string;
  overview: string;
  files: { fileName: string; purpose: string; parts: { startLine: number; endLine: number; title: string; text: string }[] }[];
  findings: { fileName: string; line: number | null; severity: Severity; issue: string; why: string; fix: string }[];
  skippedFiles: string[];
};
export type DocItem = {
  fileName: string; name: string; kind: 'function' | 'method' | 'class' | 'endpoint'; signature: string; description: string;
  params: { name: string; type: string; description: string }[]; returns: string; errors: string; example: string;
};
export type Docs = { model: string; items: DocItem[]; dropped: number; missing: string[]; skippedFiles: string[] };
export type Measures = { score: number; complexity: number; codeLines: number; functions: number; findings: number };
export type Refactor = {
  model: string; summary: string; content: string; changes: { title: string; reason: string }[]; rejected: { title: string; reason: string }[];
  before: Measures; after: Measures; removedNames: string[];
};
export type Case = { name: string; setup: string; call: string; outcome: 'returns' | 'throws'; expected: string };
export type TestSet = { model: string; fileName: string; cases: Case[]; dropped: number };
export type Repro = { model: string; test: Case | null; reason: string };
export type Viva = {
  model: string; createdAt: string; language: Tongue; marked: boolean;
  questions: { question: string; fileName: string; line: number; points: string[]; answer: string; verdict: 'good' | 'partly' | 'missed' | null; feedback: string }[];
  earlier: { date: string; good: number; total: number }[];
};
export type RequirementStatus = 'met' | 'partly' | 'missing' | 'unclear';
export type Assignment = {
  model: string; createdAt: string; brief: string; language: Tongue; dropped: number; skippedFiles: string[];
  items: { quote: string; task: string; status: RequirementStatus; note: string; proof: { fileName: string; line: number; text: string } | null }[];
};
export type ExerciseState = 'new' | 'ready' | 'broken' | 'solved';
export type Exercise = {
  id: string; createdAt: string; model: string; findingId: string; category: string; about: string; wording: Tongue; language: Language;
  title: string; task: string; code: string; hint: string; explanation: string; state: ExerciseState;
} & ({ kind: 'fix'; solution: string; cases: Case[] } | { kind: 'spot'; line: number });
export type Learn = { viva?: Viva; assignment?: Assignment; tests?: Record<string, TestSet>; repros?: Record<string, Repro>; practice?: Exercise[]; tools?: Partial<Record<string, Record<string, any>>> };
export type Habit = {
  category: string; seen: number; of: number; strip: { reviewId: string; date: string; count: number }[];
  trend: 'early' | 'gone' | 'better' | 'worse' | 'steady'; before: number; now: number;
  example: { reviewId: string; findingId: string; project: string; issue: string; fileName: string; line: number | null; canPractise: boolean };
};
export type Learning = {
  reviews: number; habits: Habit[];
  practice: (Pick<Exercise, 'id' | 'createdAt' | 'title' | 'category' | 'language' | 'kind' | 'state'> & { reviewId: string; project: string })[];
};
export type AiProblem = 'quota' | 'busy' | 'refused' | 'unreadable' | 'offline' | 'setup' | 'internal';
export type AiState = {
  level: Level; language: Tongue;
  status: 'waiting' | 'running' | 'done' | 'failed';
  problem: AiProblem | null;
  model: string | null;
  summary: string;
  dropped: number;
  skippedFiles: string[];
  secondOpinion: { status: 'not_needed' | 'unavailable' } | { status: 'done'; model: string };
  explanations: Record<string, Explanation>;
  docs: Docs | null;
  refactors: Record<string, Refactor>;
  learn?: Learn;
  style?: ReviewStyle | null; // what the reviewer was asked to look at, and how
  savedAt?: string | null; // an earlier answer about the same code was used again
};
export type FunctionInfo = { name: string; fileName: string; line: number; lines: number; complexity: number; params: number; nesting: number; runsOnLoad: boolean };
export type Call = { from: number; to: number; count: number; sure: boolean };
export type Report = {
  score: {
    value: number;
    deductions: { title: string; severity: Severity; count: number; points: number }[];
    limits: { severity: Severity; points: number }[];
  };
  files: { fileName: string; lines: number; codeLines: number; commentLines: number; blankLines: number; functions: number; classes: number; complexity: number }[];
  functions: FunctionInfo[];
  calls: Call[];
  unclearCalls: number;
  hiddenFindings: number;
  hiddenFunctions: number;
  notes: string[];
};
export type Review = Omit<ReviewSummary, 'files'> & {
  files: { fileName: string; language: Language; content: string }[];
  maskedSecrets: { fileName: string; line: number; kind: string }[];
  findings: SavedFinding[];
  report: Report | null;
  ai: AiState | null;
  previousId: string | null;
  share: Share | null;
  pull: (PullLook['pull'] & { changed: Record<string, [number, number][] | null> }) | null;
  private?: boolean; // the code was deleted right after the checks
  access: 'own' | 'team' | 'teacher'; // what you are to this review
};
export type PullLook = {
  pull: { url: string; repo: string; number: number; title: string; sha: string; leftOut: { fileName: string; why: string }[]; moreFiles: number };
  files: { fileName: string; changedLines: number | null }[];
};
export type TeamKind = 'team' | 'class';
export type Role = 'owner' | 'admin' | 'member' | 'reviewer' | 'viewer';
export type ClassWork = { id: string; title: string; brief: string; dueAt: string | null };
export const STATUS_TEXT: Record<ReviewStatus, string> = { queued: 'Waiting to be checked', running: 'Being checked', done: 'Checked', failed: 'Check failed' };

export const getProjects = () => api<{ projects: Project[] }>('/api/reviews/projects').then((r) => r.projects);
export const getReviews = () => api<{ reviews: ReviewSummary[] }>('/api/reviews').then((r) => r.reviews);
export const getReview = (id: string) => api<{ review: Review; comparison: Comparison | null; team: { id: string; name: string; kind: TeamKind } | null; assignment: ClassWork | null; notChecked: string[]; role: Role | null; fields: Field[]; marks: { data: MarkData; sentAt: string | null } | null }>(`/api/reviews/${encodeURIComponent(id)}`);
export const getStats = () => api<Stats>('/api/reviews/stats');
export const deleteReview = (id: string) => api<null>(`/api/reviews/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const setShare = (id: string, share: { code: boolean } | null) =>
  api<{ share: Share | null }>(`/api/reviews/${encodeURIComponent(id)}/share`, share ? { method: 'PUT', body: share } : { method: 'DELETE' }).then((r) => r.share);
export const retryReview = (id: string) => api<{ id: string }>(`/api/reviews/${encodeURIComponent(id)}/retry`, { method: 'POST' });
const ask = <T,>(id: string, what: string, body: object = {}) => api<T>(`/api/reviews/${encodeURIComponent(id)}/${what}`, { method: 'POST', body });
export const startAi = (id: string, style?: ReviewStyle | null) => ask<{ id: string }>(id, 'ai', style === undefined ? {} : { style });
export const explainCode = (id: string, level: Level, language: Tongue) => ask<{ explanation: Explanation }>(id, 'explanation', { level, language }).then((r) => r.explanation);
export const writeDocs = (id: string) => ask<{ docs: Docs }>(id, 'docs').then((r) => r.docs);
export const refactorFile = (id: string, fileName: string) => ask<{ refactor: Refactor }>(id, 'refactor', { fileName }).then((r) => r.refactor);
export const startViva = (id: string) => ask<{ viva: Viva }>(id, 'viva').then((r) => r.viva);
export const markViva = (id: string, answers: string[]) => ask<{ viva: Viva }>(id, 'viva/answers', { answers }).then((r) => r.viva);
export const matchAssignment = (id: string, brief: string) => ask<{ assignment: Assignment }>(id, 'assignment', { brief }).then((r) => r.assignment);
export const writeTests = (id: string, fileName: string) => ask<{ tests: TestSet }>(id, 'tests', { fileName }).then((r) => r.tests);
export const reproduce = (id: string, findingId: string) => ask<{ repro: Repro }>(id, 'repro', { findingId }).then((r) => r.repro);
export const makePractice = (id: string, findingId: string) => ask<{ exercise: Exercise }>(id, 'practice', { findingId }).then((r) => r.exercise);
export const setPractice = (id: string, exercise: string, state: ExerciseState) =>
  api<{ state: ExerciseState }>(`/api/reviews/${encodeURIComponent(id)}/practice/${encodeURIComponent(exercise)}`, { method: 'PUT', body: { state } });
export const getLearning = () => api<Learning>('/api/reviews/learning');
export const aiIsSetUp = () => api<{ ai?: boolean }>('/api/health').then((r) => Boolean(r.ai));
export const mailIsSetUp = () => api<{ mail?: boolean }>('/api/health').then((r) => Boolean(r.mail));
export const lookAtPull = (url: string) => api<PullLook>('/api/reviews/pull', { method: 'POST', body: { url } });

export type AdminStats = {
  people: number; newPeople: number; activePeople: number; suspended: number;
  reviews: number; reviewStatus: Record<string, number>; aiStatus: Record<string, number>; aiProblems: Record<string, number>;
  languages: Record<string, number>; teams: number; classes: number; databaseBytes: number;
  days: { day: string; reviews: number }[];
};
export type AdminPerson = { id: string; fullName: string; email: string; role: Me['role']; suspended: boolean; createdAt: string; lastSeen: string | null; reviews: number };
export type People = { people: AdminPerson[]; total: number; pageSize: number };
export type PersonChange = { suspended: boolean } | { role: Me['role'] };
export const getAdminStats = () => api<{ stats: AdminStats; services: Record<string, boolean> }>('/api/admin/stats');
export const getPeople = (search: string, page: number) => api<People>(`/api/admin/people?${new URLSearchParams({ search, page: String(page) })}`);
export const changePerson = (id: string, change: PersonChange) => api<null>(`/api/admin/people/${encodeURIComponent(id)}`, { method: 'PATCH', body: change });

export const createReview = (input: { projectId?: string; projectName?: string; teamId?: string; assignmentId?: string; previousId?: string; ai: boolean; style?: ReviewStyle; private?: boolean; files?: { fileName: string; content: string }[]; pullUrl?: string }) =>
  api<{ id: string }>('/api/reviews', { method: 'POST', body: input }).then((r) => r.id);

export const formatDate = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
// JavaScript and TypeScript as plain scripts for the sandbox in lib/run.ts.
export const prepareCode = (files: { fileName: string; content: string }[], trace = false) => api<{ files: unknown[] }>('/api/reviews/prepare', { method: 'POST', body: { files, trace } }).then((r) => r.files);

export const dismiss = (id: string, input: { findingId: string; everywhere: boolean; reason: Reason; note: string }) =>
  ask<{ dismissed: Dismissed }>(id, 'dismissals', input).then((r) => r.dismissed);
export const undismiss = (id: string, dismissal: string) => api<null>(`/api/reviews/${encodeURIComponent(id)}/dismissals/${encodeURIComponent(dismissal)}`, { method: 'DELETE' });
export type Comment = { id: string; author: { id: string; name: string }; body: string; fileName: string | null; line: number | null; createdAt: string };
export const getComments = (id: string) => api<{ comments: Comment[] }>(`/api/reviews/${encodeURIComponent(id)}/comments`).then((r) => r.comments);
export const addComment = (id: string, c: Pick<Comment, 'body' | 'fileName' | 'line'>) => ask<{ comments: Comment[] }>(id, 'comments', c).then((r) => r.comments);
export const removeComment = (id: string, comment: string) => api<null>(`/api/reviews/${encodeURIComponent(id)}/comments/${encodeURIComponent(comment)}`, { method: 'DELETE' });

export type TeamSummary = { id: string; name: string; kind: TeamKind; ownerId: string; members: number };
export type Room = { id: string; name: string; reviewId: string | null; updatedAt: string };
export type Team = {
  id: string; name: string; kind: TeamKind; ownerId: string; createdAt: string;
  role: Role; // yours
  joinCode: string | null; // only for the owner and admins
  onBoard: boolean; // whether you take part in the leaderboard
  members: { id: string; name: string; joinedAt: string }[];
  rules: { id: string; text: string }[];
  assignments: (ClassWork & { createdAt: string })[];
  rooms: (Room & { people: number })[];
};
export type Submission = { userId: string; assignmentId: string; reviewId: string; score: number; createdAt: string; versions: number; serious: number; requirements: { met: number; total: number } | null };
export type TeamWork = {
  reviews: ReviewSummary[] | null; // in a team
  submissions: Submission[] | null; // in a class
  common: { of: number; kinds: { category: string; students: number; count: number }[] } | null; // for the teacher
  board: { days: number; people: { id: string; name: string; points: number; fixed: number; versions: number }[]; others: number };
  partial: boolean;
};
const inTeam = <T,>(id: string, path = '', method?: string, body?: object) => api<T>(`/api/teams/${encodeURIComponent(id)}${path}`, { method, body });
export const getTeams = () => api<{ teams: TeamSummary[] }>('/api/teams').then((r) => r.teams);
export const createTeam = (name: string, kind: TeamKind) => api<{ id: string }>('/api/teams', { method: 'POST', body: { name, kind } }).then((r) => r.id);
export const getInvitation = (code: string) => api<{ team: { name: string; kind: TeamKind; ownerName: string; members: number }; joined: string | null }>(`/api/teams/join/${encodeURIComponent(code)}`);
export const joinTeam = (code: string) => api<{ id: string }>(`/api/teams/join/${encodeURIComponent(code)}`, { method: 'POST' }).then((r) => r.id);
export const getTeam = (id: string) => inTeam<{ team: Team }>(id).then((r) => r.team);
export const getTeamWork = (id: string) => inTeam<TeamWork>(id, '/work');
export const renameTeam = (id: string, name: string) => inTeam<null>(id, '', 'PATCH', { name });
export const newJoinCode = (id: string) => inTeam<{ joinCode: string }>(id, '/code', 'POST');
export const deleteTeam = (id: string) => inTeam<null>(id, '', 'DELETE');
export const setOnBoard = (id: string, on: boolean) => inTeam<{ on: boolean }>(id, '/board', 'PUT', { on });
export const removeMember = (id: string, user: string) => inTeam<null>(id, `/members/${encodeURIComponent(user)}`, 'DELETE');
export const addRule = (id: string, text: string) => inTeam<object>(id, '/rules', 'POST', { text });
export const removeRule = (id: string, rule: string) => inTeam<null>(id, `/rules/${encodeURIComponent(rule)}`, 'DELETE');
export const saveAssignment = (id: string, assignment: string | null, a: Omit<ClassWork, 'id'>) =>
  inTeam<{ id: string }>(id, `/assignments${assignment ? `/${encodeURIComponent(assignment)}` : ''}`, assignment ? 'PUT' : 'POST', a).then((r) => r.id);
export const removeAssignment = (id: string, assignment: string) => inTeam<null>(id, `/assignments/${encodeURIComponent(assignment)}`, 'DELETE');
export const openRoom = (id: string, name: string, reviewId: string | null) => inTeam<{ id: string }>(id, '/rooms', 'POST', { name, reviewId }).then((r) => r.id);
export const getRoom = (id: string, room: string) => inTeam<{ room: Room & { files: { fileName: string; content: string }[]; projectId: string | null } }>(id, `/rooms/${encodeURIComponent(room)}`).then((r) => r.room);
export const removeRoom = (id: string, room: string) => inTeam<null>(id, `/rooms/${encodeURIComponent(room)}`, 'DELETE');
