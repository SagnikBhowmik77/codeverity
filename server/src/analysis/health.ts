// A second set of checks that look at the project as a whole. They are advice, worked out when
// somebody opens the Health page, and do not change the score.
import { find, hasGrammar, lineOf, parse, type Node } from './parse.ts';
import { linkCalls, newStructure, readFile, type Structure } from './structure.ts';
import type { SourceFile } from './types.ts';

export const CHECKS = ['dead', 'circular', 'types', 'errors', 'memory', 'api', 'database', 'accessibility'] as const;
export type Check = (typeof CHECKS)[number];
export type HealthItem = { check: Check; fileName: string; line: number; issue: string; why: string; fix: string };
export type Health = {
  items: HealthItem[];
  // What each check looked at, so an empty list is not mistaken for "all is well".
  looked: Record<Check, number>;
  imports: { from: string; to: string }[];
  routes: { method: string; path: string; fileName: string; line: number }[];
};

type Parsed = { file: SourceFile; root: Node };
type Say = (fileName: string, line: number, issue: string, why: string, fix: string) => void;
const JS = (f: SourceFile) => f.language === 'javascript' || f.language === 'typescript';
const PY = (f: SourceFile) => f.language === 'python';
const text = (n: Node | null | undefined) => n?.text ?? '';
const above = (n: Node, test: RegExp): Node | null => { for (let p = n.parent; p; p = p.parent) if (test.test(p.type)) return p; return null; };
const inTry = (n: Node) => { for (let p = n.parent, from = n; p; from = p, p = p.parent) { if (p.type === 'try_statement' && (p.childForFieldName('body')?.id === from.id)) return true; if (/^(function_declaration|function_definition|arrow_function|method_definition|function_expression)$/.test(p.type)) return false; } return false; };
const callee = (n: Node) => text(n.childForFieldName('function'));

function dead(files: SourceFile[], structure: Structure, say: Say) {
  const words = new Map<string, number>();
  const lines = new Map<string, string[]>();
  const exported = new Map<string, string>(); // the names in lists such as: export { a, b }
  for (const { fileName, content } of files) {
    for (const [w] of content.matchAll(/[\p{L}_$][\p{L}\p{N}_$]*/gu)) words.set(w, (words.get(w) ?? 0) + 1);
    lines.set(fileName, content.split('\n'));
    exported.set(fileName, [...content.matchAll(/^export\s*\{([^}]*)/gm)].map((m) => m[1]).join(' '));
  }
  linkCalls(structure);
  let looked = 0;
  for (const f of structure.functions) {
    const short = f.name.split(/\.|::/).pop()!.replace(/^[*&]/, '');
    const line = lines.get(f.fileName)!;
    const head = `${line[f.line - 2] ?? ''}\n${line[f.line - 1] ?? ''}`;
    if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(short) || /^(main|constructor|init|setup|teardown|handler|default|render|toString|equals|hashCode|test.*|Test.*|__\w+__)$/.test(short)) continue;
    // Something outside these files may use what is exported, public, decorated or written over.
    if (new RegExp(`\\b${short.replaceAll('$', '\\$')}\\b`).test(exported.get(f.fileName)!)) continue;
    if (/\b(export|public|override|@\w+|pub|open|virtual|protected)\b|^\s*@|#\[/m.test(head) || (/\.go$/.test(f.fileName) && /^[A-Z]/.test(short))) continue;
    looked += 1;
    if (words.get(short) === 1) say(f.fileName, f.line, `Nothing uses '${f.name}'`, 'It has to be read and kept working for nothing. Code outside the files you sent could still use it.', 'Delete it, or export it if other code needs it.');
  }
  return looked;
}

