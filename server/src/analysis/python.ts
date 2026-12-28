// Python, checked with Ruff (compiled to WebAssembly, so no Python is needed).
import { PositionEncoding, Workspace, type Diagnostic } from '@astral-sh/ruff-wasm-nodejs';
import { MASK } from '../secrets.ts';
import { rule, type Hit, type RuleInfo, type SourceFile } from './types.ts';

const SYNTAX = rule('syntax', 'critical', 'Syntax error', 'Python cannot read the file, so none of it can run.', 'Look at this line and the one before it for a missing bracket, quote or colon, or wrong indentation.');
const FORMAT_TEXT = rule('runtime', 'medium', 'Text formatting does not match its values', 'The placeholders and the values given do not line up, so this fails or prints the wrong thing.', 'Match every placeholder with one value, or use an f-string.');
const INJECTION = 'If the value comes from a user, they can run their own commands on your computer.';

const RULES: Record<string, RuleInfo> = {
  // Names and unused code
  F821: rule('undefined', 'high', 'Name used but never defined', 'Python stops with a NameError when it reaches a name that was never defined or imported.', 'Import it, define it first, or correct the spelling.'),
  F822: rule('undefined', 'high', '__all__ lists a missing name', 'Importing * from this file will fail.', 'Correct or remove the name.'),
  F823: rule('undefined', 'high', 'Local variable used too early', 'Assigning to the name later in the function makes it local, so reading it here fails.', 'Give it a value first, or rename it.'),
  F401: rule('unused', 'low', 'Unused import', 'It slows the start and suggests a dependency that is not there.', 'Remove the import.'),
  F841: rule('unused', 'low', 'Unused variable', 'It is never read, so it is either left over or a sign that something was forgotten.', 'Remove it, or use it where it was meant to be used.'),
  F811: rule('unused', 'medium', 'Defined twice', 'The second definition replaces the first, which is never used.', 'Rename or remove one.'),
  F403: rule('practice', 'low', 'Imports everything with *', 'Nobody can tell where a name comes from, and names can clash.', 'Import the names you need.'),
  F405: rule('practice', 'info', 'Name may come from a * import', 'It cannot be checked.', 'Import it by name.'),
  B018: rule('unused', 'medium', 'Line that does nothing', 'It works out a value and throws it away.', 'Assign it, return it, or call it with ().'),
  // Goes wrong when it runs
  F502: FORMAT_TEXT, F503: FORMAT_TEXT, F504: FORMAT_TEXT, F505: FORMAT_TEXT, F506: FORMAT_TEXT, F507: FORMAT_TEXT, F508: FORMAT_TEXT, F509: FORMAT_TEXT,
  F521: FORMAT_TEXT, F522: FORMAT_TEXT, F523: FORMAT_TEXT, F524: FORMAT_TEXT, F525: FORMAT_TEXT,
  F541: rule('style', 'low', 'f-string without a placeholder', 'The f has no effect; perhaps a {name} is missing.', 'Remove the f, or add the value.'),
  F601: rule('runtime', 'medium', 'Same key twice in a dictionary', 'The later one silently replaces the earlier one.', 'Remove or rename one.'),
  F631: rule('runtime', 'high', 'assert that can never fail', 'A tuple in brackets always counts as true.', 'Remove the brackets.'),
  F632: rule('runtime', 'medium', '"is" used to compare values', 'is asks whether two things are the same object, not whether they are equal.', 'Use ==.'),
  F634: rule('runtime', 'high', 'if that is always true', 'A tuple in brackets always counts as true.', 'Remove the comma or brackets.'),
  F701: rule('syntax', 'critical', 'break outside a loop', 'Python refuses to run the file.', 'Move it into the loop.'),
  F702: rule('syntax', 'critical', 'continue outside a loop', 'Python refuses to run the file.', 'Move it into the loop.'),
  F704: rule('syntax', 'critical', 'yield outside a function', 'Python refuses to run the file.', 'Move it into a function.'),
  F706: rule('syntax', 'critical', 'return outside a function', 'Python refuses to run the file.', 'Move it into a function.'),
  F707: rule('syntax', 'critical', 'except: is not last', 'Python refuses to run the file.', 'Move the bare except to the end.'),
  F901: rule('runtime', 'high', 'raise NotImplemented', 'It is a value, not an error, so this raises a TypeError.', 'Use NotImplementedError.'),
  B002: rule('runtime', 'medium', 'Python has no ++', '++n means +(+n) and changes nothing.', 'Write n += 1.'),
  B006: rule('runtime', 'medium', 'List or dictionary as a default value', 'Python makes it once and shares it between calls, so old values come back.', 'Use None and create it inside the function.'),
  B008: rule('runtime', 'low', 'Function called in a default value', 'It runs once, when the file loads, not on each call.', 'Use None and call it inside the function.'),
  B012: rule('runtime', 'medium', 'finally hides errors', 'A return, break or continue in finally discards the error.', 'Move it out of finally.'),
  B015: rule('runtime', 'medium', 'Comparison that does nothing', 'The result is thrown away. Perhaps = or assert was meant.', 'Use the result.'),
  B020: rule('runtime', 'medium', 'Loop replaces what it loops over', 'The loop variable has the same name as the list.', 'Rename the loop variable.'),
  B023: rule('runtime', 'medium', 'Function uses a changing loop variable', 'Every function sees the last value, not the one from its own round.', 'Pass the value as a default: lambda x=x: ...'),
  B026: rule('practice', 'low', '*values after a named value', 'The order the values arrive in is surprising.', 'Put *values first.'),
  B904: rule('practice', 'low', 'New error hides the old one', 'The original cause is harder to find.', 'Write raise ... from err.'),
  PLE0100: rule('syntax', 'critical', 'yield in __init__', '__init__ cannot give back values.', 'Move it to another method.'),
  PLE0101: rule('runtime', 'high', '__init__ returns a value', 'Python raises a TypeError when the object is made.', 'Remove the return value.'),
  PLE0704: rule('runtime', 'high', 'raise with nothing to raise', 'There is no current error here.', 'Raise a specific error.'),
  PLE1205: FORMAT_TEXT, PLE1206: FORMAT_TEXT, PLE1307: FORMAT_TEXT,
  PLE1310: rule('runtime', 'medium', 'strip() with repeated letters', 'strip removes any of these letters, not the whole word.', 'Use removeprefix() or removesuffix().'),
  PLE2502: rule('security', 'high', 'Hidden text-direction characters', 'They make code look different from what it does.', 'Delete the invisible characters.'),
  PLW0120: rule('practice', 'low', 'else on a loop without break', 'The else part always runs.', 'Remove the else.'),
  PLW0127: rule('runtime', 'medium', 'Value assigned to itself', 'This does nothing, which usually means the wrong name was typed.', 'Assign the value you meant.'),
  PLR0124: rule('runtime', 'medium', 'Value compared with itself', 'The result is always the same.', 'Compare with the other value.'),
  PLW0602: rule('unused', 'low', 'global without a change', 'global is only needed to assign.', 'Remove the global line.'),
  PLW0603: rule('practice', 'low', 'Changes a global variable', 'Any function can change it, so mistakes are hard to trace.', 'Pass the value in and return the new one.'),
  PLR1704: rule('practice', 'low', 'Parameter is replaced', 'The original value is lost for the rest of the function.', 'Use a new name.'),
  // Good practice and style
  E701: rule('style', 'low', 'Several statements on one line', 'They are easy to miss when reading.', 'Put each on its own line.'),
  E702: rule('style', 'low', 'Several statements on one line', 'They are easy to miss when reading.', 'Put each on its own line.'),
  E703: rule('style', 'low', 'Unneeded semicolon', 'Python does not need it.', 'Remove it.'),
  E401: rule('style', 'low', 'Several imports on one line', 'One per line is easier to read and change.', 'Split them.'),
  E402: rule('style', 'low', 'Import is not at the top', 'Readers look for imports at the start of the file.', 'Move it to the top.'),
  E711: rule('practice', 'low', 'Compared with None using ==', 'Objects can change what == means.', 'Use is None or is not None.'),
  E712: rule('practice', 'low', 'Compared with True or False', 'It is longer, and fails for other values that count as true.', 'Write if value: or if not value:.'),
  E713: rule('style', 'low', 'not ... in', 'not in reads more naturally.', 'Write x not in y.'),
  E714: rule('style', 'low', 'not ... is', 'is not reads more naturally.', 'Write x is not y.'),
  E721: rule('practice', 'low', 'Types compared with ==', 'Subclasses are not recognised.', 'Use isinstance().'),
  E722: rule('practice', 'medium', 'except without a type', 'It hides every error, even typing mistakes and Ctrl+C.', 'Name the error you expect.'),
  E731: rule('style', 'low', 'lambda given a name', 'A def shows its name in error messages.', 'Use def.'),
  E741: rule('style', 'low', 'Unclear name (l, O or I)', 'It looks like 1 or 0.', 'Use a longer name.'),
  B007: rule('unused', 'low', 'Unused loop variable', 'It is never read.', 'Call it _ to show that.'),
  B905: rule('practice', 'info', 'zip() ignores extra items', 'If the lists differ in length, the rest is silently dropped.', 'Add strict=True.'),
  S110: rule('practice', 'medium', 'Error is ignored', 'If something goes wrong, nobody will know.', 'Handle it, or log it.'),
  S112: rule('practice', 'medium', 'Error is ignored', 'If something goes wrong, nobody will know.', 'Handle it, or log it.'),
  N801: rule('style', 'low', 'Class name style', 'Python classes are written LikeThis.', 'Rename it in CapWords.'),
  N802: rule('style', 'low', 'Function name style', 'Python functions are written like_this.', 'Rename it in lower_case.'),
  N803: rule('style', 'low', 'Parameter name style', 'Python parameters are written like_this.', 'Rename it in lower_case.'),
  N804: rule('practice', 'low', 'First parameter should be cls', 'Readers expect cls in a class method.', 'Rename it to cls.'),
  N805: rule('practice', 'medium', 'First parameter should be self', 'Python passes the object first, so another name usually means self was forgotten.', 'Add self as the first parameter.'),
  N806: rule('style', 'low', 'Variable name style', 'Python variables are written like_this.', 'Rename it in lower_case.'),
  PERF401: rule('performance', 'info', 'List built one item at a time', 'A list comprehension is shorter and faster.', 'Use [ ... for ... in ... ].'),
  C403: rule('performance', 'info', 'Unneeded list inside set()', 'It builds a list only to throw it away.', 'Use { ... for ... }.'),
  C416: rule('performance', 'info', 'Unneeded comprehension', 'It only copies.', 'Use list() or set().'),
  // Security
  S102: rule('security', 'critical', 'exec runs text as code', 'If any part of that text comes from a user, they can run anything they like.', 'Call normal functions instead.'),
  S307: rule('security', 'critical', 'eval runs text as code', 'If any part of that text comes from a user, they can run anything they like.', 'Use ast.literal_eval() for data.'),
  S105: rule('security', 'high', 'Password written in the code', 'Anyone who can see the code has the password.', 'Read it from an environment variable, and change the old one.'),
  S106: rule('security', 'high', 'Password written in the code', 'Anyone who can see the code has the password.', 'Read it from an environment variable, and change the old one.'),
  S107: rule('security', 'high', 'Password written in the code', 'Anyone who can see the code has the password.', 'Read it from an environment variable, and change the old one.'),
  S108: rule('security', 'low', 'Fixed file in a shared temp folder', 'Other users of the computer can prepare or read it.', 'Use the tempfile module.'),
  S113: rule('practice', 'medium', 'Web request without a time limit', 'If the site never answers, the program waits forever.', 'Add timeout=10.'),
  S201: rule('security', 'high', 'Flask debug mode is on', 'Visitors can run code through the error page.', 'Turn debug off outside your own computer.'),
  S202: rule('security', 'high', 'Archive unpacked without checks', 'A crafted archive can overwrite files elsewhere.', 'Use filter="data".'),
  S301: rule('security', 'high', 'pickle can run code', 'Loading a pickle someone else made can run their code.', 'Use JSON for data from outside.'),
  S306: rule('security', 'medium', 'mktemp is unsafe', 'Someone else can create the file first.', 'Use NamedTemporaryFile.'),
  S324: rule('security', 'medium', 'Weak hash (MD5 or SHA-1)', 'Both can be broken quickly on ordinary computers.', 'Use SHA-256; for passwords use bcrypt, scrypt or Argon2.'),
  S501: rule('security', 'high', 'Certificate check switched off', 'Someone in between can read and change the traffic.', 'Remove verify=False.'),
  S506: rule('security', 'high', 'yaml.load can run code', 'A crafted file can run its own code.', 'Use yaml.safe_load().'),
  S602: rule('security', 'high', 'Command run through the shell', INJECTION, 'Pass a list of arguments and leave out shell=True.'),
  S605: rule('security', 'high', 'Command run through the shell', INJECTION, 'Use subprocess.run() with a list of arguments.'),
  S608: rule('security', 'high', 'SQL built by joining text', 'If a value comes from a user, they can change the query and read or delete data (SQL injection).', 'Use placeholders and pass the values separately.'),
  S701: rule('security', 'high', 'HTML escaping is off', 'If a value comes from a user, they can add a script to your page (XSS).', 'Set autoescape=True.'),
};

const workspace = new Workspace({ 'target-version': 'py313', lint: { select: Object.keys(RULES), preview: false } }, PositionEncoding.Utf16);

export function checkPython(file: SourceFile): Hit[] {
  // Comments that switch checks off are ignored: the report shows everything. Same length, so
  // positions stay right.
  const code = file.content.replace(/(#[^\n]*?)noqa/gi, '$1n0qa');
  const lines = file.content.split('\n');
  const hits: Hit[] = [];
  for (const d of workspace.check(code) as Diagnostic[]) {
    const line = Math.min(d.start_location.row, lines.length);
    const about = RULES[d.code ?? ''] ?? (d.code === 'invalid-syntax' || !d.code ? SYNTAX : null);
    if (!about) continue;
    // The secret guard already reports what it masked.
    if (/^S10[567]$/.test(d.code ?? '') && lines[line - 1].includes(MASK)) continue;
    hits.push({ ...about, rule: d.code ?? 'syntax', tool: 'Ruff', line, issue: d.message });
  }
  return hits;
}
