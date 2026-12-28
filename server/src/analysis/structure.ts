// Reads the shape of each file: lines, functions, classes, complexity, and who calls whom.
import type { Language } from '../languages.ts';
import { isComment, lineOf, type Node } from './parse.ts';
import type { Call, FileMetrics, FunctionInfo, SourceFile } from './types.ts';

type Shape = { functions: string[]; classes: string[]; branches: string[]; nests: string[]; calls: string[] };
const JS: Shape = {
  functions: ['function_declaration', 'generator_function_declaration', 'function_expression', 'generator_function', 'arrow_function', 'method_definition'],
  classes: ['class_declaration', 'class', 'abstract_class_declaration'],
  branches: ['if_statement', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'switch_case', 'catch_clause', 'ternary_expression'],
  nests: ['if_statement', 'for_statement', 'for_in_statement', 'while_statement', 'do_statement', 'switch_statement', 'try_statement'],
  calls: ['call_expression', 'new_expression', 'jsx_opening_element', 'jsx_self_closing_element'],
};
const NONE: Shape = { functions: [], classes: [], branches: [], nests: [], calls: [] };
const SHAPES: Record<Language, Shape> = {
  javascript: JS,
  typescript: JS,
  python: {
    functions: ['function_definition'],
    classes: ['class_definition'],
    branches: ['if_statement', 'elif_clause', 'for_statement', 'while_statement', 'except_clause', 'conditional_expression', 'boolean_operator', 'if_clause', 'for_in_clause', 'case_clause'],
    nests: ['if_statement', 'for_statement', 'while_statement', 'try_statement', 'with_statement', 'match_statement'],
    calls: ['call'],
  },
  java: {
    functions: ['method_declaration', 'constructor_declaration', 'compact_constructor_declaration'],
    classes: ['class_declaration', 'enum_declaration', 'record_declaration', 'interface_declaration'],
    branches: ['if_statement', 'for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement', 'switch_label', 'catch_clause', 'ternary_expression'],
    nests: ['if_statement', 'for_statement', 'enhanced_for_statement', 'while_statement', 'do_statement', 'switch_expression', 'try_statement', 'try_with_resources_statement'],
    calls: ['method_invocation', 'object_creation_expression'],
  },
  cpp: {
    functions: ['function_definition'],
    classes: ['class_specifier', 'struct_specifier'],
    branches: ['if_statement', 'for_statement', 'for_range_loop', 'while_statement', 'do_statement', 'case_statement', 'catch_clause', 'conditional_expression'],
    nests: ['if_statement', 'for_statement', 'for_range_loop', 'while_statement', 'do_statement', 'switch_statement', 'try_statement'],
    calls: ['call_expression', 'new_expression'],
  },
  go: {
    functions: ['function_declaration', 'method_declaration', 'func_literal'],
    classes: ['type_spec'],
    branches: ['if_statement', 'for_statement', 'expression_case', 'type_case', 'communication_case'],
    nests: ['if_statement', 'for_statement', 'expression_switch_statement', 'type_switch_statement', 'select_statement'],
    calls: ['call_expression'],
  },
  rust: {
    functions: ['function_item'],
    classes: ['struct_item', 'enum_item', 'trait_item', 'impl_item'],
    branches: ['if_expression', 'for_expression', 'while_expression', 'loop_expression', 'match_arm', 'try_expression'],
    nests: ['if_expression', 'for_expression', 'while_expression', 'loop_expression', 'match_expression'],
    calls: ['call_expression'],
  },
  csharp: {
    functions: ['method_declaration', 'constructor_declaration', 'local_function_statement'],
    classes: ['class_declaration', 'struct_declaration', 'interface_declaration', 'record_declaration', 'enum_declaration'],
    branches: ['if_statement', 'for_statement', 'foreach_statement', 'while_statement', 'do_statement', 'switch_section', 'catch_clause', 'conditional_expression', 'switch_expression_arm'],
    nests: ['if_statement', 'for_statement', 'foreach_statement', 'while_statement', 'do_statement', 'switch_statement', 'try_statement'],
    calls: ['invocation_expression', 'object_creation_expression'],
  },
  php: {
    functions: ['function_definition', 'method_declaration'],
    classes: ['class_declaration', 'interface_declaration', 'trait_declaration', 'enum_declaration'],
    branches: ['if_statement', 'else_if_clause', 'for_statement', 'foreach_statement', 'while_statement', 'do_statement', 'case_statement', 'catch_clause', 'conditional_expression', 'match_conditional_expression'],
    nests: ['if_statement', 'for_statement', 'foreach_statement', 'while_statement', 'do_statement', 'switch_statement', 'try_statement'],
    calls: ['function_call_expression', 'member_call_expression', 'nullsafe_member_call_expression', 'scoped_call_expression', 'object_creation_expression'],
  },
  kotlin: {
    functions: ['function_declaration'],
    classes: ['class_declaration', 'object_declaration'],
    branches: ['if_expression', 'for_statement', 'while_statement', 'do_while_statement', 'when_entry', 'catch_block'],
    nests: ['if_expression', 'for_statement', 'while_statement', 'do_while_statement', 'when_expression', 'try_expression'],
    calls: ['call_expression'],
  },
  swift: {
    functions: ['function_declaration', 'init_declaration'],
    classes: ['class_declaration', 'protocol_declaration'],
    branches: ['if_statement', 'guard_statement', 'for_statement', 'while_statement', 'repeat_while_statement', 'switch_entry', 'catch_block', 'ternary_expression', 'conjunction_expression', 'disjunction_expression'],
    nests: ['if_statement', 'for_statement', 'while_statement', 'repeat_while_statement', 'switch_statement', 'do_statement'],
    calls: ['call_expression'],
  },
  ...Object.fromEntries((['sql', 'html', 'css', 'docker', 'config', 'docs', 'shell'] as const).map((l) => [l, NONE])) as Record<'sql' | 'html' | 'css' | 'docker' | 'config' | 'docs' | 'shell', Shape>,
};
const SETS = Object.fromEntries(
  Object.entries(SHAPES).map(([l, s]) => [l, Object.fromEntries(Object.entries(s).map(([k, v]) => [k, new Set(v)]))]),
) as Record<Language, Record<keyof Shape, Set<string>>>;

