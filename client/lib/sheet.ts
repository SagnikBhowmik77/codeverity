// Opens a spreadsheet in the browser: only the cells are sent, never the file.
import type { Cell } from './fourth';

export type Opened = { name: string; cells: Cell[]; left: number }; // left: filled cells that did not fit
const MAX_CELLS = 20_000;
const MAX_FILE = 15_000_000;

const number = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const letters = (n: number): string => (n > 0 ? letters(Math.floor((n - 1) / 26)) + String.fromCharCode(65 + ((n - 1) % 26)) : '');
const placeOf = (ref: string) => { const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref); return m && { col: number(m[1]), row: Number(m[2]) }; };

// Excel writes a formula that was dragged down only once. This is what it means `down` rows and
// `right` columns further. Text in quotes and names of sheets stay as they are.
export function shift(formula: string, right: number, down: number): string {
  return formula.split(/("(?:[^"]|"")*"|'(?:[^']|'')*'!)/).map((part, i) => (i % 2 ? part : part.replace(/(?<![\w.$])(\$?)([A-Z]{1,3})(\$?)(\d{1,7})(?![\w(.])/g, (_, fixCol: string, col: string, fixRow: string, row: string) => {
    const [c, r] = [fixCol ? number(col) : number(col) + right, fixRow ? Number(row) : Number(row) + down];
    return c < 1 || r < 1 ? '#REF!' : `${fixCol}${letters(c)}${fixRow}${r}`;
  }))).join('');
}

// Formulas come first when there is not room for everything, because they are what is checked.
function fit(name: string, all: Cell[]): Opened {
  if (all.length <= MAX_CELLS) return { name, cells: all, left: 0 };
  const kept = new Set([...all.filter((c) => c.f), ...all.filter((c) => !c.f)].slice(0, MAX_CELLS));
  return { name, cells: all.filter((c) => kept.has(c)), left: all.length - MAX_CELLS };
}

export function readCsv(name: string, text: string): Opened {
  const first = text.slice(0, text.search(/\r?\n|$/));
  const mark = [',', ';', '\t'].map((m) => [m, first.split(m).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const cells: Cell[] = [];
  let [row, col, value, inside] = [1, 1, '', false];
  const add = () => {
    const v = value.trim();
    const plain = /^-?\d+(\.\d+)?$/.test(v) && v.length < 16 ? Number(v) : v.slice(0, 2000);
    if (v && col <= 18_278) cells.push({ sheet: 'Sheet1', ref: `${letters(col)}${row}`, ...(v.startsWith('=') && v.length > 1 ? { f: v.slice(1, 8000), v: null } : { v: plain }) });
    value = '';
  };
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (inside) { if (c !== '"') value += c; else if (s[i + 1] === '"') { value += '"'; i += 1; } else inside = false; } else if (c === '"' && !value) inside = true;
    else if (c === mark) { add(); col += 1; } else if (c === '\n') { add(); row += 1; col = 1; } else if (c !== '\r') value += c;
  }
  add();
  return fit(name, cells);
}

async function readXlsx(file: File): Promise<Opened> {
  const { unzip } = await import('fflate');
  const data = new Uint8Array(await file.arrayBuffer());
  let room = 150_000_000;
  const parts = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    // Asked before anything is unpacked, so a small file cannot blow up into gigabytes.
    unzip(data, { filter: ({ name, originalSize }) => /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(name) && (room -= originalSize) > 0 }, (err, all) => (err ? reject(new Error('This file could not be opened. If it has a password, save it without one first.')) : resolve(all)));
  });
  const xml = (path: string) => { const p = parts[path]; return p ? new DOMParser().parseFromString(new TextDecoder().decode(p), 'application/xml') : null; };
  const all = (at: Document | Element | null, tag: string) => (at ? [...at.getElementsByTagNameNS('*', tag)] : []);
  const book = xml('xl/workbook.xml');
  if (!book) throw new Error(room <= 0 ? 'This file is too large to open here.' : 'This is not an Excel file. Save it as .xlsx and try again.');
  const targets = new Map(all(xml('xl/_rels/workbook.xml.rels'), 'Relationship').map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']));
  // Text with several styles is cut into pieces; the reading aid for Japanese (rPh) is not part of it.
  const textOf = (e: Element) => all(e, 't').filter((t) => (t.parentNode as Element).localName !== 'rPh').map((t) => t.textContent ?? '').join('');
  const strings = all(xml('xl/sharedStrings.xml'), 'si').map(textOf);
  const cells: Cell[] = [];
  for (const s of all(book, 'sheet')) {
    const id = [...s.attributes].find((a) => a.localName === 'id' && a.prefix)?.value ?? '';
    const target = targets.get(id) ?? '';
    const page = xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const shared = new Map<string, { f: string; at: { col: number; row: number } }>();
    const sheet = (s.getAttribute('name') ?? 'Sheet').slice(0, 60);
    for (const c of all(page, 'c')) {
      const ref = c.getAttribute('r') ?? '';
      const at = placeOf(ref);
      if (!at) continue;
      const kids = [...c.children];
      const formula = kids.find((k) => k.localName === 'f');
      const raw = kids.find((k) => k.localName === 'v')?.textContent ?? null;
      const type = c.getAttribute('t');
      const v = type === 's' ? strings[Number(raw)] ?? '' : type === 'inlineStr' ? textOf(c) : type === 'b' ? raw === '1' : type === 'str' || type === 'e' || type === 'd' ? raw : raw === null || raw === '' ? null : Number(raw);
      let f = formula?.textContent ?? '';
      if (formula?.getAttribute('t') === 'shared') {
        const key = formula.getAttribute('si') ?? '';
        if (f) shared.set(key, { f, at });
        else { const from = shared.get(key); if (from) f = shift(from.f, at.col - from.at.col, at.row - from.at.row); }
      }
      if (!f && (v === null || v === '')) continue;
      cells.push({ sheet, ref, ...(f && { f: f.slice(0, 8000) }), v: typeof v === 'string' ? v.slice(0, 2000) : typeof v === 'number' && !Number.isFinite(v) ? null : v });
    }
  }
  return fit(file.name, cells);
}

export async function openSheet(file: File): Promise<Opened> {
  if (file.size > MAX_FILE) throw new Error('This file is larger than 15 MB.');
  if (/\.xls$/i.test(file.name)) throw new Error('This is the old Excel format. Open it and save it as .xlsx.');
  if (/\.ods$/i.test(file.name)) throw new Error('Save it as .xlsx first. LibreOffice can do that under “Save as”.');
  const opened = /\.(csv|tsv)$/i.test(file.name) ? readCsv(file.name, await file.text()) : /\.xls[xm]$/i.test(file.name) ? await readXlsx(file) : null;
  if (!opened) throw new Error('Choose an .xlsx or .csv file. In Google Sheets: File, Download.');
  if (!opened.cells.length) throw new Error('There is nothing in this file.');
  return opened;
}
