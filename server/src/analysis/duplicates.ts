// Finds copied code: the same run of tokens in two places, whatever the spacing or comments.
import { isComment, type Node } from './parse.ts';

const WINDOW = 50; // tokens: shorter repeats are usually just how the language looks
const MIN_LINES = 6;
const BASE = 16777619;

export type Tokens = { fileName: string; family: string; ids: number[]; rows: number[] };
export type Duplicate = { fileName: string; line: number; lines: number; copyOf: { fileName: string; line: number } };

export function readTokens(fileName: string, family: string, root: Node, seen: Map<string, number>): Tokens {
  const out: Tokens = { fileName, family, ids: [], rows: [] };
  const visit = (node: Node) => {
    // Every file starts with similar imports; that is not copied code.
    if (isComment(node) || /^(import_|preproc_include|package_declaration)/.test(node.type)) return;
    if (node.childCount > 0) {
      for (const child of node.children) if (child) visit(child);
    } else if (node.text.trim()) {
      if (!seen.has(node.text)) seen.set(node.text, seen.size + 1);
      out.ids.push(seen.get(node.text)!);
      out.rows.push(node.startPosition.row);
    }
  };
  visit(root);
  return out;
}

export function findDuplicates(files: Tokens[]): Duplicate[] {
  const found: Duplicate[] = [];
  let drop = 1;
  for (let i = 0; i < WINDOW; i += 1) drop = Math.imul(drop, BASE);

  for (const family of new Set(files.map((f) => f.family))) {
    const first = new Map<number, { file: Tokens; at: number }>();
    for (const file of files.filter((f) => f.family === family)) {
      const { ids, rows } = file;
      let hash = 0;
      let skipTo = 0;
      for (let end = 0; end < ids.length; end += 1) {
        hash = (Math.imul(hash, BASE) + ids[end]) | 0;
        if (end >= WINDOW) hash = (hash - Math.imul(ids[end - WINDOW], drop)) | 0;
        const at = end - WINDOW + 1;
        if (at < skipTo) continue;
        const old = first.get(hash);
        if (!old) { first.set(hash, { file, at }); continue; }
        // The hash only suggests a match; count the tokens that really are equal.
        const room = old.file === file ? at - old.at : Infinity;
        let n = 0;
        while (n < room && at + n < ids.length && old.at + n < old.file.ids.length && ids[at + n] === old.file.ids[old.at + n]) n += 1;
        if (n < WINDOW) continue;
        const lines = rows[at + n - 1] - rows[at] + 1;
        if (lines >= MIN_LINES) {
          found.push({ fileName: file.fileName, line: rows[at] + 1, lines, copyOf: { fileName: old.file.fileName, line: old.file.rows[old.at] + 1 } });
          skipTo = at + n;
        } else skipTo = at + n - WINDOW + 1; // long but on few lines: do not measure the same run again
      }
    }
  }
  return found;
}
