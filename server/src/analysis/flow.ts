// Turns one function into the steps of a flowchart. The tree is read, nothing is guessed: what this
// does not know becomes a plain step with its own text.
import { hasGrammar, isComment, lineOf, parse, type Node } from './parse.ts';
import type { SourceFile } from './types.ts';

export type Step =
  | { kind: 'do'; lines: { text: string; line: number }[] }
  | { kind: 'if'; text: string; line: number; yes: Step[]; no: Step[] }
  | { kind: 'loop'; text: string; line: number; body: Step[]; after: boolean } // after: checked at the end
  | { kind: 'choose'; text: string; line: number; cases: { text: string; body: Step[] }[] }
  | { kind: 'try'; line: number; body: Step[]; fails: { text: string; body: Step[] }[]; always: Step[] }
  | { kind: 'end'; text: string; line: number; how: 'return' | 'throw' | 'break' | 'continue' };
export type Flow = { name: string; steps: Step[]; more: number };

const FUNCTION = /^(function_declaration|generator_function_declaration|function_expression|generator_function|arrow_function|method_definition|function_definition|method_declaration|constructor_declaration|compact_constructor_declaration|func_literal|function_item|local_function_statement|init_declaration|anonymous_function)$/;
const NESTED = /^(function_declaration|generator_function_declaration|function_definition|class_declaration|class_definition|function_item|local_function_statement|decorated_definition|struct_item|impl_item)$/;
const BLOCK = /^(block|statement_block|compound_statement|statements|function_body|control_structure_body|code_block|constructor_body|declaration_list|statement_list)$/;
const IF = /^(if_statement|if_expression|elif_clause|else_if_clause|guard_statement)$/;
const LOOP = /^(for_statement|for_in_statement|enhanced_for_statement|for_range_loop|foreach_statement|while_statement|while_expression|for_expression|loop_expression|do_statement|do_while_statement|repeat_while_statement)$/;
const SWITCH = /^(switch_statement|switch_expression|match_statement|match_expression|expression_switch_statement|type_switch_statement|select_statement|when_expression)$/;
const CASE = /^(switch_case|switch_default|switch_block_statement_group|switch_rule|case_statement|default_statement|expression_case|type_case|default_case|communication_case|switch_section|case_clause|match_arm|when_entry|switch_entry|match_conditional_expression|match_default_expression)$/;
const TRY = /^(try_statement|try_expression|try_with_resources_statement)$/;
const CATCH = /^(catch_clause|except_clause|except_group_clause|catch_block)$/;
const END: [RegExp, 'return' | 'throw' | 'break' | 'continue'][] = [[/^return/, 'return'], [/^(throw|raise)/, 'throw'], [/^break/, 'break'], [/^continue/, 'continue']];
const MOST = 160; // steps; more cannot be read as a picture

