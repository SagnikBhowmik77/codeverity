import type { Finding, Severity } from '../analysis/types.ts';
import type { Language } from '../languages.ts';
import type { Profile } from '../profiles.ts';

export type Level = Profile['explainLevel'];
export type Tongue = Profile['explainLanguage'];
// How a review should be done: one of the ready-made ones, or somebody's own.
export const FOCUS = ['bugs', 'security', 'speed', 'readability', 'tests', 'beginner'] as const;
export const STRICTNESS = ['gentle', 'normal', 'strict'] as const;
export const TONES = ['friendly', 'plain', 'direct'] as const;
export type Style = { name: string; focus: (typeof FOCUS)[number][]; strictness: (typeof STRICTNESS)[number]; tone: (typeof TONES)[number]; note: string };
export type Wording = { level: Level; language: Tongue; style?: Style;
  fresh?: boolean; // ask again even if the same code has been answered before
};

export type Edit = { find: string; replace: string };
// checked: applied and analysed again, with no new problems. rejected: it caused one, or did not fit the code.
export type Fix = { status: 'checked'; edits: Edit[] } | { status: 'rejected'; reason: string };
export type Opinion = { verdict: 'agree' | 'disagree' | 'unsure'; reason: string };
// hint: a question that points at the problem without giving it away. rule: the team rule it breaks.
export type AiFinding = Finding & { fix: Fix | null; opinion: Opinion | null; hint?: string; rule?: string };

export type Explanation = {
  model: string;
  overview: string;
  files: { fileName: string; purpose: string; parts: { startLine: number; endLine: number; title: string; text: string }[] }[];
  findings: { fileName: string; line: number | null; severity: Severity; issue: string; why: string; fix: string }[];
  skippedFiles: string[];
};

export type DocItem = {
  fileName: string;
  name: string;
  kind: 'function' | 'method' | 'class' | 'endpoint';
  signature: string;
  description: string;
  params: { name: string; type: string; description: string }[];
  returns: string;
  errors: string;
  example: string;
};
// dropped: described something that is not in the code. missing: functions left undescribed.
export type Docs = { model: string; items: DocItem[]; dropped: number; missing: string[]; skippedFiles: string[] };

export type Measures = { score: number; complexity: number; codeLines: number; functions: number; findings: number };
export type Refactor = {
  model: string;
  summary: string;
  content: string; // the whole file after the changes
  changes: { title: string; reason: string }[];
  rejected: { title: string; reason: string }[];
  before: Measures;
  after: Measures;
  // Names other code may still use.
  removedNames: string[];
};

// One test: do setup, evaluate call, compare. The parts are kept apart so the page can show
// "expected 2, got 2.5" and write the test for any framework.
export type Case = { name: string; setup: string; call: string; outcome: 'returns' | 'throws'; expected: string };
export type TestSet = { model: string; fileName: string; cases: Case[]; dropped: number };
// test is null when the AI could not write one, with its reason.
export type Repro = { model: string; test: Case | null; reason: string };

export type VivaQuestion = {
  question: string; fileName: string; line: number;
  points: string[]; // what a good answer mentions; kept back until the answers are marked
  answer: string; verdict: 'good' | 'partly' | 'missed' | null; feedback: string;
};
export type Viva = {
  model: string; createdAt: string; language: Tongue; marked: boolean; questions: VivaQuestion[];
  earlier: { date: string; good: number; total: number }[];
};

export type Requirement = { quote: string; task: string; status: 'met' | 'partly' | 'missing' | 'unclear'; note: string; proof: { fileName: string; line: number; text: string } | null };
// dropped: requirements the AI named that are not in the assignment.
export type Assignment = { model: string; createdAt: string; brief: string; language: Tongue; items: Requirement[]; dropped: number; skippedFiles: string[] };

export type Exercise = {
  id: string; createdAt: string; model: string; findingId: string; category: string; about: string; wording: Tongue;
  language: Language;
  title: string; task: string; code: string; hint: string; explanation: string;
  // new: the browser has not yet shown that the solution passes and the start fails. broken: it does not.
  state: 'new' | 'ready' | 'broken' | 'solved';
} & ({ kind: 'fix'; solution: string; cases: Case[] } | { kind: 'spot'; line: number });

export type Learn = { viva?: Viva; assignment?: Assignment; tests?: Record<string, TestSet>; repros?: Record<string, Repro>; practice?: Exercise[];
  tools?: Record<string, Record<string, any>>; // by tool, and what it was asked about. See ai/tools.ts
};

export type AiProblem = 'quota' | 'busy' | 'refused' | 'unreadable' | 'offline' | 'setup' | 'internal';
export type AiState = Wording & {
  status: 'waiting' | 'running' | 'done' | 'failed';
  problem: AiProblem | null;
  model: string | null;
  summary: string;
  // Findings thrown away because their quote is not in the code.
  dropped: number;
  skippedFiles: string[];
  secondOpinion: { status: 'not_needed' | 'unavailable' } | { status: 'done'; model: string };
  savedAt?: string | null; // when the answer was first given, if the code had not changed since
  explanations: Record<string, Explanation>; // by "language-level"
  docs: Docs | null;
  refactors: Record<string, Refactor>; // by file name
  learn?: Learn;
};

export const newAiState = (wording: Wording): AiState => ({
  ...wording, status: 'waiting', problem: null, model: null, summary: '', dropped: 0, skippedFiles: [],
  secondOpinion: { status: 'not_needed' }, explanations: {}, docs: null, refactors: {},
});
