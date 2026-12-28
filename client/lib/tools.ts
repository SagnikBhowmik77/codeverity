import { api, type Case, type Finding, type Role, type Severity } from './api';
import type { Language } from './files';
import type { StudioTools } from './fourth';
import type { MoreTools } from './third';

const review = (id: string) => `/api/reviews/${encodeURIComponent(id)}`;
const send = <T,>(path: string, method: string, body?: unknown) => api<T>(path, { method, body });

// ── AI tools of one review ──────────────────────────────────────────────────
type Made = { model: string; createdAt: string };
export type Turn = { who: 'you' | 'ai'; text: string };
export type Listing = Made & { summary: string; items: { fileName: string; line: number; evidence: string; issue: string; why: string; better: string }[]; dropped: number };
export type Tools = MoreTools & StudioTools & {
  break: Made & { fileName: string; name: string; cases: (Case & { why: string })[] };
  growth: Made & { fileName: string; name: string; test: { setup: string; call: string; grows: string } | null; reason: string };
  debate: { createdAt: string; attacker: string; defender: string; charges: { fileName: string; line: number; evidence: string; claim: string; argument: string; reply: string; admits: boolean; verdict: 'attack' | 'defence' | null }[] };
  dispute: Made & { reason: string; verdict: 'stands' | 'withdrawn' | 'partly'; answer: string; input: string };
  chat: Made & { socratic: boolean; turns: Turn[] };
  comments: Listing; api: Listing; queries: Listing;
  teach: Made & { finished: boolean; turns: Turn[]; score?: number; understood?: string[]; missing?: string[] };
  ways: Made & { fileName: string; name: string; line: number; lines: number; when: string; versions: { style: 'simple' | 'fast' | 'readable'; code: string; idea: string; cost: string }[] };
  prerequisites: Made & { concepts: { name: string; what: string; why: string; question: string; answer: string }[] };
  interview: Made & { marked: boolean; advice?: string; questions: { question: string; kind: string; minutes: number; answer: string; points: number | null; feedback: string }[] };
  sheet: Made & { questions: { fileName: string; line: number; evidence: string; question: string; good: string; worry: string }[] };
  coach: Made & { better: string; tips: string[]; fine: boolean };
  attack: Made & { possible: boolean; who: string; steps: string[]; harm: string; stop: string };
  commit: Made & { first: boolean; subject: string; body: string };
  pr: Made & { first: boolean; title: string; summary: string; changes: string[]; testing: string[]; risks: string[] };
  readme: Made & { markdown: string };
};
export type ToolName = keyof Tools;
export const askTool = <N extends ToolName>(id: string, name: N, body: object = {}) => send<{ result: Tools[N] }>(`${review(id)}/tools/${name}`, 'POST', body).then((r) => r.result);
export const getSheet = (id: string) => api<{ sheet: Tools['sheet'] | null }>(`${review(id)}/sheet`).then((r) => r.sheet);
export const judgeCharge = (id: string, charge: number, side: 'attack' | 'defence') => send<null>(`${review(id)}/debate`, 'POST', { charge, side });

// ── the rest of one review ──────────────────────────────────────────────────
export type Mutant = { line: number; before: string; after: string; content: string };
export const getMutants = (id: string, fileName: string) => api<{ mutants: Mutant[] }>(`${review(id)}/mutants?${new URLSearchParams({ fileName })}`).then((r) => r.mutants);
export type Version = { id: string; createdAt: string; author: { id: string; name: string }; score: number | null; findings: number; files: { fileName: string; language: Language; content: string }[] };
export const getHistory = (id: string) => api<{ versions: Version[] }>(`${review(id)}/history`).then((r) => r.versions);

