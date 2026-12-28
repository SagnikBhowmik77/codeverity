import { SEVERITIES, type Score, type Severity } from './types.ts';

// Points for the first problem of a kind; 2-4 of them cost half as much again, 5 or more double.
export const COST: Record<Severity, number> = { critical: 25, high: 12, medium: 4, low: 1, info: 0 };
// Many small problems should not look as bad as one serious one.
export const LIMIT: Partial<Record<Severity, number>> = { medium: 35, low: 15 };
// Code that does not even parse cannot score well, however tidy the rest is.
export const SYNTAX_COST = 50;

export function score(problems: { title: string; severity: Severity; syntax?: boolean }[]): Score {
  const groups = new Map<string, { title: string; severity: Severity; count: number; points: number; cost: number }>();
  for (const { title, severity, syntax } of problems) {
    const key = `${severity}:${title}`;
    const g = groups.get(key) ?? { title, severity, count: 0, points: 0, cost: syntax ? SYNTAX_COST : COST[severity] };
    g.count += 1;
    g.points = Math.ceil(g.cost * (g.count >= 5 ? 2 : g.count >= 2 ? 1.5 : 1));
    groups.set(key, g);
  }
  const deductions = [...groups.values()]
    .map(({ cost: _, ...g }) => g)
    .filter((g) => g.points > 0)
    .sort((a, b) => b.points - a.points || SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.title.localeCompare(b.title));
  const limits: Score['limits'] = [];
  let lost = 0;
  for (const severity of SEVERITIES) {
    const sum = deductions.filter((d) => d.severity === severity).reduce((n, d) => n + d.points, 0);
    const kept = Math.min(sum, LIMIT[severity] ?? Infinity);
    if (kept < sum) limits.push({ severity, points: sum - kept });
    lost += kept;
  }
  return { value: Math.max(0, 100 - lost), deductions, limits };
}
