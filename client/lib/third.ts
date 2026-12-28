// The third round of tools: what the server sends for them, and how the browser tries code out
// when the network fails or two people act at once.
import { api, type Case, type Severity } from './api';
import type { Language } from './files';
import { runCases, type CaseResult, type CodeFile, type RunCase } from './run';
import type { Listing } from './tools';

type Made = { model: string; createdAt: string };
export type Spot = { fileName: string; line: number; evidence: string };
export type Style = 'strict' | 'startup' | 'opensource';
export type SampleField = { name: string; kind: SampleKind; choices: string[]; min: number; max: number; optional: boolean };
export type SampleKind = 'id' | 'uuid' | 'name' | 'firstName' | 'email' | 'phone' | 'city' | 'state' | 'pincode' | 'address' | 'company' | 'product' | 'word' | 'sentence' | 'integer' | 'decimal' | 'rupees' | 'boolean' | 'date' | 'datetime' | 'time' | 'choice' | 'url';
export type SampleSet = { name: string; fields: SampleField[] };
type Explained = { meaning: string; cause: string; steps: string[]; avoid: string };
export type MoreTools = {
  prompt: Made & { text: string; parts: { quote: string; want: string; note: string; status: 'done' | 'partly' | 'missing' | 'unsure'; proof: Spot | null }[]; extras: (Spot & { what: string })[]; dropped: number };
  promptCoach: Made & { text: string; lessons: { gap: string; add: string; finding: { id: string; issue: string; fileName: string; line: number } | null }[]; better: string; note: string };
  over: Listing; inject: Listing; region: Listing; logging: Listing;
  fixes: Made & { fileName: string; cases: Case[]; versions: { model: string; idea: string; edits: { find: string; replace: string }[]; fits: boolean }[]; failed: string[] };
  statement: Made & { text: string; statement: string; unclear: string[]; facts: string[] };
  resume: Made & { role: string; title: string; bullets: (Spot & { text: string })[]; leave: string[]; dropped: number };
  style: Listing & { style: Style; verdict: 'approve' | 'comment' | 'changes'; good: string[] };
  report: Made & { title: string; abstract: string; problem: string; objectives: string[]; modules: { name: string; fileName: string; text: string }[]; tests: { what: string; input: string; expected: string }[]; limits: string[]; future: string[] };
  demo: Made & { parts: { title: string; show: string; say: string; seconds: number }[]; questions: { question: string; answer: string }[]; ready: string[] };
  where: Made & { question: string; answer: string; places: (Spot & { what: string })[]; dropped: number };
  error: Made & Explained & { text: string; place: Spot | null; better: string };
  simple: Made & { name: string; what: string; who: string; how: string[]; compare: string; good: string[]; risks: string[]; words: { word: string; meaning: string }[] };
  convert: Made & { fileName: string; to: Language; code: string; notes: string[]; cases: { name: string; oldSetup: string; oldCall: string; newSetup: string; newCall: string }[] };
  upgrade: Listing & { text: string; from: string; steps: string[] };
  names: Made & { items: { fileName: string; line: number; old: string; new: string; why: string }[] };
  samples: Made & { text: string; sets: SampleSet[] };
  network: Made & { fileName: string; name: string; test: { setup: string; call: string; reply: string } | null; reason: string };
  users: Listing & { race: { fileName: string; setup: string; first: string; second: string; check: string } | null };
};

// ── one review ──────────────────────────────────────────────────────────────
const review = <T>(id: string, path: string, body?: unknown) => api<T>(`/api/reviews/${encodeURIComponent(id)}${path}`, body === undefined ? {} : { method: 'POST', body });
export type FlowStep =
  | { kind: 'do'; lines: { text: string; line: number }[] }
  | { kind: 'if'; text: string; line: number; yes: FlowStep[]; no: FlowStep[] }
  | { kind: 'loop'; text: string; line: number; body: FlowStep[]; after: boolean }
  | { kind: 'choose'; text: string; line: number; cases: { text: string; body: FlowStep[] }[] }
  | { kind: 'try'; line: number; body: FlowStep[]; fails: { text: string; body: FlowStep[] }[]; always: FlowStep[] }
  | { kind: 'end'; text: string; line: number; how: 'return' | 'throw' | 'break' | 'continue' };