export type HealthCheck = 'dead' | 'circular' | 'types' | 'errors' | 'memory' | 'api' | 'database' | 'accessibility';
export type HealthReport = {
  health: { items: { check: HealthCheck; fileName: string; line: number; issue: string; why: string; fix: string }[]; looked: Record<HealthCheck, number>; imports: { from: string; to: string }[]; routes: { method: string; path: string; fileName: string; line: number }[] };
  debt: { minutes: number; parts: { category: string; count: number; minutes: number }[] };
  forecast: { fileName: string; risk: number; level: 'high' | 'medium' | 'low'; reasons: string[] }[];
  versions: number;
  roadmap: { title: string; why: string; minutes: number; items: { fileName: string; line: number | null; text: string }[] }[];
};
export const getHealth = (id: string) => api<HealthReport>(`${review(id)}/health`);
export type Package = {
  kind: string; name: string; version: string | null; fileName: string; line: number; declared: boolean; exists: boolean | null; latest: string | null; licence: string | null;
  behind: number | null; added: string | null; note: string; looksLike: string | null; licenceWarning: string; vulnerabilities: { id: string; summary: string; severity: string; fixedIn: string | null }[] | null;
};
export const getPackages = (id: string) => api<{ packages: Package[]; more: number; ownLicence: string; offline: boolean }>(`${review(id)}/packages`);
export type Reached = { index: number; name: string; fileName: string; line: number; depth: number; via: number | null; sure: boolean };
export const getRipple = (id: string, fn: number) => api<{ reached: Reached[] }>(`${review(id)}/ripple?function=${fn}`).then((r) => r.reached);

export type ActivityKind = 'viva' | 'teach' | 'interview' | 'predict' | 'spot' | 'rebuild' | 'revise' | 'practice' | 'challenge' | 'reading' | 'voice' | 'round' | 'hunt' | 'peer';
export const ACTIVITIES: Record<ActivityKind, string> = { viva: 'Viva', teach: 'Teaching the AI', interview: 'Interview', predict: 'Predicting results', spot: 'Finding bugs yourself', rebuild: 'Rebuilding from memory', revise: 'Revision cards', practice: 'Exercises', challenge: 'Daily challenge', reading: 'Reading code', voice: 'Spoken viva', round: 'Coding round', hunt: 'Bug of the week', peer: 'Reviewing for others' };
export type Understanding = { value: number | null; from: number; needed: number; parts: { kind: ActivityKind; times: number; value: number }[] };
export const getUnderstanding = (id: string) => api<{ understanding: Understanding }>(`${review(id)}/understanding`).then((r) => r.understanding);
export const practised = (id: string, kind: 'predict' | 'rebuild' | 'voice', points: number, topic = '') => send<null>(`${review(id)}/activity`, 'POST', { kind, points, topic });
export type SpotResult = { found: string[]; missed: string[]; wrong: { fileName: string; line: number }[]; points: number };
export const spotBugs = (id: string, marks: { fileName: string; line: number }[]) => send<SpotResult>(`${review(id)}/spot`, 'POST', { marks });
export const addCards = (id: string, findingIds: string[]) => send<{ added: number }>(`${review(id)}/cards`, 'POST', { findingIds }).then((r) => r.added);
export const sayOutcome = (id: string, findingId: string, held: boolean, how: 'reproduced' | 'judged') => send<null>(`${review(id)}/outcomes`, 'POST', { findingId, held, how });
export type Twin = { id: string; issue: string; before: string; after: string };
const twins = (id: string, finding: string) => `${review(id)}/twins/${encodeURIComponent(finding)}`;
export const getTwins = (id: string, finding: string) => api<{ mine: boolean; twins: Twin[] }>(twins(id, finding));
export const shareTwin = (id: string, finding: string, on: boolean) => send<unknown>(twins(id, finding), on ? 'POST' : 'DELETE');
export const applyInOneClick = (id: string, findingIds: string[]) => send<{ id: string; applied: number; skipped: string[] }>(`${review(id)}/apply`, 'POST', { findingIds });
export type Task = { findingId: string; assigneeId: string | null; dueOn: string | null; status: 'todo' | 'doing' | 'done'; ticket: string };
export const getTasks = (id: string) => api<{ people: { id: string; name: string }[]; tasks: Task[] }>(`${review(id)}/tasks`);
export const setTask = (id: string, finding: string, t: Pick<Task, 'assigneeId' | 'dueOn' | 'status'>) => send<{ task: Task }>(`${review(id)}/tasks/${encodeURIComponent(finding)}`, 'PUT', t).then((r) => r.task);

