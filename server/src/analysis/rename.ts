// Changes names everywhere they are used, and nowhere else. JavaScript and TypeScript are renamed by
// TypeScript itself, which knows what each name belongs to. Python has no such helper here, so only
// what can be told apart for sure is changed, and the rest is refused with the reason.
import ts from 'typescript';
import { find, parse, type Node } from './parse.ts';
import type { SourceFile } from './types.ts';

export type Wish = { fileName: string; line: number; old: string; new: string };
export type Renamed = { files: { fileName: string; content: string }[]; done: (Wish & { places: number })[]; refused: (Wish & { why: string })[] };

const JS = (f: SourceFile) => f.language === 'javascript' || f.language === 'typescript';
const word = (s: string) => new RegExp(`(?<![\\p{L}\\p{N}_$])${s.replace(/\$/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'gu');
const RESERVED = new Set('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static await async of and as assert def del elif except from global is lambda None nonlocal not or pass raise True False match self cls print len list dict set str int float input id type sum min max'.split(' '));
type Spot = { fileName: string; from: number; to: number; text: string };

function put(files: Map<string, string>, spots: Spot[]) {
  for (const s of spots.toSorted((a, b) => b.from - a.from)) { const c = files.get(s.fileName)!; files.set(s.fileName, c.slice(0, s.from) + s.text + c.slice(s.to)); }
}
const start = (content: string, line: number) => { let at = 0; for (let n = 1; n < line; n += 1) at = content.indexOf('\n', at) + 1; return at; };

function inJavaScript(files: Map<string, string>, wish: Wish): Spot[] | string {
  const names = new Map([...files.keys()].map((n) => [`/${n}`, n]));
  const host: ts.LanguageServiceHost = {
    getCompilationSettings: () => ({ allowJs: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.Preserve, noLib: true, allowImportingTsExtensions: true, noEmit: true }),
    getScriptFileNames: () => [...names.keys()], getScriptVersion: () => '1', getCurrentDirectory: () => '/', getDefaultLibFileName: () => 'lib.d.ts',
    getScriptSnapshot: (n) => (names.has(n) ? ts.ScriptSnapshot.fromString(files.get(names.get(n)!)!) : undefined),
    fileExists: (n) => names.has(n), readFile: (n) => (names.has(n) ? files.get(names.get(n)!) : undefined), directoryExists: () => true, getDirectories: () => [],
  };
  const service = ts.createLanguageService(host);
  try {
    const content = files.get(wish.fileName)!;
    const from = start(content, wish.line);
    const line = content.slice(from).split('\n')[0];
    for (const m of line.matchAll(word(wish.old))) {
      const at = from + m.index;
      const can = service.getRenameInfo(`/${wish.fileName}`, at, {});
      const all = can.canRename ? service.findRenameLocations(`/${wish.fileName}`, at, false, false, { providePrefixAndSuffixTextForRename: true }) : undefined;
      if (!all?.length) continue;
      // The new name must not mean something else in any place where it will stand.
      for (const l of all) {
        const other = files.get(names.get(l.fileName)!)!;
        if (word(wish.new).test(other)) return `${names.get(l.fileName)} already uses the name ${wish.new}`;
      }
      return all.map((l) => ({ fileName: names.get(l.fileName)!, from: l.textSpan.start, to: l.textSpan.start + l.textSpan.length, text: `${l.prefixText ?? ''}${wish.new}${l.suffixText ?? ''}` }));
    }
    return 'the name cannot be followed safely from there';
  } finally { service.dispose(); }
}

async function inPython(files: Map<string, string>, wish: Wish): Promise<Spot[] | string> {
  const tree = await parse({ fileName: wish.fileName, language: 'python', content: files.get(wish.fileName)! });
  try {
    const all = find(tree.rootNode, 'identifier').filter((n) => n.text === wish.old);
    const here = all.find((n) => n.startPosition.row + 1 === wish.line);
    if (!here) return 'the name is not on that line';
    if (word(wish.new).test(files.get(wish.fileName)!)) return `${wish.fileName} already uses the name ${wish.new}`;
    const attribute = (n: Node) => n.parent?.type === 'attribute' && n.parent.childForFieldName('attribute')?.id === n.id;
    const keyword = (n: Node) => n.parent?.type === 'keyword_argument' && n.parent.childForFieldName('name')?.id === n.id;
    if (attribute(here)) return 'it is a field of an object, and other objects may have a field with the same name';
    const around = (n: Node) => { for (let p = n.parent; p; p = p.parent) if (p.type === 'function_definition' || p.type === 'lambda') return p; return null; };
    const defined = here.parent && /^(function_definition|class_definition)$/.test(here.parent.type) && here.parent.childForFieldName('name')?.id === here.id;
    const scope = defined ? around(here.parent!) : around(here);
    const inClass = defined && here.parent!.parent?.parent?.type === 'class_definition';
    if (inClass) return 'it is a method, and calls to it cannot be told apart from methods of other classes';
    const parameter = scope && scope.childForFieldName('parameters') && here.startIndex < scope.childForFieldName('parameters')!.endIndex && here.startIndex > scope.childForFieldName('parameters')!.startIndex;
    // f(old=1) from anywhere would stop working.
    if (parameter && [...files.values()].some((c) => new RegExp(`[(,]\\s*${wish.old}\\s*=[^=]`).test(c.replace(scope.childForFieldName('parameters')!.text, '')))) return 'callers may pass it by its name';
    // Seen from other files, or as a name inside a text: too many ways to miss one.
    const others = [...files].filter(([n, c]) => n !== wish.fileName && n.endsWith('.py') && word(wish.old).test(c));
    if (!scope && others.length) return `${others[0][0]} uses the name too`;
    if (!scope && /\b(getattr|globals|locals|__all__)\b/.test(files.get(wish.fileName)!)) return 'this file looks names up as text';
    const spots = all.filter((n) => !attribute(n) && !keyword(n) && (!scope || (n.startIndex >= scope.startIndex && n.endIndex <= scope.endIndex)));
    return spots.map((n) => ({ fileName: wish.fileName, from: n.startIndex, to: n.endIndex, text: wish.new }));
  } finally { tree.delete(); }
}

export async function rename(files: SourceFile[], wishes: Wish[]): Promise<Renamed> {
  const js = new Map(files.filter(JS).map((f) => [f.fileName, f.content]));
  const python = new Map(files.filter((f) => f.language === 'python').map((f) => [f.fileName, f.content]));
  const out: Renamed = { files: [], done: [], refused: [] };
  for (const wish of wishes) {
    const set = js.has(wish.fileName) ? js : python.has(wish.fileName) ? python : null;
    const spots = !set ? 'names can be changed safely only in JavaScript, TypeScript and Python' : RESERVED.has(wish.new) ? `${wish.new} already means something in the language` : set === js ? inJavaScript(js, wish) : await inPython(python, wish);
    if (typeof spots === 'string') { out.refused.push({ ...wish, why: spots }); continue; }
    put(set!, spots);
    out.done.push({ ...wish, places: spots.length });
  }
  out.files = files.flatMap((f) => { const now = js.get(f.fileName) ?? python.get(f.fileName); return now !== undefined && now !== f.content ? [{ fileName: f.fileName, content: now }] : []; });
  return out;
}
