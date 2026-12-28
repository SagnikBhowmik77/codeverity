// Checks the formulas of a spreadsheet. The browser reads the file and sends only the cells.
export type Value = string | number | boolean | null;
export type Cell = { sheet: string; ref: string; f?: string; v: Value }; // f: the formula, without "="
export type SheetHit = { sheet: string; ref: string; also: number; severity: 'critical' | 'high' | 'medium' | 'low'; title: string; why: string; fix: string; formula: string };
export type SheetReport = { cells: number; formulas: number; sheets: string[]; hits: SheetHit[] };

type At = { sheet: string; col: number; row: number; fixCol: boolean; fixRow: boolean; found: boolean };
type Area = { from: At; to: At; text: string; at: number };
export const colOf = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
export const nameOf = (n: number): string => (n > 0 ? nameOf(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : '');
const key = (sheet: string, col: number, row: number) => `${sheet.toLowerCase()}!${col},${row}`;
const ERROR = /^#(REF!|DIV\/0!|N\/A|VALUE!|NAME\?|NUM!|NULL!|SPILL!|CALC!)/;
const ERRORS: Record<string, [string, string]> = {
  'REF!': ['A cell it needs was deleted.', 'Point the formula at the right cell again.'], 'DIV/0!': ['It divides by zero or by an empty cell.', 'Check the divisor first: =IF(B2=0, "", A2/B2).'],
  'N/A': ['A lookup did not find the value.', 'Check for spaces and for numbers stored as text, or say what to show with IFNA.'], 'VALUE!': ['Text stands where a number is needed.', 'Look at the cells it reads.'], 'NAME?': ['A function or name is misspelt, or text has no quotes.', 'Correct the name.'],
};

const REF = /(?:'((?:[^']|'')+)'!|([\p{L}\p{N}_.]+)!)?(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7})(?::(\$?)([A-Za-z]{1,3})(\$?)(\d{1,7}))?(?![\p{L}\p{N}_(.])/gu;
// Text in quotes can look like a cell.
const noText = (f: string) => f.replace(/"(?:[^"]|"")*"/g, (s) => `"${' '.repeat(s.length - 2)}"`);
function areas(formula: string, home: string): Area[] {
  const found: Area[] = [];
  const clean = noText(formula);
  for (const m of clean.matchAll(REF)) {
    if (/[\p{L}\p{N}_.$]/u.test(clean[m.index - 1] ?? '')) continue;
    const sheet = m[1]?.replaceAll("''", "'") ?? m[2] ?? home;
    const from: At = { sheet, col: colOf(m[4]), row: Number(m[6]), fixCol: m[3] === '$', fixRow: m[5] === '$', found: Boolean(m[1] ?? m[2]) };
    const to: At = m[8] ? { sheet, col: colOf(m[8]), row: Number(m[10]), fixCol: m[7] === '$', fixRow: m[9] === '$', found: from.found } : from;
    found.push({ from, to, text: m[0], at: m.index });
  }
  return found;
}
// The same formula copied to the next cell looks different, but this form of it stays the same.
function shape(formula: string, col: number, row: number, home: string): string {
  let out = '';
  let last = 0;
  for (const a of areas(formula, home)) {
    const one = (x: At) => `R${x.fixRow ? x.row : `[${x.row - row}]`}C${x.fixCol ? x.col : `[${x.col - col}]`}`;
    out += formula.slice(last, a.at) + (a.from.found ? `${a.from.sheet}!` : '') + one(a.from) + (a.to === a.from ? '' : `:${one(a.to)}`);
    last = a.at + a.text.length;
  }
  return (out + formula.slice(last)).toUpperCase().replace(/\s+/g, '');
}