// The same grouping the server counts by (server/src/progress.ts).
export const BANDS: Record<string, string> = { automatic: 'the automatic checks', 'ai-agreed': 'the AI, when a second AI agreed', 'ai-doubted': 'the AI, when a second AI disagreed', 'ai-fix-tested': 'the AI, with a tested fix', 'ai-alone': 'the AI alone' };
export function bandOf(f: { source: Finding['source']; opinion: { verdict: string } | null; fix: { status: string } | null }): string {
  if (f.source === 'static') return 'automatic';
  if (f.opinion?.verdict === 'agree') return 'ai-agreed';
  if (f.opinion?.verdict === 'disagree') return 'ai-doubted';
  return f.fix?.status === 'checked' ? 'ai-fix-tested' : 'ai-alone';
}
export type Row = { found: number; falseAlarms: number };
export type Accuracy = {
  measured: { measuredAt: string; programs: number; all: Row; automatic: Row; ai: Row | null; model: string | null; topics: { topic: string; programs: number; found: number }[]; missed: string[] } | null;
  people: { band: string; held: number; total: number }[];
};
export const getAccuracy = () => api<Accuracy>('/api/public/accuracy');

export type PublicPerson = {
  name: string; bio: string; headline: string; link: string; since: string; longestStreak: number;
  projects: { name: string; score: number; first: number; versions: number; lines: number; languages: Language[]; updatedAt: string }[];
  skills: Pick<Skill, 'id' | 'title' | 'level'>[]; badges: Pick<Badge, 'id' | 'title' | 'how'>[];
};
export const getPerson = (handle: string) => api<{ person: PublicPerson }>(`/api/public/people/${encodeURIComponent(handle)}`).then((r) => r.person);
export type Plan = 'free' | 'student' | 'pro';
export const PLANS: Record<Plan, string> = { free: 'Free', student: 'Student', pro: 'Pro' };

export const getPlans = () => api<{ plans: Record<string, Plan> }>('/api/admin/plans').then((r) => r.plans);
export const setPlan = (id: string, plan: Plan) => send<null>(`/api/admin/people/${id}/plan`, 'PUT', { plan });