const short = (s: string, max = 90) => { const one = s.replace(/\s+/g, ' ').trim().replace(/[;{:]$/, '').trim(); return one.length > max ? `${one.slice(0, max - 1)}…` : one; };
const bare = (s: string) => { const t = s.trim(); return /^\([\s\S]*\)$/.test(t) && !/^\([^()]*\)[^)]*\(/.test(t) ? t.slice(1, -1) : t; };
const kids = (n: Node) => n.namedChildren.filter((c): c is Node => c !== null && !isComment(c));
// The text of a statement up to where its body starts.
const headOf = (n: Node, body: Node | null | undefined) => (body ? n.text.slice(0, body.startIndex - n.startIndex) : n.text);

export function readFlow(fn: Node): { steps: Step[]; more: number } {
  let count = 0;
  let more = 0;

  const bodyOf = (n: Node) => n.childForFieldName('body') ?? kids(n).findLast((c) => BLOCK.test(c.type)) ?? null;
  // A body can be a block, or one statement without braces.
  const inside = (n: Node | null | undefined): Step[] => (!n ? [] : n.type === 'else_clause' ? inside(kids(n).at(-1)) : BLOCK.test(n.type) ? list(kids(n)) : list([n]));

  function list(nodes: Node[]): Step[] {
    const out: Step[] = [];
    for (const n of nodes) {
      if (count >= MOST) { more += 1; continue; }
      const step = one(n);
      if (Array.isArray(step)) { out.push(...step); continue; }
      const last = out.at(-1);
      if (step.kind === 'do' && last?.kind === 'do' && last.lines.length < 5) last.lines.push(...step.lines);
      else { count += 1; out.push(step); }
    }
    return out;
  }

  function branch(n: Node): Step {
    const line = lineOf(n);
    const bodies = kids(n).filter((c) => BLOCK.test(c.type));
    const then = n.childForFieldName('consequence') ?? n.childForFieldName('body') ?? bodies[0];
    const test = n.childForFieldName('condition') ?? kids(n).find((c) => c.id !== then?.id);
    const first = n.childForFieldName('initializer');
    const text = short(`${first ? `${first.text}; ` : ''}${bare(test?.text ?? '')}`);
    let no: Step[] = [];
    if (n.type === 'guard_statement') return { kind: 'if', text, line, yes: [], no: inside(bodies[0]) };
    // Python and PHP list every "elif" beside each other, so they are folded into one another.
    const others = n.childrenForFieldName('alternative').filter((c): c is Node => c !== null);
    if (others.length) {
      for (const o of others.toReversed()) {
        if (/^(elif_clause|else_if_clause)$/.test(o.type)) { const inner = branch(o); count += 1; no = [inner.kind === 'if' ? { ...inner, no } : inner]; } else no = inside(o);
      }
    } else if (!n.childForFieldName('consequence')) {
      const after = kids(n).filter((c) => then && c.startIndex > then.startIndex && (BLOCK.test(c.type) || IF.test(c.type) || c.type === 'else_clause'));
      no = after.length ? inside(after[0]) : [];
    }
    return { kind: 'if', text, line, yes: inside(then), no };
  }

  function one(n: Node): Step | Step[] {
    const line = lineOf(n);
    if (/^(expression_statement|labeled_statement|parenthesized_expression|return_expression_statement)$/.test(n.type)) {
      const inner = kids(n).at(-1);
      if (inner && (IF.test(inner.type) || LOOP.test(inner.type) || SWITCH.test(inner.type) || TRY.test(inner.type) || /^(return|break|continue)_expression$|^throw_expression$/.test(inner.type))) return one(inner);
    }
    if (BLOCK.test(n.type)) return list(kids(n));
    if (IF.test(n.type)) return branch(n);
    if (LOOP.test(n.type)) {
      const body = bodyOf(n) ?? kids(n).at(-1);
      const after = /^(do_statement|do_while_statement|repeat_while_statement)$/.test(n.type);
      const head = after ? `while ${bare(n.childForFieldName('condition')?.text ?? kids(n).at(-1)?.text ?? '')}` : headOf(n, body).replace(/^(for|while|foreach)\s*\(([\s\S]*)\)\s*$/, '$1 $2');
      return { kind: 'loop', text: short(head) || 'repeat', line, body: inside(body), after };
    }
    if (SWITCH.test(n.type)) {
      const body = bodyOf(n);
      const cases = kids(body ?? n).filter((c) => CASE.test(c.type));
      const all = cases.length ? cases : kids(n).flatMap((c) => (CASE.test(c.type) ? [c] : kids(c).filter((x) => CASE.test(x.type))));
      if (all.length) {
        const test = n.childForFieldName('value') ?? n.childForFieldName('condition') ?? n.childForFieldName('subject') ?? kids(n)[0];
        return { kind: 'choose', text: short(bare(test && !CASE.test(test.type) ? test.text : 'choose')), line, cases: all.slice(0, 24).map((c) => arm(c)) };
      }
    }
    if (TRY.test(n.type)) {
      const parts = kids(n);
      const last = n.childForFieldName('finalizer') ?? parts.find((c) => /^finally/.test(c.type));
      const orElse = parts.find((c) => c.type === 'else_clause');
      return {
        kind: 'try', line, body: [...inside(n.childForFieldName('body') ?? parts.find((c) => BLOCK.test(c.type))), ...(orElse ? inside(orElse) : [])],
        fails: parts.filter((c) => CATCH.test(c.type)).map((c) => { const b = bodyOf(c); return { text: short(headOf(c, b)) || 'catch', body: inside(b) }; }),
        always: last ? inside(BLOCK.test(last.type) ? last : bodyOf(last)) : [],
      };
    }
    if (/^with_statement$|^using_statement$|^lock_statement$|^synchronized_statement$/.test(n.type)) {
      const body = bodyOf(n);
      return [{ kind: 'do', lines: [{ text: short(headOf(n, body)), line }] }, ...inside(body)];
    }
    if (/^(return|throw|raise|break|continue|jump|control_transfer)_?(statement|expression)?$|^(return|break|continue|throw)_(statement|expression)$/.test(n.type)) {
      const how = END.find(([test]) => test.test(n.text.trim()))?.[1];
      if (how) return { kind: 'end', how, line, text: short(n.text) };
    }
    if (NESTED.test(n.type)) return { kind: 'do', lines: [{ text: `define ${n.childForFieldName('name')?.text ?? kids(n).at(-1)?.childForFieldName('name')?.text ?? 'a helper'}`, line }] };
    return { kind: 'do', lines: [{ text: short(n.text), line }] };
  }

  function arm(c: Node): { text: string; body: Step[] } {
    const value = c.childForFieldName('value') ?? c.childForFieldName('pattern') ?? c.childForFieldName('condition') ?? c.childForFieldName('type');
    const several = c.childrenForFieldName('body').filter((x): x is Node => x !== null && !isComment(x));
    const body = several[0] ?? kids(c).findLast((x) => BLOCK.test(x.type)) ?? null;
    const label = /^\s*(case\s+)?([\s\S]*?)(?::(?!:)|=>|->|\{)/.exec(c.text);
    const text = short(/^(switch_default|default_case|default_statement|match_default_expression)$/.test(c.type) || /^\s*(default|else|_)\b/.test(c.text) ? 'anything else' : label?.[2] || value?.text || 'case', 50);
    if (body) return { text, body: several.length > 1 ? list(several) : inside(body) };
    const end = c.startIndex + (label?.[0].length ?? 0);
    return { text, body: list(kids(c).filter((x) => x.startIndex >= end && !/label|pattern|when_condition/.test(x.type))) };
  }

  const body = bodyOf(fn);
  // x => x * 2 has no block, only a result.
  if (body && fn.type === 'arrow_function' && !BLOCK.test(body.type)) return { steps: [{ kind: 'end', how: 'return', line: lineOf(body), text: short(`return ${bare(body.text)}`) }], more: 0 };
  const first = body && kids(body).length === 1 && BLOCK.test(kids(body)[0].type) ? kids(body)[0] : body;
  if (first && fn.type === 'function_declaration' && first.type === 'function_body' && first.text.trimStart().startsWith('=')) return { steps: [{ kind: 'end', how: 'return', line: lineOf(first), text: short(first.text.replace(/^\s*=\s*/, 'return ')) }], more: 0 };
  return { steps: first ? list(kids(first)) : [], more };
}

export async function flow(file: SourceFile, name: string, line: number): Promise<Flow | null> {
  if (!hasGrammar(file.language)) return null;
  const tree = await parse(file);
  try {
    let found: Node | null = null;
    const visit = (n: Node) => {
      if (FUNCTION.test(n.type) && lineOf(n) === line && !found) found = n;
      if (n.startPosition.row + 1 <= line && n.endPosition.row + 1 >= line) for (const c of n.namedChildren) if (c && !found) visit(c);
    };
    visit(tree.rootNode);
    return found ? { name, ...readFlow(found) } : null;
  } finally { tree.delete(); }
}
