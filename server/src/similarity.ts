// Compares the work of several people: whose code looks alike, and who wrote what.
import { diffLines } from './diff.ts';
import type { Review } from './reviews.ts';

// ── alike ───────────────────────────────────────────────────────────────────
// Names, numbers and text are replaced before comparing, so renaming everything does not hide a
// copy. The method is called winnowing; MOSS, which universities use, works the same way.
const WORDS = new Set('if else for while return function def class const let var in of not and or try except catch finally throw raise new import from switch case break continue public private static void int float double string bool boolean char lambda yield await async with as is None null true false True False'.split(' '));
const RUN = 14; // this many words in a row have to be the same
const WINDOW = 5;
type Print = { hash: number; line: number; end: number };

function fingerprints(code: string): Print[] {
  const tokens: { t: string; line: number }[] = [];
  let line = 1;
  for (const m of code.matchAll(/(\n)|(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|([\p{L}_$][\p{L}\p{N}_$]*)|(\d[\w.]*)|([^\s\w])/gu)) {
    if (m[1]) line += 1;
    else if (!m[2]) tokens.push({ t: m[3] ? 's' : m[4] ? (WORDS.has(m[4]) ? m[4] : 'i') : m[5] ? 'n' : m[6], line });
    if (m[2] || m[3]) line += (m[0].match(/\n/g) ?? []).length;
  }
  const all: Print[] = [];
  for (let i = 0; i + RUN <= tokens.length; i += 1) {
    let hash = 2166136261;
    for (let j = i; j < i + RUN; j += 1) for (let k = 0; k <= tokens[j].t.length; k += 1) hash = Math.imul(hash ^ (tokens[j].t.charCodeAt(k) || 31), 16777619);
    all.push({ hash: hash >>> 0, line: tokens[i].line, end: tokens[i + RUN - 1].line });
  }
  const kept: Print[] = [];
  for (let i = 0; i + WINDOW <= Math.max(all.length, WINDOW); i += 1) {
    const smallest = all.slice(i, i + WINDOW).reduce<Print | null>((a, b) => (a && a.hash < b.hash ? a : b), null);
    if (smallest && kept.at(-1) !== smallest) kept.push(smallest);
  }
  return kept;
}

export type Work = { userId: string; reviewId: string; files: { fileName: string; content: string }[] };
type Place = { fileName: string; from: number; to: number };
export type Pair = { a: string; b: string; reviewA: string; reviewB: string; share: number; places: { a: Place; b: Place }[] };

export function similar(works: Work[]): { pairs: Pair[]; compared: number; tooShort: string[] } {
  const prints = works.map((w) => {
    const map = new Map<number, Place>();
    for (const f of w.files) for (const p of fingerprints(f.content)) if (!map.has(p.hash)) map.set(p.hash, { fileName: f.fileName, from: p.line, to: p.end });
    return map;
  });
  // What most of the class has was probably given by the teacher.
  const seen = new Map<number, number>();
  for (const p of prints) for (const h of p.keys()) seen.set(h, (seen.get(h) ?? 0) + 1);
  if (works.length >= 4) for (const p of prints) for (const h of [...p.keys()]) if (seen.get(h)! > works.length / 2) p.delete(h);
  const LEAST = 8; // with less code everybody's looks alike
  const pairs: Pair[] = [];
  for (let i = 0; i < works.length; i += 1) for (let j = i + 1; j < works.length; j += 1) {
    if (prints[i].size < LEAST || prints[j].size < LEAST) continue;
    const both = [...prints[i].keys()].filter((h) => prints[j].has(h));
    const share = both.length / Math.min(prints[i].size, prints[j].size);
    if (share < 0.4) continue;
    const places: Pair['places'] = [];
    for (const h of both) {
      const [a, b] = [prints[i].get(h)!, prints[j].get(h)!];
      const near = places.find((p) => p.a.fileName === a.fileName && p.b.fileName === b.fileName && a.from <= p.a.to + 2 && a.to >= p.a.from - 2 && b.from <= p.b.to + 2 && b.to >= p.b.from - 2);
      if (near) { for (const [x, y] of [[near.a, a], [near.b, b]]) { x.from = Math.min(x.from, y.from); x.to = Math.max(x.to, y.to); } } else places.push({ a: { ...a }, b: { ...b } });
    }
    pairs.push({ a: works[i].userId, b: works[j].userId, reviewA: works[i].reviewId, reviewB: works[j].reviewId, share: Math.round(share * 100), places: places.sort((x, y) => (y.a.to - y.a.from) - (x.a.to - x.a.from)).slice(0, 6) });
  }
  return { pairs: pairs.sort((x, y) => y.share - x.share).slice(0, 40), compared: works.length, tooShort: works.filter((_, i) => prints[i].size < LEAST).map((w) => w.userId) };
}

// ── who wrote what ──────────────────────────────────────────────────────────
export type Version = Pick<Review, 'id' | 'author' | 'files' | 'createdAt'>;
export type Ownership = {
  people: { id: string; name: string; added: number; removed: number; now: number; versions: number }[];
  files: { fileName: string; lines: number; people: { id: string; lines: number }[] }[];
};
const real = (l: string) => /[\p{L}\p{N}]/u.test(l); // a line with only a bracket is nobody's work

// Follows every line from the first version to the last. versions: oldest first.
export function ownership(versions: Version[]): Ownership {
  const people = new Map<string, Ownership['people'][number]>();
  let owners = new Map<string, { text: string; by: string[] }>();
  for (const v of versions) {
    const who = people.get(v.author.id) ?? { id: v.author.id, name: v.author.name, added: 0, removed: 0, now: 0, versions: 0 };
    people.set(v.author.id, who);
    who.versions += 1;
    const next: typeof owners = new Map();
    const gone = new Map([...owners].filter(([name]) => !v.files.some((f) => f.fileName === name)));
    for (const f of v.files) {
      let old = owners.get(f.fileName);
      // A renamed file is still the same work.
      if (!old) for (const [name, o] of gone) if (o.text === f.content) { old = o; gone.delete(name); break; }
      const by: string[] = [];
      let at = 0;
      for (const p of diffLines(old?.text ?? '', f.content)) {
        if (p.type === 'same') { by.push(...old!.by.slice(at, at + p.lines.length)); at += p.lines.length; }
        else if (p.type === 'out') { who.removed += p.lines.filter(real).length; at += p.lines.length; }
        else { by.push(...p.lines.map(() => v.author.id)); who.added += p.lines.filter(real).length; }
      }
      next.set(f.fileName, { text: f.content, by });
    }
    owners = next;
  }
  const files = [...owners].map(([fileName, { text, by }]) => {
    const counts = new Map<string, number>();
    text.split('\n').forEach((l, i) => { if (real(l)) counts.set(by[i], (counts.get(by[i]) ?? 0) + 1); });
    for (const [id, n] of counts) people.get(id)!.now += n;
    return { fileName, lines: [...counts.values()].reduce((n, x) => n + x, 0), people: [...counts].map(([id, lines]) => ({ id, lines })).sort((a, b) => b.lines - a.lines) };
  });
  return { people: [...people.values()].sort((a, b) => b.now - a.now), files };
}
