// Rules for the languages that have no checker which runs here: Go, Rust, C#, PHP, Kotlin, Swift,
// SQL, HTML, CSS, Dockerfiles and settings files, and a second set for Java and C++. They read
// names and shapes, not types, so each one only reports what the text itself shows.
import { find, lineOf, type Node } from './parse.ts';
import { checkShell } from './shell.ts';
import { rule, type Hit, type RuleInfo, type SourceFile } from './types.ts';

type Add = (id: string, about: RuleInfo, line: number, issue?: string) => void;

const SYNTAX = rule('syntax', 'critical', 'Syntax error', 'The compiler will refuse the file, so none of it can run.', 'Look at this line and the one before it for a missing bracket, quote or semicolon.');
const IGNORED = rule('practice', 'medium', 'Error is ignored', 'If something goes wrong, nobody will know.', 'Handle it, or at least log it.');
const COMMAND = rule('security', 'high', 'Runs a system command', 'If any part comes from a user, they can run their own commands on your computer.', 'Use a fixed command with separate arguments, and never put outside text into it.');
const SQL = rule('security', 'high', 'SQL built by joining text', 'If a value comes from a user, they can change the query and read or delete data (SQL injection).', 'Send the values separately, as parameters.');
const WEAK = rule('security', 'medium', 'Weak hash (MD5 or SHA-1)', 'Both can be broken quickly on ordinary computers.', 'Use SHA-256; for passwords use bcrypt, scrypt or Argon2.');
const CRASH = rule('runtime', 'medium', 'Stops the program when there is no value', 'This is fine only if the value can never be missing.', 'Handle the empty case.');
const TODO = rule('practice', 'info', 'Unfinished work', 'It is a note to come back to.', 'Finish it, or write it down where it will be seen.');
const DEBUG = rule('practice', 'low', 'Left-over debug output', 'It clutters the output and can show private data.', 'Remove it, or use a logger.');

