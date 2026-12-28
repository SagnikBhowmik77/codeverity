import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from './errors.ts';
import { newAiState, type AiFinding, type AiState, type Exercise, type Fix, type Opinion, type Wording } from './ai/types.ts';
import { SEVERITIES, type Analysis, type Finding, type Report, type Severity } from './analysis/types.ts';
import { dismissedBy, type Dismissal, type Dismissed, type Reason } from './dismissals.ts';
import type { Changed, PullInfo } from './github.ts';
import type { Language } from './languages.ts';
import type { FinishedReview } from './mail.ts';
import { accessTo, canPost, memoryTeamStore, supabaseTeamStore, type Access, type TeamStore } from './teams.ts';

export type MaskedSecret = { fileName: string; line: number; kind: string };
export type CodeFile = { fileName: string; language: Language; content: string };
export type Project = { id: string; name: string; createdAt: string; teamId: string | null };
// Set for work done in a team, and for the assignments of a class.
type InProject = { id: string; name: string; teamId: string | null; assignmentId: string | null };
export type ReviewStatus = 'queued' | 'running' | 'done' | 'failed';

export type ReviewSummary = {
  id: string;
  project: InProject;
  author: { id: string; name: string };
  status: ReviewStatus;
  score: number | null;
  createdAt: string;
  files: { fileName: string; language: Language }[];
};
export type Review = Omit<ReviewSummary, 'files'> & {
  files: CodeFile[];
  maskedSecrets: MaskedSecret[];
  // Empty and null until the checks have finished.
  findings: SavedFinding[];
  report: Report | null;
  // Null when no AI review was asked for.
  ai: AiState | null;
  // The review this one follows up on.
  previousId: string | null;
  share: Share | null;
  // Set when the code was read from a pull request on GitHub.
  pull: PullInfo | null;
  // The code was thrown away after the checks, and no AI has seen it.
  private: boolean;
  // What the person who asked is to this review: its author, a teammate or the teacher.
  access: Access;
};
// code: whether people with the link can also read the code.
export type Share = { token: string; code: boolean };
// What the dashboard and the learning page need of a checked review.
export type ReviewDigest = Omit<ReviewSummary, 'status' | 'score'> & {
  score: number; previousId: string | null; codeLines: number;
  hasAi: boolean; // an AI review has finished
  practice: Exercise[];
  requirements: { met: number; total: number } | null; // of the assignment, once compared
  // Without the dismissed ones.
  findings: Pick<SavedFinding, 'id' | 'source' | 'category' | 'severity' | 'issue' | 'fileName' | 'line' | 'fix' | 'opinion'>[];
};
export type SavedFinding = Finding & { id: string; fix: Fix | null; opinion: Opinion | null; hint?: string; rule?: string; dismissed?: Dismissed | null };
// rules: the team's own, in plain words.
export type AiReviewWork = { authorId: string; files: CodeFile[]; findings: Finding[]; wording: Wording; rules: string[]; dismissed: Dismissal[]; changed?: Changed };
export type AiResult = Pick<AiState, 'model' | 'summary' | 'dropped' | 'skippedFiles' | 'secondOpinion' | 'savedAt'>;

export type NewReview = {
  // An existing project, the name of a new one, or an assignment of a class.
  project: { id: string } | { name: string; teamId?: string } | { assignmentId: string };
  files: CodeFile[];
  maskedSecrets: MaskedSecret[];
  // Set when an AI review should follow the automatic checks.
  ai?: Wording;
  previousId?: string;
  pull?: PullInfo;
  private?: boolean;
};

// Methods that take the caller's id check it: changing a review is for its author only, and
// reading one is decided by accessTo().
export interface ReviewStore {
  projects(userId: string): Promise<Project[]>;
  create(userId: string, input: NewReview): Promise<string>;
  list(userId: string): Promise<ReviewSummary[]>;
  get(userId: string, id: string): Promise<Review | null>;
  // The newest checked reviews with their findings, for the charts. For a team: everybody's.
  digests(of: { userId: string } | { teamId: string }): Promise<ReviewDigest[]>;
  // The newest reviews in a team's projects. Ask only for members of a team, not of a class.
  teamList(teamId: string): Promise<ReviewSummary[]>;
  // False when there is no such review.
  remove(userId: string, id: string): Promise<boolean>;
  // Makes or changes the link. Null when there is no such review.
  setShare(userId: string, id: string, share: { code: boolean } | null): Promise<{ share: Share | null } | null>;
  // For anyone who has the link.
  shared(id: string, token: string): Promise<Omit<Review, 'access'> | null>;
  // Whoever can read a review can dismiss its findings, for everybody in the project.
  dismiss(review: Review, by: { id: string; name: string }, finding: SavedFinding, how: { everywhere: boolean; reason: Reason; note: string }): Promise<Dismissed>;
  undismiss(projectId: string, id: string): Promise<boolean>;
  // Puts a failed review back in the queue. False when there is no such failed review.
  retry(userId: string, id: string): Promise<boolean>;
  // Asks for an AI review of a checked one. False if there is none, or one is already on its way.
  requestAi(userId: string, id: string, wording: Wording): Promise<boolean>;