// The arguments of every call of a function, with nested brackets kept together.
function callsOf(formula: string, name: RegExp): string[][] {
  const clean = noText(formula);
  const found: string[][] = [];
  for (const m of clean.matchAll(new RegExp(`(?<![A-Z0-9_.])(?:${name.source})\\s*\\(`, 'gi'))) {
    let depth = 1;
    let start = m.index + m[0].length;
    const args: string[] = [];
    for (let i = start; i < clean.length && depth; i += 1) {
      const c = clean[i];
      if (c === '(' || c === '{') depth += 1;
      if (c === ')' || c === '}') depth -= 1;
      if (depth === 0 || (depth === 1 && (c === ',' || c === ';'))) { args.push(formula.slice(start, i).trim()); start = i + 1; }
    }
    found.push(args);
  }
  return found;
}

export function checkSheet(cells: Cell[]): SheetReport {
  type Full = Cell & { col: number; row: number; key: string };
  const all = new Map<string, Full>();
  for (const c of cells) {
    const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(c.ref);
    if (m) { const full = { ...c, col: colOf(m[1]), row: Number(m[2]), key: key(c.sheet, colOf(m[1]), Number(m[2])) }; all.set(full.key, full); }
  }
  const hits: (SheetHit & { col: number; row: number })[] = [];
  const add = (c: Full, severity: SheetHit['severity'], title: string, why: string, fix: string) => { if (!hits.some((h) => h.sheet === c.sheet && h.ref === c.ref && h.title === title)) hits.push({ sheet: c.sheet, ref: c.ref, also: 0, severity, title, why, fix, formula: c.f ? `=${c.f}`.slice(0, 300) : String(c.v).slice(0, 100), col: c.col, row: c.row }); };
  const at = (sheet: string, col: number, row: number) => all.get(key(sheet, col, row));
  const numeric = (c?: Full) => c !== undefined && typeof c.v === 'number';
  const empty = (c?: Full) => !c || ((c.v === null || c.v === '') && !c.f);
  const formulas = [...all.values()].filter((c) => c.f);
  const reads = new Map<string, Area[]>(formulas.map((c) => [c.key, areas(c.f!, c.sheet)]));

  for (const c of all.values()) {
    const error = typeof c.v === 'string' && ERROR.exec(c.v)?.[1];
    if (error) { const [why, fix] = ERRORS[error] ?? ['The formula cannot be worked out.', 'Look at the cells it reads.']; add(c, 'high', `Shows #${error}`, why, fix); }
    // 12 written as text is left out of every sum.
    if (!c.f && typeof c.v === 'string' && /^\s*'?[-+]?[₹$€£]?\s?\d[\d,]*(?:\.\d+)?\s*%?\s*$/.test(c.v) && !/^0\d/.test(c.v.trim())) {
      const near = [-2, -1, 1, 2].filter((d) => numeric(at(c.sheet, c.col, c.row + d))).length;
      if (near >= 2) add(c, 'high', 'A number stored as text', 'SUM and AVERAGE pass over it without a word, so the total is too small.', 'Turn it into a number: Data, Text to Columns, Finish.');
    }
  }
  for (const c of formulas) {
    const f = c.f!;
    const clean = noText(f);
    const list = reads.get(c.key)!;
    // One cell that differs from its neighbours above and below, or left and right.
    const mine = shape(f, c.col, c.row, c.sheet);
    for (const [dc, dr] of [[0, 1], [1, 0]]) {
      const [a, b, a2, b2] = [-1, 1, -2, 2].map((n) => at(c.sheet, c.col + dc * n, c.row + dr * n));
      const same = (x?: Full) => (x?.f ? shape(x.f, x.col, x.row, x.sheet) : null);
      const around = same(a);
      if (around && around === same(b) && around !== mine && (same(a2) === around || same(b2) === around)) {
        add(c, 'high', 'Different from the formulas around it', `Its neighbours ${a!.ref} and ${b!.ref} use one pattern, and this cell another.`, `Copy ${a!.ref} here, unless this cell is different on purpose.`);
      }
    }
    const totals = callsOf(f, /SUM|AVERAGE|COUNT|COUNTA|MAX|MIN|PRODUCT/).flat();
    for (const area of list) {
      if (area.from === area.to) {
        if (empty(at(area.from.sheet, area.from.col, area.from.row)) && !/ISBLANK|COUNTA|IF\s*\(/i.test(clean)) add(c, 'medium', `Uses the empty cell ${area.text}`, 'An empty cell counts as 0. Often a formula was copied, and a reference moved along that should have stayed.', `Fill ${area.text}, or fix the reference with dollar signs, such as $${nameOf(area.from.col)}$${area.from.row}.`);
        continue;
      }
      const { from, to } = area;
      // The range ends just before the last number.
      if (totals.includes(area.text) && from.sheet.toLowerCase() === c.sheet.toLowerCase()) {
        const vertical = from.col === to.col && c.col === from.col && c.row > to.row;
        const across = from.row === to.row && c.row === from.row && c.col > to.col;
        const next = vertical ? at(c.sheet, c.col, to.row + 1) : across ? at(c.sheet, to.col + 1, c.row) : undefined;
        if (next && next !== c && numeric(next) && !/SUM|TOTAL/i.test(next.f ?? '')) add(c, 'high', `Leaves out ${next.ref}`, `The range ${area.text} stops before the last number, so the result is wrong.`, `Let it end at ${vertical ? nameOf(c.col) + (c.row - 1) : nameOf(c.col - 1) + c.row}.`);
      }
      const inside = c.sheet.toLowerCase() === from.sheet.toLowerCase() && c.col >= from.col && c.col <= to.col && c.row >= from.row && c.row <= to.row;
      if (inside) add(c, 'critical', 'Counts itself', 'The cell is inside the range it adds up, so it can never have a right value.', `Take ${c.ref} out of ${area.text}.`);
    }
    for (const args of callsOf(f, /VLOOKUP|HLOOKUP/)) if (args.length < 4 || /^(TRUE|1)$/i.test(args[3])) add(c, 'high', 'Looks for something similar, not the same', 'Without FALSE at the end it takes the nearest smaller value, and it needs a sorted list. A missing name gives you the data of somebody else.', 'Add FALSE as the fourth value, or use XLOOKUP.');
    for (const args of callsOf(f, /MATCH/)) if (args.length < 3) add(c, 'high', 'Looks for something similar, not the same', 'MATCH without 0 at the end takes the nearest smaller value.', 'Add 0 as the third value.');
    for (const args of callsOf(f, /IFERROR/)) if (/^(0|"\s*"|)$/.test(args[1] ?? '')) add(c, 'low', 'Hides every error', 'A mistake then looks like a zero or an empty cell, and nobody notices.', 'Catch only what you expect, for example with IFNA or by checking for zero first.');
    for (const m of clean.matchAll(/\/\s*(?:'[^']+'!|[\w.]+!)?\$?([A-Z]{1,3})\$?(\d{1,7})(?![\w(:.])/gi)) {
      const by = at(list.find((a) => a.at > m.index && a.at <= m.index + m[0].length)?.from.sheet ?? c.sheet, colOf(m[1]), Number(m[2]));
      if ((empty(by) || by!.v === 0) && !ERROR.test(String(c.v))) add(c, 'medium', 'Divides by a cell that is empty or 0', 'It shows an error as soon as the formula is worked out.', 'Check the divisor first with IF.');
    }
    // 1.18 in the middle of a formula: nobody will find it when the tax changes.
    const plainNumbers = [...clean.replace(REF, ' ').replace(/(?:ROUND(?:UP|DOWN)?|VLOOKUP|HLOOKUP|INDEX|MATCH|LEFT|RIGHT|MID|DATE|LARGE|SMALL|MOD|LOG|TIME|EDATE)\s*\([^()]*\)/gi, ' ').matchAll(/(?<![\w.])(\d+(?:\.\d+)?)(%?)(?![\w.(])/g)].map((m) => m[1] + m[2]).filter((n) => !['0', '1', '2', '7', '10', '12', '24', '30', '52', '60', '100', '365', '1000'].includes(n));
    if (plainNumbers.length && list.length && /[*/+-]/.test(clean)) add(c, 'low', `The number ${plainNumbers[0]} is written into the formula`, 'When it changes, every formula has to be found and corrected.', 'Put it in its own cell with a label, and use that cell with dollar signs.');
    if (/\b(?:INDIRECT|OFFSET)\s*\(/i.test(clean)) add(c, 'low', 'Uses INDIRECT or OFFSET', 'It breaks when rows are added, and it makes large sheets slow.', 'Use INDEX or a table instead.');
    if (/\b(?:RAND|RANDBETWEEN)\s*\(/i.test(clean)) add(c, 'low', 'Changes every time something is typed', 'The result can never be checked twice.', 'Copy it and paste it as values.');
    if ((clean.match(/\bIF\s*\(/gi) ?? []).length >= 4) add(c, 'medium', 'Many IFs inside each other', 'Nobody can check all the ways through it.', 'Use IFS, or a small table with XLOOKUP.');
  }
  // A number typed over a formula.
  for (const c of all.values()) if (!c.f && typeof c.v === 'number') for (const [dc, dr] of [[0, 1], [1, 0]]) {
    const around = [-1, 1].map((n) => at(c.sheet, c.col + dc * n, c.row + dr * n));
    const [a, b] = around.map((x) => (x?.f ? shape(x.f, x.col, x.row, x.sheet) : null));
    if (a && a === b) add(c, 'high', 'A number in the middle of formulas', `${around[0]!.ref} and ${around[1]!.ref} are worked out, but this one was typed in, so it never changes.`, `Copy ${around[0]!.ref} here, unless the number is right on purpose.`);
  }

  // Formulas that wait for each other.
  const state = new Map<string, 1 | 2>();
  const byKey = (k: string) => (reads.get(k) ?? []).flatMap((a) => {
    const out: string[] = [];
    // A whole column is large; what is not in the file does not matter.
    if ((a.to.col - a.from.col + 1) * (a.to.row - a.from.row + 1) > 5000) return out;
    for (let col = a.from.col; col <= a.to.col; col += 1) for (let row = a.from.row; row <= a.to.row; row += 1) { const n = key(a.from.sheet, col, row); if (reads.has(n)) out.push(n); }
    return out;
  });
  for (const start of reads.keys()) {
    if (state.has(start)) continue;
    const stack: { k: string; next: string[] }[] = [{ k: start, next: byKey(start) }];
    state.set(start, 1);
    while (stack.length) {
      const top = stack.at(-1)!;
      const n = top.next.pop();
      if (n === undefined) { state.set(top.k, 2); stack.pop(); continue; }
      if (state.get(n) === 1) {
        const ring = stack.slice(stack.findIndex((s) => s.k === n)).map((s) => all.get(s.k)!);
        if (ring.length > 1) add(ring[0], 'critical', 'Goes round in a circle', `${ring.map((x) => x.ref).slice(0, 6).join(' → ')} → ${ring[0].ref}: each needs the other first.`, 'One of them has to be a plain number, or use different cells.');
      } else if (!state.has(n)) { state.set(n, 1); stack.push({ k: n, next: byKey(n) }); }
    }
  }

  // The same remark in cells next to each other is one remark.
  const order = ['critical', 'high', 'medium', 'low'];
  const kind = (h: SheetHit) => h.title.replace(/[A-Z]{1,3}\d+|\$/g, '#');
  const grouped: typeof hits = [];
  for (const h of hits.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.col - b.col || a.row - b.row)) {
    const last = grouped.findLast((g) => g.sheet === h.sheet && g.col === h.col && kind(g) === kind(h));
    if (last && last.row + last.also + 1 === h.row) last.also += 1;
    else grouped.push({ ...h });
  }
  return {
    cells: all.size, formulas: formulas.length, sheets: [...new Set(cells.map((c) => c.sheet))],
    hits: grouped.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity)).slice(0, 200).map(({ col: _, row: __, ...h }) => h),
  };
}
