// Changing code without surprises: what stands against deleting a function, and how to take a change
// back later.
import { isComment, lineOf, parse, hasGrammar, type Node } from './analysis/parse.ts';
import type { Report, SourceFile } from './analysis/types.ts';
import { applyEdits } from './ai/evidence.ts';
import type { Edit } from './ai/types.ts';
import { diffLines } from './diff.ts';
import { isProgram } from './languages.ts';

export type FileEdit = Edit & { fileName: string };

// The edits that turn "after" back into "before". Each takes along as many lines around it as it
// needs to be found in only one place, so it still works after other parts of the file have changed.
export function undoEdits(fileName: string, before: string, after: string): FileEdit[] {
  const a = before.split('\n');
  const b = after.split('\n');
  type Hunk = { a0: number; a1: number; b0: number; b1: number };
  const hunks: Hunk[] = [];
  let [i, j] = [0, 0];
  let open: Hunk | null = null;
  for (const p of diffLines(before, after)) {
    if (p.type === 'same') { i += p.lines.length; j += p.lines.length; open = null; continue; }
    if (!open) hunks.push(open = { a0: i, a1: i, b0: j, b1: j });
    if (p.type === 'out') open.a1 = i += p.lines.length; else open.b1 = j += p.lines.length;
  }
  const once = (h: Hunk) => { const s = b.slice(h.b0, h.b1).join('\n'); const at = s.trim() ? after.indexOf(s) : -1; return at >= 0 && after.indexOf(s, at + 1) < 0; };
  const out: Hunk[] = [];
  for (const h of hunks) {
    // One line around it always, so that a deleted part can be told where it was.
    for (let first = true; first || !once(h); first = false) {
      if (h.b0 === 0 && h.b1 === b.length) break;
      if (h.b0 > 0) { h.b0 -= 1; h.a0 -= 1; }
      if (h.b1 < b.length) { h.b1 += 1; h.a1 += 1; }
    }
    const last = out.at(-1);
    if (last && h.b0 <= last.b1) { last.a1 = Math.max(last.a1, h.a1); last.b1 = Math.max(last.b1, h.b1); } else out.push(h);
  }
  return out.map((h) => ({ fileName, find: b.slice(h.b0, h.b1).join('\n'), replace: a.slice(h.a0, h.a1).join('\n') }));
}

// The files after taking the edits back, or null when one of them no longer fits.
export function takeBack(files: Map<string, string>, edits: FileEdit[]): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const e of edits) {
    const content = out.get(e.fileName) ?? files.get(e.fileName) ?? '';
    // A version from before the change still has what would be put back. It must not get it twice.
    const next = content.includes(e.replace) && !e.find.includes(e.replace) ? null : applyEdits(content, [e]);
    if (next === null) return null;
    out.set(e.fileName, next);
  }
  return out.size ? out : null;
}

export type Evidence = {
  verdict: 'safe' | 'careful' | 'no';
  name: string; fileName: string; line: number; lines: number;
  callers: { name: string; fileName: string; line: number; sure: boolean }[];
  uses: { fileName: string; line: number; code: string; how: 'code' | 'text' | 'comment' }[];
  reasons: string[];
  code: string;
};

const FRAMEWORK = /^(main|init|setup|teardown|setUp|tearDown|handler|default|middleware|render|configure|run|index|create|update|destroy|up|down|constructor|toString|equals|hashCode|get|set)$/;