export type Flow = { name: string; steps: FlowStep[]; more: number };
export const getFlow = (id: string, fn: number) => review<{ flow: Flow }>(id, `/flow?function=${fn}`).then((r) => r.flow);
export type DataModel = {
  tables: { name: string; kind: string; fileName: string; line: number; columns: { name: string; type: string; key: boolean; optional: boolean; to: string | null }[] }[];
  links: { from: number; to: number; column: string; many: boolean }[];
};
export const getTables = (id: string) => review<{ model: DataModel }>(id, '/tables').then((r) => r.model);
export type CodePlace = { fileName: string; line: number; code: string };
export type ReadyCheck = { id: string; title: string; state: 'ok' | 'fix' | 'look' | 'unknown'; text: string; places: CodePlace[]; more: number };
export type Ready = {
  launch: ReadyCheck[]; readiness: ReadyCheck[]; region: ReadyCheck[];
  privacy: { data: { name: string; places: Record<'collected' | 'stored' | 'logged' | 'sent', CodePlace[]>; other: number }[]; checks: ReadyCheck[] };
};
export const getReady = (id: string) => review<{ ready: Ready }>(id, '/ready').then((r) => r.ready);
export type Wish = { fileName: string; line: number; old: string; new: string };
export type Renamed = { files: { fileName: string; content: string }[]; done: (Wish & { places: number })[]; refused: (Wish & { why: string })[]; id?: string };
export const rename = (id: string, wishes: Wish[], save: boolean) => review<Renamed>(id, '/rename', { wishes, save });
export type Evidence = {
  verdict: 'safe' | 'careful' | 'no'; name: string; fileName: string; line: number; lines: number; reasons: string[]; code: string;
  callers: { name: string; fileName: string; line: number; sure: boolean }[]; uses: { fileName: string; line: number; code: string; how: 'code' | 'text' | 'comment' }[];
};
export const getRemoval = (id: string, fn: number) => review<{ evidence: Evidence }>(id, `/removal?function=${fn}`).then((r) => r.evidence);
export const removeFunction = (id: string, fn: number) => review<{ id: string }>(id, '/removal', { function: fn }).then((r) => r.id);
export type Change = { id: string; kind: 'fix' | 'rename' | 'remove' | 'undo'; title: string; reviewId: string | null; createdAt: string; undone: boolean; mine: boolean; fits: boolean; edits: { fileName: string; find: string; replace: string }[] };
export const getChanges = (id: string) => review<{ changes: Change[] }>(id, '/changes').then((r) => r.changes);
export const undoChange = (id: string, change: string) => review<{ id: string }>(id, `/changes/${change}/undo`, {}).then((r) => r.id);

// ── tools without a review ──────────────────────────────────────────────────
const tool = <T>(name: string, body: unknown) => api<T>(`/api/me/tools/${name}`, { method: 'POST', body });
export type ErrorAnswer = Explained & { model: string; text: string };
export const explainError = (text: string) => tool<{ result: ErrorAnswer }>('error', { text }).then((r) => r.result);
export type Merge = { model: string; names: [string, string]; blocks: { before: string; ours: string; base: string; theirs: string; after: string; wanted: { ours: string; theirs: string }; clash: string; code: string | null; sure: boolean; ask: string }[] };
export const explainMerge = (text: string) => tool<{ result: Merge }>('merge', { text }).then((r) => r.result);
export type PhotoCode = { model: string; fileName: string; code: string; unsure: { line: number; note: string }[] };
export const readPhoto = (mimeType: string, data: string) => tool<PhotoCode>('photo', { mimeType, data });
export type SkillCheck = { model: string; projects: string[]; skills: { skill: string; status: 'shown' | 'little' | 'none'; note: string; todo: string; proof: (Spot & { project: string; reviewId: string }) | null }[] };
export const checkResume = (text: string) => tool<{ result: SkillCheck }>('resume', { text }).then((r) => r.result);
export type Round = { model: string; language: 'python' | 'javascript'; level: 1 | 2 | 3; minutes: number; title: string; task: string; name: string; start: string; solution: string; cases: { call: string; expected: string; edge: boolean }[] };
export const makeRound = (language: Round['language'], level: Round['level']) => tool<{ round: Round }>('round', { language, level }).then((r) => r.round);
export type Marks = { model: string; total: number; parts: { answer: number; clarity: number; edges: number; speed: number }; cost: string; good: string[]; better: string[]; ask: string };
export const markRound = (body: object) => tool<{ marks: Marks }>('round/marks', body).then((r) => r.marks);

