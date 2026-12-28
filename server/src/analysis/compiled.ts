// Java and C++. No free checker for them runs without Java or a compiler, so these are
// CodeVerity's own rules on the syntax tree. They know names and shapes, not types.
import { find, lineOf, type Node } from './parse.ts';
import { rule, type Hit, type RuleInfo, type SourceFile } from './types.ts';

const TOOL = 'CodeVerity';
type Add = (id: string, about: RuleInfo, node: Node, issue?: string) => void;

const SYNTAX = rule('syntax', 'critical', 'Syntax error', 'The compiler will refuse the file, so none of it can run.', 'Look at this line and the one before it for a missing bracket, quote or semicolon.');
const UNREADABLE = rule('syntax', 'medium', 'Part of the file could not be read', 'It may be a syntax error, or a macro that only the compiler can expand.', 'Check this line. If it compiles, ignore this.');
const UNUSED = rule('unused', 'low', 'Unused variable', 'It is never read, so it is either left over or a sign that something was forgotten.', 'Remove it, or use it where it was meant to be used.');
const ASSIGN = rule('runtime', 'high', 'Assignment inside a condition', 'A single = changes the variable instead of comparing it.', 'Use == to compare.');
const ZERO = rule('runtime', 'high', 'Division by zero', 'The program stops, or the result is meaningless.', 'Divide by a value you have checked.');
const ENDLESS = rule('runtime', 'medium', 'Loop that may never end', 'Nothing in the loop leaves it.', 'Add a break, a return, or a condition that can become false.');
const COMMAND = rule('security', 'high', 'Runs a system command', 'If any part comes from a user, they can run their own commands on your computer.', 'Use a library function, or a fixed command with separate arguments.');
const SQL = rule('security', 'high', 'SQL built by joining text', 'If a value comes from a user, they can change the query and read or delete data (SQL injection).', 'Use a PreparedStatement with ? placeholders.');

function syntax(root: Node, code: string, language: string, add: Add) {
  if (!root.hasError) return;
  const visit = (node: Node): Node | null => {
    if (node.isError || node.isMissing) return node;
    for (const child of node.children) {
      const bad = child && (child.hasError || child.isMissing) ? visit(child) : null;
      if (bad) return bad;
    }
    return null;
  };
  // Only the first: one missing bracket confuses everything after it.
  const bad = visit(root);
  if (!bad) return;
  const row = bad.startPosition.row;
  const nearby = code.split('\n').slice(Math.max(0, row - 1), bad.endPosition.row + 1).join('\n').slice(0, 2000);
  const maybeMacro = language === 'cpp' && /\b[A-Z][A-Z0-9_]{2,}\b|^\s*#/m.test(nearby);
  add('syntax', maybeMacro ? UNREADABLE : SYNTAX, bad, bad.isMissing ? `Missing ${bad.type}` : `Unexpected ${bad.text.trim().split('\n')[0].slice(0, 60) || 'text'}`);
}

const unwrap = (n: Node | null): Node | null => (n && /^(parenthesized_expression|condition_clause)$/.test(n.type) ? unwrap(n.namedChildren[0] ?? null) : n);

