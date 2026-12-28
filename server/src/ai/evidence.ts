import type { Edit } from './types.ts';

const squash = (line: string) => line.trim().replace(/\s+/g, ' ');
// The prompt shows code as "12| code", and models sometimes copy the number too.
const unnumber = (text: string) => (text.split('\n').every((l) => !l.trim() || /^\s*\d+\| ?/.test(l)) ? text.replace(/^\s*\d+\| ?/gm, '') : text);

// Finds the quoted code in the file. Null means the quote is not there, so the claim has no proof.
export function locate(content: string, quote: string, nearLine: number): { line: number; text: string } | null {
  const wanted = unnumber(quote).split('\n').map(squash).filter(Boolean);
  if (!/\w.*\S.*\S|\S.*\w.*\S|\S.*\S.*\w/.test(wanted.join(' '))) return null; // "}" proves nothing
  const lines = content.split('\n');
  const rows = lines.map((l, i) => ({ text: squash(l), line: i + 1 })).filter((r) => r.text);
  const last = wanted.length - 1;
  const fits = (at: number) => wanted.every((w, i) => {
    const text = rows[at + i]?.text;
    if (text === undefined) return false;
    if (last === 0) return text.includes(w);
    return i === 0 ? text.endsWith(w) : i === last ? text.startsWith(w) : text === w;
  });
  let best: { line: number; end: number } | null = null;
  for (let at = 0; at + last < rows.length; at += 1) {
    if (fits(at) && (!best || Math.abs(rows[at].line - nearLine) < Math.abs(best.line - nearLine))) best = { line: rows[at].line, end: rows[at + last].line };
  }
  return best && { line: best.line, text: lines.slice(best.line - 1, Math.min(best.end, best.line + 11)).join('\n').slice(0, 1500) };
}

// Null unless every edit fits exactly one place and something really changes.
export function applyEdits(content: string, edits: Edit[]): string | null {
  let text = content;
  for (const edit of edits) {
    const find = text.includes(edit.find) ? edit.find : unnumber(edit.find);
    const replace = find === edit.find ? edit.replace : unnumber(edit.replace);
    const at = find.trim() ? text.indexOf(find) : -1;
    if (at < 0 || text.indexOf(find, at + 1) >= 0) return null;
    text = text.slice(0, at) + replace.replaceAll('\r\n', '\n') + text.slice(at + find.length);
  }
  return edits.length && text !== content ? text : null;
}
