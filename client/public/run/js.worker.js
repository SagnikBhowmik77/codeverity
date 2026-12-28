// Runs tests against JavaScript that the server has turned into plain scripts (see frame.html).
const AsyncFunction = (async () => {}).constructor;
const post = self.postMessage.bind(self);
let lines = [];

function show(v, depth = 0) {
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'bigint') return `${v}n`;
  if (Object.is(v, -0)) return '-0';
  if (typeof v === 'function') return `[function ${v.name || 'without a name'}]`;
  if (v === null || typeof v !== 'object') return String(v);
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (v instanceof Date) return Number.isNaN(+v) ? 'Invalid Date' : v.toISOString();
  if (depth > 4) return '…';
  const list = (items) => items.slice(0, 50).join(', ') + (items.length > 50 ? ', …' : '');
  if (Array.isArray(v)) return `[${list(v.map((x) => show(x, depth + 1)))}]`;
  if (v instanceof Set) return `Set {${list([...v].map((x) => show(x, depth + 1)))}}`;
  if (v instanceof Map) return `Map {${list([...v].map(([k, x]) => `${show(k, depth + 1)} => ${show(x, depth + 1)}`))}}`;
  const name = v.constructor && v.constructor !== Object ? `${v.constructor.name} ` : '';
  return `${name}{${list(Object.entries(v).map(([k, x]) => `${k}: ${show(x, depth + 1)}`))}}`;
}
const text = (v) => { try { return show(v).slice(0, 600); } catch { return '(cannot be shown)'; } };

function same(a, b, depth = 0) {
  if (typeof a === 'number' && typeof b === 'number') return a === b || (a !== a && b !== b) || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return Object.is(a, b);
  if (a === b || depth > 50) return a === b;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date) return +a === +b;
  if (a instanceof Error) return a.message === b.message;
  if (a instanceof Set || a instanceof Map) {
    const [x, y] = [[...a], [...b]];
    return x.length === y.length && x.every((v) => y.some((w) => same(v, w, depth + 1)));
  }
  const [x, y] = [Object.keys(a), Object.keys(b)];
  return x.length === y.length && a.length === b.length && x.every((k) => Object.hasOwn(b, k) && same(a[k], b[k], depth + 1));
}

// What runs, step by step. The server puts __t(...) in front of every statement when asked to.
const KEEP = 800, STOP = 20000;
const CALLS = 400;
let steps = [], count = 0, following = false, ran = {}, calls = [], open = [];
const brief = (v) => { try { return show(v).slice(0, 160); } catch { return '(cannot be shown)'; } };
function tracer(fileName) {
  const read = (vars) => vars.flatMap(([name, get]) => { try { return [[name, brief(get())]]; } catch { return []; } });
  const note = (line, where, vars) => {
    (ran[fileName] ??= new Set()).add(line);
    if (!following || count >= STOP) return;
    count += 1;
    const seen = [];
    for (const [name, read] of vars) { try { const v = read(); if (typeof v !== 'function') seen.push([name, brief(v)]); } catch { /* not set yet */ } }
    steps.push({ file: fileName, line, where, vars: seen, call: open.at(-1) ?? -1 });
    if (steps.length > KEEP * 2) steps = steps.slice(-KEEP);
  };
  // Who called whom, with what, and what came back.
  note.in = (line, name, vars) => {
    if (!following) return;
    if (calls.length < CALLS) { calls.push({ file: fileName, line, name, args: read(vars), up: open.at(-1) ?? -1, gave: '' }); open.push(calls.length - 1); } else open.push(-1);
  };
  note.out = () => { open.pop(); };
  note.gives = (v) => { const c = calls[open.at(-1)]; if (following && c) c.gave = brief(v); return v; };
  note.run = (line, name, vars, work) => { note.in(line, name, vars); try { return note.gives(work()); } finally { note.out(); } };
  return note;
}