type Fn = FunctionInfo & { short: string; owner: string | null; family: string };
type RawCall = { scoped?: boolean; from: number; owner: string | null; fileName: string; family: string; name: string; on: string | null };
export type Structure = { files: FileMetrics[]; functions: Fn[]; calls: RawCall[] };
export const newStructure = (): Structure => ({ files: [], functions: [], calls: [] });

// JavaScript and TypeScript files can call each other.
const familyOf = (l: Language) => (l === 'typescript' ? 'javascript' : l);
const bare = (text: string) => text.replace(/<[\s\S]*$/, '').trim();

// The name and owning class of a function, or null for an unnamed callback.
function nameOf(node: Node, language: Language): { name: string; owner?: string } | null {
  if (language === 'cpp') {
    let d = node.childForFieldName('declarator');
    while (d?.childForFieldName('declarator')) d = d.childForFieldName('declarator');
    // "int& f()" wraps the declarator without naming the field.
    if (d?.type === 'reference_declarator') d = d.namedChildren.at(-1)?.childForFieldName('declarator') ?? null;
    if (!d) return null;
    const parts = d.text.split('::');
    return { name: parts.at(-1)!.trim(), owner: parts.length > 1 ? bare(parts.at(-2)!) : undefined };
  }
  // The type a Go method belongs to stands in front of its name.
  if (language === 'go' && node.type === 'method_declaration') return { name: node.childForFieldName('name')!.text, owner: /(\w+)(\[[^\]]*\])?\s*\)$/.exec(node.childForFieldName('receiver')?.text ?? '')?.[1] };
  if (language === 'swift' && node.type === 'init_declaration') return { name: 'init' };
  const own = node.childForFieldName('name');
  if (own) return { name: own.text };
  if (p0(node, language)) return null;
  const p = node.parent;
  if (p?.type === 'variable_declarator' || p?.type === 'public_field_definition') return named(p.childForFieldName('name'));
  if (p?.type === 'field_definition') return named(p.childForFieldName('property'));
  if (p?.type === 'pair') return named(p.childForFieldName('key'));
  if (p?.type === 'assignment_expression') {
    const left = p.childForFieldName('left');
    return named(left?.childForFieldName('property') ?? left);
  }
  return null;
}
// The checks below are for the ways JavaScript names a function.
const p0 = (_node: Node, language: Language) => language !== 'javascript' && language !== 'typescript';
const named = (n: Node | null | undefined) => (n && n.text.length <= 100 ? { name: n.text } : null);