const ENDINGS = ['', '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.py', '/index.js', '/index.ts', '/index.tsx', '/__init__.py'];
export function importsOf(files: SourceFile[]): { from: string; to: string }[] {
  const names = new Set(files.map((f) => f.fileName));
  const found: { from: string; to: string }[] = [];
  for (const f of files) {
    const folder = f.fileName.split('/').slice(0, -1);
    const wanted: string[] = [];
    const join = (base: string[], path: string) => { const out = [...base]; for (const p of path.split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); } return out.join('/'); };
    if (JS(f)) for (const m of f.content.matchAll(/(?:from\s*|import\s*\(?\s*|require\s*\(\s*)["'](\.{1,2}\/[^"']*|\.{1,2})["']/g)) wanted.push(join(folder, m[1]));
    if (PY(f)) for (const m of f.content.matchAll(/^\s*(?:from\s+(\.*)([\w.]*)\s+import\s+([\w, ]+)|import\s+([\w., ]+))/gm)) {
      if (m[4]) for (const n of m[4].split(',')) wanted.push(n.trim().split(/\s+as\s+/)[0].replaceAll('.', '/'), join(folder, n.trim().split(/\s+as\s+/)[0].replaceAll('.', '/')));
      else {
        const base = m[1] ? folder.slice(0, Math.max(0, folder.length - (m[1].length - 1))) : [];
        const path = m[2].replaceAll('.', '/');
        wanted.push(join(base, path), ...(m[1] ? [] : [join(folder, path)]), ...m[3].split(',').map((n) => join(base, `${path}/${n.trim().split(' ')[0]}`)));
      }
    }
    for (const w of new Set(wanted)) {
      const to = [...ENDINGS.map((e) => w + e), ...ENDINGS.map((e) => w.replace(/\.[cm]?jsx?$/, '') + e)].find((p) => names.has(p));
      if (to && to !== f.fileName && !found.some((x) => x.from === f.fileName && x.to === to)) found.push({ from: f.fileName, to });
    }
  }
  return found;
}
function circular(files: SourceFile[], imports: Health['imports'], say: Say) {
  const next = (name: string) => imports.filter((i) => i.from === name).map((i) => i.to);
  const told = new Set<string>();
  const walk = (name: string, path: string[]) => {
    const at = path.indexOf(name);
    if (at >= 0) {
      const ring = path.slice(at);
      const key = [...ring].sort().join('\n');
      if (told.has(key)) return;
      told.add(key);
      const word = ring[1 % ring.length].split('/').pop()!.replace(/\.\w+$/, '');
      const line = files.find((f) => f.fileName === ring[0])!.content.split('\n').findIndex((l) => /import|require|from/.test(l) && l.includes(word)) + 1;
      say(ring[0], line || 1, `Files import each other: ${[...ring, ring[0]].join(' → ')}`, 'One of them runs before the other is ready, so an import can be empty at first. It also means neither can be used alone.', 'Move what both need into a third file.');
      return;
    }
    if (path.length < 30 && told.size < 20) for (const n of next(name)) walk(n, [...path, name]);
  };
  for (const f of files) walk(f.fileName, []);
  return files.filter((f) => JS(f) || PY(f)).length;
}

function types({ file, root }: Parsed, say: Say): number {
  if (file.language === 'typescript') {
    for (const n of find(root, 'predefined_type')) if (n.text === 'any') say(file.fileName, lineOf(n), 'The type is any', 'TypeScript stops checking everything that touches it.', 'Name the real type, or use unknown and check it.');
    file.content.split('\n').forEach((l, i) => { if (/@ts-(ignore|nocheck)/.test(l)) say(file.fileName, i + 1, 'Type checking is turned off here', 'A real mistake on the next line would not be reported.', 'Fix the type, or use @ts-expect-error with a reason.'); });
    for (const n of find(root, 'non_null_expression')) say(file.fileName, lineOf(n), `'${n.text.slice(0, 60)}' is said to never be empty`, 'If it is empty after all, the program stops here.', 'Check it first.');
    return 1;
  }
  if (file.language === 'python') {
    for (const f of find(root, 'function_definition')) {
      const params = f.childForFieldName('parameters')?.namedChildren.filter((p): p is Node => p !== null && (p.type === 'identifier' || p.type === 'default_parameter') && !/^(self|cls)\b/.test(p.text)) ?? [];
      const name = text(f.childForFieldName('name'));
      if (params.length) say(file.fileName, lineOf(f), `'${name}' does not say what types it takes`, 'Editors and checkers cannot warn when the wrong thing is passed.', `Add type hints, such as ${params[0].text.split('=')[0].trim()}: int.`);
      else if (!f.childForFieldName('return_type') && find(f, 'return_statement').some((r) => r.namedChildCount > 0)) say(file.fileName, lineOf(f), `'${name}' does not say what it returns`, 'The reader has to work it out from the code.', 'Add -> and the type.');
    }
    return 1;
  }
  if (file.language === 'javascript') {
    for (const f of find(root, 'function_declaration')) {
      const before = f.parent?.type === 'export_statement' ? f.parent.previousNamedSibling : f.previousNamedSibling;
      if ((f.childForFieldName('parameters')?.namedChildCount ?? 0) > 0 && !(before?.type === 'comment' && /@param/.test(before.text))) say(file.fileName, lineOf(f), `'${text(f.childForFieldName('name'))}' does not say what types it takes`, 'JavaScript accepts anything, so a wrong value is found only when it breaks.', 'Add a JSDoc comment with @param {number} …, or move to TypeScript.');
    }
    return 1;
  }
  return 0;
}

function errors({ file, root }: Parsed, say: Say): number {
  if (JS(file)) {
    for (const c of find(root, 'call_expression')) {
      const name = callee(c);
      if (name === 'JSON.parse' && !inTry(c)) say(file.fileName, lineOf(c), 'JSON.parse without try', 'Text that is not valid JSON stops the program.', 'Put it in try … catch.');
      if (name === 'fetch' || /^axios(\.\w+)?$/.test(name)) {
        const around = above(c, /^(function_declaration|arrow_function|method_definition|function_expression|program)$/)!;
        if (name === 'fetch' && !/\.ok\b|\.status\b/.test(around.text)) say(file.fileName, lineOf(c), 'The answer of fetch is not checked', 'fetch does not fail on "404" or "500", so an error page is read as if it were the data.', 'Check response.ok first.');
        if (!inTry(c) && !/\.catch\s*\(/.test(around.text)) say(file.fileName, lineOf(c), 'Nothing happens when the network fails', 'Without a connection this stops with an error nobody handles.', 'Use try … catch, and tell the person.');
      }
      if (/\.then$/.test(name) && c.parent?.type === 'expression_statement' && !/\.catch\s*\(/.test(c.text)) say(file.fileName, lineOf(c), '.then without .catch', 'If it fails, the error is lost.', 'Add .catch, or use await in try.');
    }
    return 1;
  }
  if (PY(file)) {
    for (const c of find(root, 'call')) {
      const name = callee(c);
      if (/^(int|float)$/.test(name) && /input\s*\(/.test(c.text) && !inTry(c)) say(file.fileName, lineOf(c), 'A number is expected, but not checked', 'Anything else that is typed stops the program with ValueError.', 'Use try … except ValueError and ask again.');
      if (/^open$/.test(name) && !inTry(c)) say(file.fileName, lineOf(c), 'Opening a file without a plan for failure', 'A missing file stops the program.', 'Catch FileNotFoundError.');
      if (/^requests\.(get|post|put|delete)$/.test(name)) {
        const around = above(c, /^(function_definition|module)$/)!;
        if (!/raise_for_status|status_code|\.ok\b/.test(around.text)) say(file.fileName, lineOf(c), 'The answer is not checked', 'An error page is read as if it were the data.', 'Call raise_for_status().');
        if (!/timeout\s*=/.test(c.text)) say(file.fileName, lineOf(c), 'Request without a time limit', 'It can wait for ever.', 'Add timeout=10.');
      }
      if (name === 'json.loads' && !inTry(c)) say(file.fileName, lineOf(c), 'json.loads without try', 'Text that is not valid JSON stops the program.', 'Catch json.JSONDecodeError.');
    }
    return 1;
  }
  return 0;
}

function memory({ file, root }: Parsed, say: Say): number {
  const { content, fileName } = file;
  if (JS(file)) {
    for (const c of find(root, 'call_expression')) {
      const name = callee(c);
      const effect = (() => { for (let p = c.parent; p; p = p.parent) if (p.type === 'call_expression' && /^(React\.)?use(Layout)?Effect$/.test(callee(p))) return p; return null; })();
      const place = effect?.text ?? content;
      if (/^(window\.)?setInterval$/.test(name) && !/clearInterval/.test(place)) say(fileName, lineOf(c), 'A timer that is never stopped', effect ? 'A new one starts each time the component is shown, and the old ones go on.' : 'It goes on, and keeps everything it uses in memory.', effect ? 'Return () => clearInterval(id) from the effect.' : 'Keep its id and call clearInterval.');
      if (/\.addEventListener$/.test(name) && effect && !/removeEventListener|AbortController|signal/.test(place)) say(fileName, lineOf(c), 'A listener that is never removed', 'One more is added each time the component is shown.', 'Return a function from the effect that removes it.');
      if (/\.(subscribe|on)$/.test(name) && effect && !/unsubscribe|\.off\(|return\s*\(\)\s*=>/.test(place)) say(fileName, lineOf(c), 'A subscription that never ends', 'It keeps the component in memory after it is gone.', 'End it in the function the effect returns.');
    }
    // Lists at the top of the file that only ever grow.
    for (const d of root.namedChildren.flatMap((s) => (s ? find(s, 'variable_declarator') : [])).filter((d) => d.parent?.parent?.type === 'program' || d.parent?.parent?.parent?.type === 'program')) {
      const name = text(d.childForFieldName('name'));
      const value = text(d.childForFieldName('value'));
      if (!/^(\[\]|\{\}|new (Map|Set)(<.*>)?\(\))$/.test(value) || !/^[\w$]+$/.test(name)) continue;
      const grows = find(root, 'call_expression').find((c) => new RegExp(`^${name.replaceAll('$', '\\$')}\\.(push|set|add|unshift)$`).test(callee(c)) && above(c, /function|method/));
      if (grows && !new RegExp(`${name.replaceAll('$', '\\$')}\\.(delete|clear|shift|pop|splice|length\\s*=)|delete ${name.replaceAll('$', '\\$')}\\[`).test(content)) say(fileName, lineOf(grows), `'${name}' only ever grows`, 'It lives as long as the program, so a server slowly runs out of memory.', 'Remove old entries, or set a largest size.');
    }
    return 1;
  }
  if (PY(file)) {
    for (const s of root.namedChildren) {
      const a = s?.type === 'expression_statement' ? s.namedChildren[0] : null;
      const name = text(a?.childForFieldName('left'));
      if (a?.type !== 'assignment' || !/^(\[\]|\{\}|set\(\)|dict\(\)|list\(\))$/.test(text(a.childForFieldName('right'))) || !/^\w+$/.test(name)) continue;
      const grows = find(root, 'call', 'assignment').find((c) => above(c, /^function_definition$/) && (c.type === 'call' ? new RegExp(`^${name}\\.(append|add|extend|update)$`).test(callee(c)) : new RegExp(`^${name}\\[`).test(text(c.childForFieldName('left')))));
      if (grows && !new RegExp(`${name}\\.(pop|clear|remove|discard)|del ${name}\\[`).test(content)) say(fileName, lineOf(grows), `'${name}' only ever grows`, 'It lives as long as the program, so a server slowly runs out of memory.', 'Remove old entries, or use functools.lru_cache with a size.');
    }
    for (const c of find(root, 'call')) if (callee(c) === 'open' && c.parent?.type !== 'as_pattern' && !above(c, /^with_/) && !/\.close\(\)/.test(content)) say(fileName, lineOf(c), 'A file that is never closed', 'It stays in use, and what was written may be lost.', 'Use "with open(…) as f:".');
    return 1;
  }
  return 0;
}

const VERB = /\/(get|create|add|update|delete|remove|fetch|save|make|do)([A-Z_-]\w*|\w*)?(\/|$)/;
function api({ file, root }: Parsed, say: Say, routes: Health['routes']): number {
  if (!JS(file) && !PY(file)) return 0;
  const found: { method: string; path: string; node: Node; body: string }[] = [];
  if (JS(file)) for (const c of find(root, 'call_expression')) {
    const m = /^(app|router|server|api|\w*[rR]outer|fastify)\.(get|post|put|patch|delete)$/.exec(callee(c));
    const path = c.childForFieldName('arguments')?.namedChildren[0];
    if (m && path && /^["'`]\//.test(path.text)) found.push({ method: m[2].toUpperCase(), path: path.text.slice(1, -1), node: c, body: c.text });
  }
  if (PY(file)) for (const d of find(root, 'decorator')) {
    const m = /^@\w+\.(route|get|post|put|patch|delete)\(\s*["']([^"']+)["'](.*)/s.exec(d.text);
    if (m) found.push({ method: m[1] === 'route' ? /methods\s*=\s*\[\s*["'](\w+)/.exec(m[3])?.[1].toUpperCase() ?? 'GET' : m[1].toUpperCase(), path: m[2], node: d, body: d.parent?.text ?? '' });
  }
  for (const { method, path, node, body } of found) {
    const line = lineOf(node);
    routes.push({ method, path, fileName: file.fileName, line });
    if (VERB.test(path)) say(file.fileName, line, `The address ${path} contains an action`, 'The method (GET, POST, DELETE) already says what happens, so the address should only name the thing.', 'Use a noun, such as /users.');
    if (method === 'GET' && /\.(delete|destroy|insert|create|save|update|remove)(One|Many)?\s*\(|\b(INSERT|UPDATE|DELETE)\s/i.test(body.replace(/["'`]\/[^"'`]*["'`]/, ''))) say(file.fileName, line, `GET ${path} changes data`, 'Browsers and search engines open GET addresses on their own, so data can change by accident.', 'Use POST, PUT or DELETE.');
    if (/^(POST|PUT|PATCH)$/.test(method) && /req\.body|request\.(json|form)/.test(body) && !/parse|valid|schema|check|typeof|if\s*\(\s*!|if not|\.get\(/i.test(body)) say(file.fileName, line, `${method} ${path} uses what was sent without checking it`, 'Missing or wrong values go straight into the program.', 'Check the fields first and answer 400 if they are wrong.');
    if (method === 'POST' && JS(file) && /res\.(json|send)\(/.test(body) && !/status\(\s*20[12]\s*\)|sendStatus/.test(body) && /create|insert|save|push\(/i.test(body)) say(file.fileName, line, `POST ${path} answers 200 for something new`, 'Programs that use this cannot tell "made" from "already there".', 'Answer with status 201.');
    if (method === 'GET' && !/[:<{]/.test(path) && /\.find\(\s*(\{\s*\})?\s*\)|SELECT \*? ?FROM(?![^;]*LIMIT)|\.all\(\)/i.test(body) && !/limit|take|page/i.test(body)) say(file.fileName, line, `GET ${path} returns everything`, 'It gets slower with every row that is added.', 'Return pages, with a limit.');
  }
  return found.length;
}

const QUERY_CALL = /(\.(query|execute|exec|findOne|findById|findUnique|findFirst|find|findMany|aggregate|raw|get|all|fetchone|save|create|insert|select)|^(query|execute))$/;
function database({ file, root }: Parsed, say: Say): number {
  if (!JS(file) && !PY(file)) return 0;
  const call = JS(file) ? 'call_expression' : 'call';
  let looked = 0;
  for (const c of find(root, call)) {
    const name = callee(c);
    const args = text(c.childForFieldName('arguments'));
    const sql = /["'`]\s*(SELECT|INSERT|UPDATE|DELETE)\s/i.test(args);
    const known = sql || /\b(db|database|prisma|knex|cursor|cur|conn|connection|session|collection|model|repo|repository|pool|client|[A-Z]\w*)\.(\w+\.)?(query|execute|findOne|findById|findUnique|findFirst|findMany|find|aggregate|save|create|insertOne|updateOne|objects\.\w+)$/.test(name);
    if (!known || !(sql || QUERY_CALL.test(name) || /objects\./.test(name))) continue;
    looked += 1;
    const loop = (() => { for (let p = c.parent; p; p = p.parent) { if (/^(for_statement|for_in_statement|while_statement|for_of_statement)$/.test(p.type) || (p.type === 'call_expression' && /\.(map|forEach)$/.test(callee(p)))) return p; if (/^(function_declaration|function_definition|method_definition)$/.test(p.type)) return null; } return null; })();
    if (loop) say(file.fileName, lineOf(c), 'A query inside a loop', '100 items mean 100 trips to the database, where one could do.', 'Ask for all of them at once, with IN (…) or a join.');
    if (/SELECT\s+\*/i.test(args)) say(file.fileName, lineOf(c), 'SELECT * asks for every column', 'It reads more than is needed, and may send out columns such as a password.', 'Name the columns.');
    if (/^[\s\S]*(SELECT|UPDATE|DELETE)[\s\S]*(\$\{|["'`]\s*\+|%s?["']\s*%|\bf["'])/i.test(args)) say(file.fileName, lineOf(c), 'Values are put into the query text', 'Whoever controls a value can change the query (SQL injection).', 'Send the values separately.');
    if (/["'`]\s*(UPDATE|DELETE)\s(?![\s\S]*\bWHERE\b)/i.test(args)) say(file.fileName, lineOf(c), 'Changes every row', 'There is no WHERE.', 'Say which rows are meant.');
  }
  return looked;
}

function accessibility({ file, root }: Parsed, say: Say): number {
  if (!JS(file)) return 0;
  const tags = find(root, 'jsx_opening_element', 'jsx_self_closing_element');
  for (const t of tags) {
    const name = text(t.childForFieldName('name'));
    const attrs = new Map(t.namedChildren.filter((a): a is Node => a?.type === 'jsx_attribute').map((a) => [text(a.namedChildren[0]), text(a.namedChildren[1])]));
    const spread = /\{\s*\.\.\./.test(t.text);
    const line = lineOf(t);
    const el = t.type === 'jsx_opening_element' ? t.parent : null;
    const inside = el?.namedChildren.filter((c): c is Node => c !== null && c.id !== t.id && c.type !== 'jsx_closing_element') ?? [];
    const words = inside.some((c) => (c.type === 'jsx_text' && c.text.trim()) || c.type === 'jsx_expression' || /sr-only|visually-hidden|alt=/.test(c.text) || (c.type === 'jsx_element' && c.text.replace(/<[^>]*>/g, '').trim()));
    if (spread) continue;
    if (/^(img|Image)$/.test(name) && !attrs.has('alt')) say(file.fileName, line, 'Picture without a description', 'People who cannot see it do not learn what it shows.', 'Add alt, or alt="" for decoration.');
    if (/^(button|a)$/.test(name) && !words && !attrs.has('aria-label') && !attrs.has('aria-labelledby') && !attrs.has('title')) say(file.fileName, line, `${name === 'a' ? 'Link' : 'Button'} without a name`, 'A screen reader only says "button".', 'Add words, or an aria-label.');
    if (/^(div|span|li|p)$/.test(name) && attrs.has('onClick') && !attrs.has('role')) say(file.fileName, line, `A <${name}> that can be clicked`, 'It cannot be reached with the keyboard.', 'Use a <button>.');
    if (/^(input|select|textarea)$/.test(name) && !/hidden|submit|button/.test(attrs.get('type') ?? '') && !attrs.has('aria-label') && !attrs.has('aria-labelledby') && !(attrs.has('id') && /htmlFor/.test(file.content)) && !/<label/i.test((above(t, /^jsx_element$/)?.text ?? '').slice(0, 2000)) && !(() => { for (let p = t.parent; p; p = p.parent) if (/^<label/i.test(p.text)) return true; return false; })()) say(file.fileName, line, 'Field without a label', 'It is not clear what to type.', 'Add a <label htmlFor="…">.');
    if (/^\{?["']?[1-9]/.test(attrs.get('tabIndex') ?? '')) say(file.fileName, line, 'Changes the keyboard order', 'Everything with a positive tabIndex comes first, which confuses people.', 'Use 0.');
    if (attrs.has('autoFocus')) say(file.fileName, line, 'Takes the focus by itself', 'Screen readers jump there without reading what comes before.', 'Leave it out, unless this is a dialog.');
  }
  return tags.length;
}

const MAX_EACH = 60;
export async function health(files: SourceFile[]): Promise<Health> {
  const read: SourceFile[] = [];
  const structure = newStructure();
  const items: HealthItem[] = [];
  const looked = Object.fromEntries(CHECKS.map((c) => [c, 0])) as Record<Check, number>;
  const routes: Health['routes'] = [];
  const sayer = (check: Check): Say => (fileName, line, issue, why, fix) => {
    if (items.filter((i) => i.check === check).length < MAX_EACH && !items.some((i) => i.check === check && i.fileName === fileName && i.line === line && i.issue === issue)) items.push({ check, fileName, line, issue: issue.slice(0, 300), why, fix });
  };
  for (const file of files) {
    if (!hasGrammar(file.language) || file.language === 'html' || file.language === 'css') continue;
    const tree = await parse(file);
    // One tree at a time: together they can need gigabytes.
    try {
      const p = { file, root: tree.rootNode };
      readFile(file, p.root, structure);
      read.push(file);
      looked.types += types(p, sayer('types'));
      looked.errors += errors(p, sayer('errors'));
      looked.memory += memory(p, sayer('memory'));
      looked.api += api(p, sayer('api'), routes);
      looked.database += database(p, sayer('database'));
      looked.accessibility += accessibility(p, sayer('accessibility'));
    } finally { tree.delete(); }
  }
  looked.dead = dead(read, structure, sayer('dead'));
  const imports = importsOf(files);
  looked.circular = circular(files, imports, sayer('circular'));
  items.sort((a, b) => CHECKS.indexOf(a.check) - CHECKS.indexOf(b.check) || a.fileName.localeCompare(b.fileName) || a.line - b.line);
  return { items, looked, imports, routes };
}
