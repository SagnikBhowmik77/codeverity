// The quick look just before a deadline: not "is this good code", but "can I hand this in".
import { isProgram } from '../languages.ts';
import type { MaskedSecret } from '../reviews.ts';
import type { Analysis, SourceFile } from './types.ts';

export type Place = { fileName: string; line: number; text: string };
export type QuickCheck = { id: string; title: string; status: 'bad' | 'look' | 'ok'; note: string; places: Place[]; more: number };

const LISTED = 8;
const lines = (files: SourceFile[], test: RegExp, only: (f: SourceFile) => boolean = () => true): Place[] => files.filter(only).flatMap((f) => f.content.split('\n').flatMap((l, i) => (test.test(l) ? [{ fileName: f.fileName, line: i + 1, text: l.trim().slice(0, 160) }] : [])));
const ENDINGS = ['', '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs', '.json', '.d.ts', '/index.js', '/index.ts', '/index.jsx', '/index.tsx'];

// Files that the code loads, but that are not here.
function lost(files: SourceFile[]): Place[] {
  const names = new Set(files.map((f) => f.fileName));
  return files.filter((f) => f.language === 'javascript' || f.language === 'typescript').flatMap((f) => f.content.split('\n').flatMap((l, i) => {
    if (/^\s*(?:\/\/|\*)/.test(l)) return [];
    const path = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'](\.{1,2}\/[^"'?]+)["']/.exec(l)?.[1];
    // A picture or style sheet cannot be sent here, so its absence says nothing.
    if (!path || (/\.\w+$/.test(path) && !/\.([cm]?[jt]sx?|json)$/.test(path))) return [];
    const at = f.fileName.split('/').slice(0, -1);
    for (const p of path.split('/')) { if (p === '..') { if (!at.length) return []; at.pop(); } else if (p !== '.') at.push(p); }
    const base = at.join('/');
    return ENDINGS.some((e) => names.has(base + e) || names.has(base.replace(/\.[cm]?jsx?$/, '') + e)) ? [] : [{ fileName: f.fileName, line: i + 1, text: `${path} was not sent` }];
  }));
}

export function quickCheck(files: SourceFile[], { findings }: Analysis, secrets: MaskedSecret[], wanted: string[]): QuickCheck[] {
  const code = files.filter((f) => isProgram(f.language) || f.language === 'shell');
  const program = (f: SourceFile) => code.includes(f);
  const checks: QuickCheck[] = [];
  const add = (id: string, title: string, fine: string, status: 'bad' | 'look', note: string, places: Place[]) => checks.push(places.length ? { id, title, status, note, places: places.slice(0, LISTED), more: Math.max(0, places.length - LISTED) } : { id, title: fine, status: 'ok', note: '', places: [], more: 0 });
  const found = (keep: (f: Analysis['findings'][number]) => boolean) => findings.filter(keep).map((f) => ({ fileName: f.fileName, line: f.line ?? 1, text: f.issue }));

  if (wanted.length) {
    const has = (w: string) => files.some((f) => f.fileName.toLowerCase() === w.toLowerCase() || f.fileName.toLowerCase().endsWith(`/${w.toLowerCase()}`));
    add('files', 'A file you have to hand in is missing', 'Every file you named is here', 'bad', 'Check the names too: capital letters and endings often matter.', wanted.filter((w) => !has(w)).map((w) => ({ fileName: w, line: 0, text: 'not here' })));
  }
  const syntax = (f: Analysis['findings'][number]) => f.category === 'syntax' && f.severity === 'critical';
  add('starts', 'Code that cannot start', 'Every file can be read without a syntax error', 'bad', 'A program with a syntax error gets no marks for anything else.', found(syntax));
  add('marks', 'Left over from a merge', 'Nothing left over from a merge', 'bad', 'Git left these lines. The program cannot start with them.', lines(files, /^(?:<{7}|>{7}) |^={7}$/, (f) => f.language !== 'docs'));
  add('lost', 'Files the code needs, but that are not here', 'No missing files among the ones your code loads', 'bad', 'It works on your computer and fails on theirs.', lost(files));
  add('secrets', 'A password or key in the code', 'No passwords or keys found', 'bad', 'Whoever gets your files can use it. Take it out, and change it if you have shared the code before.', secrets.map((s) => ({ fileName: s.fileName, line: s.line, text: s.kind })));
  add('serious', 'Serious problems', 'No serious problems found by the automatic checks', 'bad', 'Fix these first if you have only a few minutes.', found((f) => !syntax(f) && (f.severity === 'critical' || f.severity === 'high') && f.issue.indexOf('written in the code') < 0));
  add('paths', 'Paths that exist only on your computer', 'No paths from your own computer', 'bad', 'Use a path that starts at the program, such as data/input.csv.', lines(files, /["'`](?:[A-Za-z]:[\\/]{1,2}(?:Users|Documents|Desktop|[\w ]+[\\/])|\/(?:home|Users)\/\w+)/, program));
  add('stops', 'Stops for the debugger', 'No forgotten stops for the debugger', 'bad', 'The program waits here, and nobody knows why.', lines(files, /^\s*debugger\s*;?\s*$|\bpdb\.set_trace\s*\(|^\s*breakpoint\s*\(\s*\)|\bbinding\.pry\b/, program));
  add('prints', 'Printing for debugging', 'No leftover debug printing', 'look', 'Fine if it is meant to be seen. Take out what you only used to look for a mistake.', lines(files, /\bconsole\.(?:log|debug|dir)\s*\(|\bvar_dump\s*\(|\bprint(?:ln)?!?\s*\(\s*(?:f?["'](?:here|test|debug|aaa|xxx|\d+)\b)/i, program));
  add('unfinished', 'Not finished yet', 'No notes about unfinished work', 'look', 'Finish it or take the note out. Markers read these first.', lines(files, /(?:\/\/|#|\/\*|<!--|--|;)\s*(?:TODO|FIXME|XXX|HACK)\b|\bNotImplementedError\b|\bthrow new (?:Error|UnsupportedOperationException)\(\s*["'](?:not implemented|todo)/i));
  add('readme', 'No README', 'There is a README', 'look', 'Three lines are enough: what it does, how to start it, and what it needs.', files.some((f) => /(?:^|\/)readme(?:\.\w+)?$/i.test(f.fileName)) ? [] : [{ fileName: 'README.md', line: 0, text: 'not here' }]);
  const order = ['bad', 'look', 'ok'];
  return checks.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
}