  // Any review, for the server's own work after it has ended. Never send it to somebody unasked.
  any(id: string): Promise<Omit<Review, 'access'> | null>;
  // The review, if all of it has ended, its author wants an email, and none has been sent for it.
  // Asking marks it as sent.
  claimEmail(id: string): Promise<FinishedReview | null>;
  // For the checker only: these work on any review.
  waiting(): Promise<string[]>;
  start(id: string): Promise<{ files: CodeFile[]; maskedSecrets: MaskedSecret[]; changed?: Changed } | null>;
  finish(id: string, analysis: Analysis): Promise<void>;
  fail(id: string): Promise<void>;

  // For the AI reviewer only: these too work on any review.
  waitingAi(): Promise<string[]>;
  startAi(id: string): Promise<AiReviewWork | null>;
  finishAi(id: string, findings: AiFinding[], result: AiResult): Promise<void>;
  // Changes the saved AI results. Does nothing if the review or its AI part is gone.
  updateAi(id: string, change: (ai: AiState) => AiState): Promise<void>;
}

const codeLines = (files: Report['files'] | null | undefined) => (files ?? []).reduce((n, f) => n + f.codeLines, 0);
const LIST_LIMIT = 500;
const DIGEST_LIMIT = 60;
export const TEAM_LIMIT = 300;
const TEAM_LIST_LIMIT = 100;
const sameToken = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const nextShare = (old: Share | null | undefined, wanted: { code: boolean }): Share => ({ token: old?.token ?? randomBytes(24).toString('base64url'), code: wanted.code });
const noTeam = () => new HttpError(404, 'no_team', 'You are not a member of that team');
const requirementsOf = (items: { status: string }[] | null | undefined) => (items ? { met: items.filter((i) => i.status === 'met').length, total: items.length } : null);
const noProject = () => new HttpError(404, 'no_project', 'That project does not exist');

type Row = {
  id: string;
  status: ReviewStatus;
  overall_score: number | null;
  created_at: string;
  metrics: Metrics;
  author_id: string;
  author: { full_name: string };
  projects: { id: string; project_name: string; team_id: string | null; assignment_id: string | null; dismissals?: DismissalRow[] };
  review_files: { file_name: string; language: Language; content?: string }[];
  review_findings?: FindingRow[];
};
// extras: the tested fix and second opinion of each AI finding, by finding id.
type Extras = Record<string, { fix: Fix | null; opinion: Opinion | null; hint?: string; rule?: string }>;
type DismissalRow = { id: string; source: Finding['source']; category: string; issue: string; file_name: string; evidence: string; everywhere: boolean; reason: Reason; note: string; created_at: string; by: { full_name: string } | null };
const fromDismissal = (d: DismissalRow): Dismissal => ({ id: d.id, source: d.source, category: d.category, issue: d.issue, fileName: d.file_name, evidence: d.evidence, everywhere: d.everywhere, reason: d.reason, note: d.note, by: d.by?.full_name ?? '', createdAt: d.created_at });
const DISMISSALS = 'dismissals(id, source, category, issue, file_name, evidence, everywhere, reason, note, created_at, by:profiles!user_id(full_name))';
const WHERE = 'author_id, author:profiles!author_id(full_name)';
type Metrics = { maskedSecrets?: MaskedSecret[]; report?: Report; ai?: AiState; extras?: Extras; previousId?: string; share?: Share; pull?: PullInfo; private?: boolean };
const wordingOf = ({ level, language, style, fresh }: AiState): Wording => ({ level, language, ...(style && { style }), ...(fresh && { fresh }) });
const canStart = (ai: AiState | null | undefined) => !ai || ai.status === 'done' || ai.status === 'failed';
// A new AI review keeps the explanations, documentation and refactors made earlier.
const restarted = (ai: AiState | null | undefined, wording: Wording): AiState => ({ ...newAiState(wording), ...(ai && { explanations: ai.explanations, docs: ai.docs, refactors: ai.refactors, learn: ai.learn }) });

const aiOutcome = (ai: AiState | null | undefined) => (ai?.status === 'done' || ai?.status === 'failed' ? ai.status : 'none');
const perSeverity = (findings: { severity: Severity }[]) => findings.reduce<FinishedReview['severities']>((all, f) => ({ ...all, [f.severity]: (all[f.severity] ?? 0) + 1 }), {});

