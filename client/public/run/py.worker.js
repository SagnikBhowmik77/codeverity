// Runs tests against Python code with Pyodide, Python compiled to WebAssembly (see frame.html).

// There is no network in here: the page sent Python's own files along, and this hands them over.
async function startPython(runtime) {
  const TYPES = { wasm: 'application/wasm', json: 'application/json' };
  const load = (name) => import(URL.createObjectURL(new Blob([runtime[name]], { type: 'text/javascript' })));
  const network = self.fetch;
  self.fetch = async (url) => {
    const name = String(url?.url ?? url).split('/').pop();
    return runtime[name] ? new Response(runtime[name], { headers: { 'Content-Type': TYPES[name.split('.').pop()] ?? 'application/octet-stream' } }) : new Response(null, { status: 404 });
  };
  try {
    const [{ loadPyodide }, { default: createPyodideModule }] = [await load('pyodide.mjs'), await load('pyodide.asm.mjs')];
    return await loadPyodide({ indexURL: 'https://python.invalid/', createPyodideModule });
  } finally {
    self.fetch = network;
  }
}

const HARNESS = String.raw`
import inspect, io, json, math, os, re, sys, time, types
from contextlib import redirect_stderr, redirect_stdout

ROOT = '/home/pyodide/code'

def _show(v):
    try:
        return repr(v)[:600]
    except BaseException:
        return '(cannot be shown)'

def _said(e):
    return f'{type(e).__name__}: {e}'[:600] if str(e) else type(e).__name__

def _same(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b if isinstance(a, bool) and isinstance(b, bool) else bool(a == b)
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b or (a != a and b != b) or math.isclose(a, b, rel_tol=1e-9, abs_tol=1e-9)
    if type(a) is type(b) and isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[k], b[k]) for k in a)
    return bool(a == b)

def _write(files):
    for f in files:
        path = os.path.join(ROOT, f['fileName'])
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as out:
            out.write(f['content'])
    os.chdir(ROOT)

KEEP, STOP = 800, 20000

# Follows the program line by line, but only through the submitted files.
class _Trace:
    def __init__(self, main):
        self.main, self.steps, self.count, self.following, self.ran, self.calls, self.open = main, [], 0, False, {}, [], []

    def name(self, code):
        f = code.co_filename
        return self.main if f == self.main else f[len(ROOT) + 1:] if f.startswith(ROOT + '/') else None

    def __call__(self, frame, event, arg):
        file = self.name(frame.f_code)
        if file and event == 'call' and self.following and not frame.f_code.co_name.startswith('<'):
            at = -1
            if len(self.calls) < 400:
                self.calls.append({'file': file, 'line': frame.f_code.co_firstlineno, 'name': frame.f_code.co_name, 'args': [[k, _show(v)[:160]] for k, v in list(frame.f_locals.items())][:8], 'up': self.open[-1][1] if self.open else -1, 'gave': ''})
                at = len(self.calls) - 1
            self.open.append([frame, at, False])
        return self.line if file else None

    def line(self, frame, event, arg):
        file = self.name(frame.f_code)
        mine = self.open[-1] if self.open and self.open[-1][0] is frame else None
        if mine:
            mine[2] = event == 'exception' or (mine[2] and event == 'return')
        if event == 'line':
            self.ran.setdefault(file, set()).add(frame.f_lineno)
        if self.following and self.count < STOP and event in ('line', 'return') and not (event == 'return' and arg is None):
            self.count += 1
            top = frame.f_code.co_name == '<module>'
            seen = [[k, _show(v)[:160]] for k, v in list(frame.f_locals.items()) if not k.startswith(('__', '.')) and not isinstance(v, (types.ModuleType, types.FunctionType, type, types.BuiltinFunctionType))][-20:]
            if event == 'return':
                seen.append(['gives back', _show(arg)[:160]])
            self.steps.append({'file': file, 'line': frame.f_lineno, 'where': '' if top else frame.f_code.co_name, 'vars': seen, 'call': self.open[-1][1] if self.open else -1})
            if len(self.steps) > KEEP * 2:
                self.steps = self.steps[-KEEP:]
        if event == 'return' and mine:
            if mine[1] >= 0:
                self.calls[mine[1]]['gave'] = 'stopped with an error' if mine[2] and arg is None else _show(arg)[:160]
            self.open.pop()
        return self.line

def _lines(code):
    found = {l for _, _, l in code.co_lines() if l}
    for c in code.co_consts:
        if isinstance(c, types.CodeType):
            found |= _lines(c)
    return found

def _all(files):
    out = {}
    for f in files:
        try:
            out[f['fileName']] = sorted(_lines(compile(f['content'], f['fileName'], 'exec')))
        except (SyntaxError, ValueError):
            pass
    return json.dumps(out)

# The mean time of one call. Each call gets a fresh input, and only the call itself is timed.
async def _measure(setup, call, scope):
    spent, times, start = 0.0, 0, time.perf_counter()
    while spent < 0.04 and time.perf_counter() - start < 1.5 and times < 20000:
        exec(setup, scope)
        began = time.perf_counter()
        got = eval(call, scope)
        if inspect.isawaitable(got):
            await got
        spent += time.perf_counter() - began
        times += 1
    return spent * 1000 / times

async def _case(main, c, timed, trace):
    path = os.path.join(ROOT, main)
    sys.path[:] = [os.path.dirname(path), ROOT] + [p for p in sys.path if not p.startswith(ROOT)]
    for name, m in list(sys.modules.items()):
        if (getattr(m, '__file__', None) or '').startswith(ROOT):
            del sys.modules[name]
    name = os.path.basename(main).removesuffix('.py')
    module = types.ModuleType(name)
    module.__file__ = path
    note, dead = '', False
    def result(status, got='', expected='', message=''):
        return {'result': {'status': status, 'got': got, 'expected': expected, 'message': message}, 'note': note}
    try:
        with open(path, encoding='utf-8') as f:
            program = compile(f.read(), main, 'exec')
        sys.modules[name] = module
        exec(program, module.__dict__)
    except SyntaxError as e:
        note = _said(e)
        return result('error', message='The code could not be loaded.')
    except BaseException as e:
        note = _said(e)
    scope = dict(module.__dict__)
    returns = c['outcome'] == 'returns'
    try:
        setup = compile(c['setup'], 'test', 'exec')
        exec(setup, scope)
        call = compile(c['call'].strip(), 'test', 'eval')
        want = eval(c['expected'].strip(), scope) if returns else None
    except BaseException as e:
        return result('error', message=f'The test itself does not work: {_said(e)}')
    wanted = _show(want) if returns else f"stops with {c['expected']}"
    try:
        if trace:
            trace.following = True
        if timed:
            return {**result('pass'), 'ms': await _measure(setup, call, scope)}
        got = eval(call, scope)
        if inspect.isawaitable(got):
            got = await got
        if inspect.isgenerator(got) and isinstance(want, list):
            got = list(got)
        return result('pass' if returns and _same(got, want) else 'fail', _show(got), wanted)
    except BaseException as e:
        if note and isinstance(e, NameError):
            return result('error', expected=wanted, message='The code stopped before this part of it was defined.')
        kind = (re.findall(r'\w+', c['expected'].split('(')[0]) or [''])[-1]
        right = not returns and any(k.__name__ == kind for k in type(e).__mro__)
        return result('pass' if right else 'fail', f'stops with {_said(e)}', wanted)

async def _run(main, c, timed, tracing):
    said = io.StringIO()
    c = json.loads(c)
    old = None
    if c.get('patch'):
        with open(os.path.join(ROOT, c['patch']['fileName']), encoding='utf-8') as f:
            old = {**c['patch'], 'content': f.read()}
        _write([c['patch']])
    trace = _Trace(main) if tracing else None
    try:
        with redirect_stdout(said), redirect_stderr(said):
            sys.settrace(trace)
            try:
                done = await _case(main, c, timed, trace)
            finally:
                sys.settrace(None)
    finally:
        if old:
            _write([old])
    if trace:
        done |= {'steps': trace.steps[-KEEP:], 'cut': trace.count > KEEP, 'calls': trace.calls, 'ran': {f: sorted(l) for f, l in trace.ran.items()}}
    return json.dumps({**done, 'output': said.getvalue()[:5000]})
`;

self.onmessage = async ({ data: { runtime, files, main, cases, time, trace, over } }) => {
  try {
    const py = await startPython(runtime);
    py.setStdin({ stdin: () => null }); // nobody is there to type
    py.runPython(HARNESS);
    py.globals.get('_write')(py.toPy(files));
    const run = py.globals.get('_run');
    // Compiled files are remembered by their time stamp, which is too coarse for quick changes.
    py.runPython('sys.dont_write_bytecode = True');
    if (trace) postMessage({ type: 'lines', lines: JSON.parse(py.globals.get('_all')(py.toPy(files))) });
    postMessage({ type: 'ready' });
    const failed = new Set(over);
    for (const c of cases) {
      if (c.group !== undefined && failed.has(c.group)) { postMessage({ type: 'result', result: { status: 'skipped' }, note: '', output: '' }); continue; }
      const done = JSON.parse(await run(main, JSON.stringify(c), Boolean(time), Boolean(trace)));
      if (done.result.status !== 'pass') failed.add(c.group);
      postMessage({ type: 'result', ...done });
    }
    postMessage({ type: 'end' });
  } catch (err) {
    setTimeout(() => { throw err; });
  }
};
