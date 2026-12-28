// Compares the imports of a project with the layers its author chose: what is on top may use what
// is below it, never the other way round.
import { importsOf } from './health.ts';
import { isProgram } from '../languages.ts';
import type { SourceFile } from './types.ts';

export type Layer = { name: string; match: string[] }; // names of folders or files, or a path with *
export type Structure = { layers: Layer[]; skip: boolean }; // skip: may a layer reach past the one below it
export type Broken = { fileName: string; line: number; code: string; from: string; to: string; target: string; why: 'up' | 'skip' };
export type LayerReport = {
  layers: { name: string; files: string[] }[]; outside: string[];
  arrows: { from: number; to: number; count: number; ok: boolean }[]; broken: Broken[]; imports: number;
};

const KNOWN: Layer[] = [
  { name: 'Screens and routes', match: ['pages', 'app', 'routes', 'routers', 'controllers', 'controller', 'views', 'screens', 'components', 'handlers', 'api', 'ui'] },
  { name: 'Rules of the program', match: ['services', 'service', 'usecases', 'domain', 'logic', 'core', 'features'] },
  { name: 'Data', match: ['models', 'model', 'repositories', 'repository', 'db', 'database', 'dao', 'data', 'entities', 'store', 'stores'] },
  { name: 'Shared helpers', match: ['utils', 'util', 'helpers', 'lib', 'common', 'shared', 'config', 'types'] },
];

const words = (path: string) => path.split('/').map((p) => p.replace(/\.[^.]*$/, '').toLowerCase());
function fits(path: string, pattern: string): boolean {
  const p = pattern.trim().toLowerCase().replace(/^\.?\/|\/$/g, '');
  if (!p) return false;
  if (!p.includes('*') && !p.includes('/') && !p.includes('.')) return words(path).includes(p);
  const test = p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`(^|/)${test}(/|$)`).test(path.toLowerCase());
}
// The innermost folder decides: app/services/user.py is a service, not a part of the app.
function layerOf(path: string, layers: Layer[]): number {
  let [best, depth] = [-1, -1];
  layers.forEach((l, i) => l.match.forEach((m) => {
    if (!fits(path, m)) return;
    const at = m.includes('/') || m.includes('*') || m.includes('.') ? 1000 + m.length : words(path).lastIndexOf(m.trim().toLowerCase());
    if (at > depth) [best, depth] = [i, at];
  }));
  return best;
}

// What the names of the folders suggest, to start from.
export function guess(files: SourceFile[]): Structure {
  const code = files.filter((f) => isProgram(f.language));
  const seen = new Set(code.flatMap((f) => words(f.fileName)));
  const layers = KNOWN.map((l) => ({ ...l, match: l.match.filter((m) => seen.has(m)) })).filter((l) => l.match.length);
  return { layers, skip: true };
}

// importsOf knows JavaScript and Python. These languages name their files in other ways.
function moreImports(files: SourceFile[]): { from: string; to: string }[] {
  const found: { from: string; to: string }[] = [];
  const names = files.map((f) => f.fileName);
  for (const f of files) {
    const add = (to: string | undefined) => { if (to && to !== f.fileName && !found.some((x) => x.from === f.fileName && x.to === to)) found.push({ from: f.fileName, to }); };
    if (f.language === 'java' || f.language === 'kotlin') for (const m of f.content.matchAll(/^\s*import\s+(?:static\s+)?([\w.]+)/gm)) { const path = m[1].replaceAll('.', '/'); add(names.find((n) => n.replace(/\.(java|kts?)$/, '').endsWith(path)) ?? names.find((n) => n.replace(/\.(java|kts?)$/, '').endsWith(path.replace(/\/\w+$/, '')) && path.includes('/'))); }
    if (f.language === 'cpp') for (const m of f.content.matchAll(/^\s*#include\s+"([^"]+)"/gm)) { const path = m[1].replace(/^(?:\.\.?\/)+/, ''); add(names.find((n) => n === path || n.endsWith(`/${path}`))); }
    if (f.language === 'go') for (const m of f.content.matchAll(/^\s*(?:import\s+)?(?:\w+\s+)?"([\w./-]+\/[\w-]+)"\s*$/gm)) { const parts = m[1].split('/'); const to = names.filter((n) => { const folder = n.split('/').slice(0, -1).join('/'); return folder && (m[1] === folder || m[1].endsWith(`/${folder}`)) && parts.length > 1; }); add(to[0]); }
    if (f.language === 'php') for (const m of f.content.matchAll(/^\s*use\s+([\w\\]+)/gm)) { const tail = m[1].split('\\').slice(-2).join('/').toLowerCase(); add(names.find((n) => n.replace(/\.php$/, '').toLowerCase().endsWith(tail))); }
  }
  return found;
}

export function checkLayers(files: SourceFile[], { layers, skip }: Structure): LayerReport {
  const code = files.filter((f) => isProgram(f.language));
  const at = new Map(code.map((f) => [f.fileName, layerOf(f.fileName, layers)]));
  const all = [...importsOf(code), ...moreImports(code)];
  const arrows = new Map<string, { from: number; to: number; count: number; ok: boolean }>();
  const broken: Broken[] = [];
  for (const { from, to } of all) {
    const [a, b] = [at.get(from) ?? -1, at.get(to) ?? -1];
    if (a < 0 || b < 0 || a === b) continue;
    const why = b < a ? 'up' as const : !skip && b > a + 1 ? 'skip' as const : null;
    const key = `${a} ${b}`;
    const arrow = arrows.get(key) ?? { from: a, to: b, count: 0, ok: why === null };
    arrow.count += 1;
    arrows.set(key, arrow);
    if (!why) continue;
    const lines = code.find((f) => f.fileName === from)!.content.split('\n');
    const word = to.split('/').pop()!.replace(/\.[^.]*$/, '');
    const name = /^(index|__init__|main|mod)$/.test(word) ? to.split('/').at(-2) ?? word : word;
    const line = lines.findIndex((l) => /\b(import|from|require|include|use)\b|^\s*"/.test(l) && l.toLowerCase().includes(name.toLowerCase()));
    broken.push({ fileName: from, line: line < 0 ? 1 : line + 1, code: (lines[Math.max(0, line)] ?? '').trim().slice(0, 200), from: layers[a].name, to: layers[b].name, target: to, why });
  }
  return {
    layers: layers.map((l, i) => ({ name: l.name, files: code.filter((f) => at.get(f.fileName) === i).map((f) => f.fileName) })),
    outside: code.filter((f) => at.get(f.fileName) === -1).map((f) => f.fileName),
    arrows: [...arrows.values()], broken: broken.sort((x, y) => x.fileName.localeCompare(y.fileName) || x.line - y.line).slice(0, 200), imports: all.length,
  };
}
