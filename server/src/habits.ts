import type { ReviewDigest } from './reviews.ts';

export type Habit = {
  category: string;
  seen: number; // in this many reviews
  of: number;
  strip: { reviewId: string; date: string; count: number }[]; // oldest first
  // early: too few reviews to compare. gone: not in the three newest.
  trend: 'early' | 'gone' | 'better' | 'worse' | 'steady';
  before: number; // findings per 100 lines of code, in the older half
  now: number; // and in the newer half
  example: { reviewId: string; findingId: string; project: string; issue: string; fileName: string; line: number | null; canPractise: boolean };
};

const STRIP = 12;
const WEIGHT = { critical: 12, high: 8, medium: 3, low: 1, info: 0 };

// A habit is a kind of problem that comes back in new code. Follow-up reviews are left out,
// because they show the same code again.
export function habits(digests: ReviewDigest[]): { reviews: number; habits: Habit[] } {
  const fresh = digests.filter((d) => !d.previousId).reverse();
  const rate = (list: { count: number; lines: number }[]) => (list.reduce((n, r) => n + r.count, 0) / Math.max(1, list.reduce((n, r) => n + r.lines, 0))) * 100;
  const all: (Habit & { weight: number })[] = [];
  for (const category of new Set(fresh.flatMap((d) => d.findings.map((f) => f.category)))) {
    const mine = (d: ReviewDigest) => d.findings.filter((f) => f.category === category && f.severity !== 'info' && f.opinion?.verdict !== 'disagree');
    // What only the AI reports cannot be missing from a review the AI never did.
    const fromAi = fresh.some((d) => mine(d).some((f) => f.source === 'ai'));
    const looked = fresh.filter((d) => !fromAi || d.hasAi);
    const rows = looked.map((d) => ({ d, count: mine(d).length, lines: d.codeLines }));
    const seen = rows.filter((r) => r.count > 0);
    if (seen.length < 2) continue;

    const half = Math.floor(rows.length / 2);
    const [before, now] = [rate(rows.slice(0, half)), rate(rows.slice(half))];
    const gone = rows.slice(-3).every((r) => r.count === 0);
    const trend = rows.length < 4 ? 'early' : gone ? 'gone' : now < before * 0.7 ? 'better' : now > before * 1.3 ? 'worse' : 'steady';
    const latest = seen.findLast((r) => r.d.hasAi) ?? seen[seen.length - 1];
    const f = mine(latest.d).toSorted((a, b) => WEIGHT[b.severity] - WEIGHT[a.severity])[0];
    all.push({
      category, seen: seen.length, of: rows.length, trend, before, now,
      strip: rows.slice(-STRIP).map((r) => ({ reviewId: r.d.id, date: r.d.createdAt, count: r.count })),
      example: { reviewId: latest.d.id, findingId: f.id, project: latest.d.project.name, issue: f.issue, fileName: f.fileName, line: f.line, canPractise: latest.d.hasAi },
      weight: (trend === 'gone' ? 0 : 1000) + seen.reduce((n, r) => n + Math.max(...mine(r.d).map((x) => WEIGHT[x.severity])), 0),
    });
  }
  return { reviews: fresh.length, habits: all.sort((a, b) => b.weight - a.weight).map(({ weight: _, ...h }) => h) };
}
