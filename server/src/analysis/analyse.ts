import { isChanged, type Changed } from '../github.ts';
import type { MaskedSecret } from '../reviews.ts';
import { checkCompiled } from './compiled.ts';
import { findDuplicates, readTokens, type Tokens } from './duplicates.ts';
import { checkJavaScript } from './javascript.ts';
import { checkMore, moreCpp, moreJava } from './more.ts';
import { find, hasGrammar, parse, type Node } from './parse.ts';
import { checkPython } from './python.ts';
import { score } from './score.ts';
import { linkCalls, newStructure, readFile, readPlain } from './structure.ts';
import { rule, SEVERITIES, type Analysis, type Finding, type Hit, type SourceFile } from './types.ts';

const MAX_SAME_RULE = 20; // listed per file; the score still counts them all
const MAX_FINDINGS = 500;
const MAX_FUNCTIONS = 1000;
const LONG_LINE = 120;

const SECRET = rule('security', 'high', 'Secret written in the code', 'Anyone who can see the code can use it, and old versions keep it even after you delete it.', 'Change the secret, then read it from an environment variable.');
const COMPLEX = 'Every if, loop and "and/or" adds a path to understand and test.';

// Layout checks that mean the same in every language: one finding per file, not one per line.
function checkLayout(content: string): Hit[] {
  const lines = content.split('\n');
  const hits: Hit[] = [];
  const one = (id: string, title: string, why: string, fix: string, bad: number[]) => {
    if (bad.length) hits.push({ ...rule('formatting', 'low', title, why, fix), rule: id, tool: 'CodeVerity', line: bad[0] + 1, issue: `${title}: ${bad.length === 1 ? '1 line' : `${bad.length} lines`}` });
  };
  const rows = (test: (line: string) => boolean) => lines.flatMap((l, i) => (test(l) ? [i] : []));
  const tabs = rows((l) => /^\t/.test(l));
  const spaces = rows((l) => /^ {2,}\S/.test(l) && !/^\s+\*/.test(l));
  one('long-line', `Longer than ${LONG_LINE} characters`, 'Long lines have to be scrolled sideways.', 'Split them.', rows((l) => l.length > LONG_LINE));
  one('trailing-space', 'Spaces at the end of a line', 'They show up as changes when nothing changed.', 'Remove them. Most editors can do this when you save.', rows((l) => /[ \t]+$/.test(l)));
  if (tabs.length && spaces.length) one('mixed-indent', 'Tabs and spaces mixed', 'The code lines up differently in every editor.', 'Use only one of them.', tabs.length < spaces.length ? tabs : spaces);
  return hits;
}