function countParams(node: Node): number {
  const direct = node.namedChildren.filter((c) => c?.type === 'parameter').length; // Swift
  if (direct) return direct;
  const list = node.namedChildren.find((c) => c?.type === 'function_value_parameters'); // Kotlin
  if (list) return list.namedChildren.filter((c) => c?.type === 'parameter').length;
  let holder: Node | null = node;
  let params: Node | null = null;
  while (holder && !params) {
    params = holder.childForFieldName('parameters');
    if (!params && holder.childForFieldName('parameter')) return 1; // x => ...
    holder = holder.childForFieldName('declarator');
  }
  return params?.namedChildren.filter((c) => c && !isComment(c) && !/^(&?(mut )?self|cls|void|\*|\/)$/.test(c.text)).length ?? 0;
}

function isBranch(node: Node, language: Language, branches: Set<string>): boolean {
  if (node.type === 'binary_expression') return ['&&', '||', '??', '?:', 'and', 'or'].includes((node.childForFieldName('operator') ?? node.children[1])?.text ?? '');
  if (!branches.has(node.type)) return false;
  // "default:" is where the other cases end up, not a choice of its own.
  if (language === 'java' && node.type === 'switch_label') return !node.text.startsWith('default');
  if (language === 'kotlin' && node.type === 'when_entry') return node.childForFieldName('condition') !== null;
  if (language === 'swift' && node.type === 'switch_entry') return !node.text.startsWith('default');
  if (language === 'csharp' && node.type === 'switch_section') return !node.text.startsWith('default');
  if (language === 'cpp' && node.type === 'case_statement') return node.childForFieldName('value') !== null;
  return true;
}

// What a call names, and what it is called on: plain f() has no "on", this.f() has "self".
function readCall(node: Node): { name: string; on: string | null; scoped?: boolean } | null {
  const self = (t: string) => (/^(this|self|\$this|base|super)$/.test(t) ? 'self' : t.slice(0, 80));
  // PHP, and Kotlin and Swift, which do not name the called part.
  if (node.type === 'member_call_expression' || node.type === 'nullsafe_member_call_expression') return { name: node.childForFieldName('name')?.text ?? '', on: self(node.childForFieldName('object')?.text ?? '') };
  if (node.type === 'scoped_call_expression') { const scope = node.childForFieldName('scope')?.text ?? ''; return { name: node.childForFieldName('name')?.text ?? '', on: /^(self|static|parent)$/.test(scope) ? 'self' : scope }; }
  if (node.type === 'object_creation_expression' && !node.childForFieldName('type')) { const made = node.namedChildren[0]; return made ? { name: made.text, on: null } : null; }
  if (node.type === 'call_expression' && !node.childForFieldName('function')) {
    const first = node.namedChildren[0];
    if (first?.type === 'identifier' || first?.type === 'simple_identifier') return { name: first.text, on: null };
    if (first?.type !== 'navigation_expression') return null;
    const last = first.childForFieldName('suffix')?.childForFieldName('suffix') ?? first.namedChildren.at(-1);
    return last ? { name: last.text.replace(/^\./, ''), on: self(first.namedChildren[0]?.text ?? '') } : null;
  }
  const target = node.childForFieldName(
    { method_invocation: 'name', object_creation_expression: 'type', new_expression: 'constructor', jsx_opening_element: 'name', jsx_self_closing_element: 'name' }[node.type] ?? 'function',
  );
  if (!target) {
    const type = node.type === 'new_expression' ? node.childForFieldName('type') : null; // C++
    return type ? { name: bare(type.text), on: null } : null;
  }
  const on = (object: Node | null | undefined) => (!object ? null : /^(this|self|cls|super)(\(\))?$/.test(object.text) ? 'self' : object.text.slice(0, 80));
  if (node.type === 'method_invocation') return { name: target.text, on: on(node.childForFieldName('object')) };
  if (node.type.startsWith('jsx')) return /^[A-Z]\w*$/.test(target.text) ? { name: target.text, on: null } : null;
  switch (target.type) {
    case 'member_expression': return { name: target.childForFieldName('property')?.text ?? '', on: on(target.childForFieldName('object')) };
    case 'attribute': return { name: target.childForFieldName('attribute')?.text ?? '', on: on(target.childForFieldName('object')) };
    case 'field_expression': return { name: bare(target.childForFieldName('field')?.text ?? ''), on: on(target.childForFieldName('argument') ?? target.childForFieldName('value')) };
    case 'selector_expression': return { name: target.childForFieldName('field')?.text ?? '', on: on(target.childForFieldName('operand')) };
    case 'member_access_expression': return { name: bare(target.childForFieldName('name')?.text ?? ''), on: on(target.childForFieldName('expression')) };
    case 'scoped_identifier': return { name: target.childForFieldName('name')?.text ?? '', on: target.childForFieldName('path')?.text.replace(/^Self$/, 'self') ?? null, scoped: true };
    case 'name': return { name: target.text, on: null };
    case 'qualified_identifier': {
      const parts = bare(target.text).split('::');
      return { name: parts.at(-1)!, on: parts.at(-2) || null, scoped: true };
    }
    case 'identifier': case 'type_identifier': case 'template_function': case 'generic_type': return { name: bare(target.text), on: null };
    default: return null;
  }
}

