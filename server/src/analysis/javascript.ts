// JavaScript and TypeScript, checked with ESLint.
import tsPlugin from '@typescript-eslint/eslint-plugin';
import * as tsParser from '@typescript-eslint/parser';
import { Linter, type ESLint, type Rule } from 'eslint';
import securityPlugin from 'eslint-plugin-security';
import globals from 'globals';
import { rule, type Hit, type RuleInfo, type SourceFile } from './types.ts';

const report = (messageText: string, selector: string, matches: (node: any) => boolean = () => true): Rule.RuleModule => ({
  create: (context) => ({ [selector]: (node: Rule.Node) => { if (matches(node)) context.report({ node, message: messageText }); } }),
});
const isText = (n: any): boolean => n?.type === 'Literal' ? typeof n.value === 'string' : n?.type === 'TemplateLiteral' && n.expressions.length === 0;
// A list of columns kept in COLUMNS is not something a user typed.
const isConstant = (n: any): boolean => n?.type === 'Identifier' && /^[A-Z][A-Z0-9_]*$/.test(n.name);
// "SELECT ..." + id, or `SELECT ... ${id}`
function buildsSql(node: any): boolean {
  if (node.type === 'TemplateLiteral') return node.expressions.some((e: any) => !isConstant(e)) && SQL.test(node.quasis[0].value.raw);
  let left = node;
  while (left.type === 'BinaryExpression') left = left.left;
  return !isText(node.right) && !isConstant(node.right) && isText(left) && SQL.test(String(left.value ?? ''));
}
const SQL = /^\s*(select\s[\s\S]*\sfrom|insert\s+into|update\s[\s\S]*\sset|delete\s+from)\s/i;

// no-undef for TypeScript: names used only as types (RequestInit) come from its own libraries.
const undefinedValues: Rule.RuleModule = {
  create: (context) => ({
    'Program:exit'(node) {
      for (const ref of context.sourceCode.getScope(node).through) {
        const id = ref.identifier as Rule.Node & { name: string };
        const inTypeof = id.parent?.type === 'UnaryExpression' && id.parent.operator === 'typeof';
        if ((ref as unknown as { isValueReference: boolean }).isValueReference && !inTypeof) context.report({ node: id, message: `'${id.name}' is not defined.` });
      }
    },
  }),
};

const own: ESLint.Plugin = {
  rules: {
    'no-undef': undefinedValues,
    'html-injection': report('HTML is built from a value', ':matches(AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/], CallExpression[callee.property.name=/^(insertAdjacentHTML|write|writeln)$/][callee.object.name=/^(document|\\w*[eE]l(ement)?)$/], JSXAttribute[name.name="dangerouslySetInnerHTML"])',
      (n) => !(n.type === 'AssignmentExpression' && isText(n.right)) && !(n.type === 'CallExpression' && n.arguments.every(isText))),
    'sql-injection': report('A database query is built by joining text', ':matches(TemplateLiteral, :not(BinaryExpression) > BinaryExpression[operator="+"])', buildsSql),
    'weak-hash': report('MD5 or SHA-1 is used', 'CallExpression:matches([callee.property.name="createHash"], [callee.name="createHash"]) > Literal[value=/^(md5|sha1)$/i]'),
  },
};

