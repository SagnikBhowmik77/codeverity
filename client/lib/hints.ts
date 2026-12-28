import { useSyncExternalStore } from 'react';

// For findings without a hint of their own: those of the automatic checks, and older AI reviews.
const HINTS: Record<string, string> = {
  syntax: 'Can the computer read this line at all? Count the brackets and quotes, and look at the end of the line before.',
  runtime: 'Go through this line with an unusual value: nothing, zero, or something of another type. What happens?',
  security: 'Imagine a stranger controls the value used here. What is the worst they could make this line do?',
  undefined: 'Where does each name on this line come from? Find the place where it is made or imported.',
  unused: 'What would change in the program if this were not here?',
  duplicate: 'Have you seen these lines somewhere else in the code? What if one copy needs a change?',
  complexity: 'How many different paths lead through this code? Could you describe it in one sentence?',
  practice: 'It may work today. In which situation would this line surprise the next person who reads it?',
  performance: 'How often does this line run when the input is ten times larger?',
  style: 'Would someone new to this code read this line the way you meant it?',
  formatting: 'Compare how this is laid out with the code around it.',
  bug: 'Take a small example and follow the values by hand through this line. Do you get what you expect, also for the first and the last item?',
  smell: 'If you had to change this part next month, what would make it hard?',
  naming: 'Cover the rest of the code. Does this name alone tell you what it holds?',
};
export const hintFor = (f: { hint?: string; category: string }) => f.hint || HINTS[f.category] || 'Read this part slowly and say aloud what each step does.';

// "Hint first" is remembered in this browser.
const KEY = 'codeverity-hint-first';
const listeners = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function useHintFirst(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, read, () => false);
  return [on, (next) => {
    try { localStorage.setItem(KEY, next ? '1' : '0'); } catch { /* private window: nothing to remember */ }
    listeners.forEach((l) => l());
  }];
}
