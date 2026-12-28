import type { Language } from '../languages.ts';

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type Severity = (typeof SEVERITIES)[number];

export type Category =
  | 'syntax' | 'runtime' | 'security' | 'undefined' | 'unused' | 'duplicate'
  | 'complexity' | 'practice' | 'performance' | 'style' | 'formatting';

// What a rule means, in words a beginner can use. The checker supplies where and what.
export type RuleInfo = { category: Category; severity: Severity; title: string; why: string; fix: string };
export const rule = (category: Category, severity: Severity, title: string, why: string, fix: string): RuleInfo =>
  ({ category, severity, title, why, fix });

// One problem as a checker reports it.
export type Hit = RuleInfo & { rule: string; tool: string; line: number; issue: string };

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

export type SourceFile = { fileName: string; language: Language; content: string };

export type FunctionInfo = {
  name: string; // Class.method for a method
  fileName: string;
  line: number;
  lines: number;
  complexity: number;
  params: number;
  nesting: number;
  // Called by code outside any function, so it runs when the file does.
  runsOnLoad: boolean;
};

export type FileMetrics = {
  fileName: string;
  lines: number;
  codeLines: number;
  commentLines: number;
  blankLines: number;
  functions: number;
  classes: number;
  complexity: number;
};

// from and to are positions in Report.functions. sure is false when only the name matched.
export type Call = { from: number; to: number; count: number; sure: boolean };

export type Deduction = { title: string; severity: Severity; count: number; points: number };
export type Score = {
  value: number;
  deductions: Deduction[];
  // Points given back because one severity can only cost so much.
  limits: { severity: Severity; points: number }[];
};

export type Report = {
  score: Score;
  files: FileMetrics[];
  functions: FunctionInfo[];
  calls: Call[];
  // Calls to a name that several functions share, so no line could be drawn honestly.
  unclearCalls: number;
  // Problems counted in the score but not listed, and functions left off the map.
  hiddenFindings: number;
  hiddenFunctions: number;
  // Checks that could not run, so a clean result is never mistaken for a full one.
  notes: string[];
};

export type Analysis = { findings: Finding[]; report: Report };
