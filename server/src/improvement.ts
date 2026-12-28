import type { ReviewDigest } from './reviews.ts';

export const WEIGHT = { critical: 10, high: 6, medium: 3, low: 1, info: 0 };
export const BOARD_DAYS = 30;
export type Standing = { points: number; fixed: number; versions: number };

// Points for making code better, never for how good it was to begin with. Each new version of a
// project is compared with the one it follows: problems that are gone count up, new ones count
// down. So putting a problem back and fixing it again earns nothing. Only the automatic checks
// count, because the AI does not find the same things twice. A deleted file is not a fixed one.
export function improvement(digests: ReviewDigest[], now = Date.now()): Map<string, Standing> {
  const byId = new Map(digests.map((d) => [d.id, d]));
  const standings = new Map<string, Standing>();
  // Someone who follows up twice on the same version fixed its problems only once: the newest counts.
  const counted = new Set<string>();
  for (const after of digests) {
    const before = after.previousId ? byId.get(after.previousId) : undefined;
    if (!before || before.project.id !== after.project.id || now - Date.parse(after.createdAt) > BOARD_DAYS * 86_400_000) continue;
    const once = `${after.author.id} ${before.id}`;
    if (counted.has(once)) continue;
    counted.add(once);
    const names = (d: ReviewDigest) => new Set(d.files.map((f) => f.fileName));
    const [old, current] = [names(before), names(after)];
    const problems = (d: ReviewDigest) => d.findings.filter((f) => f.source === 'static' && WEIGHT[f.severity] > 0 && old.has(f.fileName) && current.has(f.fileName));
    const key = (f: { fileName: string; category: string; issue: string }) => `${f.fileName}\n${f.category}\n${f.issue.replace(/\d+/g, '#')}`;
    const left = new Map<string, number>();
    for (const f of problems(before)) left.set(key(f), (left.get(key(f)) ?? 0) + 1);
    const s = standings.get(after.author.id) ?? { points: 0, fixed: 0, versions: 0 };
    s.versions += 1;
    for (const f of problems(after)) {
      const n = left.get(key(f)) ?? 0;
      if (n) left.set(key(f), n - 1);
      else s.points -= WEIGHT[f.severity];
    }
    for (const f of problems(before)) {
      const n = left.get(key(f)) ?? 0;
      if (!n) continue;
      left.set(key(f), n - 1);
      s.points += WEIGHT[f.severity];
      s.fixed += 1;
    }
    standings.set(after.author.id, s);
  }
  return standings;
}