type FindingRow = {
  id?: string;
  source: Finding['source']; category: string; severity: Severity; issue: string; explanation: string;
  suggested_fix: string; file_name: string; line_number: number | null; evidence: string;
};

const findingRow = (reviewId: string, f: Finding) => ({
  review_id: reviewId, source: f.source, category: f.category, severity: f.severity, issue: f.issue, explanation: f.explanation,
  suggested_fix: f.suggestedFix, file_name: f.fileName, line_number: f.line, evidence: f.evidence,
});
const fromFindingRow = (f: FindingRow): Finding => ({
  source: f.source, category: f.category, severity: f.severity, issue: f.issue, explanation: f.explanation,
  suggestedFix: f.suggested_fix, fileName: f.file_name, line: f.line_number, evidence: f.evidence,
});

const bySeverity = (a: Finding, b: Finding) =>
  SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.fileName.localeCompare(b.fileName) || (a.line ?? 0) - (b.line ?? 0);

const summary = (r: Row): ReviewSummary => ({
  id: r.id,
  project: { id: r.projects.id, name: r.projects.project_name, teamId: r.projects.team_id, assignmentId: r.projects.assignment_id },
  author: { id: r.author_id, name: r.author.full_name },
  status: r.status,
  score: r.overall_score,
  createdAt: r.created_at,
  files: r.review_files.map((f) => ({ fileName: f.file_name, language: f.language })),
});