// Code on its way to the "New review" page.
const HAND = 'cv_hand_over';
export const handOver = (fileName: string, content: string) => sessionStorage.setItem(HAND, JSON.stringify({ fileName, content }));
export const handOverAll = (files: { fileName: string; content: string }[]) => sessionStorage.setItem(HAND, JSON.stringify(files));
export function takeHandOver(): { fileName: string; content: string }[] {
  try {
    return [JSON.parse(sessionStorage.getItem(HAND) ?? '[]')].flat().filter((f) => typeof f?.fileName === 'string' && typeof f?.content === 'string');
  } catch { return []; }
}
export const forgetHandOver = () => { try { sessionStorage.removeItem(HAND); } catch { /* nothing was kept */ } };

// ── community ───────────────────────────────────────────────────────────────
const community = <T>(path: string, method = 'GET', body?: unknown) => api<T>(`/api/community${path}`, { method, body });
export type PeerNote = { fileName: string; line: number; text: string };
export type PeerAnswer = { good: string; better: string; notes: PeerNote[] };
export type Exchange = {
  credits: number; inHand: { id: string; until: string } | null; gave: { id: string; useful: boolean | null; doneAt: string }[];
  mine: { id: string; reviewId: string; ask: string; status: 'open' | 'taken' | 'done'; answer: PeerAnswer | null; useful: boolean | null; createdAt: string; doneAt: string | null }[];
  open: { id: string; ask: string; createdAt: string; languages: Language[]; files: number; lines: number }[];
};
export const getExchange = () => community<Exchange>('/exchange');
export const askPeers = (reviewId: string, ask: string) => community<{ id: string }>('/exchange', 'POST', { reviewId, ask });
export const withdrawAsk = (id: string) => community<null>(`/exchange/${id}`, 'DELETE');
export const peerStep = (id: string, step: 'take' | 'release') => community<null>(`/exchange/${id}/${step}`, 'POST', {});
export const getPeerCode = (id: string) => community<{ id: string; ask: string; until: string; files: { fileName: string; language: Language; content: string }[] }>(`/exchange/${id}`);
export const sendPeerReview = (id: string, answer: PeerAnswer) => community<{ credits: number }>(`/exchange/${id}/answer`, 'POST', answer);
export const ratePeer = (id: string, useful: boolean) => community<null>(`/exchange/${id}/useful`, 'POST', { useful });
export type MentorAsk = {
  id: string; with: string; reviewId: string | null; message: string; times: string[]; status: 'asked' | 'accepted' | 'declined' | 'cancelled'; meetAt: string | null; link: string; reply: string; createdAt: string;
  finding: { issue: string; why: string; severity: Severity; fileName: string; language: Language; line: number | null; firstLine: number; code: string };
};
export type Mentors = { mentors: { id: string; name: string; about: string; languages: Language[] }[]; me: { active: boolean; about: string; languages: Language[] } | null; asked: MentorAsk[]; got: MentorAsk[] };
export const getMentors = () => community<Mentors>('/mentors');
export const beMentor = (m: NonNullable<Mentors['me']>) => community<null>('/mentors/me', 'PUT', m);
export const stopMentor = () => community<null>('/mentors/me', 'DELETE');
export const askMentor = (id: string, body: { reviewId: string; findingId: string; message: string; times: string[] }) => community<{ id: string }>(`/mentors/${id}/ask`, 'POST', body);
export const answerAsk = (id: string, body: { do: 'accept'; meetAt: string | null; link: string; reply: string } | { do: 'decline'; reply: string } | { do: 'cancel' }) => community<null>(`/mentors/requests/${id}`, 'POST', body);
export type Starter = { language: Language; name: string; mine: Language[]; scores: number | null; readAt: string; issues: { title: string; url: string; repo: string; labels: string[]; comments: number; createdAt: string; about: string }[] };
export const getStarter = (language?: Language) => community<Starter>(`/starter${language ? `?language=${language}` : ''}`);
export type Hunt = { week: string; until: string; bug: { id: string; title: string; story: string; language: Language; code: string }; tries: number; most: number; lines: number[]; solved: boolean; people: { solved: number; tried: number }; answer: { line: number; right: string; why: string } | null };
export const getHunt = () => community<Hunt>('/hunt');
export const tryHunt = (line: number) => community<Hunt>('/hunt', 'POST', { line });