function shared(root: Node, functions: string[], locals: (fn: Node) => Node[], add: Add) {
  for (const n of find(root, 'if_statement', 'while_statement', 'do_statement')) {
    const test = unwrap(n.childForFieldName('condition'));
    // while ((line = next()) != null) is a comparison, and while ((x = f())) shows intent.
    if (test?.type === 'assignment_expression' && !/^\(\s*\(/.test(n.childForFieldName('condition')!.text)) add('assign-in-condition', ASSIGN, test);
  }
  for (const n of find(root, 'binary_expression')) {
    const by = n.childForFieldName('right');
    if (/^[/%]$/.test(n.childForFieldName('operator')?.text ?? '') && by && /^0+(\.0*)?[fFdDlL]?$/.test(by.text)) add('divide-by-zero', ZERO, n);
  }
  for (const n of find(root, 'while_statement', 'for_statement')) {
    const test = unwrap(n.childForFieldName('condition'));
    const forever = n.type === 'while_statement' ? /^(true|1)$/.test(test?.text ?? '') : !test && n.childForFieldName('body') !== null;
    if (forever && !find(n, 'break_statement', 'return_statement', 'throw_statement', 'goto_statement', 'co_yield_statement').length && !/\bexit\s*\(|\babort\s*\(|\bthrow\b/.test(n.text)) add('endless-loop', ENDLESS, n);
  }
  for (const fn of find(root, ...functions)) {
    const uses = new Map<string, number>();
    for (const id of find(fn, 'identifier')) uses.set(id.text, (uses.get(id.text) ?? 0) + 1);
    for (const name of locals(fn)) if (uses.get(name.text) === 1) add('unused-variable', UNUSED, name, `'${name.text}' is never used`);
  }
}

// Joined text with at least one value in it: "id = " + id
function joinsText(node: Node): boolean {
  return find(node, 'binary_expression').some((b) => {
    if (b.childForFieldName('operator')?.text !== '+') return false;
    const sides = [b.childForFieldName('left'), b.childForFieldName('right')];
    return sides.some((s) => s?.type === 'string_literal') && sides.some((s) => s && !/literal$/.test(s.type));
  });
}

// ── Java ────────────────────────────────────────────────────────────────────
const JAVA_IMPORTS: Record<string, string> = {
  ...Object.fromEntries('List ArrayList LinkedList Map HashMap LinkedHashMap TreeMap Set HashSet LinkedHashSet TreeSet Queue Deque ArrayDeque PriorityQueue Stack Vector Iterator Collection Collections Arrays Scanner Random Optional Objects Date Calendar UUID Comparator StringJoiner'.split(' ').map((n) => [n, 'java.util'])),
  ...Object.fromEntries('File FileReader FileWriter BufferedReader BufferedWriter InputStreamReader IOException FileNotFoundException InputStream OutputStream PrintWriter Serializable'.split(' ').map((n) => [n, 'java.io'])),
  ...Object.fromEntries('Files Paths Path'.split(' ').map((n) => [n, 'java.nio.file'])),
  ...Object.fromEntries('Connection DriverManager PreparedStatement ResultSet SQLException'.split(' ').map((n) => [n, 'java.sql'])),
  ...Object.fromEntries('LocalDate LocalDateTime LocalTime Duration Instant'.split(' ').map((n) => [n, 'java.time'])),
  ...Object.fromEntries('ExecutorService Executors TimeUnit CompletableFuture ConcurrentHashMap'.split(' ').map((n) => [n, 'java.util.concurrent'])),
  Collectors: 'java.util.stream', BigDecimal: 'java.math', BigInteger: 'java.math',
};

function java(root: Node, code: string, submitted: Set<string>, add: Add) {
  const imports = find(root, 'import_declaration');
  const importText = imports.map((n) => n.text);
  const rest = code.split('\n').filter((l) => !/^\s*import\s/.test(l)).join('\n');
  const words = new Set(rest.match(/\w+/g));
  for (const n of imports) {
    const name = /([\w$]+)\s*;/.exec(n.text)?.[1];
    if (name && !words.has(name)) add('unused-import', rule('unused', 'low', 'Unused import', 'It suggests a dependency that is not there.', 'Remove the import.'), n, `'${name}' is imported but never used`);
  }
  const reported = new Set<string>();
  const objects = find(root, 'method_invocation').map((n) => n.childForFieldName('object')).filter((n): n is Node => n?.type === 'identifier');
  for (const n of [...find(root, 'type_identifier'), ...objects]) {
    const pkg = Object.hasOwn(JAVA_IMPORTS, n.text) ? JAVA_IMPORTS[n.text] : null;
    if (!pkg || reported.has(n.text) || submitted.has(n.text) || n.parent?.type === 'scoped_type_identifier') continue;
    if (importText.some((t) => t.includes(`${pkg}.*`) || new RegExp(`\\.${n.text}\\s*;`).test(t))) continue;
    reported.add(n.text);
    add('missing-import', rule('undefined', 'high', 'Missing import', 'The compiler does not know this class, so the file will not compile.', `Add the import at the top of the file.`), n, `'${n.text}' is used but ${pkg}.${n.text} is not imported`);
  }

  shared(root, ['method_declaration', 'constructor_declaration'], (fn) => find(fn, 'local_variable_declaration').flatMap((d) => d.childrenForFieldName('declarator').map((v) => v?.childForFieldName('name') ?? null)).filter((n): n is Node => n !== null), add);

  for (const n of find(root, 'catch_clause')) {
    const body = n.childForFieldName('body');
    if (body && body.namedChildCount === 0) add('empty-catch', rule('practice', 'medium', 'Error is ignored', 'If something goes wrong, nobody will know.', 'Handle it, or at least log it.'), n, 'This catch block is empty');
    const type = find(n, 'catch_type')[0]?.text;
    if (type === 'Exception' || type === 'Throwable') add('broad-catch', rule('practice', 'low', 'Catches every kind of error', 'It also hides mistakes such as a NullPointerException.', 'Catch the specific exception you expect.'), n, `This catches ${type}`);
  }
  for (const n of find(root, 'binary_expression')) {
    const sides = [n.childForFieldName('left'), n.childForFieldName('right')];
    if (/^[!=]=$/.test(n.childForFieldName('operator')?.text ?? '') && sides.some((s) => s?.type === 'string_literal') && !sides.some((s) => s?.type === 'null_literal')) {
      add('string-equals', rule('runtime', 'high', 'Text compared with ==', '== asks whether two strings are the same object, so equal text can still give false.', 'Use "text".equals(value).'), n);
    }
  }
  for (const n of find(root, 'method_invocation')) {
    const name = n.childForFieldName('name')?.text ?? '';
    const on = n.childForFieldName('object')?.text ?? '';
    const args = n.childForFieldName('arguments');
    if (/^(executeQuery|executeUpdate|execute|prepareStatement|createQuery|createNativeQuery)$/.test(name) && args && joinsText(args)) add('sql-injection', SQL, n);
    if (name === 'exec' && /getRuntime\(\)$|^(rt|runtime)$/i.test(on)) add('system-command', COMMAND, n);
    if (name === 'getInstance' && on.endsWith('MessageDigest') && /"(MD5|SHA-?1)"/i.test(args?.text ?? '')) add('weak-hash', rule('security', 'medium', 'Weak hash (MD5 or SHA-1)', 'Both can be broken quickly on ordinary computers.', 'Use SHA-256; for passwords use bcrypt, scrypt or Argon2.'), n);
    if (name === 'printStackTrace') add('print-stack-trace', rule('practice', 'low', 'Error only printed', 'The program carries on as if nothing happened, and a server may never show this output.', 'Handle the error, or use a logger.'), n);
  }
  for (const n of find(root, 'object_creation_expression')) {
    if (n.childForFieldName('type')?.text === 'ObjectInputStream') add('deserialise', rule('security', 'high', 'Loads Java objects from data', 'Data someone else made can run code while it loads.', 'Use JSON for data from outside.'), n);
  }
  // for (...) { text += x; } copies the whole text every time.
  for (const loop of find(root, 'for_statement', 'enhanced_for_statement', 'while_statement')) {
    for (const n of find(loop, 'assignment_expression')) {
      if (n.childForFieldName('operator')?.text === '+=' && find(n.childForFieldName('right')!, 'string_literal').length) add('string-in-loop', rule('performance', 'low', 'Text joined inside a loop', 'Java copies the whole text each time, which gets slow.', 'Use a StringBuilder.'), n);
    }
  }
  for (const n of find(root, 'class_declaration', 'interface_declaration', 'enum_declaration', 'record_declaration')) {
    const name = n.childForFieldName('name');
    if (name && !/^[A-Z][A-Za-z0-9]*$/.test(name.text)) add('class-name', rule('style', 'low', 'Class name style', 'Java classes are written LikeThis.', 'Start with a capital and leave out underscores.'), name, `Class '${name.text}'`);
  }
  for (const n of find(root, 'method_declaration')) {
    const name = n.childForFieldName('name');
    if (name && !/^[a-z][A-Za-z0-9]*$/.test(name.text) && !/@Test/.test(n.namedChildren[0]?.text ?? '')) add('method-name', rule('style', 'low', 'Method name style', 'Java methods are written likeThis.', 'Start with a small letter and leave out underscores.'), name, `Method '${name.text}'`);
  }
}

// ── C++ ─────────────────────────────────────────────────────────────────────
const OVERFLOW = rule('security', 'high', 'Can write past the end of a buffer', 'This function does not check the size, so long input overwrites other memory.', 'Use std::string, or a version that takes the size, such as snprintf.');
const HEADERS: Record<string, string[]> = {
  iostream: ['cout', 'cin', 'cerr', 'endl'], vector: ['vector'], map: ['map', 'multimap'], set: ['set', 'multiset'], unordered_map: ['unordered_map'], unordered_set: ['unordered_set'],
  queue: ['queue', 'priority_queue'], stack: ['stack'], deque: ['deque'], list: ['list'], array: ['array'],
  algorithm: ['sort', 'reverse', 'find_if', 'max_element', 'min_element', 'lower_bound', 'upper_bound', 'next_permutation'], numeric: ['accumulate', 'iota'],
  memory: ['unique_ptr', 'shared_ptr', 'make_unique', 'make_shared'], fstream: ['ifstream', 'ofstream', 'fstream'], sstream: ['stringstream', 'ostringstream', 'istringstream'],
  thread: ['thread'], mutex: ['mutex', 'lock_guard', 'unique_lock'], functional: ['function'], optional: ['optional'],
};
const HEADER_OF = new Map(Object.entries(HEADERS).flatMap(([h, names]) => names.map((n) => [n, h] as const)));

function cpp(root: Node, fileName: string, add: Add) {
  const includes = find(root, 'preproc_include').map((n) => n.childForFieldName('path')?.text ?? '');
  const usesStd = find(root, 'using_declaration').find((n) => /^using\s+namespace\s+std\s*;/.test(n.text));
  // The person's own headers may include more, and bits/stdc++.h includes everything.
  if (!includes.some((i) => i.startsWith('"') || i.includes('stdc++'))) {
    const reported = new Set<string>();
    const names = find(root, 'qualified_identifier')
      .filter((n) => n.childForFieldName('scope')?.text === 'std')
      .map((n) => [n, n.childForFieldName('name')?.text.replace(/<[\s\S]*$/, '') ?? ''] as const);
    if (usesStd) names.push(...find(root, 'identifier', 'type_identifier').filter((n) => /^(cout|cin|cerr|endl)$/.test(n.text) || (n.type === 'type_identifier' && n.text === 'vector')).map((n) => [n, n.text] as const));
    for (const [node, name] of names) {
      const header = HEADER_OF.get(name);
      if (!header || reported.has(header) || includes.includes(`<${header}>`)) continue;
      reported.add(header);
      add('missing-include', rule('undefined', 'medium', 'Missing #include', 'It may compile only by luck, because another header happens to bring it in, or not at all.', 'Include the header at the top of the file.'), node, `std::${name} needs #include <${header}>`);
    }
  }
  if (usesStd && /\.(h|hh|hpp|hxx)$/i.test(fileName)) add('using-std-header', rule('practice', 'medium', 'using namespace in a header', 'Every file that includes this one gets all the names too, which can clash.', 'Write std:: in headers.'), usesStd);

  shared(root, ['function_definition'], (fn) => find(fn, 'declaration')
    .filter((d) => /^(primitive_type|sized_type_specifier)$/.test(d.childForFieldName('type')?.type ?? '') && !d.text.includes('maybe_unused'))
    .flatMap((d) => d.childrenForFieldName('declarator'))
    .map((d) => (d?.type === 'init_declarator' ? d.childForFieldName('declarator') : d))
    .filter((n): n is Node => n?.type === 'identifier'), add);

  for (const n of find(root, 'call_expression')) {
    const name = (n.childForFieldName('function')?.text ?? '').replace(/^std::/, '');
    const args = n.childForFieldName('arguments')?.namedChildren.filter((a) => a !== null) ?? [];
    // Fixed text has a known length, and so do numbers.
    const known = args[1]?.type === 'string_literal' && (name === 'strcpy' || name === 'strcat' || !/%[^%]*s/.test(args[1].text));
    if (/^(gets|strcpy|strcat|sprintf|vsprintf)$/.test(name) && !known) add('unsafe-copy', OVERFLOW, n, `${name}() does not check the size`);
    if (/^(scanf|fscanf|sscanf)$/.test(name) && args.some((a) => a.type === 'string_literal' && /%s/.test(a.text))) add('unsafe-copy', OVERFLOW, n, '%s reads text of any length');
    if (/^(system|popen|_popen)$/.test(name)) add('system-command', COMMAND, n);
    const format = name === 'printf' ? args[0] : name === 'fprintf' ? args[1] : null;
    if (format?.type === 'identifier' && args.at(-1)?.id === format.id) add('format-string', rule('security', 'medium', 'Text used as a format', 'If it contains % signs, printf reads memory it should not.', 'Write printf("%s", text).'), n);
  }

  const deleted = find(root, 'delete_expression').map((n) => ({ node: n, isArray: /^(::)?\s*delete\s*\[/.test(n.text), name: n.namedChildren.at(-1)?.text ?? '' }));
  const allocations = find(root, 'new_expression');
  const isArray = (n: Node) => n.childForFieldName('declarator')?.type === 'new_declarator';
  const target = (n: Node) => (n.parent?.type === 'init_declarator' ? n.parent.childForFieldName('declarator')?.text.replace(/^[*&\s]+/, '') : n.parent?.type === 'assignment_expression' ? n.parent.childForFieldName('left')?.text : undefined);
  for (const d of deleted) {
    const made = allocations.filter((a) => target(a) === d.name);
    if (made.length && made.every((a) => isArray(a) !== d.isArray)) add('delete-mismatch', rule('runtime', 'high', 'Wrong kind of delete', 'Memory from new[] must be freed with delete[], and new with delete. Mixing them can crash.', 'Match them, or use std::vector or std::unique_ptr.'), d.node, `'${d.name}' was made with ${isArray(made[0]) ? 'new[]' : 'new'}`);
  }
  for (const a of allocations) {
    const name = target(a);
    // Only when the pointer has a plain local name, stays in this file and is never freed or handed on.
    if (!name || !/^\w+$/.test(name) || deleted.some((d) => d.name === name)) continue;
    let fn = a.parent;
    while (fn && fn.type !== 'function_definition') fn = fn.parent;
    if (!fn || a.parent?.type !== 'init_declarator') continue;
    const handedOn = find(fn, 'identifier').some((id) => id.text === name && id.parent && /^(argument_list|return_statement|initializer_list)$/.test(id.parent.type))
      // Some objects free themselves once started: worker->Queue().
      || find(fn, 'call_expression').some((c) => c.childForFieldName('function')?.childForFieldName('argument')?.text === name)
      || find(fn, 'assignment_expression').some((x) => x.childForFieldName('right')?.text === name) || find(fn, 'init_declarator').some((x) => x.childForFieldName('value')?.text === name);
    if (!handedOn) add('memory-leak', rule('runtime', 'medium', 'Memory is never freed', 'Each call keeps its memory until the program ends.', 'Use std::unique_ptr or std::vector, or delete it.'), a, `'${name}' is created with new but never deleted`);
  }
  for (const n of find(root, 'null')) if (n.text === 'NULL') add('null-macro', rule('style', 'low', 'NULL instead of nullptr', 'NULL is a number, which can pick the wrong function.', 'Use nullptr.'), n);
}

export function checkCompiled(file: SourceFile, root: Node, submitted: Set<string>): Hit[] {
  const hits: Hit[] = [];
  const add: Add = (id, about, node, issue) => { hits.push({ ...about, rule: id, tool: TOOL, line: lineOf(node), issue: issue ?? about.title }); };
  syntax(root, file.content, file.language, add);
  if (file.language === 'java') java(root, file.content, submitted, add);
  else cpp(root, file.fileName, add);
  return hits;
}
