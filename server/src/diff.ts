// Line differences between two versions of a file.
export type Piece = { type: 'same' | 'out' | 'in'; lines: string[] };

const MAX_CELLS = 4_000_000;
export function diffLines(before: string, after: string): Piece[] {
  const a = before ? before.split('\n') : [];
  const b = after ? after.split('\n') : [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const out: Piece[] = [];
  const add = (type: Piece['type'], line: string) => { const last = out.at(-1); if (last?.type === type) last.lines.push(line); else out.push({ type, lines: [line] }); };
  for (const l of a.slice(0, start)) add('same', l);
  if (x.length * y.length > MAX_CELLS) { // too long to line up: one big change
    for (const l of x) add('out', l);
    for (const l of y) add('in', l);
  } else {
    // Longest common lines, from the end, so the walk forward is simple.
    const width = y.length + 1;
    const best = new Uint16Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) best[i * width + j] = x[i] === y[j] ? best[(i + 1) * width + j + 1] + 1 : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    let [i, j] = [0, 0];
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { add('same', x[i]); i += 1; j += 1; }
      else if (i < x.length && (j >= y.length || best[(i + 1) * width + j] >= best[i * width + j + 1])) { add('out', x[i]); i += 1; }
      else { add('in', y[j]); j += 1; }
    }
  }
  for (const l of a.slice(a.length - end)) add('same', l);
  return out;
}

// As text with - and +, and three lines around each change. Empty when nothing changed.
export function diffText(before: string, after: string): string {
  const pieces = diffLines(before, after);
  if (pieces.every((p) => p.type === 'same')) return '';
  return pieces.map((p, i) => {
    if (p.type !== 'same') return p.lines.map((l) => `${p.type === 'in' ? '+' : '-'}${l}`).join('\n');
    const head = i === 0 ? [] : p.lines.slice(0, 3);
    const tail = i === pieces.length - 1 ? [] : p.lines.slice(-3);
    return p.lines.length <= head.length + tail.length ? p.lines.map((l) => ` ${l}`).join('\n') : [...head.map((l) => ` ${l}`), '…', ...tail.map((l) => ` ${l}`)].join('\n');
  }).join('\n');
}
