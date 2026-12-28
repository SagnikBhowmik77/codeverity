// Estimates about a checked review. They are rough on purpose, and the page says how each is made.
import type { Health } from './analysis/health.ts';
import type { Report } from './analysis/types.ts';
import { effortOf, priorityOf } from './priority.ts';
import type { Review } from './reviews.ts';

const MINUTES = { quick: 10, medium: 35, large: 120 };
const TIMES = { critical: 1.5, high: 1.2, medium: 1, low: 0.6, info: 0 };

// Minutes to fix what was found. Copies of the same small thing take less time each.
export function debt({ findings }: Pick<Review, 'findings'>) {
  const kinds = new Map<string, { category: string; count: number; minutes: number }>();
  const same = new Set<string>();
  for (const f of findings) {
    if (f.dismissed || f.severity === 'info') continue;
    const key = `${f.fileName} ${f.issue.replace(/`[^`]*`|'[^']*'|\d+/g, '')}`;
    const k = kinds.get(f.category) ?? { category: f.category, count: 0, minutes: 0 };
    k.count += 1;
    k.minutes += MINUTES[effortOf(f)] * TIMES[f.severity] * (same.has(key) ? 0.3 : 1);
    same.add(key);
    kinds.set(f.category, k);
  }
  const parts = [...kinds.values()].map((k) => ({ ...k, minutes: Math.round(k.minutes / 5) * 5 || 5 })).sort((a, b) => b.minutes - a.minutes);
  return { minutes: parts.reduce((n, p) => n + p.minutes, 0), parts };
}

// Where the next bug is most likely. Files that are long, tangled, changed often and had problems
// before get more of them: that much is well known. The number only ranks the files of a project.
// versions: the ones before this, newest first.
export function forecast(review: Review, versions: Review[]) {
  const contents = [review, ...versions].map((v) => new Map(v.files.map((f) => [f.fileName, f.content])));
  return review.report!.files.map((f) => {
    const worst = review.report!.functions.filter((x) => x.fileName === f.fileName).sort((a, b) => b.complexity - a.complexity)[0];
    const changes = contents.slice(0, -1).filter((c, i) => contents[i + 1].has(f.fileName) && c.get(f.fileName) !== contents[i + 1].get(f.fileName)).length;
    const past = versions.reduce((n, v) => n + v.findings.filter((x) => x.fileName === f.fileName && (x.category === 'bug' || x.category === 'runtime')).length, 0);
    const open = review.findings.filter((x) => !x.dismissed && x.fileName === f.fileName && (x.severity === 'critical' || x.severity === 'high')).length;
    const reasons: [string, number][] = [
      [`${f.codeLines} lines of code`, Math.min(25, f.codeLines / 16)],
      [worst ? `'${worst.name}' has a complexity of ${worst.complexity}` : '', worst ? Math.min(30, Math.max(0, worst.complexity - 4) * 2) : 0],
      [`${open} serious ${open === 1 ? 'problem is' : 'problems are'} open`, Math.min(25, open * 8)],
      [`changed in ${changes} of the last ${versions.length} versions`, versions.length ? Math.min(12, changes * 4) : 0],
      [`${past} bugs in earlier versions`, Math.min(8, past * 3)],
    ];
    const risk = Math.round(reasons.reduce((n, [, p]) => n + p, 0));
    return { fileName: f.fileName, risk, level: risk >= 50 ? 'high' : risk >= 25 ? 'medium' : 'low', reasons: reasons.filter(([, p]) => p >= 2).sort((a, b) => b[1] - a[1]).map(([r]) => r) };
  }).sort((a, b) => b.risk - a.risk);
}

// What to rewrite first: the findings grouped by what they need, most useful first.
export function roadmap(review: Review, health: Health | null) {
  const left = new Set(review.findings.filter((f) => !f.dismissed && f.severity !== 'info'));
  type Open = Review['findings'][number];
  const steps: { title: string; why: string; items: { fileName: string; line: number | null; text: string }[]; minutes: number }[] = [];
  const step = (title: string, why: string, test: (f: Open) => boolean) => {
    const list = [...left].filter(test).sort((a, b) => priorityOf(b) - priorityOf(a));
    for (const f of list) left.delete(f);
    if (list.length) steps.push({ title, why, minutes: debt({ findings: list }).minutes, items: list.slice(0, 12).map((f) => ({ fileName: f.fileName, line: f.line, text: f.issue })) });
  };
  step('Stop the damage', 'These can lose data, let somebody in or give wrong results.', (f) => f.severity === 'critical' || (f.severity === 'high' && ['security', 'bug', 'runtime', 'syntax', 'undefined'].includes(f.category)));
  step('Clear the quick ones', 'Each takes a few minutes, and afterwards the rest is easier to see.', (f) => effortOf(f) === 'quick');
  step('Join the copies', 'With one copy, every later change has to be made only once.', (f) => f.category === 'duplicate');
  step('Untangle the big functions', 'Smaller functions can be tested on their own.', (f) => f.category === 'complexity' || f.category === 'smell');
  const structure = (health?.items ?? []).filter((i) => i.check === 'circular' || i.check === 'dead');
  if (structure.length) steps.push({ title: 'Straighten the structure', why: 'Files that need each other, and code nobody uses, make every change harder.', minutes: structure.length * 15, items: structure.slice(0, 12).map((i) => ({ fileName: i.fileName, line: i.line, text: i.issue })) });
  step('Then the rest', 'Worth doing when you are in the file anyway.', () => true);
  return steps;
}

// Everything that uses a function, directly or through others.
export function ripple(report: Report, index: number) {
  const reached = new Map<number, { depth: number; via: number | null; sure: boolean }>([[index, { depth: 0, via: null, sure: true }]]);
  const queue = [index];
  while (queue.length) {
    const to = queue.shift()!;
    const from = reached.get(to)!;
    for (const c of report.calls) {
      if (c.to !== to || reached.has(c.from)) continue;
      reached.set(c.from, { depth: from.depth + 1, via: to, sure: c.sure && from.sure });
      queue.push(c.from);
    }
  }
  reached.delete(index);
  return [...reached].map(([i, d]) => ({ index: i, name: report.functions[i].name, fileName: report.functions[i].fileName, line: report.functions[i].line, ...d })).sort((a, b) => a.depth - b.depth);
}
