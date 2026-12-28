// What the AI costs, or would cost on the paid plan. The free plan costs nothing.
import { costOf, PRICES, PRICES_READ } from './ai/meter.ts';
import { orElse, type Tables } from './tables.ts';

type Part = 'day' | 'tool' | 'person' | 'review';
type Line = { part: Part; id: string; model: string; outcome: 'ok' | 'saved' | 'failed'; calls: number; in: number; out: number };
type Raw = { rows: Line[]; people: Record<string, string>; reviews: Record<string, { project: string; person: string; createdAt: string }>; problems: Record<string, number> };
export type Sum = { calls: number; reused: number; failed: number; tokensIn: number; tokensOut: number; cost: number; saved: number; unpriced: number }; // unpriced: requests to a model without a known price
export type Spending = {
  days: number; total: Sum; pricesRead: string; prices: { model: string; in: number; out: number }[];
  byDay: (Sum & { day: string })[]; byModel: (Sum & { model: string })[]; byTool: (Sum & { tool: string })[];
  byPerson: (Sum & { id: string; name: string })[]; byReview: (Sum & { id: string; project: string; person: string; createdAt: string })[]; problems: { model: string; problem: string; count: number }[];
};

const none = (): Sum => ({ calls: 0, reused: 0, failed: 0, tokensIn: 0, tokensOut: 0, cost: 0, saved: 0, unpriced: 0 });
function add(s: Sum, l: Line): Sum {
  if (l.outcome === 'failed') return { ...s, failed: s.failed + l.calls };
  // Everything at today's prices, so the parts add up to the total.
  const cost = costOf(l.model, l.in, l.out);
  if (l.outcome === 'saved') return { ...s, reused: s.reused + l.calls, saved: s.saved + (cost ?? 0) };
  return { ...s, calls: s.calls + l.calls, tokensIn: s.tokensIn + l.in, tokensOut: s.tokensOut + l.out, cost: s.cost + (cost ?? 0), unpriced: s.unpriced + (cost === null ? l.calls : 0) };
}
const sums = (lines: Line[], key: (l: Line) => string): [string, Sum][] => [...Map.groupBy(lines, key)].map(([k, list]): [string, Sum] => [k, list.reduce(add, none())]).sort((a, b) => b[1].cost - a[1].cost || b[1].tokensIn - a[1].tokensIn || b[1].calls - a[1].calls);

// Null until the newest database file has been run.
export async function spending(tables: Tables | null, days: number, who: string | null = null): Promise<Spending | null> {
  if (!tables) return null;
  const since = new Date(Date.now() - (days - 1) * 86_400_000);
  since.setUTCHours(0, 0, 0, 0);
  const raw = await orElse<Raw | null>(tables.call<Raw>('ai_spending', { since: since.toISOString(), who }), null);
  if (!raw) return null;
  const of = (part: Part) => raw.rows.filter((r) => r.part === part);
  const day = new Map(sums(of('day'), (l) => l.id));
  const today = new Date().toISOString().slice(0, 10);
  return {
    days, total: of('day').reduce(add, none()), pricesRead: PRICES_READ,
    prices: Object.entries(PRICES).map(([model, list]) => { const p = list.findLast((x) => !x.from || x.from <= today)!; return { model, in: p.in, out: p.out }; }),
    // Days without a request are days too.
    byDay: Array.from({ length: days }, (_, i) => new Date(since.getTime() + i * 86_400_000).toISOString().slice(0, 10)).map((d) => ({ day: d, ...(day.get(d) ?? none()) })),
    byModel: sums(of('day'), (l) => l.model).map(([model, s]) => ({ model, ...s })),
    byTool: sums(of('tool'), (l) => l.id).map(([tool, s]) => ({ tool, ...s })),
    byPerson: sums(of('person'), (l) => l.id).map(([id, s]) => ({ id, name: raw.people[id] ?? '', ...s })),
    byReview: sums(of('review'), (l) => l.id).map(([id, s]) => ({ id, project: raw.reviews[id]?.project ?? '', person: raw.people[raw.reviews[id]?.person] ?? '', createdAt: raw.reviews[id]?.createdAt ?? '', ...s })),
    problems: Object.entries(raw.problems).map(([k, count]) => { const [model, problem] = k.split(' '); return { model, problem, count }; }).sort((a, b) => b.count - a.count),
  };
}