// Files without a grammar only have lines.
export function readPlain({ fileName, content, language }: SourceFile, out: Structure): void {
  const lines = content.replace(/\n$/, '').split('\n');
  const blank = lines.filter((l) => !l.trim()).length;
  const comments = language === 'docs' ? lines.length - blank : lines.filter((l) => /^\s*(#|--|\/\/|;|<!--)/.test(l)).length;
  out.files.push({ fileName, lines: lines.length, codeLines: lines.length - blank - comments, commentLines: comments, blankLines: blank, functions: 0, classes: 0, complexity: 1 });
}

export function readFile(file: SourceFile, root: Node, out: Structure): void {
  const { language, fileName, content } = file;
  const shape = SETS[language];
  const family = familyOf(language);
  const lines = content.replace(/\n$/, '').split('\n');
  const codeRows = new Set<number>();
  const commentRows = new Set<number>();
  const metrics: FileMetrics = { fileName, lines: lines.length, codeLines: 0, commentLines: 0, blankLines: 0, functions: 0, classes: 0, complexity: 1 };

  const visit = (node: Node, fn: number, owner: string | null, depth: number): void => {
    const { type } = node;
    if (isComment(node)) {
      for (let r = node.startPosition.row; r <= node.endPosition.row; r += 1) commentRows.add(r);
      return;
    }
    if (node.childCount === 0) {
      for (let r = node.startPosition.row; r <= node.endPosition.row; r += 1) codeRows.add(r);
      return;
    }
    if (shape.functions.has(type)) {
      const found = nameOf(node, language);
      // A callback without a name counts as part of the function around it.
      if (found) {
        const cls = found.owner ?? owner;
        fn = out.functions.length;
        depth = 0;
        out.functions.push({
          name: cls ? `${cls}.${found.name}` : found.name, short: found.name, owner: cls, family, fileName, line: lineOf(node),
          lines: node.endPosition.row - node.startPosition.row + 1, complexity: 1, params: countParams(node), nesting: 0, runsOnLoad: false,
        });
        metrics.functions += 1;
        metrics.complexity += 1;
        // Functions inside a method belong to it, not to the class.
        owner = ['java', 'cpp', 'csharp', 'php', 'kotlin', 'swift', 'rust', 'go'].includes(language) ? cls : null;
        for (const child of node.children) if (child) visit(child, fn, owner, 0);
        return;
      }
    } else if (shape.classes.has(type) && (language !== 'cpp' || node.childForFieldName('body'))) {
      metrics.classes += 1;
      if (type === 'impl_item') metrics.classes -= 1; // it adds to a type that is counted already
      owner = bare((node.childForFieldName('name') ?? (type === 'impl_item' ? node.childForFieldName('type') : null))?.text ?? '') || (node.parent?.type === 'variable_declarator' ? node.parent.childForFieldName('name')!.text : null);
    }
    if (isBranch(node, language, shape.branches)) {
      metrics.complexity += 1;
      if (fn >= 0) out.functions[fn].complexity += 1;
    }
    if (shape.nests.has(type)) {
      const elseIf = type === 'if_statement' && (node.parent?.type === 'else_clause' || node.parent?.type === 'if_statement');
      if (!elseIf) depth += 1;
      if (fn >= 0) out.functions[fn].nesting = Math.max(out.functions[fn].nesting, depth);
    }
    if (shape.calls.has(type)) {
      const call = readCall(node);
      if (call?.name) out.calls.push({ from: fn, owner: fn >= 0 ? out.functions[fn].owner : null, fileName, family, ...call });
    }
    for (const child of node.children) if (child) visit(child, fn, owner, depth);
  };
  visit(root, -1, null, 0);

  lines.forEach((text, row) => {
    if (!text.trim()) metrics.blankLines += 1;
    else if (commentRows.has(row) && !codeRows.has(row)) metrics.commentLines += 1;
    else metrics.codeLines += 1;
  });
  out.files.push(metrics);
}

const baseName = (fileName: string) => fileName.replace(/^.*\//, '').replace(/\.[^.]*$/, '');

// Joins calls to functions by name. No types are known here, so a call on an unknown object is
// linked only when one method has that name, and is marked as not sure.
export function linkCalls({ functions, calls }: Structure): { calls: Call[]; unclearCalls: number } {
  const byName = new Map<string, number[]>();
  const owners = new Set<string>();
  functions.forEach((f, i) => {
    const key = `${f.family}:${f.short}`;
    byName.set(key, [...(byName.get(key) ?? []), i]);
    if (f.owner) owners.add(`${f.family}:${f.owner}`);
  });
  const edges = new Map<string, Call>();
  let unclearCalls = 0;

  for (const c of calls) {
    const same = byName.get(`${c.family}:${c.name}`) ?? [];
    const isMethod = (i: number) => functions[i].owner !== null;
    let to: number | undefined;
    let sure = true;
    let rivals: number[] = [];
    if (c.on === null && owners.has(`${c.family}:${c.name}`)) {
      // Making an object runs its constructor, if the class has one.
      for (const ctor of ['constructor', '__init__', '__construct', 'init', c.name]) to ??= byName.get(`${c.family}:${ctor}`)?.find((i) => functions[i].owner === c.name);
    } else if (c.on === null) {
      if (c.owner && ['java', 'cpp', 'csharp', 'kotlin', 'swift'].includes(c.family)) to = same.find((i) => functions[i].owner === c.owner);
      to ??= same.find((i) => !isMethod(i) && functions[i].fileName === c.fileName);
      if (to === undefined) rivals = same.filter((i) => !isMethod(i));
    } else if (c.on === 'self') {
      to = same.find((i) => functions[i].owner === c.owner);
      if (to === undefined) { rivals = same.filter(isMethod); sure = false; }
    } else {
      to = same.find((i) => functions[i].owner === c.on) ?? same.find((i) => !isMethod(i) && baseName(functions[i].fileName) === c.on);
      if (to === undefined && c.scoped) rivals = c.on === 'std' ? [] : same.filter((i) => !isMethod(i)); // shop::total() in C++
      else if (to === undefined) { rivals = same.filter(isMethod); sure = false; }
    }
    if (to === undefined && rivals.length === 1) [to] = rivals;
    else if (to === undefined && rivals.length > 1) unclearCalls += 1;
    if (to === undefined) continue;
    if (c.from < 0) { functions[to].runsOnLoad = true; continue; }
    const key = `${c.from}:${to}`;
    const edge = edges.get(key);
    if (edge) { edge.count += 1; edge.sure ||= sure; } else edges.set(key, { from: c.from, to, count: 1, sure });
  }
  return { calls: [...edges.values()], unclearCalls };
}
