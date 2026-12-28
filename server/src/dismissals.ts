import type { Finding } from './analysis/types.ts';

export const REASONS = ['wrong', 'intended', 'minor'] as const;
export type Reason = (typeof REASONS)[number];
// everywhere: the whole kind of problem in this project, not only this place.
export type Dismissal = Pick<Finding, 'source' | 'category' | 'issue' | 'fileName' | 'evidence'> & {
  id: string; everywhere: boolean; reason: Reason; note: string; by: string; createdAt: string;
};
export type Dismissed = Pick<Dismissal, 'id' | 'everywhere' | 'reason' | 'note' | 'by' | 'createdAt'>;

type Seen = Pick<Finding, 'source' | 'category' | 'issue' | 'fileName' | 'evidence'>;
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const lines = (text: string) => text.split('\n').map(squash).filter((l) => l.length > 5);
// The same message about another name or number is still the same kind of problem.
const pattern = (issue: string) => issue.replace(/`[^`]*`/g, '`').replace(/\d+/g, '#');

function covers(d: Dismissal, f: Seen): boolean {
  if (d.source !== f.source || d.category !== f.category) return false;
  if (d.everywhere && pattern(d.issue) === pattern(f.issue)) return true;
  // Once the quoted code changes, the decision may no longer hold, so the finding comes back.
  if (d.fileName !== f.fileName) return false;
  if (d.source === 'static') return d.issue.replace(/\d+/g, '#') === f.issue.replace(/\d+/g, '#') && squash(d.evidence) === squash(f.evidence);
  // The AI words the same problem differently each time, so its quote is what counts.
  const quoted = lines(f.evidence);
  return squash(d.evidence) === squash(f.evidence) || lines(d.evidence).some((l) => quoted.includes(l));
}

export function dismissedBy(list: Dismissal[], f: Seen): Dismissed | null {
  const d = list.find((x) => covers(x, f));
  return d ? { id: d.id, everywhere: d.everywhere, reason: d.reason, note: d.note, by: d.by, createdAt: d.createdAt } : null;
}
