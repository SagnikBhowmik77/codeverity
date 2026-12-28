import type { Severity } from './analysis/types.ts';
import type { SavedFinding } from './reviews.ts';

export type Effort = 'quick' | 'medium' | 'large';

const IMPACT: Record<Severity, number> = { critical: 100, high: 40, medium: 12, low: 3, info: 1 };
const COST: Record<Effort, number> = { quick: 1, medium: 1.5, large: 3 };
const QUICK = new Set(['formatting', 'unused', 'style', 'naming']);
const LARGE = new Set(['complexity', 'duplicate', 'smell']);

type Ranked = Pick<SavedFinding, 'severity' | 'category' | 'fix' | 'opinion'>;

// A fix that is ready and tested only has to be copied, whatever kind of problem it is.
export const effortOf = (f: Ranked): Effort => (f.fix?.status === 'checked' || QUICK.has(f.category) ? 'quick' : LARGE.has(f.category) ? 'large' : 'medium');

// Higher means fix it sooner: how bad it is, divided by how much work it takes. A finding the
// second opinion doubts counts for less.
export function priorityOf(f: Ranked): number {
  const trust = f.opinion?.verdict === 'disagree' ? 0.25 : f.opinion?.verdict === 'unsure' ? 0.6 : 1;
  return Math.round((IMPACT[f.severity] * trust * 10) / COST[effortOf(f)]) / 10;
}
