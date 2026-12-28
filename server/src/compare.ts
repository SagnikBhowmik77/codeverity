import { locate } from './ai/evidence.ts';
import { MASK } from './secrets.ts';
import type { Review, SavedFinding } from './reviews.ts';

type Compared = Pick<SavedFinding, 'source' | 'category' | 'severity' | 'issue' | 'fileName' | 'line'>;
export type Comparison = {
  previousId: string;
  previousDate: string;
  scoreBefore: number;
  fixed: Compared[];
  open: Compared[];
  // Neither can be shown to be true, with the reason.
  unclear: (Compared & { reason: string })[];
  // Ids of findings of the newer review that were not there before.
  added: string[];
  // False when one of the two has no finished AI review, so only the automatic checks compare.
  aiCompared: boolean;
};

const brief = ({ source, category, severity, issue, fileName, line }: SavedFinding): Compared => ({ source, category, severity, issue, fileName, line });
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
const kind = (f: SavedFinding) => `${f.source}\n${f.fileName}\n${f.category}\n${f.issue.replace(/\d+/g, '#')}`;

// The old text may live on inside the new one, as when a check is added above a line.
const applied = (content: string, e: { find: string; replace: string }) => e.replace.trim() !== '' && content.includes(e.replace) && !content.split(e.replace).join('\n').includes(e.find);

export function compare(before: Review, after: Review): Comparison {
  const aiCompared = before.ai?.status === 'done' && after.ai?.status === 'done';
  const files = new Map(after.files.map((f) => [f.fileName, f.content]));
  const old = new Map(before.files.map((f) => [f.fileName, f.content]));
  const left = new Set(after.findings);
  const waiting = new Set(before.findings);
  const result: Comparison = {
    previousId: before.id, previousDate: before.createdAt, scoreBefore: before.report!.score.value, fixed: [], open: [], unclear: [], added: [], aiCompared,
  };

  // The surest way to recognise a finding first, so a loose match never takes another one's place.
  const ways: ((a: SavedFinding, b: SavedFinding) => boolean)[] = [
    (a, b) => kind(a) === kind(b) && squash(a.evidence) === squash(b.evidence),
    // Once masked, a secret's exact kind can no longer be told.
    (a, b) => a.source === 'static' && b.source === 'static' && a.fileName === b.fileName && a.evidence.includes(MASK) && squash(a.evidence) === squash(b.evidence),
    (a, b) => a.source === 'static' && kind(a) === kind(b),
    // The AI words the same problem differently each time, so its quote is what counts.
    (a, b) => a.source === 'ai' && b.source === 'ai' && a.fileName === b.fileName && a.category === b.category && a.evidence.split('\n').some((l) => squash(l).length > 5 && b.evidence.split('\n').some((m) => squash(m) === squash(l))),
  ];
  for (const same of ways) {
    for (const f of waiting) {
      const match = [...left].find((n) => same(f, n));
      if (!match) continue;
      waiting.delete(f);
      left.delete(match);
      result.open.push(brief(match));
    }
  }

  for (const f of waiting) {
    const content = files.get(f.fileName);
    const unclear = (reason: string) => result.unclear.push({ ...brief(f), reason });
    if (content === undefined) unclear('This file is not in the new version.');
    else if (f.source === 'static') result.fixed.push(brief(f));
    else if (content === old.get(f.fileName)) result.open.push(brief(f)); // not mentioned again, but nothing changed
    else if (f.fix?.status === 'checked' && f.fix.edits.every((e) => applied(content, e))) result.fixed.push(brief(f));
    else if (!aiCompared) unclear('The AI review has not finished for the new version.');
    else if (locate(content, f.evidence, f.line ?? 1)) unclear('The AI no longer reports it, but the line it was about is still there.');
    else result.fixed.push(brief(f));
  }
  for (const n of left) if (n.source === 'static' || aiCompared) result.added.push(n.id);
  return result;
}
