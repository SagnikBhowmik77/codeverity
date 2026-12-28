import { prepareCode, type Case } from './api';
import type { Language } from './files';
import { lowData } from './lowdata';

// call: which of the calls it belongs to, or -1.
export type Step = { file: string; line: number; where: string; vars: [name: string, value: string][]; call: number };
// up: the call it was made from, or -1.
export type CallMade = { file: string; line: number; name: string; args: [name: string, value: string][]; up: number; gave: string };
// skipped: another case of the same group had failed already.
export type CaseResult = {
  status: 'pass' | 'fail' | 'error' | 'slow' | 'skipped'; got: string; expected: string; message: string;
  ms: number | null; // with "time"
  steps: Step[]; calls: CallMade[]; cut: boolean; ran: Record<string, number[]>; output: string; // with "trace". cut: earlier steps were left out
};
// patch: a changed file for this case only. group: once one of them fails, the rest are skipped.
export type RunCase = Omit<Case, 'name'> & { patch?: { fileName: string; content: string }; group?: string };
export type RunOptions = { trace?: boolean; time?: boolean; patient?: boolean };
// note: why the file itself stopped early, if it did. output: what the code printed.
// lines: the lines of each file that can run, with "trace".
export type RunResult = { results: CaseResult[]; note: string; output: string; lines: Record<string, number[]> };
export type CodeFile = { fileName: string; language: Language; content: string };

export const canRun = (language: Language) => language === 'javascript' || language === 'typescript' || language === 'python';

const LIMIT_MS = 150_000;
const numbers = (v: unknown): Record<string, number[]> => Object.fromEntries(Object.entries(Object(v)).slice(0, 90).map(([k, l]) => [k, (Array.isArray(l) ? l : []).filter((n): n is number => Number.isInteger(n)).slice(0, 20_000)]));
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, 6000) : '');
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : []);
const pairs = (v: unknown) => list(v).slice(0, 25).map((x) => [text((x as unknown as unknown[])?.[0]), text((x as unknown as unknown[])?.[1])] as [string, string]);

// The sandbox has no network, so the page fetches the runner, and Python itself, for it.
const PYTHON = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];
async function download(path: string): Promise<ArrayBuffer> {
  const res = await fetch(path).catch(() => null);
  if (!res?.ok) throw new Error('The code runner could not be downloaded. Check your connection and try again.');
  return res.arrayBuffer();
}
let python: Promise<Record<string, ArrayBuffer>> | null = null;
function pythonFiles() {
  if (!python && lowData() && !window.confirm('Python has to be downloaded to run this (about 13 MB, once). Download it now?')) throw new Error('Python was not downloaded, so this did not run.');
  python ??= Promise.all(PYTHON.map(async (name) => [name, await download(`/pyodide/${name}`)] as const)).then(Object.fromEntries);
  python.catch(() => { python = null; });
  return python;
}

// Runs the tests in a sandboxed frame that is thrown away afterwards (public/run/frame.html).
// main: the file whose names the tests use.
export async function runCases(files: CodeFile[], main: string, cases: RunCase[], options: RunOptions = {}): Promise<RunResult> {
  const { language } = files.find((f) => f.fileName === main)!;
  const isPython = language === 'python';
  const mine = files.filter((f) => (isPython ? f.language === 'python' : canRun(f.language) && f.language !== 'python')).map(({ fileName, content }) => ({ fileName, content }));
  const patches = cases.flatMap((c) => (c.patch ? [c.patch] : []));
  const [ready, script, runtime, patched] = await Promise.all([
    isPython ? mine : prepareCode(mine, options.trace), download(`/run/${isPython ? 'py' : 'js'}.worker.js`), isPython ? pythonFiles() : null,
    // The server takes 90 files at a time.
    isPython ? patches : Promise.all(Array.from({ length: Math.ceil(patches.length / 90) }, (_, i) => prepareCode(patches.slice(i * 90, i * 90 + 90)))).then((parts) => parts.flat()),
  ]);
  let nth = 0;
  const toRun = cases.map((c) => (c.patch ? { ...c, patch: patched[nth++] } : c));

  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.hidden = true;
  frame.src = '/run/frame.html';
  let stop = () => {};
  try {
    return await new Promise<RunResult>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('The code took too long to run.')), LIMIT_MS);
      function hear({ source, data }: MessageEvent) {
        if (source !== frame.contentWindow) return;
        if (data?.type === 'loaded') frame.contentWindow!.postMessage({ script, runtime, files: ready, main, cases: toRun, ...options }, '*');
        if (data?.type === 'failed') reject(new Error(`The code could not be run: ${text(data.message)}`));
        if (data?.type === 'done') {
          // It comes from untrusted code, so take only what is expected.
          const results = cases.map((_, i): CaseResult => {
            const r = data.results?.[i];
            return {
              status: ['pass', 'fail', 'slow', 'skipped'].includes(r?.status) ? r.status : 'error', got: text(r?.got), expected: text(r?.expected), message: text(r?.message), output: text(r?.output),
              ms: typeof r?.ms === 'number' && r.ms >= 0 ? r.ms : null, cut: r?.cut === true, ran: numbers(r?.ran),
              calls: list(r?.calls).slice(0, 400).map((c, at) => ({ file: text(c?.file), line: Number(c?.line) || 1, name: text(c?.name), args: pairs(c?.args), up: Number.isInteger(c?.up) && (c.up as number) < at ? (c.up as number) : -1, gave: text(c?.gave) })),
              steps: (Array.isArray(r?.steps) ? r.steps : []).slice(-800).map((s: Record<string, unknown>) => ({ file: text(s?.file), line: Number(s?.line) || 1, where: text(s?.where), vars: pairs(s?.vars), call: Number.isInteger(s?.call) ? (s.call as number) : -1 })),
            };
          });
          const known = isPython ? numbers(data.lines) : Object.fromEntries((ready as { fileName: string; lines?: number[] }[]).map((f) => [f.fileName, f.lines ?? []]));
          resolve({ results, note: text(data.note), output: text(data.output), lines: known });
        }
      }
      window.addEventListener('message', hear);
      stop = () => { clearTimeout(timer); window.removeEventListener('message', hear); };
      document.body.append(frame);
    });
  } finally {
    stop();
    frame.remove();
  }
}
