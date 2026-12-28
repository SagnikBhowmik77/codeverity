import type { SavedFinding } from './api';

// Applies tested fixes to a file. One that no longer fits exactly one place is left out, whole.
export function applyFixes(content: string, findings: Pick<SavedFinding, 'fix'>[]): { content: string; done: number } {
  let done = 0;
  let text = content;
  for (const { fix } of findings) {
    if (fix?.status !== 'checked') continue;
    let next: string | null = text;
    for (const e of fix.edits) {
      const at: number = next === null ? -1 : next.indexOf(e.find);
      next = next !== null && at >= 0 && next.indexOf(e.find, at + 1) < 0 ? next.slice(0, at) + e.replace + next.slice(at + e.find.length) : null;
    }
    if (next === null || next === text) continue;
    text = next;
    done += 1;
  }
  return { content: text, done };
}