// ── both languages, same behaviour? ─────────────────────────────────────────
// Turns a result into JSON text with the keys in order, so that Python and JavaScript can be compared.
const JSON_JS = `const __same = async (work) => { const tidy = (v) => v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? null : typeof v === 'bigint' ? Number(v) : v instanceof Set ? [...v].map(tidy) : v instanceof Map ? tidy(Object.fromEntries(v)) : Array.isArray(v) ? v.map(tidy) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, tidy(v[k])])) : typeof v === 'number' ? Number(v.toPrecision(12)) : v; try { return JSON.stringify(tidy(await work())); } catch { return 'stops with an error'; } };`;
const JSON_PY = `import json as _json, math as _math, inspect as _inspect
def _tidy(v):
    if isinstance(v, bool) or v is None or isinstance(v, str):
        return v
    if isinstance(v, (int, float)):
        if isinstance(v, float) and not _math.isfinite(v):
            return None
        n = float('%.12g' % v)
        return int(n) if n == int(n) else n
    if isinstance(v, dict):
        return {str(k): _tidy(v[k]) for k in sorted(v, key=str)}
    if isinstance(v, (list, tuple, set, frozenset)) or _inspect.isgenerator(v):
        return [_tidy(x) for x in v]
    if hasattr(v, '__dict__'):
        return _tidy(vars(v))
    return str(v)
async def _same(work):
    try:
        got = work()
        if _inspect.isawaitable(got):
            got = await got
        return _json.dumps(_tidy(got), ensure_ascii=False, separators=(',', ':'))
    except Exception:
        return 'stops with an error'`;
export const plainCall = (language: Language, setup: string, call: string): RunCase => (language === 'python'
  ? { setup: `${JSON_PY}\n${setup}`, call: `_same(lambda: (${call}))`, outcome: 'returns', expected: "''" }
  : { setup: `${JSON_JS}\n${setup}`, call: `__same(async () => (${call}))`, outcome: 'returns', expected: "''" });
// What such a call gave: JSON text, or null when it could not be run.
export function plainResult(language: Language, r: CaseResult): string | null {
  if (r.status !== 'fail' && r.status !== 'pass') return r.status === 'slow' ? 'does not finish' : null;
  if (language !== 'python') { try { return String(JSON.parse(r.got)); } catch { return r.got; } }
  // Python writes text as 'text', or as "text" when there is a ' in it.
  const quote = r.got[0];
  return r.got.slice(1, -1).replace(/\\(x[0-9a-f]{2}|u[0-9a-f]{4}|.)/g, (_, c: string) => (c.length > 1 ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c === quote ? quote : c));
}

// ── slow and broken networks ────────────────────────────────────────────────
export const NETWORKS = {
  ok: { title: 'All is well', about: 'The other server answers at once.' },
  slow: { title: 'Slow', about: 'The answer takes 8 seconds.' },
  failed: { title: 'Their server fails', about: 'The answer is error 500.' },
  offline: { title: 'No connection', about: 'The request fails at once.' },
  odd: { title: 'Not JSON', about: 'The answer is an error page instead of data.' },
  silent: { title: 'Never answers', about: 'The connection stays open and nothing comes.' },
} as const;
export type Network = keyof typeof NETWORKS;
const SPEED = 20; // the clock runs faster in there, so nobody has to wait half a minute

