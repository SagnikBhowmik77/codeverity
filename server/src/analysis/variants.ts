// Plants small mistakes in a file, one at a time, to see whether its tests notice them.
import { find, lineOf, parse, type Node } from './parse.ts';
import type { SourceFile } from './types.ts';

export type Mutant = { line: number; before: string; after: string; content: string };

const SWAP: Record<string, string> = {
  '+': '-', '-': '+', '*': '/', '/': '*', '//': '*', '%': '*',
  '+=': '-=', '-=': '+=', '*=': '/=',
  '<': '<=', '<=': '<', '>': '>=', '>=': '>', '==': '!=', '!=': '==', '===': '!==', '!==': '===',
  '&&': '||', '||': '&&', and: 'or', or: 'and',
  true: 'false', false: 'true', True: 'False', False: 'True',
};
const JOINING = /^(binary_expression|binary_operator|comparison_operator|boolean_operator|augmented_assignment|augmented_assignment_expression)$/;
const FUNCTIONS = /^(function_declaration|function_expression|arrow_function|method_definition|generator_function_declaration|function_definition)$/;
const MAX = 20;

const inFunction = (n: Node) => { for (let p = n.parent; p; p = p.parent) if (FUNCTIONS.test(p.type)) return true; return false; };

export async function mutants(file: SourceFile): Promise<Mutant[]> {
  const tree = await parse(file);
  try {
    const lines = file.content.split('\n');
    const all: { at: number; end: number; to: string; line: number }[] = [];
    const visit = (n: Node) => {
      if (/string|comment|type_annotation|jsx/.test(n.type)) return;
      // Text cannot be subtracted: that would stop the program for sure and says nothing about the tests.
      const joinsText = n.type === '+' && n.parent?.children.some((c) => c && (/string/.test(c.type) || c.children.some((x) => x && /string/.test(x.type))));
      const swap = joinsText ? undefined : SWAP[n.type];
      if (swap && n.childCount === 0 && (JOINING.test(n.parent?.type ?? '') || /^(true|false)$/i.test(n.type)) && inFunction(n)) all.push({ at: n.startIndex, end: n.endIndex, to: swap, line: lineOf(n) });
      else if (/^(number|integer)$/.test(n.type) && /^\d{1,6}$/.test(n.text) && inFunction(n)) all.push({ at: n.startIndex, end: n.endIndex, to: String(Number(n.text) + 1), line: lineOf(n) });
      for (const c of n.children) if (c) visit(c);
    };
    visit(tree.rootNode);
    for (const r of find(tree.rootNode, 'return_statement')) {
      const value = r.namedChildren[0];
      if (value && !/^(null|None|undefined)$/.test(value.text) && inFunction(r)) all.push({ at: value.startIndex, end: value.endIndex, to: file.language === 'python' ? 'None' : 'null', line: lineOf(value) });
    }
    all.sort((a, b) => a.at - b.at || a.end - b.end);
    // Spread over the whole file when there are too many.
    const step = Math.max(1, all.length / MAX);
    const chosen = Array.from({ length: Math.min(MAX, all.length) }, (_, i) => all[Math.floor(i * step)]);
    return chosen.map(({ at, end, to, line }) => {
      const content = file.content.slice(0, at) + to + file.content.slice(end);
      return { line, before: lines[line - 1].trim().slice(0, 200), after: content.split('\n')[line - 1].trim().slice(0, 200), content };
    });
  } finally { tree.delete(); }
}