// ── me ──────────────────────────────────────────────────────────────────────
const mine = <T,>(path: string, method = 'GET', body?: unknown) => send<T>(`/api/me${path}`, method, body);
export type Portfolio = { on: boolean; headline: string; link: string; projects: string[] };
export type Settings = {
  settings: { weeklyEmail: boolean; handle: string | null; portfolio: Partial<Portfolio>; tourDone: boolean };
  usage: { plan: Plan; used: { ai: number; reviews: number }; most: { ai: number; reviews: number } };
  can: { mail: boolean; push: string | null; database: boolean; removeAccount: boolean };
};
export const getSettings = () => mine<Settings>('/settings');
export const saveSettings = (s: Partial<{ weeklyEmail: boolean; handle: string | null; portfolio: Portfolio; tourDone: boolean }>) => mine<null>('/settings', 'PATCH', s);
export type Skill = { id: string; title: string; needs: string[]; level: 0 | 1 | 2 | 3; open: boolean; clean: number; of: number; practised: number; next: string };
export type Badge = { id: string; title: string; how: string; have: number; need: number; earned: boolean };
export type Progress = {
  understanding: Understanding; code: number | null; streak: { current: number; longest: number; today: boolean; days: string[] }; badges: Badge[]; skills: Skill[]; due: number;
  recent: { id: string; kind: ActivityKind; reviewId: string | null; topic: string; points: number; createdAt: string }[];
};
export const getProgress = () => mine<Progress>(`/progress?offset=${new Date().getTimezoneOffset()}`);
export type Replayed = { project: string; versions: { id: string; createdAt: string; score: number; codeLines: number; findings: { issue: string; severity: Severity; category: string; fileName: string; line: number | null }[]; did: { kind: ActivityKind; points: number }[] }[] };
export const getReplay = (project: string) => mine<Replayed>(`/replay/${encodeURIComponent(project)}`);
export type Challenge = { id: string; language: 'python' | 'javascript'; title: string; task: string; topic: string; code: string; hint: string; cases: [call: string, expected: string][]; done: boolean };
export const getChallenges = () => mine<{ day: string; challenges: Challenge[] }>('/challenges');
export const getSolution = (id: string) => mine<{ solution: string }>(`/challenges/${encodeURIComponent(id)}/solution`).then((r) => r.solution);
export const didActivity = (a: { kind: 'challenge'; id: string; points: number } | { kind: 'reading'; points: number }) => mine<null>('/activity', 'POST', a);
export type Reading = { model: string; language: 'python' | 'javascript'; level: number; title: string; code: string; questions: { call: string; setup: string; hint: string }[]; explain: string };
export const makeReading = (language: Reading['language'], level: number) => mine<{ reading: Reading }>('/reading', 'POST', { language, level }).then((r) => r.reading);
export type Card = { id: string; reviewId: string; topic: string; step: number; front: { fileName: string; language: Language; firstLine: number; line: number | null; code: string; hint: string }; back: { issue: string; why: string; fix: string } };
export const getCards = () => mine<{ due: Card[]; all: number; nextAt: string | null }>('/cards');
export const gradeCard = (id: string, grade: 'again' | 'hard' | 'good') => mine<{ dueAt: string }>(`/cards/${id}`, 'POST', { grade });
export const removeCard = (id: string) => mine<null>(`/cards/${id}`, 'DELETE');
export type Notice = { id: string; kind: string; body: string; link: string; read: boolean; createdAt: string };
export const getNotices = () => mine<{ notifications: Notice[] }>('/notifications').then((r) => r.notifications);
export const readNotices = () => mine<null>('/notifications/read', 'POST');
export const addDevice = (s: PushSubscriptionJSON) => mine<null>('/devices', 'PUT', s);
export const removeDevice = (endpoint: string) => mine<null>('/devices', 'DELETE', { endpoint });
export type ApiKey = { id: string; name: string; start: string; usedAt: string | null; createdAt: string };
export const getKeys = () => mine<{ keys: ApiKey[] }>('/keys').then((r) => r.keys);
export const makeKey = (name: string) => mine<{ key: string; saved: ApiKey }>('/keys', 'POST', { name });
export const removeKey = (id: string) => mine<null>(`/keys/${id}`, 'DELETE');
export type Snippet = { id: string; mine: boolean; teamId: string | null; title: string; language: Language; code: string; note: string; createdAt: string };
export const getSnippets = () => mine<{ snippets: Snippet[] }>('/snippets').then((r) => r.snippets);
export const saveSnippet = (id: string | null, s: Pick<Snippet, 'title' | 'language' | 'code' | 'note' | 'teamId'>) => mine<unknown>(`/snippets${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', s);
export const removeSnippet = (id: string) => mine<null>(`/snippets/${id}`, 'DELETE');
export type MyTask = { id: string; reviewId: string; findingId: string; project: string; issue: string; dueOn: string | null; status: Task['status']; ticket: string };
export const getMyTasks = () => mine<{ tasks: MyTask[] }>('/tasks').then((r) => r.tasks);
export type Schedule = { id: string; reviewId: string; projectId: string | null; project: string; everyDays: number; nextAt: string };
export const getSchedules = () => mine<{ schedules: Schedule[] }>('/schedules').then((r) => r.schedules);
export const addSchedule = (reviewId: string, everyDays: number) => mine<unknown>('/schedules', 'POST', { reviewId, everyDays });
export const removeSchedule = (id: string) => mine<null>(`/schedules/${id}`, 'DELETE');
export type Session = { id: string; createdAt: string; usedAt: string; device: string | null; current: boolean };
export const getSessions = () => mine<{ sessions: Session[] }>('/sessions').then((r) => r.sessions);
export const endSession = (id: string) => mine<null>(`/sessions/${id}`, 'DELETE');
export const exportAll = () => mine<object>('/export');
export const deleteAccount = (confirm: string) => mine<null>('/delete', 'POST', { confirm });

// ── connections ─────────────────────────────────────────────────────────────
export type ConnectionKind = 'webhook' | 'slack' | 'discord' | 'msteams' | 'github' | 'gitlab' | 'bitbucket' | 'jira' | 'linear' | 'classroom';
export type Connection = { id: string; kind: ConnectionKind; name: string; teamId: string | null; mine: boolean; lastOk: boolean | null; lastNote: string; lastAt: string | null; settings: { url?: string; repo?: string; comment?: boolean; auto?: boolean; site?: string; project?: string; team?: string } };
const link = <T,>(path = '', method = 'GET', body?: unknown) => send<T>(`/api/connections${path}`, method, body);
export const getConnections = () => link<{ ready: boolean; classroom: boolean; connections: Connection[] }>();
export const addConnection = (c: object) => link<{ connection: Connection; once: { signingKey?: string; hookUrl?: string; hookSecret?: string } }>('', 'POST', c);
export const testConnection = (id: string) => link<null>(`/${id}/test`, 'POST');
export const removeConnection = (id: string) => link<null>(`/${id}`, 'DELETE');
export const makeTicket = (id: string, reviewId: string, findingId: string) => link<{ url: string }>(`/${id}/tickets`, 'POST', { reviewId, findingId }).then((r) => r.url);
export const startClassroom = () => link<{ url: string }>('/classroom', 'POST').then((r) => r.url);
export const finishClassroom = (code: string, state: string) => link<unknown>('/classroom/finish', 'POST', { code, state });
export const getCourses = (id: string) => link<{ courses: { id: string; name: string }[] }>(`/${id}/courses`).then((r) => r.courses);
export type CourseWork = { id: string; title: string; brief: string; dueAt: string | null };
export const getCourseWork = (id: string, course: string) => link<{ work: CourseWork[] }>(`/${id}/courses/${course}`).then((r) => r.work);

// ── teams ───────────────────────────────────────────────────────────────────
const team = <T,>(id: string, path: string, method = 'GET', body?: unknown) => send<T>(`/api/teams/${encodeURIComponent(id)}${path}`, method, body);
export const ROLE_NAMES: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member', reviewer: 'Reviewer', viewer: 'Viewer' };
export const getRoles = (id: string) => team<{ roles: Record<string, Role> }>(id, '/roles').then((r) => r.roles);
export const setRole = (id: string, user: string, role: Role) => team<null>(id, `/members/${user}/role`, 'PUT', { role });
export type LogLine = { id: string; who: string; action: string; detail: string; createdAt: string };
export const getLog = (id: string) => team<{ log: LogLine[] }>(id, '/log').then((r) => r.log);
export type Decision = { id: string; author: string; authorId: string | null; reviewId: string | null; title: string; why: string; insteadOf: string; fileName: string; createdAt: string };
export const getDecisions = (id: string) => team<{ decisions: Decision[] }>(id, '/decisions').then((r) => r.decisions);
export const addDecision = (id: string, d: Pick<Decision, 'title' | 'why' | 'insteadOf' | 'fileName'> & { reviewId?: string | null }) => team<unknown>(id, '/decisions', 'POST', d);
export const removeDecision = (id: string, decision: string) => team<null>(id, `/decisions/${decision}`, 'DELETE');
export type Ownership = {
  projects: { id: string; name: string; versions: number; people: { id: string; name: string; added: number; removed: number; now: number; versions: number }[]; files: { fileName: string; lines: number; people: { id: string; lines: number }[] }[] }[];
  alone: { project: string; fileName: string; lines: number; person: string }[]; partial: boolean;
};
export const getOwnership = (id: string) => team<Ownership>(id, '/ownership');
type Place = { fileName: string; from: number; to: number };
export type Similar = { compared: number; tooShort: string[]; pairs: { a: string; b: string; reviewA: string; reviewB: string; share: number; places: { a: Place; b: Place }[] }[] };
export const getSimilar = (id: string, assignment: string) => team<Similar>(id, `/similar/${assignment}`);
export type Notes = {
  lessons: { createdAt: string; model: string; students: number; misconceptions: { category: string; students: number; belief: string; sign: string }[]; lessons: { title: string; minutes: number; goal: string; start: string; exercise: string; check: string }[] };
  rules: { createdAt: string; model: string; reviews: number; rules: { rule: string; because: string }[] };
  tour: { createdAt: string; model: string; welcome: string; stops: { title: string; text: string; fileName: string; reviewId: string | null }[]; first: string[] };
};
export const getNote = <K extends keyof Notes>(id: string, kind: K) => team<{ note: Notes[K] | null }>(id, `/notes/${kind}`).then((r) => r.note);
export const makeNote = <K extends keyof Notes>(id: string, kind: K) => team<{ note: Notes[K] }>(id, `/notes/${kind}`, 'POST').then((r) => r.note);