const text = (n: Node | null | undefined) => n?.text ?? '';
const isText = (n: Node | null | undefined) => /string/.test(n?.type ?? '');
// "… " + x, or text with a value put into it, that starts like a query.
const QUERY = /["'`]\s*(select\s.+\sfrom|insert\s+into|update\s+\w+\s+set|delete\s+from)\b/is;
const looksJoined = (s: string, holes: RegExp) => QUERY.test(s) && (/["'`]\s*(\+|\.)\s*[\w$(]/.test(s) || /[\w)\]]\s*(\+|\.)\s*["'`]/.test(s) || holes.test(s));

function each(root: Node, add: Add, types: string[], test: (n: Node) => boolean, id: string, about: RuleInfo, issue?: (n: Node) => string) {
  for (const n of find(root, ...types)) if (test(n)) add(id, about, lineOf(n), issue?.(n));
}
const calls = (root: Node, type: string, name: RegExp) => find(root, type).filter((n) => name.test(text(n.childForFieldName('function') ?? n.firstChild)));
const emptyBody = (n: Node | null | undefined) => Boolean(n && n.namedChildren.every((c) => !c || /comment/.test(c.type) || (c.type === 'statements' && c.namedChildCount === 0)));

function go(root: Node, code: string, add: Add) {
  each(root, add, ['short_var_declaration', 'assignment_statement'], (n) => /(^|,\s*)_\s*:?=\s*\w[\w.]*\(/.test(n.text) && !/\brange\b/.test(n.text), 'ignored-error', IGNORED, () => 'The error of this call is thrown away with _');
  for (const n of find(root, 'if_statement')) {
    if (/^\w*err\w*\s*!=\s*nil$/i.test(text(n.childForFieldName('condition'))) && emptyBody(n.childForFieldName('consequence'))) add('empty-error', IGNORED, lineOf(n), 'The error is checked, but nothing is done about it');
  }
  for (const loop of find(root, 'for_statement')) for (const d of find(loop, 'defer_statement')) add('defer-in-loop', rule('performance', 'medium', 'defer inside a loop', 'Nothing deferred runs until the whole function ends, so files and locks pile up.', 'Move the body of the loop into its own function.'), lineOf(d));
  for (const n of calls(root, 'call_expression', /^exec\.Command(Context)?$/)) if (/"(sh|bash|cmd)"/.test(n.text) || /\+/.test(text(n.childForFieldName('arguments')))) add('system-command', COMMAND, lineOf(n));
  each(root, add, ['call_expression'], (n) => /\.(Query|QueryRow|Exec)(Context)?$/.test(text(n.childForFieldName('function'))) && (looksJoined(n.text, /(?!)/) || /fmt\.Sprintf\(\s*["`]\s*(select|insert|update|delete)/i.test(n.text)), 'sql-injection', SQL);
  each(root, add, ['call_expression'], (n) => /^(md5|sha1)\.(New|Sum)$/.test(text(n.childForFieldName('function'))), 'weak-hash', WEAK);
  each(root, add, ['call_expression'], (n) => text(n.childForFieldName('function')) === 'panic', 'panic', rule('practice', 'low', 'Uses panic', 'It stops the whole program, and callers cannot handle it in the usual way.', 'Return an error instead.'));
  each(root, add, ['call_expression'], (n) => /^http\.(Get|Post)$/.test(text(n.childForFieldName('function'))), 'no-timeout', rule('runtime', 'medium', 'Request without a time limit', 'The default client waits for ever if the other side never answers.', 'Use an http.Client with a Timeout.'));
  if (/InsecureSkipVerify:\s*true/.test(code)) add('tls-off', rule('security', 'high', 'Certificate checks turned off', 'Anybody on the way can read and change what is sent.', 'Remove InsecureSkipVerify.'), code.slice(0, code.search(/InsecureSkipVerify/)).split('\n').length);
  const body = code.replace(/import\s*(\([\s\S]*?\)|"[^"]*")/g, '');
  for (const n of find(root, 'import_spec')) {
    const alias = text(n.childForFieldName('name'));
    const name = alias || text(n.childForFieldName('path')).replace(/"/g, '').split('/').filter((p) => !/^v\d+$/.test(p)).at(-1)!.replace(/^go-|\.v\d+$/g, '');
    if (alias !== '_' && alias !== '.' && /^\w+$/.test(name) && !new RegExp(`\\b${name}\\.`).test(body)) add('unused-import', rule('unused', 'high', 'Unused import', 'Go refuses to compile a file with an import that is not used.', 'Remove the import.'), lineOf(n), `'${name}' is imported but never used`);
  }
}

function rust(root: Node, code: string, add: Add) {
  const inTest = (n: Node) => { for (let p: Node | null = n; p; p = p.parent) if (p.type === 'mod_item' && /tests?/.test(text(p.childForFieldName('name')))) return true; return false; };
  each(root, add, ['call_expression'], (n) => /\.(unwrap|expect)$/.test(text(n.childForFieldName('function'))) && !inTest(n), 'unwrap', CRASH, (n) => `${/unwrap$/.test(text(n.childForFieldName('function'))) ? 'unwrap()' : 'expect()'} stops the program if this fails`);
  each(root, add, ['unsafe_block'], (n) => !/SAFETY/i.test(n.previousSibling?.text ?? '') && !/SAFETY/i.test(code.split('\n')[n.startPosition.row - 1] ?? ''), 'unsafe', rule('security', 'medium', 'unsafe without a reason', 'The compiler no longer checks memory here, and the next reader cannot tell why it is right.', 'Add a "SAFETY:" comment, or write it without unsafe.'));
  each(root, add, ['macro_invocation'], (n) => /^(todo|unimplemented)$/.test(text(n.childForFieldName('macro'))), 'todo-macro', rule('runtime', 'high', 'Not written yet', 'The program stops here when it gets this far.', 'Write this part.'));
  each(root, add, ['macro_invocation'], (n) => text(n.childForFieldName('macro')) === 'panic' && !inTest(n), 'panic', rule('practice', 'low', 'Uses panic!', 'It stops the thread, and callers cannot handle it in the usual way.', 'Return a Result instead.'));
  each(root, add, ['macro_invocation'], (n) => text(n.childForFieldName('macro')) === 'dbg', 'debug', DEBUG);
  each(root, add, ['macro_invocation'], (n) => text(n.childForFieldName('macro')) === 'format' && /"\s*(select\s.+from|insert\s+into|update\s+\w+\s+set|delete\s+from)[^"]*\{/is.test(n.text), 'sql-injection', SQL);
  each(root, add, ['let_declaration'], (n) => text(n.childForFieldName('pattern')) === '_' && /\)$/.test(text(n.childForFieldName('value'))), 'ignored-error', IGNORED, () => 'The result of this call is thrown away with _');
  for (const loop of find(root, 'for_expression', 'while_expression', 'loop_expression')) for (const c of calls(loop, 'call_expression', /\.clone$/)) add('clone-in-loop', rule('performance', 'low', 'Copies inside a loop', 'Each round makes a full copy.', 'Borrow the value, or copy it once before the loop.'), lineOf(c));
}

function csharp(root: Node, _code: string, add: Add) {
  for (const n of find(root, 'catch_clause')) {
    if (emptyBody(n.childForFieldName('body'))) add('empty-catch', IGNORED, lineOf(n), 'This catch block is empty');
    else if (/^\(\s*Exception\b/.test(text(find(n, 'catch_declaration')[0])) && !/throw/.test(n.text)) add('broad-catch', rule('practice', 'low', 'Catches every kind of error', 'It also hides mistakes such as a NullReferenceException.', 'Catch the specific exception you expect.'), lineOf(n));
  }
  each(root, add, ['throw_statement'], (n) => /^throw\s+(ex|e|err|error)\s*;$/.test(n.text), 'rethrow', rule('practice', 'medium', 'Loses where the error came from', '"throw ex" starts the stack trace again at this line.', 'Write "throw;" on its own.'));
  for (const n of find(root, 'method_declaration', 'local_function_statement')) {
    const head = n.text.slice(0, Math.max(0, n.text.indexOf('(')));
    if (/\basync\s+void\b/.test(head) && !/EventArgs/.test(text(n.childForFieldName('parameters')))) add('async-void', rule('runtime', 'high', 'async void', 'Nobody can wait for it, and an error inside it stops the whole program.', 'Return Task.'), lineOf(n));
  }
  each(root, add, ['member_access_expression'], (n) => /^(Result)$/.test(text(n.childForFieldName('name'))) && /Async\(/.test(text(n.childForFieldName('expression'))), 'blocking-async', rule('runtime', 'medium', 'Waits for async work by blocking', 'It can lock up the program for good.', 'Use await.'));
  each(root, add, ['invocation_expression'], (n) => /\.Wait$/.test(text(n.childForFieldName('function'))) && /Async\(/.test(n.text), 'blocking-async', rule('runtime', 'medium', 'Waits for async work by blocking', 'It can lock up the program for good.', 'Use await.'));
  each(root, add, ['object_creation_expression'], (n) => /^(SqlCommand|MySqlCommand|NpgsqlCommand|SqliteCommand)$/.test(text(n.childForFieldName('type'))) && looksJoined(n.text, /\$@?"[^"]*\{/), 'sql-injection', SQL);
  each(root, add, ['assignment_expression'], (n) => /\.CommandText\s*=/.test(n.text) && looksJoined(n.text, /\$@?"[^"]*\{/), 'sql-injection', SQL);
  each(root, add, ['invocation_expression'], (n) => /^(MD5|SHA1)\.(Create|HashData)$/.test(text(n.childForFieldName('function'))), 'weak-hash', WEAK);
  each(root, add, ['invocation_expression'], (n) => /^Process\.Start$/.test(text(n.childForFieldName('function'))) && /\+|\$"/.test(n.text), 'system-command', COMMAND);
  each(root, add, ['local_declaration_statement'], (n) => !/^(await\s+)?using\b/.test(n.text) && /new\s+(StreamReader|StreamWriter|FileStream|SqlConnection|HttpResponseMessage)\s*\(/.test(n.text), 'not-disposed', rule('runtime', 'medium', 'May stay open', 'Files and connections stay in use until they are closed.', 'Start the line with "using".'));
  for (const loop of find(root, 'for_statement', 'foreach_statement', 'while_statement')) for (const n of find(loop, 'assignment_expression')) if (/^\w+\s*\+=\s*(\$?")/.test(n.text)) add('string-in-loop', rule('performance', 'low', 'Text joined inside a loop', 'C# copies the whole text each time, which gets slow.', 'Use a StringBuilder.'), lineOf(n));
}

function php(root: Node, code: string, add: Add) {
  // Inside a call we cannot tell what is done to it, so only text that goes out as it came is reported.
  const straight = (from: Node, to: Node) => { for (let p = from.parent; p && p.id !== to.id; p = p.parent) if (/call_expression|cast_expression/.test(p.type)) return false; return true; };
  each(root, add, ['echo_statement', 'print_intrinsic'], (n) => find(n, 'variable_name').some((v) => /^\$_(GET|POST|REQUEST|COOKIE)$/.test(v.text) && straight(v, n)), 'xss', rule('security', 'high', 'Outside text put into the page', 'Somebody can send a link that runs their own script in your visitors\' browsers (XSS).', 'Put it through htmlspecialchars() first.'));
  each(root, add, ['function_call_expression', 'member_call_expression', 'assignment_expression'], (n) => (n.type === 'assignment_expression' || /(query|exec|prepare)$/i.test(text(n.childForFieldName('function') ?? n.childForFieldName('name')))) && !(n.type === 'assignment_expression' && /(query|exec|prepare)\s*\(/i.test(n.text)) && looksJoined(n.text, /"[^"]*(\{\$|\$[a-z_])/i), 'sql-injection', SQL);
  each(root, add, ['function_call_expression'], (n) => /^(exec|shell_exec|system|passthru|popen|proc_open)$/.test(text(n.childForFieldName('function'))), 'system-command', COMMAND);
  each(root, add, ['shell_command_expression'], () => true, 'system-command', COMMAND);
  each(root, add, ['function_call_expression'], (n) => /^(eval|assert|create_function)$/.test(text(n.childForFieldName('function'))), 'eval', rule('security', 'high', 'Runs text as code', 'If any part comes from a user, they control your server.', 'Do it without running text.'));
  each(root, add, ['function_call_expression'], (n) => text(n.childForFieldName('function')) === 'unserialize', 'deserialise', rule('security', 'high', 'Loads PHP objects from data', 'Data somebody else made can run code while it loads.', 'Use json_decode() for data from outside.'));
  each(root, add, ['function_call_expression'], (n) => /^(md5|sha1)$/.test(text(n.childForFieldName('function'))), 'weak-hash', WEAK);
  each(root, add, ['function_call_expression'], (n) => /^mysql_/.test(text(n.childForFieldName('function'))), 'old-mysql', rule('runtime', 'high', 'Removed function', 'The mysql_ functions were taken out in PHP 7, so this stops with an error.', 'Use PDO with prepared statements.'));
  each(root, add, ['function_call_expression'], (n) => /^(var_dump|print_r|var_export)$/.test(text(n.childForFieldName('function'))), 'debug', DEBUG);
  each(root, add, ['include_expression', 'include_once_expression', 'require_expression', 'require_once_expression'], (n) => /\$_(GET|POST|REQUEST)/.test(n.text), 'include', rule('security', 'critical', 'Visitor chooses which file runs', 'They can run or read any file on your server.', 'Pick the file from a fixed list.'));
  each(root, add, ['binary_expression'], (n) => /^[!=]=$/.test(text(n.childForFieldName('operator'))) && [n.childForFieldName('left'), n.childForFieldName('right')].some((s) => /^(true|false|null|0|''|"")$/i.test(text(s))), 'loose-equals', rule('runtime', 'medium', 'Loose comparison', 'With ==, PHP counts "", 0, "0", null and [] as the same.', 'Use ===.'));
  each(root, add, ['error_suppression_expression'], () => true, 'silenced', IGNORED, () => '@ hides every warning of this call');
  for (const n of find(root, 'catch_clause')) if (emptyBody(n.childForFieldName('body'))) add('empty-catch', IGNORED, lineOf(n), 'This catch block is empty');
  if (!/^\s*(<\?php|<\?=|<!|<html|<)/i.test(code)) add('no-tag', rule('syntax', 'critical', 'No opening <?php', 'Without it the server shows the code as text.', 'Start the file with <?php.'), 1);
}

function kotlin(root: Node, _code: string, add: Add) {
  each(root, add, ['unary_expression'], (n) => /!!$/.test(n.text), 'not-null', CRASH, (n) => `${n.text.slice(0, 60)} stops the program if it is null`);
  for (const n of find(root, 'catch_block')) {
    if (emptyBody(find(n, 'block')[0])) add('empty-catch', IGNORED, lineOf(n), 'This catch block is empty');
    else if (/:\s*(Exception|Throwable)\s*\)/.test(n.text.slice(0, 80)) && !/throw/.test(n.text)) add('broad-catch', rule('practice', 'low', 'Catches every kind of error', 'It also hides mistakes, and stops coroutines from being cancelled.', 'Catch the specific exception you expect.'), lineOf(n));
  }
  each(root, add, ['call_expression'], (n) => /^GlobalScope\.(launch|async)/.test(n.text), 'global-scope', rule('runtime', 'medium', 'Work that nobody stops', 'It goes on after the screen or request is gone, and its errors are lost.', 'Use a scope that ends with its owner.'));
  each(root, add, ['call_expression'], (n) => /^runBlocking\b/.test(n.text) && !/fun\s+main/.test(n.parent?.parent?.text.slice(0, 40) ?? ''), 'run-blocking', rule('performance', 'low', 'Blocks the thread', 'On the main thread the app stops answering.', 'Make the function suspend.'));
  each(root, add, ['call_expression'], (n) => /(rawQuery|execSQL|executeQuery|prepareStatement)\s*\(/.test(n.text) && looksJoined(n.text, /"[^"]*\$[{a-z]/i), 'sql-injection', SQL);
  each(root, add, ['call_expression'], (n) => /getInstance\(\s*"(MD5|SHA-?1)"/i.test(n.text), 'weak-hash', WEAK);
  const uses = new Map<string, number>();
  for (const id of find(root, 'identifier')) uses.set(id.text, (uses.get(id.text) ?? 0) + 1);
  for (const n of find(root, 'property_declaration')) {
    const name = text(find(n, 'variable_declaration')[0]?.namedChildren[0]);
    let p: Node | null = n.parent;
    while (p && p.type !== 'block' && p.type !== 'class_body') p = p.parent;
    if (name && p?.type === 'block' && uses.get(name) === 1) add('unused-variable', rule('unused', 'low', 'Unused variable', 'It is left over, or something was forgotten.', 'Remove it, or use it.'), lineOf(n), `'${name}' is never used`);
  }
}

function swift(root: Node, _code: string, add: Add) {
  each(root, add, ['postfix_expression'], (n) => n.childForFieldName('operation')?.type === 'bang', 'force-unwrap', CRASH, (n) => `${n.text.slice(0, 60)} stops the app if it is nil`);
  each(root, add, ['try_expression'], (n) => /^try!/.test(n.text), 'force-try', CRASH, () => 'try! stops the app if this fails');
  each(root, add, ['as_expression'], (n) => /\bas!/.test(n.text), 'force-cast', CRASH, () => 'as! stops the app if the type is another one');
  for (const n of find(root, 'catch_block')) if (!find(n, 'statements').length) add('empty-catch', IGNORED, lineOf(n), 'This catch block is empty');
  each(root, add, ['call_expression'], (n) => /^(Insecure\.(MD5|SHA1)|CC_MD5|CC_SHA1)/.test(n.text), 'weak-hash', WEAK);
  each(root, add, ['call_expression'], (n) => /^print\s*\(/.test(n.text), 'debug', DEBUG);
  each(root, add, ['lambda_literal'], (n) => /\bself\./.test(n.text) && !/\[\s*(weak|unowned)/.test(n.text) && /(sink|dataTask|asyncAfter|addObserver|scheduledTimer|completion)/.test(n.parent?.parent?.text.slice(0, 200) ?? ''), 'strong-self', rule('performance', 'medium', 'May keep the object alive', 'The closure holds on to self, and self may hold on to the closure, so neither is freed.', 'Start the closure with [weak self].'));
}

const onLines = (code: string, test: RegExp, add: Add, id: string, about: RuleInfo, issue?: (m: RegExpExecArray) => string) =>
  code.split('\n').forEach((l, i) => { const m = test.exec(l); if (m) add(id, about, i + 1, issue?.(m)); });

function sql(code: string, add: Add) {
  // Text and comments say nothing about the statement around them.
  const bare = code.replace(/--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'/g, (m) => m.replace(/[^\n]/g, ' '));
  let line = 1;
  for (const statement of bare.split(';')) {
    const at = line + (/^\s*/.exec(statement)![0].match(/\n/g)?.length ?? 0);
    line += statement.match(/\n/g)?.length ?? 0;
    const s = statement.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    const say = (id: string, about: RuleInfo, issue?: string) => add(id, about, at, issue);
    if (/^(update|delete)\b/i.test(s) && !/\bwhere\b/i.test(s)) say('no-where', rule('runtime', 'critical', 'Changes every row', 'Without WHERE it applies to the whole table.', 'Add a WHERE, or say in a comment that every row is meant.'), `${s.split(' ')[0].toUpperCase()} without a WHERE`);
    if (/\bselect\s+(\w+\.)?\*/i.test(s) && !/\bexists\s*\(\s*select \*/i.test(s)) say('select-star', rule('performance', 'low', 'Asks for every column', 'It reads more than is needed, and breaks when a column is added.', 'Name the columns.'));
    if (/^select\b/i.test(s) && /\bfrom\s+\w[\w.]*(\s+\w+)?\s*,\s*\w/i.test(s) && !/\bwhere\b/i.test(s)) say('cross-join', rule('performance', 'high', 'Every row with every row', 'Two tables without a condition multiply: 1,000 and 1,000 rows give a million.', 'Use JOIN … ON.'));
    if (/\blike\s*(?=$|\s)/i.test(s) && new RegExp("\\blike\\s+'%", 'i').test(code.split('\n').slice(at - 1, line).join(' '))) say('leading-wildcard', rule('performance', 'medium', 'Search that cannot use an index', 'A pattern that starts with % reads the whole table.', 'Use full-text search, or a pattern with a fixed start.'));
    if (/\bnot\s+in\s*\(\s*select\b/i.test(s)) say('not-in', rule('runtime', 'medium', 'NOT IN with a query', 'One NULL in the inner result, and nothing is found at all.', 'Use NOT EXISTS.'));
    if (/(=|<>|!=)\s*null\b/i.test(s) && !/^(update|create|alter)/i.test(s)) say('equals-null', rule('runtime', 'high', 'Compared with NULL', '"= NULL" is never true, so no row matches.', 'Use IS NULL or IS NOT NULL.'));
    if (/^create table\b/i.test(s) && !/\bprimary key\b/i.test(s) && !/\bas select\b/i.test(s)) say('no-key', rule('practice', 'medium', 'Table without a primary key', 'Two rows can be exactly the same, and no other table can point at one.', 'Add a primary key.'));
    if (/^create table\b/i.test(s) && /\b(password|passwd|pwd)\s+(var)?(char|text)/i.test(s)) say('plain-password', rule('security', 'medium', 'Column for a password', 'If this holds the password itself, everybody who reads the table has it.', 'Store only a slow hash (bcrypt, scrypt or Argon2), and name the column so.'));
    if (/^(drop table|drop database|truncate)\b/i.test(s)) say('drop', rule('practice', 'medium', 'Deletes everything in it', 'There is no undo.', 'Check that a backup exists.'), s.slice(0, 60));
    if (/^grant all\b/i.test(s) || /\bto public\b/i.test(s) && /^grant\b/i.test(s)) say('grant-all', rule('security', 'medium', 'Gives away more than needed', 'If that account is taken over, so is everything it can reach.', 'Grant only what it uses.'));
    if (/^select\b/i.test(s) && /\border by rand(om)?\s*\(\s*\)/i.test(s)) say('random-order', rule('performance', 'medium', 'Sorts the whole table at random', 'Every row gets a number and is sorted, for one result.', 'Pick a random id instead.'));
    if (/^insert into \w[\w.]* values\b/i.test(s)) say('insert-order', rule('practice', 'low', 'INSERT without column names', 'It breaks, or fills the wrong columns, when the table changes.', 'Name the columns.'));
  }
  const open = (bare.match(/\(/g)?.length ?? 0) - (bare.match(/\)/g)?.length ?? 0);
  if (open) add('brackets', SYNTAX, 1, `${Math.abs(open)} ${open > 0 ? 'bracket is never closed' : 'closing bracket too many'}`);
}

const A11Y = (severity: 'medium' | 'low', title: string, why: string, fix: string) => rule('practice', severity, title, why, fix);
const attrs = (tag: Node) => Object.fromEntries(tag.namedChildren.filter((c): c is Node => c?.type === 'attribute').map((a) => [text(find(a, 'attribute_name')[0]).toLowerCase(), text(find(a, 'attribute_value')[0]) || (a.text.includes('=') ? '' : 'true')]));
function html(root: Node, code: string, add: Add) {
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const t of find(root, 'start_tag', 'self_closing_tag')) if (text(find(t, 'tag_name')[0]).toLowerCase() === 'label') labels.add(attrs(t).for ?? '');
  let heading = 0;
  let h1 = 0;
  for (const t of find(root, 'start_tag', 'self_closing_tag')) {
    const name = text(find(t, 'tag_name')[0]).toLowerCase();
    const a = attrs(t);
    const line = lineOf(t);
    const element = t.parent;
    const inside = (element?.text ?? '').slice(t.text.length).replace(/<\/[^>]*>$/, '').replace(/<[^>]*>/g, '').trim();
    const spoken = a['aria-label'] || a['aria-labelledby'] || a.title;
    if (a.id && ids.has(a.id)) add('same-id', rule('runtime', 'medium', 'The same id twice', 'Labels, links and scripts find only the first one.', 'Give each its own id.'), line, `id "${a.id}" is used again`);
    if (a.id) ids.add(a.id);
    if (name === 'img' && a.alt === undefined) add('img-alt', A11Y('medium', 'Picture without a description', 'People who cannot see it do not learn what it shows.', 'Add alt="…", or alt="" if it is only decoration.'), line);
    if (name === 'html' && !a.lang) add('html-lang', A11Y('medium', 'Page without a language', 'Screen readers read it in the wrong accent.', 'Add lang="en" or the right one.'), line);
    if ((name === 'button' || (name === 'a' && a.href !== undefined)) && !inside && !spoken && !/<img[^>]+alt="[^"]+"/.test(element?.text ?? '')) add('no-name', A11Y('medium', `${name === 'a' ? 'Link' : 'Button'} without a name`, 'A screen reader only says "button".', 'Put words in it, or an aria-label.'), line);
    if (/^(input|select|textarea)$/.test(name) && !/^(hidden|submit|button|reset|image)$/.test(a.type ?? '') && !spoken && !(a.id && labels.has(a.id)) && !insideLabel(t)) add('no-label', A11Y('medium', 'Field without a label', 'It is not clear what to type, and a placeholder goes away while typing.', 'Add a <label for="…">.'), line);
    if (/^h[1-6]$/.test(name)) {
      const level = Number(name[1]);
      if (heading && level > heading + 1) add('heading-order', A11Y('low', 'Heading level skipped', 'People who jump from heading to heading think something is missing.', `Use h${heading + 1}.`), line, `h${level} follows h${heading}`);
      heading = level;
      h1 += level === 1 ? 1 : 0;
    }
    if (Object.keys(a).some((k) => /^on[a-z]+$/.test(k))) add('inline-handler', rule('practice', 'low', 'Script inside a tag', 'It mixes page and program, and strict security settings block it.', 'Use addEventListener in a script.'), line);
    if (/^(div|span)$/.test(name) && a.onclick !== undefined && !a.role) add('click-div', A11Y('medium', 'Clickable, but not a button', 'It cannot be reached with the keyboard.', 'Use a <button>.'), line);
    if (name === 'a' && a.target === '_blank' && !/noopener|noreferrer/.test(a.rel ?? '')) add('noopener', rule('security', 'low', 'New tab can change this page', 'In older browsers the opened page can send this one somewhere else.', 'Add rel="noopener".'), line);
    if (/^(script|link|img|iframe)$/.test(name) && /^http:\/\//i.test(a.src ?? a.href ?? '')) add('http', rule('security', 'medium', 'Loaded without encryption', 'It can be changed on the way, and browsers block it on secure pages.', 'Use https.'), line);
    if (/^(font|center|marquee|blink|big|strike)$/.test(name)) add('old-tag', rule('practice', 'low', 'Tag that was given up', 'Browsers may stop supporting it.', 'Use CSS.'), line, `<${name}>`);
    if (Number(a.tabindex) > 0) add('tabindex', A11Y('low', 'Changes the keyboard order', 'Everything with a positive tabindex comes first, which confuses people.', 'Use 0, or change the order in the page.'), line);
    if (name === 'meta' && a.name === 'viewport' && /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\D|$)/.test(a.content ?? '')) add('no-zoom', A11Y('medium', 'Zooming is turned off', 'People with weak sight cannot make it larger.', 'Remove user-scalable=no and maximum-scale.'), line);
  }
  if (/<html/i.test(code)) {
    if (!/^\s*<!doctype html/i.test(code)) add('doctype', rule('practice', 'low', 'No <!doctype html>', 'Browsers then use old layout rules.', 'Put it on the first line.'), 1);
    if (!/<title>[^<]+<\/title>/i.test(code)) add('title', A11Y('medium', 'Page without a title', 'Tabs, search results and screen readers have nothing to show.', 'Add a <title>.'), 1);
    if (!/name=["']?viewport/i.test(code)) add('viewport', rule('practice', 'medium', 'Not ready for phones', 'Without a viewport tag phones show a tiny desktop page.', 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.'), 1);
    if (h1 > 1) add('many-h1', A11Y('low', 'Several main headings', 'It is not clear what the page is about.', 'Keep one h1.'), 1, `${h1} h1 headings`);
  }
}
const insideLabel = (n: Node) => { for (let p: Node | null = n.parent; p; p = p.parent) if (/^<label/i.test(p.text)) return true; return false; };

const PIXELS = /^(-?[\d.]+)px$/;
function css(root: Node, code: string, add: Add) {
  const seen = new Map<string, number>();
  for (const r of find(root, 'rule_set')) {
    const selector = text(r.namedChildren[0]).replace(/\s+/g, ' ').trim();
    const block = find(r, 'block')[0];
    const place = `${r.parent?.type === 'stylesheet' ? '' : text(r.parent?.parent?.namedChildren[0])}|${selector}`;
    if (seen.has(place)) add('same-selector', rule('duplicate', 'low', 'The same selector again', 'The two have to be read together to know the result.', `Join it with line ${seen.get(place)}.`), lineOf(r), selector.slice(0, 80));
    else seen.set(place, lineOf(r));
    if (block && !block.namedChildren.some((c) => c && !/comment/.test(c.type))) add('empty-rule', rule('unused', 'low', 'Empty rule', 'It does nothing.', 'Remove it.'), lineOf(r));
    if ((selector.match(/#[\w-]+/g)?.length ?? 0) > 1 || selector.split(/[\s>+~]+/).length > 4) add('strong-selector', rule('practice', 'low', 'Selector that is hard to override', 'Later styles have to be even longer to win.', 'Use one class.'), lineOf(r), selector.slice(0, 80));
    const own = new Map<string, string>();
    for (const d of block?.namedChildren.filter((c): c is Node => c?.type === 'declaration') ?? []) {
      const name = text(find(d, 'property_name')[0]);
      const value = d.text.replace(/^[^:]*:\s*/, '').replace(/;$/, '').trim();
      if (own.get(name) === value) add('same-property', rule('duplicate', 'low', 'Set twice', 'The first one has no effect.', 'Remove one.'), lineOf(d), name);
      own.set(name, value);
      if (/!important/.test(value)) add('important', rule('practice', 'low', '!important', 'It beats every other rule, so the next change needs another one.', 'Make the selector a little stronger instead.'), lineOf(d), `${name} with !important`);
      if (name === 'outline' && /^(none|0)\b/.test(value) && /:focus/.test(selector) && !/box-shadow|border|background/.test(block!.text)) add('no-focus', A11Y('medium', 'Hides where the keyboard is', 'People who use the keyboard cannot see what they are on.', 'Style :focus-visible instead of removing it.'), lineOf(d));
      if (name === 'font-size' && Number(PIXELS.exec(value)?.[1]) < 12) add('tiny-text', A11Y('low', 'Very small text', 'Many people cannot read it.', 'Use at least 12px.'), lineOf(d), value);
      if (name === 'width' && Number(PIXELS.exec(value)?.[1]) > 480) add('fixed-width', rule('practice', 'low', 'Wider than a phone', 'The page scrolls sideways on small screens.', 'Use max-width.'), lineOf(d), value);
    }
  }
  onLines(code, /@import\s/, add, 'import', rule('performance', 'low', '@import in CSS', 'The browser finds the second file only after it has read the first.', 'Use <link>, or a build step.'));
}

function docker(code: string, add: Add) {
  const lines = code.split('\n');
  const at = (test: RegExp) => lines.findIndex((l) => test.test(l)) + 1;
  onLines(code, /^\s*FROM\s+(?!scratch\b)(\S+)/i, add, 'latest', rule('practice', 'medium', 'Version not fixed', 'The same file can build something else tomorrow.', 'Name a version, such as node:22-alpine.'), undefined);
  // The line above matches every FROM; keep only those without a version.
  const lastUser = lines.findLast((l) => /^\s*USER\s+/i.test(l));
  if (at(/^\s*FROM\s/i) && (!lastUser || /USER\s+(root|0)\b/i.test(lastUser))) add('root', rule('security', 'medium', 'Runs as root', 'Whoever breaks into the program owns the whole container.', 'Add USER with an ordinary user before CMD.'), at(/^\s*(CMD|ENTRYPOINT)/i) || lines.length);
  onLines(code, /^\s*(ENV|ARG)\s+\w*(PASSWORD|SECRET|TOKEN|API_?KEY)\w*\s*=?\s*\S+/i, add, 'secret-env', rule('security', 'high', 'Secret kept in the image', 'Everybody who has the image can read it.', 'Give it to the container when it starts, or use a build secret.'));
  onLines(code, /^\s*ADD\s+(?!https?:|\S+\.(tar|tgz|gz))/i, add, 'add', rule('practice', 'low', 'ADD instead of COPY', 'ADD also unpacks and downloads, which can surprise.', 'Use COPY.'));
  onLines(code, /apt-get\s+install(?!.*--no-install-recommends)/, add, 'apt', rule('performance', 'low', 'Installs more than needed', 'Suggested packages make the image larger.', 'Add --no-install-recommends.'));
  onLines(code, /^\s*RUN\s+apt-get\s+update\s*$/, add, 'apt-update', rule('runtime', 'medium', 'Package list on its own', 'Docker keeps the old list, and a later install then fails.', 'Write apt-get update && apt-get install in one RUN.'));
  onLines(code, /(curl|wget)[^|\n]*\|\s*(sudo\s+)?(ba)?sh/, add, 'pipe-shell', rule('security', 'medium', 'Runs a script straight from the internet', 'Whatever the other side sends today is run.', 'Download it, check its sum, then run it.'));
  onLines(code, /^\s*(CMD|ENTRYPOINT)\s+(?!\[)/i, add, 'shell-form', rule('practice', 'low', 'Command run through a shell', 'The program never hears that it should stop.', 'Write it as a list: CMD ["node", "server.js"].'));
  const all = at(/^\s*COPY\s+\.\s+/i);
  const install = at(/npm (ci|install)|pip install|yarn install|pnpm install/);
  if (all && install && all < install) add('cache', rule('performance', 'medium', 'Installs everything again each time', 'Any change to the code throws away the saved install step.', 'Copy only the package list first, install, then copy the rest.'), all);
}

function settings(name: string, code: string, add: Add) {
  const base = name.split('/').pop()!.toLowerCase();
  if (base.endsWith('.json')) {
    try {
      const data = JSON.parse(code.replace(/^\uFEFF/, '')) as Record<string, unknown> | null;
      if (base === 'package.json' && data && typeof data === 'object') {
        for (const [key, list] of Object.entries(data).filter(([k]) => /dependencies$/i.test(k))) for (const [dep, version] of Object.entries((list ?? {}) as Record<string, string>)) {
          const line = code.split('\n').findIndex((l) => l.includes(`"${dep}"`)) + 1;
          if (/^(\*|latest|)$/.test(String(version))) add('any-version', rule('practice', 'medium', 'Any version is accepted', 'The next install can bring a version that does not work.', 'Name a version.'), line || 1, `${dep} (${key})`);
          if (/^(http:|git\+http:)/.test(String(version))) add('http-dep', rule('security', 'high', 'Package loaded without encryption', 'It can be swapped on the way.', 'Use https or the registry.'), line || 1, dep);
        }
        for (const [s, command] of Object.entries((data.scripts ?? {}) as Record<string, string>)) if (/^(pre|post)?install$/.test(s) && /curl|wget|http/.test(String(command))) add('install-script', rule('security', 'medium', 'Downloads something while installing', 'It runs on every computer that installs this.', 'Leave it out if you can.'), code.split('\n').findIndex((l) => l.includes(`"${s}"`)) + 1 || 1);
      }
    } catch (err) {
      const at = Number(/position (\d+)/.exec((err as Error).message)?.[1] ?? 0);
      // Settings files of editors and TypeScript may hold comments.
      if (!/^(tsconfig.*|jsconfig|settings|launch|\.eslintrc)\.json$/.test(base)) add('json', rule('syntax', 'critical', 'Not valid JSON', 'No program can read the file.', 'Look for a missing comma or quote, or a comma after the last item.'), code.slice(0, at).split('\n').length);
    }
  }
  if (/\.ya?ml$/.test(base)) {
    onLines(code, /^ *\t/, add, 'yaml-tab', rule('syntax', 'critical', 'Tab in a YAML file', 'YAML allows only spaces for indentation.', 'Use spaces.'));
    onLines(code, /privileged:\s*true/, add, 'privileged', rule('security', 'high', 'Container with full rights', 'It can do anything to the computer it runs on.', 'Give it only the rights it needs.'));
    onLines(code, /\/var\/run\/docker\.sock/, add, 'docker-sock', rule('security', 'high', 'Docker control handed over', 'Who gets into this container controls all the others.', 'Leave it out.'));
    onLines(code, /^\s*image:\s*['"]?[\w./-]+(:latest)?['"]?\s*$/, add, 'latest', rule('practice', 'medium', 'Version not fixed', 'It can be another program tomorrow.', 'Name a version.'));
    onLines(code, /uses:\s*[\w-]+\/[\w./-]+@(main|master)\b/, add, 'action-branch', rule('security', 'medium', 'Action follows a branch', 'Whoever changes that branch runs code with your secrets.', 'Use a version or a commit.'));
    onLines(code, /\$\{\{\s*github\.event\.(issue|pull_request|comment)[\w.]*\.(title|body)/, add, 'action-injection', rule('security', 'high', 'Outside text inside a script', 'Somebody can write commands into a title and have them run.', 'Put it into an environment variable first.'));
    const keys = new Map<string, number>();
    code.split('\n').forEach((l, i) => { const m = /^([\w.-]+):/.exec(l); if (l.startsWith('---')) keys.clear(); if (m) { if (keys.has(m[1])) add('same-key', rule('runtime', 'high', 'The same key twice', 'Only the last one counts.', 'Join them.'), i + 1, `"${m[1]}" was already on line ${keys.get(m[1])}`); keys.set(m[1], i + 1); } });
  }
  if (base === 'requirements.txt') onLines(code, /^\s*([A-Za-z][\w.-]*)\s*(#.*)?$/, add, 'any-version', rule('practice', 'medium', 'Any version is accepted', 'The next install can bring a version that does not work.', 'Write name==1.2.3.'), (m) => m[1]);
  if (/(^|\.)env(\.|$)/.test(base)) add('env-file', rule('security', 'medium', 'Settings file with secrets', 'Files like this must not be shared or put on GitHub.', 'Add it to .gitignore, and share an .env.example with empty values.'), 1);
  onLines(code, /^(?!\s*[#;/]).*\b(debug)["']?\s*[:=]\s*["']?(true|1)\b/i, add, 'debug-on', rule('security', 'medium', 'Debug mode is on', 'Visitors can see the inside of the program when it fails.', 'Turn it off for the real site.'));
}

// A second look at Java and C++, beyond compiled.ts.
export function moreJava(root: Node, code: string, add: Add) {
  each(root, add, ['local_variable_declaration'], (n) => /new\s+(FileInputStream|FileOutputStream|FileReader|FileWriter|BufferedReader|BufferedWriter|Scanner|PrintWriter|Socket)\s*\(/.test(n.text) && !/System\.in/.test(n.text) && n.parent?.type !== 'resource_specification' && !new RegExp(`\\b${text(n.childForFieldName('declarator')?.childForFieldName('name'))}\\.close\\(`).test(code), 'not-closed', rule('runtime', 'medium', 'Never closed', 'The file stays in use, and what was written may be lost.', 'Open it inside try ( … ).'));
  for (const c of find(root, 'class_declaration')) {
    const methods = find(c, 'method_declaration').map((m) => text(m.childForFieldName('name')));
    if (methods.includes('equals') !== methods.includes('hashCode')) add('equals-hashcode', rule('runtime', 'medium', 'equals and hashCode belong together', 'HashMap and HashSet lose objects when only one is written.', `Write ${methods.includes('equals') ? 'hashCode' : 'equals'} as well.`), lineOf(c));
  }
  for (const n of find(root, 'switch_block_statement_group')) if (n.nextNamedSibling?.type === n.type && n.namedChildCount > 1 && !/\b(break|return|throw|continue|yield)\b[^{}]*[;}\s]*$/.test(n.text) && !/fall/i.test(n.text)) add('fall-through', rule('runtime', 'medium', 'Runs on into the next case', 'Without break the code of the next case runs too.', 'Add break, or a comment that it is meant.'), lineOf(n));
  for (const loop of find(root, 'enhanced_for_statement')) {
    const list = text(loop.childForFieldName('value'));
    each(loop, add, ['method_invocation'], (n) => /^(remove|add)$/.test(text(n.childForFieldName('name'))) && text(n.childForFieldName('object')) === list, 'change-while-looping', rule('runtime', 'high', 'List changed while going through it', 'It stops with a ConcurrentModificationException.', 'Use removeIf, or change a copy.'));
  }
  each(root, add, ['binary_expression'], (n) => /^[!=]=$/.test(text(n.childForFieldName('operator'))) && [n.childForFieldName('left'), n.childForFieldName('right')].every((s) => /^\d*\.\d+[fd]?$|\bdouble\b/i.test(text(s)) || /\.\d/.test(text(s))), 'float-equals', rule('runtime', 'medium', 'Decimals compared with ==', '0.1 + 0.2 is not exactly 0.3.', 'Compare the difference with a small number.'));
  each(root, add, ['field_declaration'], (n) => /\bpublic\b/.test(n.text) && !/\bfinal\b/.test(n.text), 'public-field', rule('practice', 'low', 'Public field', 'Anybody can change it, so nothing can be checked.', 'Make it private, with a method to read it.'));
  each(root, add, ['method_invocation'], (n) => /^(Integer|Double|Long)$/.test(text(n.childForFieldName('object'))) && /^parse/.test(text(n.childForFieldName('name'))) && !/NumberFormatException|Exception/.test(code), 'parse', rule('runtime', 'low', 'Number from text without a check', 'Text such as "abc" stops the program.', 'Catch NumberFormatException.'));
  each(root, add, ['method_invocation'], (n) => n.childForFieldName('name')?.text === 'random' && text(n.childForFieldName('object')) === 'Math' && /token|password|secret|otp|session/i.test(n.parent?.parent?.text.slice(0, 200) ?? ''), 'weak-random', rule('security', 'high', 'Secret from ordinary random numbers', 'They can be guessed.', 'Use SecureRandom.'));
}
export function moreCpp(root: Node, code: string, add: Add) {
  for (const fn of find(root, 'function_definition')) {
    const body = fn.childForFieldName('body');
    const type = text(fn.childForFieldName('type'));
    const name = text(fn.childForFieldName('declarator'));
    if (body && /^(int|double|float|long|bool|char|std::string|string|auto&?|size_t|unsigned)\b/.test(type) && !/^main\b/.test(name) && !find(body, 'return_statement', 'throw_statement').length && !/\b(exit|abort|co_return)\b/.test(body.text) && type !== 'auto') add('no-return', rule('runtime', 'high', 'Nothing is returned', 'The caller gets a random value.', `Return a ${type}.`), lineOf(fn));
    const locals = new Set(find(body ?? fn, 'declaration').filter((d) => !/\bstatic\b/.test(d.text)).flatMap((d) => d.childrenForFieldName('declarator')).map((d) => (d?.type === 'init_declarator' ? d.childForFieldName('declarator') : d)).filter((d) => d?.type === 'identifier' || d?.type === 'array_declarator').map((d) => text(d?.type === 'array_declarator' ? d.childForFieldName('declarator') : d)));
    each(fn, add, ['return_statement'], (n) => { const m = /^return\s+&(\w+)\s*;$/.exec(n.text); return Boolean(m && locals.has(m[1])); }, 'return-local', rule('runtime', 'high', 'Address of something that is gone', 'The variable ends with the function, so the caller reads freed memory.', 'Return the value itself.'));
    // Used before it was given a value.
    for (const d of find(body ?? fn, 'declaration')) {
      if (!/^(primitive_type|sized_type_specifier)$/.test(d.childForFieldName('type')?.type ?? '') || /\b(static|extern)\b/.test(d.text)) continue;
      for (const v of d.childrenForFieldName('declarator')) {
        if (v?.type !== 'identifier') continue;
        const next = find(body!, 'identifier').find((n) => n.text === v.text && n.startIndex > v.startIndex);
        const p = next?.parent;
        if (p && ((p.type === 'assignment_expression' && p.childForFieldName('operator')?.text !== '=' && p.childForFieldName('left')?.id === next!.id) || p.type === 'update_expression' || p.type === 'return_statement')) add('uninitialised', rule('runtime', 'high', 'Used before it has a value', 'It holds whatever was in memory before.', 'Give it a value where it is made.'), lineOf(next!), `'${v.text}' has no value yet`);
      }
    }
  }
  each(root, add, ['binary_expression'], (n) => /^<=$/.test(text(n.childForFieldName('operator'))) && /\.(size|length)\(\)$/.test(text(n.childForFieldName('right'))) && n.parent?.type === 'for_statement', 'off-by-one', rule('runtime', 'high', 'Goes one too far', 'The last place is size() - 1, so this reads past the end.', 'Use <.'));
  for (const n of find(root, 'case_statement')) if (n.nextNamedSibling?.type === n.type && n.namedChildCount > 1 && !/\b(break|return|throw|continue|goto)\b|\[\[fallthrough\]\]/.test(n.text)) add('fall-through', rule('runtime', 'medium', 'Runs on into the next case', 'Without break the code of the next case runs too.', 'Add break, or [[fallthrough]].'), lineOf(n));
  for (const c of find(root, 'class_specifier')) if (/\bvirtual\b/.test(c.text) && !/virtual\s+~|~\w+\s*\([^)]*\)\s*(override|= default|\{)/.test(c.text)) add('virtual-destructor', rule('runtime', 'medium', 'Destructor is not virtual', 'Deleting through a base pointer leaves half of the object behind.', 'Add virtual ~Name() = default;'), lineOf(c));
  each(root, add, ['catch_clause'], (n) => emptyBody(n.childForFieldName('body')), 'empty-catch', IGNORED, () => 'This catch block is empty');
  each(root, add, ['parameter_declaration'], (n) => /^(const\s+)?std::(string|vector|map|set|unordered_map)\b/.test(n.text) && !/[&*]/.test(n.text) && n.parent?.parent?.parent?.type === 'function_definition', 'by-value', rule('performance', 'low', 'Copied for every call', 'The whole object is copied each time.', 'Use const …&.'));
  each(root, add, ['call_expression'], (n) => text(n.childForFieldName('function')) === 'rand' && /token|password|secret|otp|session/i.test(n.parent?.parent?.text.slice(0, 200) ?? ''), 'weak-random', rule('security', 'high', 'Secret from ordinary random numbers', 'They can be guessed.', 'Use the random generator of your operating system.'));
  if (/#define\s+\w+\([^)]*\)\s+(?!\().*[*+-]/.test(code)) onLines(code, /#define\s+(\w+)\([^)]*\)\s+(?!\().*[*+-]/, add, 'macro', rule('practice', 'low', 'Macro without brackets', 'SQUARE(1 + 2) can become 1 + 2 * 1 + 2.', 'Use an inline or constexpr function.'), (m) => m[1]);
}

const TREE: Partial<Record<SourceFile['language'], (root: Node, code: string, add: Add) => void>> = { go, rust, csharp, php, kotlin, swift, html, css };

export function checkMore({ fileName, language, content }: SourceFile, root: Node | null): Hit[] {
  const hits: Hit[] = [];
  const add: Add = (id, about, line, issue) => hits.push({ ...about, rule: id, tool: 'CodeVerity', line, issue: issue ?? about.title });
  if (root && TREE[language]) {
    if (root.hasError) {
      let bad: Node | null = root;
      while (bad && !bad.isError && !bad.isMissing) bad = bad.children.find((c): c is Node => Boolean(c && (c.hasError || c.isMissing || c.isError))) ?? null;
      // These grammars follow the newest syntax a little behind, so this is not called an error.
      add('syntax', { ...SYNTAX, ...(language === 'php' || language === 'kotlin' || language === 'swift' || language === 'html' ? { severity: 'medium', title: 'Part of the file could not be read', why: 'It may be a syntax error, or newer syntax than CodeVerity knows.', fix: 'Check this line. If it compiles, ignore this.' } : {}) }, bad ? lineOf(bad) : 1, bad?.isMissing ? `Missing ${bad.type}` : `Unexpected ${text(bad).trim().split('\n')[0].slice(0, 60) || 'text'}`);
    }
    TREE[language]!(root, content, add);
  }
  if (language === 'sql') sql(content, add);
  if (language === 'docker') docker(content, add);
  if (language === 'config') settings(fileName, content, add);
  if (language === 'shell') hits.push(...checkShell(fileName, content));
  if (language !== 'config') onLines(content, /(?:\/\/|#|--|<!--|\/\*)\s*(TODO|FIXME|XXX)\b(.*)/, add, 'todo', TODO, (m) => `${m[1]}${m[2].slice(0, 100)}`);
  // A FROM with a version, or one that builds on an earlier stage, is fine.
  if (language !== 'docker') return hits;
  const stages = new Set([...content.matchAll(/^\s*FROM\s+\S+\s+AS\s+(\S+)/gim)].map((m) => m[1].toLowerCase()));
  return hits.filter((h) => {
    if (h.rule !== 'latest') return true;
    const image = /FROM\s+(?:--\S+\s+)?(\S+)/i.exec(content.split('\n')[h.line - 1])![1];
    return !stages.has(image.toLowerCase()) && !image.includes('$') && !image.includes('@') && (!/:[^/]+$/.test(image) || image.endsWith(':latest'));
  });
}