const ENDINGS = ['', '.js', '.ts', '.mjs', '.cjs', '.jsx', '.tsx', '.mts', '.cts', '/index.js', '/index.ts'];
function load(files, main) {
  const loaded = new Map();
  function open(file) {
    if (loaded.has(file.fileName)) return loaded.get(file.fileName);
    const module = { exports: {}, values: {} };
    loaded.set(file.fileName, module);
    const folder = file.fileName.split('/').slice(0, -1);
    const require = (name) => {
      if (/^\.{1,2}(\/|$)/.test(name)) {
        const path = [...folder];
        for (const part of name.split('/')) { if (part === '..') path.pop(); else if (part !== '.') path.push(part); }
        const plain = path.join('/');
        const found = [...ENDINGS.map((e) => plain + e), ...ENDINGS.map((e) => plain.replace(/\.[cm]?jsx?$/, '') + e)].map((p) => files.find((f) => f.fileName === p)).find(Boolean);
        if (found) return open(found).exports;
      }
      throw new Error(`It needs "${name}", which is not available in the browser`);
    };
    const expose = `__expose({${file.names.map((n) => `${JSON.stringify(n)}: () => ${n}`).join(', ')}});`;
    const strict = /^\s*["']use strict["'];?/.test(file.code) ? '"use strict"; ' : '';
    new Function('module', 'exports', 'require', '__expose', '__t', `${strict}${expose}${file.code}`)
      (module, module.exports, require, (values) => { module.values = values; }, tracer(file.fileName));
    return module;
  }
  const file = files.find((f) => f.fileName === main);
  let note = '', dead = false;
  try { open(file); } catch (err) { note = err instanceof Error ? `${err.name}: ${err.message}` : text(err); dead = err instanceof SyntaxError; }
  const { exports = {}, values = {} } = loaded.get(main) ?? {};
  const scope = {};
  for (const n of new Set([...file.names, ...Object.keys(Object(exports))])) {
    if (!/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(n) || n === 'default') continue;
    try { scope[n] = Object.hasOwn(Object(exports), n) ? exports[n] : values[n](); } catch { /* the file stopped before this was defined */ }
  }
  return { scope, note, dead };
}

async function runCase(all, main, c, time) {
  const files = c.patch ? all.map((f) => (f.fileName === c.patch.fileName ? c.patch : f)) : all;
  const { scope, note, dead } = load(files, main);
  const result = (status, got = '', expected = '', message = '') => ({ result: { status, got, expected, message }, note });
  if (dead) return result('error', '', '', 'The code could not be loaded.');
  const returns = c.outcome === 'returns';
  let make, parts, want;
  try {
    make = new AsyncFunction(...Object.keys(scope), `{\n${c.setup}\nreturn { call: async () => (${c.call}\n), want: async () => (${returns ? c.expected : 'null'}\n) };\n}`);
    parts = await make(...Object.values(scope));
    want = await parts.want();
  } catch (err) {
    return result('error', '', '', `The test itself does not work: ${text(err)}`);
  }
  const wanted = returns ? text(want) : `stops with ${c.expected}`;
  following = true;
  try {
    if (time) return { ...result('pass'), ms: await measure(() => make(...Object.values(scope))) };
    const got = await parts.call();
    return result(returns && same(got, want) ? 'pass' : 'fail', text(got), wanted);
  } catch (err) {
    if (note && err instanceof ReferenceError) return result('error', '', wanted, 'The code stopped before this part of it was defined.');
    const type = /[\p{L}\p{N}_$]+/u.exec(c.expected)?.[0];
    let right = false;
    if (!returns && err instanceof Error) for (let p = err; p && !right; p = Object.getPrototypeOf(p)) right = p.constructor?.name === type || (Object.hasOwn(p, 'name') && p.name === type);
    return result(right ? 'pass' : 'fail', `stops with ${text(err)}`, wanted);
  } finally { following = false; }
}

// The mean time of one call. Each call gets a fresh input, and only the call itself is timed.
async function measure(fresh) {
  let [spent, times] = [0, 0];
  const start = performance.now();
  while (spent < 40 && performance.now() - start < 1500 && times < 20000) {
    const { call } = await fresh();
    const from = performance.now();
    await call();
    spent += performance.now() - from;
    times += 1;
  }
  return spent / times;
}

self.onmessage = async ({ data: { files, main, cases, time, over } }) => {
  const keep = (...args) => { if (lines.length < 200) lines.push(args.map((a) => (typeof a === 'string' ? a : text(a))).join(' ').slice(0, 1000)); };
  self.console = { ...console, log: keep, info: keep, warn: keep, error: keep, debug: keep, table: keep };
  self.process = { env: {}, argv: [], platform: 'browser', exit() { throw new Error('The code asked to exit'); } };
  self.global = self;
  post({ type: 'ready' });
  const failed = new Set(over);
  for (const c of cases) {
    if (c.group !== undefined && failed.has(c.group)) { post({ type: 'result', result: { status: 'skipped' }, note: '', output: '' }); continue; }
    lines = []; steps = []; count = 0; ran = {}; calls = []; open = [];
    const done = await runCase(files, main, c, time);
    if (done.result.status !== 'pass') failed.add(c.group);
    post({ type: 'result', ...done, steps: steps.slice(-KEEP), cut: count > KEEP, calls, ran: Object.fromEntries(Object.entries(ran).map(([f, l]) => [f, [...l]])), output: lines.join('\n').slice(0, 5000) });
  }
  post({ type: 'end' });
};
