// Finds the tables and models a program describes, and how they point at each other: SQL, Django,
// SQLAlchemy, Mongoose, TypeORM, JPA and Prisma.
import type { SourceFile } from './types.ts';

export type Column = { name: string; type: string; key: boolean; optional: boolean; to: string | null };
export type Table = { name: string; kind: string; fileName: string; line: number; columns: Column[] };
export type DataModel = { tables: Table[]; links: { from: number; to: number; column: string; many: boolean }[] };

const lineAt = (s: string, at: number) => s.slice(0, at).split('\n').length;
const clean = (s: string) => s.replace(/["'`[\]]/g, '').split('.').pop()!.trim();
const cut = (s: string, n = 60) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// The text between a bracket and the one that closes it.
function between(s: string, open: number): string | null {
  const pairs: Record<string, string> = { '(': ')', '{': '}' };
  const [a, b] = [s[open], pairs[s[open]]];
  let depth = 0;
  let quote = '';
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (quote) { if (c === quote && s[i - 1] !== '\\') quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === a) depth += 1;
    else if (c === b && (depth -= 1) === 0) return s.slice(open + 1, i);
  }
  return null;
}
// Splits at commas that are not inside brackets.
function parts(s: string): string[] {
  const out: string[] = [];
  let [depth, start, quote] = [0, 0, ''];
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('([{'.includes(c)) depth += 1;
    else if (')]}'.includes(c)) depth -= 1;
    else if (c === ',' && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
  }
  return [...out, s.slice(start)].map((x) => x.trim()).filter(Boolean);
}
const noComments = (s: string) => s.replace(/--[^\n]*/g, (m) => ' '.repeat(m.length)).replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
// The indented lines of a Python class.
function pythonBody(s: string, from: number): string {
  const out: string[] = [];
  for (const l of s.slice(from).split('\n').slice(1)) { if (l.trim() && !/^\s/.test(l)) break; out.push(l); }
  return out.join('\n');
}
const column = (name: string, type: string, more: Partial<Column> = {}): Column => ({ name, type: cut(type, 40), key: false, optional: false, to: null, ...more });

function sql(f: SourceFile, add: (t: Omit<Table, 'fileName'>) => void, link: (table: string, column: string, to: string) => void) {
  const s = noComments(f.content);
  for (const m of s.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([\w."`[\]]+)\s*\(/gi)) {
    const body = between(s, m.index + m[0].length - 1);
    if (!body) continue;
    const columns: Column[] = [];
    for (const p of parts(body)) {
      const key = /^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]*)\)/i.exec(p);
      const foreign = /^(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([\w."`[\]]+)/i.exec(p);
      if (key) { for (const k of key[1].split(',').map(clean)) { const c = columns.find((x) => x.name === k); if (c) c.key = true; } continue; }
      if (foreign) { const c = columns.find((x) => x.name === clean(foreign[1])); if (c) c.to = clean(foreign[2]); continue; }
      if (/^(constraint|unique|check|index|key|exclude|like)\b/i.test(p)) continue;
      const c = /^([\w"`[\]]+)\s+([\w]+(?:\s*\([^)]*\))?(?:\[\])?)/.exec(p);
      if (c) columns.push(column(clean(c[1]), c[2], { key: /\bprimary\s+key\b/i.test(p), optional: !/\bnot\s+null\b|\bprimary\s+key\b/i.test(p), to: /\breferences\s+([\w."`[\]]+)/i.exec(p)?.[1] ? clean(/\breferences\s+([\w."`[\]]+)/i.exec(p)![1]) : null }));
    }
    if (columns.length) add({ name: clean(m[1]), kind: 'SQL', line: lineAt(s, m.index), columns });
  }
  for (const m of s.matchAll(/alter\s+table\s+(?:only\s+)?([\w."`[\]]+)\s+add\s+(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]*)\)\s*references\s+([\w."`[\]]+)/gi)) link(clean(m[1]), clean(m[2]), clean(m[3]));
}

function python(f: SourceFile, add: (t: Omit<Table, 'fileName'>) => void) {
  const s = f.content;
  for (const m of s.matchAll(/^class\s+(\w+)\s*\(([^)]*)\)\s*:/gm)) {
    const body = pythonBody(s, m.index);
    const django = [...body.matchAll(/^\s+(\w+)\s*=\s*(?:\w+\.)?(\w+Field|ForeignKey|OneToOneField)\s*\(/gm)];
    const alchemy = [...body.matchAll(/^\s+(\w+)\s*(?::\s*([^=\n]+?))?\s*=\s*(?:\w+\.)?(Column|mapped_column)\s*\(/gm)];
    const columns: Column[] = [];
    if (django.length && /model/i.test(m[2])) {
      for (const d of django) {
        const args = between(body, d.index + d[0].length - 1) ?? '';
        const to = /^(ForeignKey|OneToOneField|ManyToManyField)$/.test(d[2]) ? /^\s*(?:to\s*=\s*)?["']?([\w.]+)/.exec(args)?.[1] : undefined;
        columns.push(column(d[1], d[2], { key: /primary_key\s*=\s*True/.test(args), optional: /null\s*=\s*True/.test(args), to: to ? (to === 'self' ? m[1] : clean(to)) : null }));
      }
      if (!columns.some((c) => c.key)) columns.unshift(column('id', 'AutoField', { key: true }));
      add({ name: m[1], kind: 'Django', line: lineAt(s, m.index), columns });
    } else if (alchemy.length) {
      for (const a of alchemy) {
        const args = between(body, a.index + a[0].length - 1) ?? '';
        const to = /ForeignKey\s*\(\s*["']([\w.]+)\.\w+["']/.exec(args)?.[1];
        columns.push(column(a[1], a[2]?.replace(/^Mapped\[([\s\S]*)\]$/, '$1') ?? /^\s*(?:["'][^"']*["']\s*,\s*)?(?:\w+\.)?(\w+(?:\([^)]*\))?)/.exec(args)?.[1] ?? '', { key: /primary_key\s*=\s*True/.test(args), optional: !/nullable\s*=\s*False|primary_key\s*=\s*True/.test(args), to: to ? clean(to) : null }));
      }
      add({ name: /__tablename__\s*=\s*["'](\w+)["']/.exec(body)?.[1] ?? m[1], kind: 'SQLAlchemy', line: lineAt(s, m.index), columns });
    }
  }
}

function mongoose(f: SourceFile, add: (t: Omit<Table, 'fileName'>) => void) {
  const s = f.content;
  for (const m of s.matchAll(/(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*new\s+(?:\w+\.)?Schema\s*(?:<[^>]*>)?\s*\(\s*\{/g)) {
    const body = between(s, m.index + m[0].length - 1);
    if (!body) continue;
    const name = new RegExp(`model\\s*(?:<[^>]*>)?\\s*\\(\\s*["'\`](\\w+)["'\`]\\s*,\\s*${m[1]}\\b`).exec(s)?.[1] ?? m[1].replace(/Schema$/i, '');
    const columns = parts(body).flatMap((p) => {
      const c = /^["']?([\w$]+)["']?\s*:\s*([\s\S]+)$/.exec(p.replace(/^(\/\/[^\n]*\n\s*)+/, ''));
      if (!c) return [];
      const ref = /\bref\s*:\s*["'`](\w+)["'`]/.exec(c[2])?.[1] ?? null;
      const type = /\btype\s*:\s*([\w.$]+)/.exec(c[2])?.[1] ?? c[2];
      return [column(c[1], (c[2].trim().startsWith('[') ? (/\btype\s*:/.test(c[2]) ? `${type}[]` : 'list[]') : type).replace(/^.*\.(ObjectId)\b/, '$1'), { optional: !/required\s*:\s*(true|\[)/.test(c[2]), to: ref })];
    });
    columns.unshift(column('_id', 'ObjectId', { key: true }));
    add({ name, kind: 'Mongoose', line: lineAt(s, m.index), columns });
  }
}

// TypeORM and JPA both mark classes with @Entity.
function entities(f: SourceFile, add: (t: Omit<Table, 'fileName'>) => void) {
  const s = f.content;
  for (const m of s.matchAll(/@Entity\b[\s\S]{0,300}?\bclass\s+(\w+)[^{]*\{/g)) {
    const body = between(s, m.index + m[0].length - 1);
    if (!body) continue;
    const columns: Column[] = [];
    const java = f.language === 'java' || f.language === 'kotlin';
    const field = java
      ? /((?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)*)(?:private|protected|public)\s+(?:final\s+)?([\w<>[\], ]+?)\s+(\w+)\s*(?:=[^;]*)?;/g
      : /((?:@\w+(?:\s*\((?:[^()]|\([^()]*\))*\))?\s*)+)(?:public\s+|private\s+|readonly\s+)*(\w+)([?!])?\s*:\s*([\w<>[\]| ]+)/g;
    for (const c of body.matchAll(field)) {
      const [marks, type, name] = java ? [c[1], c[2], c[3]] : [c[1], c[4], c[2]];
      if (/\bstatic\b|@Transient/.test(c[0])) continue;
      const linked = /@(ManyToOne|OneToOne|OneToMany|ManyToMany)\b/.exec(marks);
      columns.push(column(name, type, { key: /@(Id|PrimaryGeneratedColumn|PrimaryColumn|EmbeddedId)\b/.test(marks), optional: c[3] === '?' || /nullable\s*[:=]\s*true/.test(marks), to: linked ? type.replace(/^.*<\s*(\w+)\s*>.*$/, '$1').replace(/\[\]|\s*\|.*$/g, '').trim() : null }));
    }
    if (columns.length) add({ name: m[1], kind: java ? 'JPA' : 'TypeORM', line: lineAt(s, m.index), columns });
  }
}

function prisma(f: SourceFile, add: (t: Omit<Table, 'fileName'>) => void) {
  for (const m of f.content.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const rows = m[2].split('\n').map((l) => l.replace(/\/\/.*$/, '').trim()).filter((l) => l && !l.startsWith('@@'));
    const columns = rows.flatMap((l) => { const c = /^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(l); return c ? [column(c[1], `${c[2]}${c[3] ?? ''}`, { key: /@id\b/.test(c[5]), optional: Boolean(c[4]), to: /@relation\s*\(.*fields\s*:/.test(c[5]) ? c[2] : null })] : []; });
    add({ name: m[1], kind: 'Prisma', line: lineAt(f.content, m.index), columns });
  }
}

export function dataModel(files: SourceFile[]): DataModel {
  const tables: Table[] = [];
  const later: [string, string, string][] = [];
  for (const f of files) {
    const add = (t: Omit<Table, 'fileName'>) => { if (tables.length < 80 && !tables.some((x) => x.name === t.name && x.kind === t.kind)) tables.push({ ...t, fileName: f.fileName, columns: t.columns.slice(0, 40) }); };
    if (f.language === 'docs' || f.language === 'css' || f.language === 'html') continue;
    if (/create\s+table/i.test(f.content)) sql(f, add, (...x) => { later.push(x); });
    if (f.language === 'python') python(f, add);
    if (f.language === 'javascript' || f.language === 'typescript') mongoose(f, add);
    if (/@Entity\b/.test(f.content)) entities(f, add);
    if (/\.prisma$/.test(f.fileName)) prisma(f, add);
  }
  for (const [table, name, to] of later) { const c = tables.find((t) => t.name === table)?.columns.find((x) => x.name === name); if (c) c.to = to; }
  // Models and tables name the same thing differently: User, users.
  const same = (a: string, b: string) => a === b || a.toLowerCase() === b.toLowerCase() || `${a.toLowerCase()}s` === b.toLowerCase() || a.toLowerCase() === `${b.toLowerCase()}s`;
  const links = tables.flatMap((t, from) => t.columns.flatMap((c) => {
    if (!c.to) return [];
    let to = tables.findIndex((x) => x.name === c.to && x.kind === t.kind);
    if (to < 0) to = tables.findIndex((x) => same(x.name, c.to!));
    return to < 0 ? [] : [{ from, to, column: c.name, many: /ManyToMany|\[\]|^(List|Set|Collection)</.test(c.type) }];
  }));
  return { tables, links };
}