const RULES: Record<string, RuleInfo | [RuleInfo, unknown]> = {
  // Things that break or misbehave when the code runs
  'no-undef': rule('undefined', 'high', 'Name used but never defined', 'JavaScript stops with a ReferenceError when it reaches a name that was never defined or imported.', 'Import it, define it first, or correct the spelling.'),
  'no-const-assign': rule('runtime', 'high', 'Constant is changed', 'Assigning to a const throws a TypeError when the line runs.', 'Declare it with let if it has to change.'),
  'no-import-assign': rule('runtime', 'high', 'Import is changed', 'Imported names are read-only, so this throws an error.', 'Copy the value into your own variable first.'),
  'no-obj-calls': rule('runtime', 'high', 'Object called like a function', 'Objects such as Math and JSON cannot be called, so this throws an error.', 'Call one of its methods instead.'),
  'no-new-native-nonconstructor': rule('runtime', 'high', 'new used on something that is not a class', 'Symbol and BigInt throw an error when used with new.', 'Remove new.'),
  'constructor-super': rule('runtime', 'high', 'super() is missing', 'A class that extends another must call super() before it can use this.', 'Call super() first in the constructor.'),
  'no-this-before-super': rule('runtime', 'high', 'this used before super()', 'this does not exist until super() has run, so this throws an error.', 'Move super() to the top of the constructor.'),
  'no-unreachable': rule('runtime', 'medium', 'Code that can never run', 'It comes after a return, throw, break or continue, so it is skipped every time.', 'Remove it, or move it before that line.'),
  'no-unreachable-loop': rule('runtime', 'medium', 'Loop that runs at most once', 'Every path leaves the loop in its first round.', 'Check where the return or break belongs.'),
  'for-direction': rule('runtime', 'high', 'Loop counter goes the wrong way', 'The counter moves away from the end condition, so the loop never stops as intended.', 'Swap ++ and --, or change the condition.'),
  'no-constant-condition': rule('runtime', 'medium', 'Condition never changes', 'It is always true or always false, so one path is never used.', 'Compare against a value that can change.'),
  'no-constant-binary-expression': rule('runtime', 'medium', 'Expression always gives the same result', 'The way it is written, the other side can never matter.', 'Check for missing brackets or the wrong operator.'),
  'no-cond-assign': rule('runtime', 'high', 'Assignment inside a condition', 'A single = changes the variable instead of comparing it.', 'Use === to compare.'),
  'no-self-assign': rule('runtime', 'medium', 'Value assigned to itself', 'This does nothing, which usually means the wrong name was typed.', 'Assign the value you meant.'),
  'no-self-compare': rule('runtime', 'medium', 'Value compared with itself', 'The result is always the same.', 'Compare with the other value. To test for NaN use Number.isNaN().'),
  'no-dupe-keys': rule('runtime', 'medium', 'Same key twice in an object', 'The later one silently replaces the earlier one.', 'Remove or rename one of them.'),
  'no-dupe-args': rule('runtime', 'high', 'Two parameters with the same name', 'Only the last one can be used.', 'Rename one of them.'),
  'no-dupe-class-members': rule('runtime', 'medium', 'Two methods with the same name', 'The later one silently replaces the earlier one.', 'Rename or remove one.'),
  'no-dupe-else-if': rule('runtime', 'medium', 'Same condition tested twice', 'The second branch can never run.', 'Correct the second condition or remove it.'),
  'no-duplicate-case': rule('runtime', 'medium', 'Same case twice', 'The second one can never run.', 'Correct or remove one of them.'),
  'no-func-assign': rule('runtime', 'medium', 'Function is overwritten', 'Assigning to a function name replaces the function for everyone.', 'Use a different variable name.'),
  'no-redeclare': rule('runtime', 'medium', 'Same name declared twice', 'The second declaration reuses the first variable, which is easy to miss.', 'Rename one, or remove the second var.'),
  'no-unsafe-negation': rule('runtime', 'high', '! applies to the wrong part', '!a in b means (!a) in b, which is almost never intended.', 'Write !(a in b).'),
  'no-unsafe-optional-chaining': rule('runtime', 'medium', 'Optional value used without a check', 'If the ?. gives undefined, the next step throws an error.', 'Handle the undefined case or give a default with ??.'),
  'no-unsafe-finally': rule('runtime', 'medium', 'finally hides errors', 'A return or throw in finally discards the original result or error.', 'Move it out of finally.'),
  'no-loss-of-precision': rule('runtime', 'medium', 'Number too large to be exact', 'JavaScript will silently round it.', 'Use a BigInt (123n) or keep it as text.'),
  'no-sparse-arrays': rule('runtime', 'medium', 'Array with a hole', 'An extra comma creates an undefined item.', 'Remove the extra comma.'),
  'use-isnan': rule('runtime', 'high', 'Compared with NaN', 'NaN is not equal to anything, even itself, so this check never works.', 'Use Number.isNaN(value).'),
  'valid-typeof': rule('runtime', 'high', 'typeof compared with a wrong word', 'typeof never gives this text, so the check never succeeds.', 'Use "undefined", "object", "boolean", "number", "string", "function", "symbol" or "bigint".'),
  'getter-return': rule('runtime', 'medium', 'Getter returns nothing', 'Reading the property always gives undefined.', 'Return a value on every path.'),
  'no-setter-return': rule('runtime', 'low', 'Setter returns a value', 'The value is ignored.', 'Remove the return value.'),
  'array-callback-return': rule('runtime', 'medium', 'Callback forgets to return', 'Methods such as map and filter use what the callback returns; without it they give undefined.', 'Return a value, or use forEach.'),
  'no-async-promise-executor': rule('runtime', 'medium', 'async function inside new Promise', 'Errors thrown in it are lost and the promise never settles.', 'Use the async function directly.'),
  'no-prototype-builtins': rule('runtime', 'low', 'Object method called directly', 'The object may have its own property with this name, or no prototype at all.', 'Use Object.hasOwn(obj, key).'),
  'no-invalid-regexp': rule('runtime', 'high', 'Invalid regular expression', 'It throws a SyntaxError when the line runs.', 'Correct the pattern.'),
  'no-misleading-character-class': rule('runtime', 'medium', 'Regular expression splits a character', 'Some emoji and accented letters are several characters joined together.', 'Add the v or u flag, or match it outside the [ ].'),
  'no-fallthrough': rule('runtime', 'medium', 'Case continues into the next one', 'Without break, the next case runs as well.', 'Add break or return.'),
  'no-case-declarations': rule('practice', 'low', 'Variable declared inside a case', 'It is visible in every other case too, before it has a value.', 'Put { } around the case.'),
  // Unused code
  'no-unused-vars': [rule('unused', 'low', 'Unused variable', 'It is never read, so it is either left over or a sign that something was forgotten.', 'Remove it, or use it where it was meant to be used.'), { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^(_|React$)', caughtErrors: 'none', ignoreRestSiblings: true }],
  'no-useless-assignment': rule('unused', 'low', 'Value is never used', 'It is replaced or forgotten before anything reads it.', 'Remove the assignment.'),
  'no-unused-expressions': [rule('unused', 'medium', 'Line that does nothing', 'It works out a value and throws it away.', 'Assign it, return it, or call the function with ().'), { allowShortCircuit: true, allowTernary: true, allowTaggedTemplates: true }],
  'no-unused-labels': rule('unused', 'low', 'Unused label', 'Nothing jumps to it.', 'Remove it.'),
  'no-useless-catch': rule('unused', 'low', 'catch that only throws again', 'It changes nothing.', 'Remove the try/catch, or handle the error.'),
  'no-useless-escape': rule('style', 'low', 'Unneeded backslash', 'The character means the same without it.', 'Remove the backslash.'),
  'no-extra-boolean-cast': rule('style', 'low', 'Unneeded !!', 'A condition already treats the value as true or false.', 'Remove the !!.'),
  'no-regex-spaces': rule('style', 'low', 'Several spaces in a pattern', 'They are hard to count.', 'Write " {3}" for three spaces.'),
  // Good practice and style
  eqeqeq: [rule('practice', 'low', 'Loose comparison', '== converts types first, so 0 == "" is true.', 'Use === or !==.'), ['smart']],
  'no-var': rule('style', 'low', 'var instead of let or const', 'var ignores { } blocks, which causes surprising bugs.', 'Use const, or let if it changes.'),
  'prefer-const': rule('style', 'low', 'Never changes, but not const', 'const tells the reader that the value stays the same.', 'Use const.'),
  'no-empty': rule('practice', 'medium', 'Empty block', 'An empty catch hides errors; an empty if or loop usually means something is missing.', 'Handle the case, or say in a comment why nothing happens.'),
  'no-empty-pattern': rule('practice', 'low', 'Empty destructuring', 'It reads nothing.', 'Name the parts you need, or remove it.'),
  'default-case-last': rule('style', 'low', 'default is not last', 'Readers expect it at the end.', 'Move default to the end.'),
  'no-throw-literal': rule('practice', 'low', 'Plain value thrown', 'Without an Error there is no record of where it came from.', 'Throw new Error("...").'),
  'no-extend-native': rule('practice', 'medium', 'Built-in type changed', 'Every other piece of code on the page sees the change.', 'Write a separate function.'),
  'no-param-reassign': rule('practice', 'info', 'Parameter is changed', 'The original value is lost for the rest of the function.', 'Use a new variable.'),
  'no-shadow-restricted-names': rule('practice', 'medium', 'Built-in name reused', 'Names like undefined should keep their meaning.', 'Choose another name.'),
  'no-with': rule('practice', 'medium', 'with statement', 'It is not allowed in modern code because names become unclear.', 'Use the object by name.'),
  'no-await-in-loop': rule('performance', 'info', 'Waits inside a loop', 'Each round waits for the one before it, which is slow if they do not depend on each other.', 'Start them together with Promise.all().'),
  'no-debugger': rule('practice', 'medium', 'debugger left in', 'It pauses the page for anyone with developer tools open.', 'Remove it.'),
  // Security
  'no-eval': rule('security', 'critical', 'eval runs text as code', 'If any part of that text comes from a user, they can run anything they like.', 'Parse data with JSON.parse, or look functions up in an object.'),
  'no-implied-eval': rule('security', 'high', 'Text passed to a timer', 'It is run as code, just like eval.', 'Pass a function instead of text.'),
  'no-new-func': rule('security', 'high', 'Function built from text', 'It runs text as code, just like eval.', 'Write a normal function.'),
  'no-script-url': rule('security', 'medium', 'javascript: address', 'It runs text as code, just like eval.', 'Use a click handler.'),
  'cv/html-injection': rule('security', 'high', 'HTML built from a value', 'If the value comes from a user, they can add a script to your page (XSS).', 'Use textContent, or clean the HTML with a library such as DOMPurify.'),
  'cv/sql-injection': rule('security', 'high', 'SQL built by joining text', 'If a value comes from a user, they can change the query and read or delete data (SQL injection).', 'Use placeholders and pass the values separately.'),
  'cv/weak-hash': rule('security', 'medium', 'Weak hash (MD5 or SHA-1)', 'Both can be broken quickly on ordinary computers.', 'Use SHA-256; for passwords use bcrypt, scrypt or Argon2.'),
  'security/detect-child-process': rule('security', 'high', 'Runs a command built from a value', 'If the value comes from a user, they can run their own commands on your computer.', 'Use execFile or spawn with a fixed command and a list of arguments.'),
  'security/detect-unsafe-regex': rule('security', 'low', 'Regular expression may become very slow', 'With repeats inside repeats, some inputs make it take seconds or minutes, which can freeze the program.', 'Avoid repeats inside repeats, such as (a+)+.'),
  'security/detect-non-literal-regexp': rule('security', 'low', 'Pattern built from a value', 'Special characters in the value change what it matches.', 'Escape the value first.'),
  'security/detect-new-buffer': rule('security', 'medium', 'new Buffer()', 'It can expose old memory contents.', 'Use Buffer.from() or Buffer.alloc().'),
  'security/detect-pseudoRandomBytes': rule('security', 'medium', 'Predictable random bytes', 'They can be guessed.', 'Use crypto.randomBytes().'),
  'security/detect-bidi-characters': rule('security', 'high', 'Hidden text-direction characters', 'They make code look different from what it does.', 'Delete the invisible characters.'),
};

// Names so ordinary that using one is far more likely a mistake than the browser's own.
const CONFUSING = ['name', 'event', 'length', 'status', 'parent', 'top', 'closed', 'find', 'stop', 'external', 'origin', 'open', 'close', 'print', 'focus', 'blur', 'scroll', 'history', 'screen', 'frames', 'menubar', 'toolbar', 'test', 'expect'];
const known: Record<string, boolean> = Object.fromEntries(
  Object.keys({ ...globals.browser, ...globals.node, ...globals.jest, ...globals.mocha, ...globals.jquery, NodeJS: 0, React: 0, JSX: 0 }).filter((n) => !CONFUSING.includes(n)).map((n) => [n, false]),
);
const testNames: Record<string, boolean> = { ...known, test: false, expect: false };

const info = (id: string) => { const r = RULES[id]; return Array.isArray(r) ? r[0] : r; };
const levels = (typescript: boolean): Linter.RulesRecord => {
  const out: Linter.RulesRecord = {};
  for (const [id, r] of Object.entries(RULES)) {
    const extra = Array.isArray(r) ? (Array.isArray(r[1]) ? r[1] : [r[1]]) : [];
    // These two do not understand types or overloads; TypeScript itself reports the last ones.
    const replaced = id === 'no-unused-vars' || id === 'no-unused-expressions';
    if (typescript && ['no-redeclare', 'no-dupe-class-members', 'getter-return', 'constructor-super'].includes(id)) continue;
    out[typescript && id === 'no-undef' ? 'cv/no-undef' : typescript && replaced ? `@typescript-eslint/${id}` : id] = ['error', ...extra] as Linter.RuleEntry;
  }
  return out;
};
const SYNTAX = rule('syntax', 'critical', 'Syntax error', 'The file cannot be read as code, so none of it can run.', 'Look at this line and the one before it for a missing bracket, quote or comma.');
const linter = new Linter();
const plugins = { '@typescript-eslint': tsPlugin as unknown as ESLint.Plugin, security: securityPlugin as ESLint.Plugin, cv: own };
const rulesFor = { javascript: levels(false), typescript: levels(true) };

export function checkJavaScript(file: SourceFile): Hit[] {
  const { fileName, content } = file;
  const typescript = file.language === 'typescript';
  const isModule = typescript || /\.mjs$/i.test(fileName) || /^\s*(import\b(?!\s*\()|export\b)/m.test(content);
  const lines = content.split('\n');
  const messages = linter.verify(content, [{
    files: ['**/*.js', '**/*.ts', '**/*.tsx'],
    plugins,
    rules: rulesFor[typescript ? 'typescript' : 'javascript'],
    // Comments that switch rules off are ignored: the report shows everything.
    linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
    languageOptions: {
      ...(typescript && { parser: tsParser as Linter.Parser }),
      sourceType: isModule ? 'module' : 'commonjs',
      globals: /(^|[./_-])(test|spec)s?[./_-]/i.test(fileName) ? testNames : known,
      parserOptions: { ecmaFeatures: { jsx: !typescript || /\.tsx$/i.test(fileName) } },
    },
  }], { filename: `code.${typescript ? (/\.tsx$/i.test(fileName) ? 'tsx' : 'ts') : 'js'}` });

  const hits: Hit[] = [];
  for (const m of messages) {
    if (m.fatal) {
      hits.push({ ...SYNTAX, rule: 'syntax', tool: 'ESLint', line: m.line || 1, issue: m.message.replace(/^Parsing error: /, '') });
      continue;
    }
    if (!m.ruleId) {
      // Only a warning, but it means the file was not checked: that must not look like a clean result.
      if (/configuration|ignored/i.test(m.message) && m.line === 0) throw new Error(m.message);
      continue; // "this comment has no effect"
    }
    const id = m.ruleId.replace(/^@typescript-eslint\/|^cv\/(?=no-undef$)/, '');
    const about = info(id);
    if (!about) continue;
    // Without imports or exports, a top-level function may well be called from an HTML page.
    if (id === 'no-unused-vars' && !isModule && /^(async\s+)?(function|class)\b/.test(lines[m.line - 1] ?? '')) continue;
    hits.push({ ...about, rule: id, tool: 'ESLint', line: m.line, issue: id.startsWith('cv/') || id.startsWith('security/') ? about.title : m.message.replace(/\. Allowed unused [\s\S]*$/, '').replace(/\.$/, '') });
  }
  return hits;
}