const AXIOS = `(() => { const go = async (c) => { const q = c.params ? '?' + new URLSearchParams(c.params) : ''; let timer; const stop = c.timeout ? new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('timeout of ' + c.timeout + 'ms exceeded'), { code: 'ECONNABORTED' })), c.timeout); }) : null; try { let r; const work = globalThis.fetch((c.baseURL || '') + c.url + q, { method: (c.method || 'get').toUpperCase(), body: c.data === undefined ? undefined : JSON.stringify(c.data), signal: c.signal }); try { r = await (stop ? Promise.race([work, stop]) : work); } catch (e) { throw e.code === 'ECONNABORTED' ? e : Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK', isAxiosError: true }); } const text = await r.text(); let data = text; try { data = JSON.parse(text); } catch {} const res = { data, status: r.status, statusText: r.statusText, headers: {}, config: c }; if (!(c.validateStatus ? c.validateStatus(r.status) : r.ok)) throw Object.assign(new Error('Request failed with status code ' + r.status), { response: res, isAxiosError: true, code: 'ERR_BAD_RESPONSE' }); return res; } finally { clearTimeout(timer); } }; const make = (base) => { const a = (u, c) => go({ ...base, ...(typeof u === 'string' ? { url: u, ...c } : u) }); for (const m of ['get', 'delete', 'head']) a[m] = (url, c) => go({ ...base, ...c, url, method: m }); for (const m of ['post', 'put', 'patch']) a[m] = (url, data, c) => go({ ...base, ...c, url, data, method: m }); a.request = a; a.create = (c) => make({ ...base, ...c }); a.defaults = { headers: { common: {} } }; a.interceptors = { request: { use() {} }, response: { use() {} } }; a.isAxiosError = (e) => Boolean(e && e.isAxiosError); return a; }; return make({}); })()`;
const inJs = (code: string) => code
  .replace(/^[ \t]*import\s+(?:\*\s+as\s+)?(\w+)(?:\s*,\s*\{[^}]*\})?\s+from\s+['"]axios['"];?/gm, (_, n: string) => `const ${n} = ${AXIOS};`)
  .replace(/require\(\s*['"]axios['"]\s*\)/g, () => AXIOS)
  .replace(/^[ \t]*import\s+(\w+)\s+from\s+['"](?:node-fetch|cross-fetch|isomorphic-fetch)['"];?/gm, (_, n: string) => (n === 'fetch' ? '' : `const ${n} = (...a) => globalThis.fetch(...a);`))
  .replace(/^[ \t]*(?:const|let|var)\s+fetch\s*=\s*require\(\s*['"][\w-]+['"]\s*\);?/gm, '');
const jsNetwork = (mode: Network, reply: string) => `globalThis.__timer ??= globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => globalThis.__timer(f, (ms || 0) / ${SPEED}, ...a);
AbortSignal.timeout = (ms) => { const c = new AbortController(); globalThis.setTimeout(() => c.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError')), ms); return c.signal; };
globalThis.fetch = (url, init) => new Promise((yes, no) => {
  const mode = ${JSON.stringify(mode)}, signal = init?.signal ?? url?.signal;
  const stop = () => no(signal.reason ?? new DOMException('This operation was aborted', 'AbortError'));
  if (signal?.aborted) return stop();
  signal?.addEventListener('abort', stop);
  if (mode === 'silent') return;
  if (mode === 'offline') return no(new TypeError('Failed to fetch'));
  const answer = () => yes(mode === 'failed' ? new Response('{"error":"Internal Server Error"}', { status: 500, statusText: 'Internal Server Error', headers: { 'Content-Type': 'application/json' } }) : mode === 'odd' ? new Response('<html><body>Please try again later</body></html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) : new Response(${JSON.stringify(reply)}, { status: 200, statusText: 'OK', headers: { 'Content-Type': 'application/json' } }));
  if (mode === 'slow') globalThis.setTimeout(answer, 8000); else answer();
});`;
const FOREVER = 'waits for ever, because the request has no timeout';
// Stands in for the package of the same name, which is not part of Python.
const REQUESTS = `import json as _json, io as _io, urllib.error as _ue
_mode, _reply = 'ok', '{}'
class WaitsForEver(BaseException):
    pass
class RequestException(IOError):
    def __init__(self, *a, response=None, **k):
        super().__init__(*a)
        self.response = response
class HTTPError(RequestException): pass
class ConnectionError(RequestException): pass
class Timeout(RequestException): pass
class ConnectTimeout(ConnectionError, Timeout): pass
class ReadTimeout(Timeout): pass
class JSONDecodeError(RequestException, ValueError): pass
class exceptions:
    pass
for _n in ('RequestException', 'HTTPError', 'ConnectionError', 'Timeout', 'ConnectTimeout', 'ReadTimeout', 'JSONDecodeError'):
    setattr(exceptions, _n, globals()[_n])
class Response:
    def __init__(self, text, status, kind):
        self.text, self.status_code, self.headers = text, status, {'Content-Type': kind}
        self.content, self.ok, self.reason, self.url = text.encode(), status < 400, 'OK' if status < 400 else 'Internal Server Error', ''
    def json(self, **k):
        try:
            return _json.loads(self.text)
        except ValueError as e:
            raise JSONDecodeError(str(e))
    def raise_for_status(self):
        if not self.ok:
            raise HTTPError(f'{self.status_code} Server Error: {self.reason}', response=self)
    def __enter__(self): return self
    def __exit__(self, *a): return False
    def close(self): pass
def _wait(timeout):
    limit = timeout[-1] if isinstance(timeout, tuple) else timeout
    if _mode == 'silent' and limit is None:
        raise WaitsForEver('${FOREVER}')
    return _mode == 'silent' or (_mode == 'slow' and limit is not None and limit < 8)
def request(method, url, timeout=None, **k):
    if _wait(timeout):
        raise ReadTimeout('Read timed out.')
    if _mode == 'offline':
        raise ConnectionError('Failed to establish a new connection')
    if _mode == 'failed':
        return Response('{"error":"Internal Server Error"}', 500, 'application/json')
    if _mode == 'odd':
        return Response('<html><body>Please try again later</body></html>', 200, 'text/html')
    return Response(_reply, 200, 'application/json')
def _of(m):
    return lambda url, *a, **k: request(m, url, **k)
get, post, put, patch, delete, head = (_of(m) for m in ('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'))
class Session:
    def __init__(self): self.headers, self.auth = {}, None
    def request(self, method, url, **k): return request(method, url, **k)
    def mount(self, *a): pass
    def close(self): pass
    def __enter__(self): return self
    def __exit__(self, *a): return False
for _m in ('get', 'post', 'put', 'patch', 'delete', 'head'):
    setattr(Session, _m, (lambda f: lambda self, url, *a, **k: f(url, *a, **k))(globals()[_m]))
def _open(url, data=None, timeout=None, **k):
    if _wait(timeout):
        raise TimeoutError('The read operation timed out')
    if _mode == 'offline':
        raise _ue.URLError('Name or service not known')
    if _mode == 'failed':
        raise _ue.HTTPError(str(url), 500, 'Internal Server Error', {}, _io.BytesIO(b''))
    r = _io.BytesIO((_reply if _mode != 'odd' else '<html><body>Please try again later</body></html>').encode())
    r.status = r.code = 200
    return r
`;
const pyNetwork = (mode: Network, reply: string) => `import sys as _sys, time as _time, requests as _r, urllib.request as _u
_r._mode, _r._reply = ${JSON.stringify(mode)}, ${JSON.stringify(reply)}
_time.sleep = lambda s: None
_old = getattr(_u, '_cv_old', _u.urlopen)
_u._cv_old = _old
for _m in list(_sys.modules.values()):
    if getattr(_m, 'urlopen', None) is not None:
        setattr(_m, 'urlopen', _r._open)`;

export type NetworkResult = { network: Network; tone: 'good' | 'look' | 'bad' | 'none'; got: string; says: string };
// Mistakes in the program itself, as opposed to an error somebody chose to pass on.
const UNPREPARED = /^stops with (TypeError|ReferenceError|KeyError|AttributeError|IndexError|NameError|UnboundLocalError|SyntaxError)/;
export async function tryNetworks(files: CodeFile[], fileName: string, test: { setup: string; call: string; reply: string }): Promise<NetworkResult[]> {
  const python = files.find((f) => f.fileName === fileName)!.language === 'python';
  const modes = Object.keys(NETWORKS) as Network[];
  const folder = fileName.includes('/') ? fileName.slice(0, fileName.lastIndexOf('/') + 1) : '';
  const all = python ? [...files.filter((f) => !/(^|\/)requests\.py$/.test(f.fileName)), { fileName: `${folder}requests.py`, language: 'python' as const, content: REQUESTS }] : files.map((f) => ({ ...f, content: inJs(f.content) }));
  const { results } = await runCases(all, fileName, modes.map((m) => ({ setup: `${python ? pyNetwork(m, test.reply) : jsNetwork(m, test.reply)}\n${test.setup}`, call: test.call, outcome: 'returns', expected: python ? 'object()' : 'Symbol()' })), { patient: true });
  const well = results[0].got;
  return results.map((r, i): NetworkResult => {
    const network = modes[i];
    const stops = r.got.startsWith('stops with ');
    const of = (tone: NetworkResult['tone'], says: string) => ({ network, tone, got: r.got, says });
    if (r.status === 'error') return of('none', r.message || 'This could not be run.');
    if (r.status === 'slow' || r.got.includes('WaitsForEver')) return { ...of('bad', network === 'silent' ? 'Still waiting after 30 seconds. The request needs a timeout, or people stare at a page that never changes.' : 'It did not finish within 30 seconds.'), got: '' };
    if (network === 'ok') return stops ? of('bad', 'It stops even when everything works, so read the other results with care.') : of('good', 'This is the normal result to compare the others with.');
    if (network === 'slow') return !stops && r.got === well ? of('good', 'It waits and then gives the right result. Does the page show that it is loading?') : stops ? of('look', 'It gives up before the answer comes. That is fine if somebody tells the person so.') : of('look', 'It gives something else than usual.');
    const parse = network === 'odd' && /SyntaxError|JSONDecodeError/.test(r.got);
    if (stops && !parse && UNPREPARED.test(r.got) && !/Failed to fetch/.test(r.got)) return of('bad', 'It trips over the bad answer somewhere later. The real reason is lost.');
    if (stops) return of('look', 'It passes the error on. That is fine if the code that calls it catches this.');
    if (r.got === well) return of('bad', 'It gives the same as when all is well, so nobody will notice that something went wrong.');
    return of('look', 'It carries on with this value. Can the rest of the program tell that something went wrong?');
  });
}

// ── two people at once ──────────────────────────────────────────────────────
export type Race = NonNullable<MoreTools['users']['race']>;
export async function tryRace(files: CodeFile[], race: Race): Promise<{ inOrder: CaseResult; atOnce: CaseResult; differs: boolean }> {
  const { first, second, check } = race;
  const python = files.find((f) => f.fileName === race.fileName)!.language === 'python';
  const setup = python ? `${race.setup}
import asyncio as _asyncio, inspect as _inspect
async def _first():
    got = (${first})
    return await got if _inspect.isawaitable(got) else got
async def _second():
    got = (${second})
    return await got if _inspect.isawaitable(got) else got
async def _check():
    got = (${check})
    return await got if _inspect.isawaitable(got) else got
async def _in_order():
    await _first()
    await _second()
    return await _check()
async def _at_once():
    await _asyncio.gather(_first(), _second(), return_exceptions=True)
    return await _check()` : `${race.setup}
const __first = async () => (${first}), __second = async () => (${second}), __check = async () => (${check});
const __order = async () => { await __first(); await __second(); return __check(); };
const __once = async () => { await Promise.allSettled([__first(), __second()]); return __check(); };`;
  const calls = python ? ['_in_order()', '_at_once()'] : ['__order()', '__once()'];
  const { results: [inOrder, atOnce] } = await runCases(files, race.fileName, calls.map((call) => ({ setup, call, outcome: 'returns', expected: python ? 'object()' : 'Symbol()' })));
  return { inOrder, atOnce, differs: inOrder.got !== atOnce.got || inOrder.status !== atOnce.status };
}