export async function analyse(files: SourceFile[], maskedSecrets: MaskedSecret[], changed: Changed = {}): Promise<Analysis> {
  const hits: (Hit & { fileName: string })[] = [];
  const notes: string[] = [];
  const structure = newStructure();
  const tokens: Tokens[] = [];
  const seen = new Map<string, number>();
  // One checker failing on one file must not lose the rest, but the report has to say so.
  const attempt = async (fileName: string, what: string, run: () => Promise<void> | void) => {
    try { await run(); } catch (err) {
      console.error(`[analysis] ${what} failed: ${(err as Error).name}`);
      notes.push(`${fileName}: ${what} could not run on this file.`);
    }
  };
  const keep = (fileName: string, found: Hit[]) => found.forEach((h) => hits.push({ ...h, fileName }));

  // A syntax tree can need a hundred times the memory of its file, so there is never more than one.
  const withTree = async (f: SourceFile, use: (root: Node) => Promise<void> | void) => {
    const tree = await parse(f);
    try { await use(tree.rootNode); } finally { tree.delete(); }
  };

  // Java files use each other's classes without an import, so all names are needed first.
  const classes = new Set<string>();
  for (const f of files) {
    if (f.language !== 'java') continue;
    // If this fails, reading the structure below fails too, and says so.
    await withTree(f, (root) => { for (const n of find(root, 'class_declaration', 'interface_declaration', 'enum_declaration', 'record_declaration')) classes.add(n.childForFieldName('name')?.text ?? ''); }).catch(() => {});
  }
  const check = async (f: SourceFile, root: Node | null) => {
    if (root) {
      await attempt(f.fileName, 'Measuring complexity', () => readFile(f, root, structure));
      await attempt(f.fileName, 'The duplicate check', () => { tokens.push(readTokens(f.fileName, f.language === 'typescript' ? 'javascript' : f.language, root, seen)); });
    }
    await attempt(f.fileName, 'The rule check', () => {
      if (f.language === 'python') keep(f.fileName, checkPython(f));
      else if (f.language === 'java' || f.language === 'cpp') {
        if (!root) return;
        keep(f.fileName, checkCompiled(f, root, classes));
        (f.language === 'java' ? moreJava : moreCpp)(root, f.content, (id, about, line, issue) => keep(f.fileName, [{ ...about, rule: id, tool: 'CodeVerity', line, issue: issue ?? about.title }]));
      } else if (f.language === 'javascript' || f.language === 'typescript') keep(f.fileName, checkJavaScript(f));
      else keep(f.fileName, checkMore(f, root));
    });
    // Go files are indented with tabs by rule, and settings files often have long lines.
    if (f.language !== 'config') keep(f.fileName, checkLayout(f.content));
  };
  for (const f of files) {
    // A README is read by the AI and the readiness check. It is not code, so no rule applies to it.
    if (!hasGrammar(f.language)) {
      readPlain(f, structure);
      if (f.language !== 'docs') await check(f, null);
      continue;
    }
    let read = false;
    await attempt(f.fileName, 'Reading the structure', () => withTree(f, async (root) => { read = true; await check(f, root); }));
    if (!read) await check(f, null);
  }

  for (const s of maskedSecrets) keep(s.fileName, [{ ...SECRET, rule: 'secret', tool: 'The secret guard', line: s.line, issue: `${s.kind} written in the code` }]);
  for (const f of structure.functions) {
    const at = (about: Hit) => keep(f.fileName, [about]);
    const base = { tool: 'CodeVerity', line: f.line };
    if (f.complexity > 10) at({ ...rule('complexity', f.complexity > 20 ? 'medium' : 'low', f.complexity > 20 ? 'Very complex function' : 'Complex function', COMPLEX, 'Move some of the steps into smaller functions.'), ...base, rule: 'complexity', issue: `'${f.name}' has a complexity of ${f.complexity}; up to 10 is easy to follow` });
    if (f.nesting > 4) at({ ...rule('complexity', 'low', 'Deeply nested code', 'The reader has to remember every condition around the line.', 'Return early, or move the inner part into its own function.'), ...base, rule: 'nesting', issue: `'${f.name}' is nested ${f.nesting} levels deep` });
    if (f.lines > 80) at({ ...rule('complexity', 'low', 'Long function', 'It is hard to see what it does as a whole.', 'Split it into steps with clear names.'), ...base, rule: 'long-function', issue: `'${f.name}' is ${f.lines} lines long` });
    if (f.params > 6) at({ ...rule('complexity', 'low', 'Many parameters', 'Callers can easily mix them up.', 'Group related values into one object.'), ...base, rule: 'many-params', issue: `'${f.name}' takes ${f.params} parameters` });
  }
  for (const d of findDuplicates(tokens)) {
    keep(d.fileName, [{ ...rule('duplicate', 'medium', 'Copied code', 'A fix in one copy is easily forgotten in the other.', 'Move it into one function and call it from both places.'), rule: 'duplicate', tool: 'CodeVerity', line: d.line, issue: `${d.lines} lines are the same as ${d.copyOf.fileName === d.fileName ? '' : `${d.copyOf.fileName} `}line ${d.copyOf.line}` }]);
  }

  hits.sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.fileName < b.fileName ? -1 : a.fileName > b.fileName ? 1 : a.line - b.line));
  // A parser reports many errors for one mistake; the first is the useful one.
  const broken = new Set<string>();
  const counted = hits.filter((h) => h.category !== 'syntax' || (!broken.has(h.fileName) && broken.add(h.fileName)));
  const sameRule = new Map<string, number>();
  const sources = new Map(files.map((f) => [f.fileName, f.content.split('\n')]));
  const findings: Finding[] = [];
  // What a pull request changed is what its reader came for, so none of that is left off the list.
  const inChange = (h: Hit & { fileName: string }) => isChanged(changed, h.fileName, h.line) === true;
  for (const h of [...counted.filter(inChange), ...counted.filter((x) => !inChange(x))]) {
    const key = `${h.fileName}\n${h.rule}`;
    sameRule.set(key, (sameRule.get(key) ?? 0) + 1);
    if ((sameRule.get(key)! > MAX_SAME_RULE && !inChange(h)) || findings.length >= MAX_FINDINGS) continue;
    findings.push({
      source: 'static', category: h.category, severity: h.severity, issue: h.issue.slice(0, 300), suggestedFix: h.fix, fileName: h.fileName, line: h.line,
      explanation: h.tool === 'ESLint' || h.tool === 'Ruff' ? `${h.why} (${h.tool} rule: ${h.rule})` : h.why,
      evidence: (sources.get(h.fileName)?.[h.line - 1] ?? '').trim().slice(0, 300),
    });
  }

  const functions = structure.functions.slice(0, MAX_FUNCTIONS).map(({ short: _, owner: __, family: ___, ...f }) => f);
  const { calls, unclearCalls } = linkCalls(structure);
  structure.functions.forEach((f, i) => { if (i < MAX_FUNCTIONS) functions[i].runsOnLoad = f.runsOnLoad; });
  return {
    findings,
    report: {
      score: score(counted.map((h) => ({ title: h.title, severity: h.severity, syntax: h.category === 'syntax' && h.severity === 'critical' }))),
      files: structure.files, functions, calls: calls.filter((c) => c.from < MAX_FUNCTIONS && c.to < MAX_FUNCTIONS), unclearCalls,
      hiddenFindings: counted.length - findings.length, hiddenFunctions: structure.functions.length - functions.length, notes,
    },
  };
}