export function supabaseReviewStore(db: SupabaseClient, teams: TeamStore = supabaseTeamStore(db)): ReviewStore {
  const fail = (action: string, error: { message: string; code?: string }): never => {
    console.error(`[db] ${action}: ${error.message}`);
    if (['PGRST200', 'PGRST205', '42P01', '42703'].includes(error.code ?? '')) console.error('[db] A table or column is missing. Run the newest file in db/ in the Supabase SQL Editor.');
    if (error.code === '23514' && error.message.includes('review_files_language')) throw new HttpError(503, 'needs_update', 'README files and shell scripts need the newest database update. The owner of this server has to run the newest file in db/ first. Leave README files and shell scripts out until then.');
    throw new HttpError(502, 'db_error', `Could not ${action}`);
  };

  // Everything about one review's AI part lives in one JSON value, so changes to it take turns.
  const turns = new Map<string, Promise<unknown>>();
  function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const mine = (turns.get(id) ?? Promise.resolve()).then(work);
    const settled = mine.then(() => {}, () => {}).then(() => { if (turns.get(id) === settled) turns.delete(id); });
    turns.set(id, settled);
    return mine;
  }
  async function changeMetrics(id: string, change: (m: Metrics) => Metrics | null, also: Record<string, unknown> = {}): Promise<Metrics | null> {
    const { data, error } = await db.from('reviews').select('metrics').eq('id', id).maybeSingle();
    if (error) fail('load the review', error);
    const next = data && change(data.metrics as Metrics);
    if (!next) return null;
    const saved = await db.from('reviews').update({ metrics: next, ...also }).eq('id', id);
    if (saved.error) fail('save the results', saved.error);
    return next;
  }

  // Anyone's review. The callers check who is asking.
  async function load(id: string): Promise<Omit<Review, 'access'> | null> {
    const { data, error } = await db
      .from('reviews')
      .select(`id, status, overall_score, created_at, metrics, ${WHERE}, projects!inner(id, project_name, team_id, assignment_id, ${DISMISSALS}), review_files(file_name, language, content), review_findings(id, source, category, severity, issue, explanation, suggested_fix, file_name, line_number, evidence)`)
      .eq('id', id)
      .order('file_name', { referencedTable: 'review_files' })
      .maybeSingle();
    if (error) fail('load the review', error);
    if (!data) return null;
    const row = data as unknown as Row;
    const dismissals = (row.projects.dismissals ?? []).map(fromDismissal);
    return {
      ...summary(row),
      files: row.review_files.map((f) => ({ fileName: f.file_name, language: f.language, content: f.content ?? '' })),
      maskedSecrets: row.metrics.maskedSecrets ?? [],
      findings: (row.review_findings ?? []).map((f) => ({ id: f.id!, ...fromFindingRow(f), fix: null, opinion: null, ...row.metrics.extras?.[f.id!], dismissed: dismissedBy(dismissals, fromFindingRow(f)) })).sort(bySeverity),
      report: row.metrics.report ?? null,
      ai: row.metrics.ai ?? null,
      previousId: row.metrics.previousId ?? null,
      share: row.metrics.share ?? null,
      pull: row.metrics.pull ?? null,
      private: row.metrics.private ?? false,
    };
  }

  // A private review keeps the names of its files, but not what was in them.
  async function wipe(id: string) {
    const { error } = await db.from('review_files').update({ content: '' }).eq('review_id', id);
    if (error) fail('throw the code away', error);
  }

  async function summaries(column: 'author_id' | 'projects.team_id', value: string, limit: number): Promise<ReviewSummary[]> {
    const { data, error } = await db
      .from('reviews')
      .select(`id, status, overall_score, created_at, ${WHERE}, projects!inner(id, project_name, team_id, assignment_id), review_files(file_name, language)`)
      .eq(column, value)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) fail('load the reviews', error);
    return (data as unknown as Row[]).map(summary);
  }

  return {
    async projects(userId) {
      // Their own and those of their teams. In a class nobody adds to another student's work.
      const shared = (await teams.mine(userId)).filter((t) => t.kind === 'team').map((t) => t.id);
      const { data, error } = await db.from('projects').select('id, user_id, team_id, project_name, created_at, reviews!inner(id)').or(`user_id.eq.${userId},team_id.in.(${shared.join(',')})`).order('created_at', { ascending: false }).limit(LIST_LIMIT).limit(1, { referencedTable: 'reviews' });
      if (error) fail('load your projects', error);
      const open = await Promise.all(data!.map((p) => (p.user_id === userId && p.team_id && !shared.includes(p.team_id) ? canPost(teams, userId, { userId, teamId: p.team_id }) : true)));
      return data!.filter((_, i) => open[i]).map((p) => ({ id: p.id, name: p.project_name, createdAt: p.created_at, teamId: p.team_id }));
    },

    async create(userId, input) {
      const { project } = input;
      let projectId: string | null = null;
      let { previousId } = input;
      let fresh: { name: string; teamId?: string; assignmentId?: string } | null = null;
      if ('id' in project) {
        const { data, error } = await db.from('projects').select('id, user_id, team_id').eq('id', project.id).maybeSingle();
        if (error) fail('load the project', error);
        if (!data || !(await canPost(teams, userId, { userId: data.user_id, teamId: data.team_id }))) throw noProject();
        projectId = data.id;
      } else if ('assignmentId' in project) {
        const work = await assignmentFor(teams, userId, project.assignmentId);
        const { data, error } = await db.from('projects').select('id, reviews(id, status, created_at)').eq('user_id', userId).eq('assignment_id', work.id).order('created_at', { referencedTable: 'reviews', ascending: false }).limit(1, { referencedTable: 'reviews' }).maybeSingle();
        if (error) fail('load the project', error);
        if (data) {
          projectId = data.id;
          previousId ??= data.reviews.find((r) => r.status === 'done')?.id;
        } else fresh = { name: work.title, teamId: work.teamId, assignmentId: work.id };
      } else {
        if (project.teamId && (await teams.membership(project.teamId, userId))?.kind !== 'team') throw noTeam();
        fresh = project;
      }
      if (fresh) {
        const { data, error } = await db.from('projects').insert({ user_id: userId, project_name: fresh.name, team_id: fresh.teamId ?? null, assignment_id: fresh.assignmentId ?? null, github_url: input.pull ? `https://github.com/${input.pull.repo}` : null }).select('id').single();
        if (error) fail('create the project', error);
        projectId = data!.id;
      }

      // Three inserts, not one transaction: if a later one fails, undo what this request made.
      const id = randomUUID();
      const review = await db.from('reviews').insert({ id, project_id: projectId, author_id: userId, review_type: input.ai ? 'full' : 'static', metrics: { maskedSecrets: input.maskedSecrets, ...(input.ai && { ai: newAiState(input.ai) }), ...(previousId && { previousId }), ...(input.pull && { pull: input.pull }), ...(input.private && { private: true }) } });
      const files = review.error
        ? null
        : await db.from('review_files').insert(input.files.map((f) => ({ review_id: id, file_name: f.fileName, language: f.language, content: f.content })));
      const error = review.error ?? files?.error;
      if (error) {
        const undo = fresh ? await db.from('projects').delete().eq('id', projectId) : await db.from('reviews').delete().eq('id', id);
        if (undo.error) console.error(`[db] undo a failed submission: ${undo.error.message}`);
        fail('save your code', error);
      }
      return id;
    },

    any: load,
    list: (userId) => summaries('author_id', userId, LIST_LIMIT),
    teamList: (teamId) => summaries('projects.team_id', teamId, TEAM_LIST_LIMIT),

    async digests(of) {
      const [column, value] = 'userId' in of ? ['author_id', of.userId] : ['projects.team_id', of.teamId];
      const { data, error } = await db
        .from('reviews')
        .select(`id, overall_score, created_at, extras:metrics->extras, previousId:metrics->>previousId, aiStatus:metrics->ai->>status, practice:metrics->ai->learn->practice, fileMetrics:metrics->report->files, requirements:metrics->ai->learn->assignment->items, ${WHERE}, projects!inner(id, project_name, team_id, assignment_id, ${DISMISSALS}), review_files(file_name, language), review_findings(id, source, category, severity, issue, file_name, line_number, evidence)`)
        .eq(column, value)
        .eq('status', 'done')
        .order('created_at', { ascending: false })
        .limit('userId' in of ? DIGEST_LIMIT : TEAM_LIMIT);
      if (error) fail('load your statistics', error);
      return (data as unknown as (Row & { extras: Extras | null; previousId: string | null; aiStatus: string | null; practice: Exercise[] | null; fileMetrics: Report['files'] | null; requirements: { status: string }[] | null })[]).map((r) => {
        const dismissals = (r.projects.dismissals ?? []).map(fromDismissal);
        const { status: _, ...rest } = summary(r);
        return {
          ...rest, score: r.overall_score!, previousId: r.previousId, hasAi: r.aiStatus === 'done', practice: r.practice ?? [], codeLines: codeLines(r.fileMetrics), requirements: requirementsOf(r.requirements),
          findings: (r.review_findings ?? []).filter((f) => !dismissals.length || !dismissedBy(dismissals, fromFindingRow(f))).map((f) => ({ id: f.id!, source: f.source, category: f.category, severity: f.severity, issue: f.issue, fileName: f.file_name, line: f.line_number, fix: null, opinion: null, ...r.extras?.[f.id!] })),
        };
      });
    },

    async remove(userId, id) {
      const own = await db.from('reviews').select('id').eq('id', id).eq('author_id', userId).maybeSingle();
      if (own.error) fail('load the review', own.error);
      if (!own.data) return false;
      // Its files and findings go with it. An empty project stays, but is no longer listed.
      const { error } = await db.from('reviews').delete().eq('id', id);
      if (error) fail('delete the review', error);
      return true;
    },

    async setShare(userId, id, wanted) {
      const own = await db.from('reviews').select('id').eq('id', id).eq('author_id', userId).maybeSingle();
      if (own.error) fail('load the review', own.error);
      if (!own.data) return null;
      const saved = await inTurn(id, () => changeMetrics(id, ({ share, ...m }) => (wanted ? { ...m, share: nextShare(share, wanted) } : m)));
      return saved && { share: saved.share ?? null };
    },

    async shared(id, token) {
      const review = await load(id);
      return review?.share && sameToken(review.share.token, token) ? review : null;
    },

    async get(userId, id) {
      const review = await load(id);
      const access = review && (await accessTo(teams, userId, { authorId: review.author.id, teamId: review.project.teamId }));
      return access ? { ...review!, access } : null;
    },

    async dismiss(review, by, f, how) {
      const { data, error } = await db.from('dismissals').insert({ project_id: review.project.id, user_id: by.id, source: f.source, category: f.category, issue: f.issue, file_name: f.fileName, evidence: f.evidence, ...how }).select('id, created_at').single();
      if (error) fail('dismiss the finding', error);
      return { id: data!.id, ...how, by: by.name, createdAt: data!.created_at };
    },

    async undismiss(projectId, id) {
      const { data, error } = await db.from('dismissals').delete().eq('id', id).eq('project_id', projectId).select('id');
      if (error) fail('bring the finding back', error);
      return data!.length > 0;
    },

    async retry(userId, id) {
      const own = await db.from('reviews').select('id').eq('id', id).eq('author_id', userId).maybeSingle();
      if (own.error) fail('load the review', own.error);
      if (!own.data) return false;
      const { data, error } = await db.from('reviews').update({ status: 'queued', emailed_at: null }).eq('id', id).eq('status', 'failed').is('metrics->private', null).select('id');
      if (error) fail('start the checks again', error);
      return data!.length > 0;
    },

    async requestAi(userId, id, wording) {
      const own = await db.from('reviews').select('id').eq('id', id).eq('status', 'done').eq('author_id', userId).maybeSingle();
      if (own.error) fail('load the review', own.error);
      if (!own.data) return false;
      return inTurn(id, async () => Boolean(await changeMetrics(id, (m) => (canStart(m.ai) && !m.private ? { ...m, ai: restarted(m.ai, wording) } : null), { review_type: 'full', emailed_at: null })));
    },

    async claimEmail(id) {
      const { data, error } = await db.from('reviews').select('status, overall_score, metrics, author_id, author:profiles!author_id(email_when_done), projects!inner(project_name), review_findings(severity)').eq('id', id).is('emailed_at', null).maybeSingle();
      if (error) fail('prepare the email', error);
      const row = data as unknown as (Pick<Row, 'status' | 'overall_score' | 'metrics' | 'author_id' | 'projects'> & { author: { email_when_done: boolean }; review_findings: { severity: Severity }[] }) | null;
      if (!row?.author.email_when_done || !(row.status === 'failed' || (row.status === 'done' && canStart(row.metrics.ai)))) return null;
      const mine = await db.from('reviews').update({ emailed_at: new Date().toISOString() }).eq('id', id).is('emailed_at', null).select('id');
      if (mine.error) fail('prepare the email', mine.error);
      return mine.data!.length ? { id, userId: row.author_id, project: row.projects.project_name, failed: row.status === 'failed', score: row.overall_score, severities: perSeverity(row.review_findings), ai: aiOutcome(row.metrics.ai) } : null;
    },

    async waiting() {
      // "running" too: those were interrupted when the server last stopped.
      const { data, error } = await db.from('reviews').select('id').in('status', ['queued', 'running']).order('created_at').limit(1000);
      if (error) fail('load the waiting reviews', error);
      return data!.map((r) => r.id);
    },

    async start(id) {
      const { data, error } = await db.from('reviews').update({ status: 'running' }).eq('id', id).select('metrics, review_files(file_name, language, content)').maybeSingle();
      if (error) fail('start the checks', error);
      if (!data) return null;
      const row = data as unknown as Pick<Row, 'metrics' | 'review_files'>;
      const files = row.review_files.map((f) => ({ fileName: f.file_name, language: f.language, content: f.content ?? '' }));
      return { files: files.sort((a, b) => a.fileName.localeCompare(b.fileName)), maskedSecrets: row.metrics.maskedSecrets ?? [], changed: row.metrics.pull?.changed };
    },

    async finish(id, { findings, report }) {
      const { data, error } = await db.from('reviews').select('metrics').eq('id', id).maybeSingle();
      if (error) fail('save the results', error);
      if (!data) return; // deleted while it was being checked
      const old = await db.from('review_findings').delete().eq('review_id', id).eq('source', 'static');
      if (old.error) fail('save the results', old.error);
      const secret = Boolean((data.metrics as Metrics).private);
      if (secret) await wipe(id);
      if (findings.length) {
        const added = await db.from('review_findings').insert(findings.map((f) => findingRow(id, secret ? { ...f, evidence: '' } : f)));
        if (added.error) fail('save the results', added.error);
      }
      // Last, so a review never says "done" before its findings are there.
      const done = await db.from('reviews').update({ status: 'done', overall_score: report.score.value, metrics: { ...data.metrics, report }, finished_at: new Date().toISOString() }).eq('id', id);
      if (done.error) fail('save the results', done.error);
    },

    async fail(id) {
      const kind = await db.from('reviews').select('private:metrics->private').eq('id', id).maybeSingle();
      if (kind.data?.private) await wipe(id);
      const { error } = await db.from('reviews').update({ status: 'failed', finished_at: new Date().toISOString() }).eq('id', id);
      if (error) fail('mark the review as failed', error);
    },

    async waitingAi() {
      const { data, error } = await db.from('reviews').select('id').eq('status', 'done').in('metrics->ai->>status', ['waiting', 'running']).order('created_at').limit(1000);
      if (error) fail('load the waiting AI reviews', error);
      return data!.map((r) => r.id);
    },

    async startAi(id) {
      const metrics = await inTurn(id, () => changeMetrics(id, (m) => (m.ai && !canStart(m.ai) ? { ...m, ai: { ...m.ai, status: 'running' } } : null)));
      if (!metrics?.ai) return null;
      const { data, error } = await db.from('reviews').select(`author_id, projects!inner(team_id, ${DISMISSALS}), review_files(file_name, language, content), review_findings(source, category, severity, issue, explanation, suggested_fix, file_name, line_number, evidence)`).eq('id', id).maybeSingle();
      if (error) fail('start the AI review', error);
      if (!data) return null;
      const row = data as unknown as Pick<Row, 'author_id' | 'projects' | 'review_files' | 'review_findings'>;
      return {
        authorId: row.author_id,
        files: row.review_files.map((f) => ({ fileName: f.file_name, language: f.language, content: f.content ?? '' })).sort((a, b) => a.fileName.localeCompare(b.fileName)),
        findings: (row.review_findings ?? []).filter((f) => f.source === 'static').map(fromFindingRow).sort(bySeverity),
        wording: wordingOf(metrics.ai),
        rules: row.projects.team_id ? (await teams.rules(row.projects.team_id)).map((r) => r.text) : [],
        dismissed: (row.projects.dismissals ?? []).map(fromDismissal),
        changed: metrics.pull?.changed,
      };
    },

    finishAi: (id, findings, result) => inTurn(id, async () => {
      const { data, error } = await db.from('reviews').select('id').eq('id', id).maybeSingle();
      if (error) fail('save the AI review', error);
      if (!data) return; // deleted meanwhile
      const old = await db.from('review_findings').delete().eq('review_id', id).eq('source', 'ai');
      if (old.error) fail('save the AI review', old.error);
      const rows = findings.map((f) => ({ id: randomUUID(), ...findingRow(id, f) }));
      if (rows.length) {
        const added = await db.from('review_findings').insert(rows);
        if (added.error) fail('save the AI review', added.error);
      }
      const extras: Extras = Object.fromEntries(findings.map((f, i) => [rows[i].id, { fix: f.fix, opinion: f.opinion, hint: f.hint, rule: f.rule }]));
      await changeMetrics(id, (m) => (m.ai ? { ...m, extras, ai: { ...m.ai, ...result, status: 'done', problem: null } } : null), { summary: result.summary });
    }),

    async updateAi(id, change) {
      await inTurn(id, () => changeMetrics(id, (m) => (m.ai ? { ...m, ai: change(m.ai) } : null)));
    },
  };
}

