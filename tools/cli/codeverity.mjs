#!/usr/bin/env node
// CodeVerity in the terminal and before each commit. Needs Node 20 or newer and no packages.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const SETTINGS = join(process.env.CODEVERITY_HOME ?? homedir(), '.codeverity.json');
const KNOWN = /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|py|pyi|java|cpp|cc|cxx|hpp|hh|hxx|h|go|rs|cs|php|kt|kts|swift|sql|html|htm|css|json|ya?ml|toml|ini|env|xml|properties|gradle|dockerfile)$|(^|\/)(dockerfile|containerfile|requirements[\w-]*\.txt|go\.mod|gemfile|pipfile|\.env)(\.[^/]+)?$/i;
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor', 'venv', '__pycache__', 'coverage']);
const LOCKS = /(^|\/)(package-lock\.json|pnpm-lock\.yaml|npm-shrinkwrap\.json)$|\.min\.(js|css)$/i;
const [MAX_FILES, MAX_FILE, MAX_ALL] = [60, 200_000, 2_000_000];
const ORDER = ['critical', 'high', 'medium', 'low', 'info'];
const MARK = '# Made by CodeVerity';

const HELP = `CodeVerity: check code from the terminal

  codeverity login                 save the key from Settings, Connections
  codeverity check [files or folders]
      --ai                         ask the AI as well (uses your daily limit)
      --private                    delete the code right after the checks
      --staged                     what is about to be committed
      --project NAME               the project to file it under
      --fail-on LEVEL              critical, high (normal), medium, low or never
      --json                       print the whole result as JSON
  codeverity hook install|remove   check before every commit

Exit codes: 0 fine, 1 something at or above the level was found, 2 could not check.
CODEVERITY_KEY and CODEVERITY_URL can be used in place of "login".`;

class Stop extends Error {}
const colour = (code, text) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${text}\x1b[0m` : text);
const COLOUR = { critical: 31, high: 31, medium: 33, low: 36, info: 90 };
// Text from the server can quote code. Control characters in it could play tricks with a terminal.
const plain = (text) => String(text ?? '').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trim();
const git = (args, options = {}) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64_000_000, ...options });
const inGit = () => { try { return git(['rev-parse', '--show-toplevel']).trim(); } catch { return null; } };
const size = (text) => Buffer.byteLength(text);

function settings() {
  let saved = {};
  try { saved = JSON.parse(readFileSync(SETTINGS, 'utf8')); } catch { /* not signed in yet */ }
  const key = process.env.CODEVERITY_KEY ?? saved.key;
  const url = (process.env.CODEVERITY_URL ?? saved.url ?? '').replace(/\/+$/, '');
  if (!key || !url) throw new Stop('Not signed in yet. Run: codeverity login');
  return { key, url: checkUrl(url) };
}
// The key must not travel in the open.
function checkUrl(text) {
  let url;
  try { url = new URL(text); } catch { throw new Stop(`"${text}" is not an address`); }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) throw new Stop('The address must start with https://');
  return url.origin;
}

async function api({ url, key }, path, body) {
  let res;
  try {
    res = await fetch(`${url}/api/v1/reviews${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(60_000) });
  } catch { throw new Stop(`The CodeVerity server at ${url} could not be reached`); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Stop(plain(data?.error?.message) || `The server answered ${res.status}`);
  return data;
}

function ask(question, hidden) {
  return new Promise((done, fail) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    let answered = false;
    rl.question(question, (answer) => { answered = true; rl.close(); if (hidden && process.stdin.isTTY) process.stdout.write('\n'); done(answer.trim()); });
    if (hidden) rl._writeToOutput = () => {}; // the question is out already, what is typed stays unseen
    rl.on('close', () => { if (!answered) fail(new Stop('Nothing was entered')); });
  });
}

async function login() {
  const given = process.env.CODEVERITY_URL ?? await ask('Address of the CodeVerity server [http://localhost:8810]: ');
  const url = checkUrl(given || 'http://localhost:8810');
  const key = process.env.CODEVERITY_KEY ?? await ask('Your key (it stays hidden): ', true);
  await api({ url, key }, '');
  writeFileSync(SETTINGS, JSON.stringify({ url, key }), { mode: 0o600 });
  chmodSync(SETTINGS, 0o600);
  console.log(`Signed in. The key is saved in ${SETTINGS}, readable only by you.`);
}

function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return SKIP.has(e.name) || e.name.startsWith('.') ? [] : walk(join(folder, e.name));
    return e.isFile() ? [join(folder, e.name)] : [];
  });
}

// Gives [name, text] pairs. In a Git project, what Git ignores is left out.
function collect(paths, staged) {
  const root = inGit();
  if (staged) {
    if (!root) throw new Stop('This is not a Git project');
    const names = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { cwd: root }).split('\0').filter(Boolean);
    return names.filter((n) => KNOWN.test(n) && !LOCKS.test(n)).map((n) => [n, git(['show', `:${n}`], { cwd: root })]);
  }
  const base = root ? realpathSync(root) : process.cwd();
  const found = new Set();
  for (const p of paths.length ? paths : ['.']) {
    const full = realpathSync(existsSync(p) ? resolve(p) : (() => { throw new Stop(`${p} does not exist`); })());
    if (statSync(full).isFile()) { found.add(full); continue; }
    if (root) for (const n of git(['ls-files', '-co', '--exclude-standard', '-z'], { cwd: full }).split('\0').filter(Boolean)) { const f = join(full, n); if (existsSync(f) && statSync(f).isFile() && !n.split('/').some((part) => SKIP.has(part))) found.add(f); }
    else for (const f of walk(full)) found.add(f);
  }
  return [...found].map((f) => { const r = relative(base, f).split(sep).join('/'); return [r.startsWith('..') ? basename(f) : r, f]; })
    .filter(([name]) => KNOWN.test(name) && !LOCKS.test(name)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, f]) => [name, readFileSync(f, 'utf8')]);
}

