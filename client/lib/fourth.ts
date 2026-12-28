// The fourth round: reviews in your own style, planning, checking while you type, marking, AI costs.
import { api, type Severity } from './api';
import type { Listing } from './tools';

type Made = { model: string; createdAt: string };
type Spot = { fileName: string; line: number; evidence: string };
const send = <T,>(path: string, method = 'GET', body?: unknown) => api<T>(path, { method, body });

// ── the style of a review ───────────────────────────────────────────────────
export const FOCUS = { bugs: 'Bugs', security: 'Security', speed: 'Speed', readability: 'Readability', tests: 'Tests', beginner: 'Explain for beginners' };
export const STRICTNESS = { gentle: 'Gentle: only what really matters', normal: 'Normal', strict: 'Strict: small things too' };
export const TONES = { friendly: 'Friendly', plain: 'Plain', direct: 'Direct' };
export type ReviewStyle = { name: string; focus: (keyof typeof FOCUS)[]; strictness: keyof typeof STRICTNESS; tone: keyof typeof TONES; note: string };
export type Reviewer = ReviewStyle & { id: string };
export const NO_STYLE: ReviewStyle = { name: '', focus: [], strictness: 'normal', tone: 'plain', note: '' };
export const isPlain = (s: ReviewStyle) => !s.focus.length && s.strictness === 'normal' && s.tone === 'plain' && !s.note.trim();
export const styleText = (s: ReviewStyle) => [s.name, s.focus.length ? `looks most at ${s.focus.map((f) => FOCUS[f].toLowerCase()).join(', ')}` : '', s.strictness === 'normal' ? '' : s.strictness, s.tone === 'plain' ? '' : s.tone, s.note.trim() ? `“${s.note.trim()}”` : ''].filter(Boolean).join(' · ');
export const getReviewers = () => send<{ reviewers: Reviewer[] }>('/api/me/reviewers').then((r) => r.reviewers);
export const saveReviewer = ({ name, focus, strictness, tone, note }: ReviewStyle, id?: string) => send<{ reviewer: Reviewer }>(`/api/me/reviewers${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', { name, focus, strictness, tone, note }).then((r) => r.reviewer);
export const removeReviewer = (id: string) => send<null>(`/api/me/reviewers/${id}`, 'DELETE');

// ── AI tools of one review ──────────────────────────────────────────────────
export const FIELDS = {
  ml: { title: 'Machine learning', about: 'Data leakage, metrics that do not fit, and results nobody can repeat.', none: 'Nothing found that would make the results wrong.' },
  react: { title: 'React', about: 'Needless re-rendering, and mistakes with hooks.', none: 'No problems with rendering or hooks found.' },
  android: { title: 'Android', about: 'Battery, permissions and lifecycle.', none: 'No problems with battery, permissions or lifecycle found.' },
  arduino: { title: 'Arduino and embedded', about: 'Memory limits and timing.', none: 'No problems with memory or timing found.' },
  shellCheck: { title: 'Shell script', about: 'Commands that destroy data, and commands that break on unusual names.', none: 'No dangerous command found.' },
} as const;
export type Field = keyof typeof FIELDS;
export type StudioTools = {
  praise: Made & { summary: string; items: (Spot & { title: string; why: string; skill: string })[]; next: string; dropped: number };
  patterns: Made & {
    summary: string; dropped: number;
    used: (Spot & { pattern: string; does: string; verdict: 'fits' | 'overkill' | 'misused'; why: string; simpler: string })[];
    missing: (Spot & { pattern: string; why: string })[]; tempting: { pattern: string; where: string; why: string }[];
  };
} & Record<Field, Listing>;

// ── layers ──────────────────────────────────────────────────────────────────
export type Structure = { layers: { name: string; match: string[] }[]; skip: boolean };
export type LayerReport = {
  layers: { name: string; files: string[] }[]; outside: string[]; arrows: { from: number; to: number; count: number; ok: boolean }[]; imports: number;
  broken: { fileName: string; line: number; code: string; from: string; to: string; target: string; why: 'up' | 'skip' }[];
};
export type Structured = { structure: Structure; saved: boolean; report: LayerReport | null };
const structure = (id: string) => `/api/reviews/${encodeURIComponent(id)}/structure`;
export const getStructure = (id: string) => send<Structured>(structure(id));
export const tryStructure = (id: string, s: Structure, save: boolean) => send<Structured>(structure(id), 'POST', { ...s, save });

// ── before a review ─────────────────────────────────────────────────────────
export type QuickCheck = { id: string; title: string; status: 'bad' | 'look' | 'ok'; note: string; places: { fileName: string; line: number; text: string }[]; more: number };
export const checkQuickly = (files: { fileName: string; content: string }[], wanted: string[]) => send<{ score: { value: number }; checks: QuickCheck[] }>('/api/me/tools/quick', 'POST', { files, wanted });
export type LiveFinding = { line: number | null; severity: Severity; category: string; issue: string; explanation: string; suggestedFix: string };
export const checkLive = (fileName: string, content: string) => send<{ score: { value: number } | null; findings: LiveFinding[] }>('/api/me/tools/live', 'POST', { fileName, content });

export type Cell = { sheet: string; ref: string; f?: string; v: string | number | boolean | null };
export type SheetAnswer = {
  report: { cells: number; formulas: number; sheets: string[]; hits: { sheet: string; ref: string; also: string[]; severity: Severity; title: string; why: string; fix: string; formula: string }[] };
  ai?: { model: string; summary: string; items: { sheet: string; ref: string; formula: string; issue: string; why: string; better: string }[]; dropped: number; partial: boolean };
};
export const checkSheet = (name: string, cells: Cell[], ai: boolean) => send<SheetAnswer>('/api/me/tools/sheet', 'POST', { name, cells, ai });

type Kept = { id: string | null; title: string; createdAt: string; model: string; text: string; ticked: number[] };
export type PlanCheck = Kept & { kind: 'plan'; summary: string; ready: 'go' | 'fix_first' | 'rethink'; good: string[]; questions: string[]; steps: string[]; simpler: string; points: { quote: string; weight: 'must' | 'should' | 'could'; problem: string; why: string; better: string }[] };
export type TaskList = Kept & { kind: 'tasks'; groups: { title: string; tasks: { text: string; quote: string; size: string; done: string }[] }[]; unclear: { quote: string; question: string }[] };
export type EdgeList = Kept & { kind: 'edges'; first: string; cases: { input: string; kind: string; why: string; expect: string; risk: string }[] };
export type AnyPlan = PlanCheck | TaskList | EdgeList;
export const getPlans = () => send<{ plans: AnyPlan[] }>('/api/me/plans').then((r) => r.plans);
export const makePlan = (kind: AnyPlan['kind'], text: string) => send<{ plan: AnyPlan }>('/api/me/plans', 'POST', { kind, text }).then((r) => r.plan);
export const tickPlan = (id: string, ticked: number[]) => send<null>(`/api/me/plans/${id}`, 'PATCH', { ticked });
export const removePlan = (id: string) => send<null>(`/api/me/plans/${id}`, 'DELETE');

// ── teachers ────────────────────────────────────────────────────────────────
export type Criterion = { name: string; points: number; how: string };
export type MarkData = { model: string | null; marks: { name: string; of: number; points: number; note: string; proof: Spot | null; sure: boolean }[]; comment: string };
export type Mark = MarkData & { reviewId: string; assignmentId: string; studentId: string; total: number; of: number; sentAt: string | null };
export type Variant = { title: string; brief: string; changed: string };
export type Marking = { marks: Mark[]; rubrics?: Record<string, Criterion[]>; variants?: Record<string, { variants: Variant[]; students: Record<string, number> }> };
const team = (id: string, rest: string) => `/api/teams/${encodeURIComponent(id)}${rest}`;
export const getMarking = (id: string) => send<Marking>(team(id, '/marking'));
export const saveRubric = (id: string, assignment: string, criteria: Criterion[]) => send<{ criteria: Criterion[] }>(team(id, `/assignments/${assignment}/rubric`), 'PUT', { criteria });
export const suggestRubric = (id: string, assignment: string, text: string) => send<{ model: string; criteria: Criterion[] }>(team(id, `/assignments/${assignment}/rubric/suggest`), 'POST', { text });
export const suggestVariants = (id: string, assignment: string, count: number, wish: string) => send<{ model: string; variants: Variant[] }>(team(id, `/assignments/${assignment}/variants/suggest`), 'POST', { count, wish });
export const saveVariants = (id: string, assignment: string, variants: Variant[]) => send<{ variants: Variant[] }>(team(id, `/assignments/${assignment}/variants`), 'PUT', { variants });
export const draftMarks = (id: string, review: string) => send<{ mark: Mark }>(team(id, `/marks/${review}/draft`), 'POST', {}).then((r) => r.mark);
export const saveMarks = (id: string, review: string, m: { marks: { points: number; note: string }[]; comment: string; send: boolean }) => send<{ mark: Mark }>(team(id, `/marks/${review}`), 'PUT', m).then((r) => r.mark);
export type Struggling = { list: { userId: string; name: string; weight: number; signs: { kind: string; text: string; reviewId: string | null }[]; start: string }[]; students: number };
export const getStruggling = (id: string) => send<Struggling>(team(id, '/struggling'));

export type BankComment = { id: string; body: string; category: string; used: number };
export const getBank = () => send<{ comments: BankComment[] }>('/api/me/feedback').then((r) => r.comments);
export const keepComment = (body: string, category = '') => send<{ comment: BankComment }>('/api/me/feedback', 'POST', { body, category }).then((r) => r.comment);
export const usedComment = (id: string) => send<null>(`/api/me/feedback/${id}/used`, 'POST', {});
export const removeBankComment = (id: string) => send<null>(`/api/me/feedback/${id}`, 'DELETE');

// ── what the AI costs ───────────────────────────────────────────────────────
export type Sum = { calls: number; reused: number; failed: number; tokensIn: number; tokensOut: number; cost: number; saved: number; unpriced: number };
export type Spending = {
  days: number; total: Sum; pricesRead: string; prices: { model: string; in: number; out: number }[];
  byDay: (Sum & { day: string })[]; byModel: (Sum & { model: string })[]; byTool: (Sum & { tool: string })[];
  byPerson: (Sum & { id: string; name: string })[]; byReview: (Sum & { id: string; project: string; person: string; createdAt: string })[]; problems: { model: string; problem: string; count: number }[];
};
export type ModelState = { model: string; restsUntil: string | null; problem: string | null; backup?: boolean };
export const getAiUse = () => send<{ use: Spending | null }>('/api/me/ai-use').then((r) => r.use);
export const getAiCosts = (days: number) => send<{ use: Spending | null; models: ModelState[] }>(`/api/admin/ai?days=${days}`);
export const backupName = () => send<{ backupAi?: string | null }>('/api/health').then((r) => r.backupAi ?? null);