async function assignmentFor(teams: TeamStore, userId: string, id: string) {
  const work = await teams.assignment(id);
  if (!work || !(await teams.membership(work.teamId, userId))) throw new HttpError(404, 'no_assignment', 'That assignment does not exist');
  return work;
}

// For tests. People are called by their ids.
export function memoryReviewStore(teams: TeamStore = memoryTeamStore(), wantsEmail = (_userId: string) => false): ReviewStore {
  const emailed = new Set<string>();
  const projects: (Project & { userId: string; assignmentId: string | null; dismissals: Dismissal[] })[] = [];
  const reviews: (Omit<Review, 'access'> & { userId: string })[] = [];
  const dismissals = (projectId: string) => projects.find((p) => p.id === projectId)!.dismissals;
  const withDismissed = ({ userId: _, ...r }: (typeof reviews)[number]) => ({ ...r, findings: r.findings.map((f) => ({ ...f, dismissed: dismissedBy(dismissals(r.project.id), f) })) });
  const brief = ({ id, project, author, status, score, createdAt, files }: (typeof reviews)[number]): ReviewSummary => ({ id, project, author, status, score, createdAt, files: files.map(({ fileName, language }) => ({ fileName, language })) });
  return {
    async projects(userId) {
      const open = await Promise.all(projects.map((p) => canPost(teams, userId, p)));
      return projects.filter((p, i) => open[i] && reviews.some((r) => r.project.id === p.id)).map(({ id, name, createdAt, teamId }) => ({ id, name, createdAt, teamId })).reverse();
    },
    async create(userId, input) {
      let project: (typeof projects)[number] | undefined;
      let { previousId } = input;
      const wanted = input.project;
      const add = (name: string, teamId: string | null, assignmentId: string | null) => {
        const added = { id: randomUUID(), name, createdAt: new Date().toISOString(), userId, teamId, assignmentId, dismissals: [] };
        projects.push(added);
        return added;
      };
      if ('id' in wanted) {
        project = projects.find((p) => p.id === wanted.id);
        if (!project || !(await canPost(teams, userId, project))) throw noProject();
      } else if ('assignmentId' in wanted) {
        const work = await assignmentFor(teams, userId, wanted.assignmentId);
        project = projects.find((p) => p.userId === userId && p.assignmentId === work.id) ?? add(work.title, work.teamId, work.id);
        const last = reviews.findLast((r) => r.project.id === project!.id);
        if (last?.status === 'done') previousId ??= last.id;
      } else {
        if (wanted.teamId && (await teams.membership(wanted.teamId, userId))?.kind !== 'team') throw noTeam();
        project = add(wanted.name, wanted.teamId ?? null, null);
      }
      const id = randomUUID();
      reviews.push({
        id, userId, author: { id: userId, name: userId }, project: { id: project.id, name: project.name, teamId: project.teamId, assignmentId: project.assignmentId }, status: 'queued', score: null,
        createdAt: new Date().toISOString(), files: input.files, maskedSecrets: input.maskedSecrets, findings: [], report: null,
        ai: input.ai ? newAiState(input.ai) : null, previousId: previousId ?? null, share: null, pull: input.pull ?? null, private: input.private ?? false,
      });
      return id;
    },
    async any(id) {
      const found = reviews.find((r) => r.id === id);
      return found ? withDismissed(found) : null;
    },
    async list(userId) {
      return reviews.filter((r) => r.userId === userId).map(brief).reverse();
    },
    async teamList(teamId) {
      return reviews.filter((r) => r.project.teamId === teamId).map(brief).reverse().slice(0, TEAM_LIST_LIMIT);
    },
    async dismiss(review, by, f, how) {
      const added = { id: randomUUID(), source: f.source, category: f.category, issue: f.issue, fileName: f.fileName, evidence: f.evidence, ...how, by: by.name, createdAt: new Date().toISOString() };
      dismissals(review.project.id).push(added);
      return dismissedBy([added], f)!;
    },
    async undismiss(projectId, id) {
      const list = projects.find((p) => p.id === projectId)?.dismissals ?? [];
      const at = list.findIndex((d) => d.id === id);
      if (at >= 0) list.splice(at, 1);
      return at >= 0;
    },
    async get(userId, id) {
      const found = reviews.find((r) => r.id === id);
      const access = found && (await accessTo(teams, userId, { authorId: found.userId, teamId: found.project.teamId }));
      return access ? { ...withDismissed(found!), access } : null;
    },
    async digests(of) {
      return reviews.filter((r) => ('userId' in of ? r.userId === of.userId : r.project.teamId === of.teamId) && r.status === 'done').map(withDismissed).map((r) => ({ id: r.id, project: r.project, author: r.author, requirements: requirementsOf(r.ai?.learn?.assignment?.items), createdAt: r.createdAt, score: r.score!, previousId: r.previousId, hasAi: r.ai?.status === 'done', practice: r.ai?.learn?.practice ?? [], codeLines: codeLines(r.report?.files), files: r.files.map(({ fileName, language }) => ({ fileName, language })), findings: r.findings.filter((f) => !f.dismissed) })).reverse().slice(0, 'userId' in of ? DIGEST_LIMIT : TEAM_LIMIT);
    },
    async remove(userId, id) {
      const at = reviews.findIndex((r) => r.id === id && r.userId === userId);
      if (at >= 0) reviews.splice(at, 1);
      return at >= 0;
    },
    async setShare(userId, id, wanted) {
      const found = reviews.find((r) => r.id === id && r.userId === userId);
      if (!found) return null;
      found.share = wanted && nextShare(found.share, wanted);
      return { share: found.share };
    },
    async shared(id, token) {
      const found = reviews.find((r) => r.id === id);
      return found?.share && sameToken(found.share.token, token) ? withDismissed(found) : null;
    },
    async retry(userId, id) {
      const found = reviews.find((r) => r.id === id && r.userId === userId && r.status === 'failed' && !r.private);
      if (found) found.status = 'queued';
      emailed.delete(id);
      return Boolean(found);
    },
    async claimEmail(id) {
      const r = reviews.find((x) => x.id === id);
      if (!r || emailed.has(id) || !wantsEmail(r.userId) || !(r.status === 'failed' || (r.status === 'done' && canStart(r.ai)))) return null;
      emailed.add(id);
      return { id, userId: r.userId, project: r.project.name, failed: r.status === 'failed', score: r.score, severities: perSeverity(r.findings), ai: aiOutcome(r.ai) };
    },
    async waiting() {
      return reviews.filter((r) => r.status === 'queued' || r.status === 'running').map((r) => r.id);
    },
    async start(id) {
      const found = reviews.find((r) => r.id === id);
      if (found) found.status = 'running';
      return found ? { files: found.files, maskedSecrets: found.maskedSecrets, changed: found.pull?.changed } : null;
    },
    async finish(id, { findings, report }) {
      const found = reviews.find((r) => r.id === id);
      if (found?.private) found.files = found.files.map((f) => ({ ...f, content: '' }));
      if (found) Object.assign(found, { status: 'done', score: report.score.value, findings: findings.toSorted(bySeverity).map((f) => ({ ...f, ...(found.private && { evidence: '' }), id: randomUUID(), fix: null, opinion: null })), report });
    },
    async fail(id) {
      const found = reviews.find((r) => r.id === id);
      if (found?.private) found.files = found.files.map((f) => ({ ...f, content: '' }));
      if (found) found.status = 'failed';
    },
    async requestAi(userId, id, wording) {
      const found = reviews.find((r) => r.id === id && r.userId === userId && r.status === 'done' && canStart(r.ai) && !r.private);
      if (found) found.ai = restarted(found.ai, wording);
      emailed.delete(id);
      return Boolean(found);
    },
    async waitingAi() {
      return reviews.filter((r) => r.status === 'done' && !canStart(r.ai)).map((r) => r.id);
    },
    async startAi(id) {
      const found = reviews.find((r) => r.id === id && !canStart(r.ai));
      if (!found) return null;
      found.ai = { ...found.ai!, status: 'running' };
      return { authorId: found.userId, files: found.files, findings: found.findings.filter((f) => f.source === 'static'), wording: wordingOf(found.ai), rules: found.project.teamId ? (await teams.rules(found.project.teamId)).map((r) => r.text) : [], dismissed: dismissals(found.project.id), changed: found.pull?.changed };
    },
    async finishAi(id, findings, result) {
      const found = reviews.find((r) => r.id === id);
      if (!found?.ai) return;
      found.findings = [...found.findings.filter((f) => f.source === 'static'), ...findings.map((f) => ({ ...f, id: randomUUID() }))].sort(bySeverity);
      found.ai = { ...found.ai, ...result, status: 'done', problem: null };
    },
    async updateAi(id, change) {
      const found = reviews.find((r) => r.id === id);
      if (found?.ai) found.ai = change(found.ai);
    },
  };
}