async function check(args) {
  const paths = [];
  const o = { failOn: 'high' };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a === '--ai' || a === '--private' || a === '--staged' || a === '--json') o[a.slice(2)] = true;
    else if (a === '--project' || a === '--fail-on') { i += 1; if (!args[i]) throw new Stop(`${a} needs a value`); o[a === '--project' ? 'project' : 'failOn'] = args[i]; }
    else if (a.startsWith('--')) throw new Stop(`Unknown option ${a}. Run: codeverity help`);
    else paths.push(a);
  }
  if (o.failOn !== 'never' && !ORDER.includes(o.failOn)) throw new Stop('--fail-on must be critical, high, medium, low or never');
  if (o.ai && o.private) throw new Stop('--private keeps the code away from the AI, so it cannot be used with --ai');
  const say = (text) => { if (!o.json) console.log(text); };
  const files = [];
  const left = [];
  let total = 0;
  for (const [fileName, content] of collect(paths, o.staged)) {
    if (!content.trim() || content.includes('\0')) continue;
    const n = size(content);
    if (n > MAX_FILE || files.length >= MAX_FILES || total + n > MAX_ALL) { left.push(fileName); continue; }
    total += n;
    files.push({ fileName, content });
  }
  if (left.length) console.error(`NOT checked, because a review has room for ${MAX_FILES} files and ${MAX_ALL / 1e6} MB: ${left.slice(0, 5).map(plain).join(', ')}${left.length > 5 ? ` and ${left.length - 5} more` : ''}`);
  if (!files.length) { say('No code to check.'); return left.length ? 2 : 0; }
  const server = settings();
  say(`Checking ${files.length} ${files.length === 1 ? 'file' : 'files'}…`);
  const name = (o.project ?? basename(inGit() ?? process.cwd())).slice(0, 120) || 'Terminal';
  const { id, maskedSecrets = [] } = await api(server, '', { projectName: name, files, ai: Boolean(o.ai), private: Boolean(o.private) });
  const until = Date.now() + (o.ai ? 10 : 3) * 60_000;
  let review;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    ({ review } = await api(server, `/${id}`));
    const waiting = ['queued', 'running'].includes(review.status) || ['waiting', 'running'].includes(review.ai?.status);
    if (!waiting) break;
    if (Date.now() > until) throw new Stop('The check takes too long. Look at it later in CodeVerity.');
  }
  if (review.status === 'failed') throw new Stop('The check failed on the server');
  const findings = review.findings.filter((f) => !f.dismissed).sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
  const bad = o.failOn === 'never' ? [] : findings.filter((f) => ORDER.indexOf(f.severity) <= ORDER.indexOf(o.failOn));
  if (o.json) console.log(JSON.stringify({ id, score: review.score, leftOut: left, findings }, null, 2));
  for (const m of maskedSecrets) say(`${colour(31, 'secret'.padEnd(8))} ${plain(m.fileName)}:${m.line}  ${plain(m.kind)}. It was masked before it was saved.`);
  for (const f of findings) {
    say(`${colour(COLOUR[f.severity], f.severity.padEnd(8))} ${plain(f.fileName)}${f.line ? `:${f.line}` : ''}  ${plain(f.issue)}`);
    if (f.suggestedFix && bad.includes(f)) say(`         ${plain(f.suggestedFix).split('\n')[0]}`);
  }
  if (review.ai?.status === 'failed') say('The AI could not look at it this time. These are the automatic checks alone.');
  say(`\nScore ${review.score} out of 100, ${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}.`);
  return bad.length || (o.failOn !== 'never' && maskedSecrets.length) ? 1 : left.length && o.staged ? 2 : 0;
}

function hook(what) {
  const root = inGit();
  if (!root) throw new Stop('This is not a Git project');
  const file = resolve(root, git(['rev-parse', '--git-path', 'hooks/pre-commit'], { cwd: root }).trim());
  const ours = existsSync(file) && readFileSync(file, 'utf8').includes(MARK);
  if (what === 'remove') {
    if (!ours) throw new Stop('There is no hook of CodeVerity here');
    rmSync(file);
    console.log('Removed.');
    return 0;
  }
  if (what !== 'install') throw new Stop('Use: codeverity hook install, or: codeverity hook remove');
  const me = fileURLToPath(import.meta.url).split(sep).join('/').replaceAll("'", "'\\''");
  if (existsSync(file) && !ours) throw new Stop(`This project already has a pre-commit hook. Add this line to it yourself:\n  node '${me}' check --staged --private`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `#!/bin/sh
${MARK}. Remove it with: codeverity hook remove
node '${me}' check --staged --private
result=$?
if [ $result -eq 1 ]; then
  echo "The commit was stopped. Fix the problems, or commit anyway with: git commit --no-verify"
  exit 1
fi
[ $result -eq 0 ] || echo "CodeVerity could not check everything. The commit goes ahead."
exit 0
`, { mode: 0o755 });
  chmodSync(file, 0o755);
  console.log('Installed. Every commit in this project is checked now, without the AI. Your code is deleted right after the checks.');
  return 0;
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === 'login') await login();
  else if (command === 'check') process.exitCode = await check(rest);
  else if (command === 'hook') process.exitCode = hook(rest[0]);
  else { console.log(HELP); process.exitCode = !command || command === 'help' || command === '--help' ? 0 : 2; }
} catch (err) {
  console.error(err instanceof Stop ? err.message : `Something went wrong: ${err.message}`);
  process.exitCode = 2;
}