export async function removal(files: SourceFile[], report: Report, index: number): Promise<Evidence & { from: number; to: number }> {
  const fn = report.functions[index];
  const file = files.find((f) => f.fileName === fn.fileName)!;
  const short = fn.name.split('.').pop()!;
  const rows = file.content.split('\n');
  let [from, to] = [fn.line, fn.line + fn.lines - 1];
  // Decorators and the comment right above belong to it.
  while (from > 1 && /^\s*(@\w|\/\/|#(?!!)|\*|\/\*\*?|\*\/|\[\w+.*\]\s*$)/.test(rows[from - 2])) from -= 1;
  const head = rows.slice(from - 1, fn.line).join('\n');

  const callers = report.calls.filter((c) => c.to === index && c.from !== index).map((c) => { const f = report.functions[c.from]; return { name: f.name, fileName: f.fileName, line: f.line, sure: c.sure }; });
  const uses: Evidence['uses'] = [];
  const word = new RegExp(`(?<![\\p{L}\\p{N}_$])${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_$])`, 'u');
  for (const f of files) {
    if (!word.test(f.content)) continue;
    // Which of the places are only text or a comment. Without a grammar every place counts as code.
    const quiet = new Map<number, 'text' | 'comment'>();
    if (hasGrammar(f.language)) {
      const tree = await parse(f);
      const visit = (n: Node) => {
        const how = isComment(n) ? 'comment' : /string|template|char_literal/.test(n.type) && !/substitution|interpolation/.test(n.type) ? 'text' : null;
        if (how && word.test(n.text) && !n.namedChildren.some((c) => c && /substitution|interpolation/.test(c.type) && word.test(c.text))) {
          n.text.split('\n').forEach((l, i) => { if (word.test(l)) quiet.set(lineOf(n) + i, how); });
          return;
        }
        for (const c of n.namedChildren) if (c && word.test(c.text)) visit(c);
      };
      visit(tree.rootNode);
      tree.delete();
    }
    f.content.split('\n').forEach((l, i) => {
      const line = i + 1;
      if (!word.test(l) || (f === file && line >= from && line <= to)) return;
      uses.push({ fileName: f.fileName, line, code: l.trim().slice(0, 160), how: f.language === 'docs' ? 'comment' : quiet.get(line) ?? 'code' });
    });
  }
  const inCode = uses.filter((u) => u.how === 'code');
  const namesakes = report.functions.filter((f, i) => i !== index && f.name.split('.').pop() === short);
  const warn: string[] = [];
  if (/\bexport\b|\bpublic\b|\bpub\b|\bopen\b/.test(head) || (file.language === 'go' && /^[A-Z]/.test(short)) || new RegExp(`(module\\.)?exports\\b.*\\b${short.replace(/\$/g, '\\$')}\\b|__all__`).test(file.content)) warn.push('It can be used from outside its file. If this is a library, or you did not send every file, somebody may need it.');
  if (/^\s*(@\w|\[\w)/m.test(head)) warn.push('It is marked for a framework, which may call it without its name appearing anywhere.');
  if (fn.name.includes('.')) warn.push('It is a method. Something may call it through a parent class or an interface.');
  if (FRAMEWORK.test(short) || /^(__\w+__|test_?\w*|on[A-Z]\w*)$/.test(short)) warn.push(`Frameworks and tools often look for a function called ${short}.`);
  if (uses.some((u) => u.how === 'text')) warn.push('Its name appears inside a text, which may be used to look it up.');
  if (namesakes.length) warn.push(`${namesakes.length === 1 ? 'Another function has' : `${namesakes.length} other functions have`} the same name, so some places may belong to ${namesakes.length === 1 ? 'that one' : 'those'}.`);
  const used = callers.some((c) => c.sure) || fn.runsOnLoad || (inCode.length > 0 && !namesakes.length);
  const reasons = [
    ...(callers.length ? [`${callers.length} ${callers.length === 1 ? 'function calls' : 'functions call'} it${callers.some((c) => c.sure) ? '' : ', going by the name'}.`] : ['No function in these files calls it.']),
    ...(fn.runsOnLoad ? ['It runs when its file is loaded.'] : []),
    ...(inCode.length ? [`Its name appears in ${inCode.length} other ${inCode.length === 1 ? 'line' : 'lines'} of code.`] : ['Its name appears nowhere else in the code.']),
    ...warn,
  ];
  return { verdict: used ? 'no' : warn.length || callers.length || inCode.length ? 'careful' : 'safe', name: fn.name, fileName: fn.fileName, line: fn.line, lines: fn.lines, callers: callers.slice(0, 20), uses: uses.slice(0, 40), reasons, code: rows.slice(from - 1, to).join('\n').slice(0, 20_000), from, to };
}

// Null when the function shares a line with something else, so cutting whole lines would hurt it.
export function without(file: SourceFile, report: Report, index: number, from: number, to: number): string | null {
  const fn = report.functions[index];
  const rows = file.content.split('\n');
  const short = fn.name.split('.').pop()!;
  if (!isProgram(file.language) || !rows[fn.line - 1].includes(short)) return null;
  const begins = /^\s*(?:pub\([^)]*\)\s+)?(?:[\w<>[\],.&*:?]+\s+)*(?:\([^)]*\)\s*)?[\w$:~]+\s*[<(=:]/;
  // Another function that begins or ends on one of its lines.
  const shares = report.functions.some((f, i) => i !== index && f.fileName === fn.fileName && f.line <= to && f.line + f.lines - 1 >= from && !(f.line > fn.line && f.line + f.lines - 1 <= to) && !(f.line < from && f.line + f.lines - 1 > to));
  if (!begins.test(rows[fn.line - 1]) || shares) return null;
  const left = [...rows.slice(0, from - 1), ...rows.slice(to)];
  // Two empty lines in a row would remain where it was.
  if (left[from - 2]?.trim() === '' && (left[from - 1] ?? '').trim() === '') left.splice(from - 1, 1);
  return left.join('\n');
}
