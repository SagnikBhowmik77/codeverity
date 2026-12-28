import { fileURLToPath } from 'node:url';
import { Language as Grammar, Parser, type Node, type Tree } from 'web-tree-sitter';
import type { SourceFile } from './types.ts';

export type { Node, Tree };

let ready: Promise<void> | undefined;
const parsers = new Map<string, Promise<Parser>>();

async function load(name: string): Promise<Parser> {
  await (ready ??= Parser.init());
  const grammar = await Grammar.load(fileURLToPath(new URL(`../../grammars/tree-sitter-${name}.wasm`, import.meta.url)));
  return new Parser().setLanguage(grammar);
}

export const hasGrammar = (l: SourceFile['language']) => !['sql', 'docker', 'config', 'docs', 'shell'].includes(l);

// The caller must delete() the tree: it lives outside JavaScript's memory.
export async function parse(file: SourceFile): Promise<Tree> {
  const name = /\.tsx$/i.test(file.fileName) ? 'tsx' : file.language;
  if (!parsers.has(name)) parsers.set(name, load(name));
  const tree = (await parsers.get(name)!).parse(file.content);
  if (!tree) throw new Error('no syntax tree');
  return tree;
}

export const lineOf = (node: Node) => node.startPosition.row + 1;
export const isComment = (node: Node) => node.type.endsWith('comment');
export const find = (node: Node, ...types: string[]): Node[] => node.descendantsOfType(types).filter((n): n is Node => n !== null);
