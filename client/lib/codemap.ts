import type { Call } from './api';

export type Spot = { id: number; column: number; row: number };

// Places functions in columns, so that a call normally points to the right. Functions that call
// each other in a circle would never fit that, so the call that closes a circle is ignored here.
export function layout(ids: number[], calls: Call[]): Spot[] {
  const inside = new Set(ids);
  const next = new Map<number, number[]>(ids.map((i) => [i, []]));
  const callers = new Map<number, number[]>(ids.map((i) => [i, []]));
  for (const c of calls) {
    if (c.from === c.to || !inside.has(c.from) || !inside.has(c.to)) continue;
    next.get(c.from)!.push(c.to);
    callers.get(c.to)!.push(c.from);
  }

  const state = new Map<number, 'open' | 'done'>();
  const order: number[] = [];
  const back = new Set<string>();
  const starts = [...ids].sort((a, b) => callers.get(a)!.length - callers.get(b)!.length || a - b);
  for (const start of starts) {
    if (state.has(start)) continue;
    const stack = [{ id: start, at: 0 }];
    state.set(start, 'open');
    while (stack.length) {
      const top = stack[stack.length - 1];
      const to = next.get(top.id)![top.at];
      top.at += 1;
      if (to === undefined) {
        state.set(top.id, 'done');
        order.push(top.id);
        stack.pop();
      } else if (state.get(to) === 'open') back.add(`${top.id}:${to}`);
      else if (!state.has(to)) {
        state.set(to, 'open');
        stack.push({ id: to, at: 0 });
      }
    }
  }

  const column = new Map<number, number>(ids.map((i) => [i, 0]));
  for (const id of order.reverse()) {
    for (const to of next.get(id)!) {
      if (!back.has(`${id}:${to}`)) column.set(to, Math.max(column.get(to)!, column.get(id)! + 1));
    }
  }

  // Within a column, sit near the average height of the callers, which keeps lines short.
  const row = new Map<number, number>();
  const spots: Spot[] = [];
  for (let c = 0; c <= Math.max(0, ...column.values()); c += 1) {
    const middle = (id: number) => {
      const rows = callers.get(id)!.map((f) => row.get(f)).filter((r) => r !== undefined);
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : id;
    };
    ids.filter((i) => column.get(i) === c).map((id) => ({ id, at: middle(id) })).sort((a, b) => a.at - b.at || a.id - b.id).forEach(({ id }, r) => {
      row.set(id, r);
      spots.push({ id, column: c, row: r });
    });
  }
  return spots;
}
