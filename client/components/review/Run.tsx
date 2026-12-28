'use client';

import { ChevronLeft, ChevronRight, SkipBack, SkipForward } from 'lucide-react';
import { useMemo, useState } from 'react';
import { RunNotes } from '@/components/learn/Cases';
import { Empty, Message } from '@/components/ui';
import type { Case, Review } from '@/lib/api';
import { canRun, runCases, type CaseResult, type RunResult } from '@/lib/run';
import { getHistory, getMutants, practised, askTool, type Mutant, type Tools, type Version } from '@/lib/tools';
import { box, By, CANNOT_RUN, CodeLines, crashed, FilePick, FnPick, functionsOf, gave, keyOf, mono, probe, runnable, tryCall, type SaveTool } from './parts';
import { AskButton, useAsk, withCode } from './shared';

export type Preset = { fileName: string; setup: string; call: string };
type Props = { review: Review; saveTool: SaveTool };
const NONE: CaseResult['steps'] = [];

// ── Bug time machine and data journey ───────────────────────────────────────
export function Replay({ review, preset }: { review: Review; preset: Preset | null }) {
  const files = runnable(review);
  const [fileName, setFileName] = useState(preset?.fileName ?? files[0]?.fileName ?? '');
  const [setup, setSetup] = useState(preset?.setup ?? '');
  const [call, setCall] = useState(preset?.call ?? '');
  const [done, setDone] = useState<{ run: RunResult; result: CaseResult } | null>(null);
  const [at, setAt] = useState(0);
  const [follow, setFollow] = useState('');
  const { busy, error, run } = useAsk();
  const steps = done?.result.steps ?? NONE;
  const names = useMemo(() => [...new Set(steps.flatMap((s) => s.vars.map((v) => v[0])))].sort(), [steps]);
  // Every place where the followed value became something else.
  const journey = useMemo(() => {
    let last: string | null = null;
    return steps.flatMap((s, i) => {
      const value = s.vars.find((v) => v[0] === follow)?.[1];
      if (value === undefined || value === last) return [];
      last = value;
      return [{ i, value, line: s.line, file: s.file, where: s.where }];
    });
  }, [steps, follow]);
  if (!files.length) return <p className="panel text-muted">{CANNOT_RUN}</p>;

  const start = () => run(async () => {
    const next = await tryCall(review, fileName, setup, call, true);
    setDone(next);
    setFollow('');
    // A crash is most interesting at its end, a normal run at its start.
    setAt(crashed(next.result) ? Math.max(0, next.result.steps.length - 1) : 0);
  });
  const step = steps[Math.min(at, steps.length - 1)];
  const before = steps.slice(0, at).findLast((s) => s.file === step?.file && s.where === step?.where);
  const move = (to: number) => setAt(Math.max(0, Math.min(steps.length - 1, to)));
  const file = step && review.files.find((f) => f.fileName === step.file);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <div className="grid gap-4 lg:grid-cols-[18rem_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <FilePick review={review} value={fileName} only={canRun} onChange={setFileName} />
          <label className="flex flex-col gap-1.5 text-sm font-medium">Prepare first (optional)<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" maxLength={2000} value={setup} placeholder="items = [3, 1]" onChange={(e) => setSetup(e.target.value)} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Then run this<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" required maxLength={2000} value={call} placeholder="average([])" onChange={(e) => setCall(e.target.value)} /></label>
          <button type="submit" className="btn-primary justify-self-start" disabled={busy || !call.trim()}>{busy ? 'Running…' : 'Record it'}</button>
        </div>
        {busy && fileName.endsWith('.py') && <p role="status" className="text-sm text-muted">The first time, Python itself has to be downloaded (about 13 MB).</p>}
      </form>
      {error && <Message kind="error">{error}</Message>}
      {!done && !busy && <p className="max-w-[80ch] text-muted">Your code runs once in this browser and every step is recorded. Then you can walk backwards from a crash to the line that caused it, or follow one value through the program.</p>}
      {done && (
        <>
          <Message kind={crashed(done.result) ? 'warning' : 'success'}><p className={mono}>{crashed(done.result) ? 'It ' : 'It gives '}{gave(done.result)}</p>{crashed(done.result) && steps.length > 0 && <p>You are at the last step. Go back to see where it began.</p>}</Message>
          <RunNotes run={{ ...done.run, output: done.result.output }} />
          {!steps.length && <p className="text-muted">No line of your files ran during this call, so there is nothing to replay.</p>}
        </>
      )}
      {step && file && (
        <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <section aria-label="Replay" className="panel flex min-w-0 flex-col gap-3" onKeyDown={(e) => { const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (by && (e.target as HTMLElement).tagName !== 'INPUT') { e.preventDefault(); move(at + by); } }}>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn-quiet !px-3" aria-label="First step" disabled={at === 0} onClick={() => move(0)}><SkipBack className="size-4" aria-hidden="true" /></button>
              <button type="button" className="btn-quiet" disabled={at === 0} onClick={() => move(at - 1)}><ChevronLeft className="size-4" aria-hidden="true" />Back</button>
              <button type="button" className="btn-quiet" disabled={at === steps.length - 1} onClick={() => move(at + 1)}>Next<ChevronRight className="size-4" aria-hidden="true" /></button>
              <button type="button" className="btn-quiet !px-3" aria-label="Last step" disabled={at === steps.length - 1} onClick={() => move(steps.length - 1)}><SkipForward className="size-4" aria-hidden="true" /></button>
              <p role="status" className="text-sm tabular-nums text-muted">Step {at + 1} of {steps.length}{done!.result.cut && ' (only the newest are kept)'}</p>
            </div>
            <input type="range" aria-label="Step" className="min-h-11 w-full accent-[rgb(var(--accent))] sm:min-h-6" min={0} max={steps.length - 1} value={at} onChange={(e) => move(Number(e.target.value))} />
            <p className="break-all font-mono text-sm">{step.file}:{step.line}{step.where && ` in ${step.where}`}</p>
            <CodeLines code={file.content} at={step.line} label={`Code of ${step.file}`} className="h-[28rem] xl:h-auto xl:min-h-[28rem] xl:flex-1 xl:basis-0" />
          </section>
          <div className="flex min-w-0 flex-col gap-5">
            <section className="panel min-w-0">
              <h2 className="font-semibold">Values just before this line</h2>
              {!step.vars.length && <p className="mt-2 text-sm text-muted">None yet.</p>}
              <dl className="mt-3 divide-y divide-line border-t border-line empty:hidden">
                {step.vars.map(([name, value]) => {
                  const old = before?.vars.find((v) => v[0] === name)?.[1];
                  const changed = old !== undefined && old !== value;
                  return (
                    <div key={name} className="py-2 text-sm">
                      <dt><button type="button" aria-pressed={follow === name} className={`min-h-11 font-mono font-semibold sm:min-h-6 ${follow === name ? 'text-good' : 'hover:text-accent'}`} onClick={() => setFollow(follow === name ? '' : name)}>{name}</button>{changed && <span className="ml-2 font-medium text-warn">changed</span>}</dt>
                      <dd className={mono}>{value}</dd>
                      {changed && <dd className={`${mono} text-muted`}>was {old}</dd>}
                    </div>
                  );
                })}
              </dl>
            </section>
            <section className="panel min-w-0 flex-1">
              <h2 className="font-semibold">Follow one value</h2>
              <select aria-label="Value to follow" className="input mt-3 font-mono" value={follow} onChange={(e) => setFollow(e.target.value)}><option value="">Choose a name</option>{names.map((n) => <option key={n}>{n}</option>)}</select>
              {follow && (
                <>
                  <ol className="mt-3 max-h-80 divide-y divide-line overflow-y-auto border-t border-line text-sm">
                    {journey.map((j) => <li key={j.i}><button type="button" className={`min-h-11 w-full py-2 text-left hover:bg-sunken ${j.i === at ? 'bg-sunken' : ''}`} onClick={() => move(j.i)}><span className={`${mono} block`}>{j.value}</span><span className="break-all font-mono text-muted">{j.file}:{j.line}{j.where && ` in ${j.where}`}</span></button></li>)}
                  </ol>
                  <p className="mt-2 text-sm text-muted">{journey.length} different {journey.length === 1 ? 'value' : 'values'}. Different functions can use the same name for different things.</p>
                </>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Break my code ───────────────────────────────────────────────────────────
export function BreakIt({ review, saveTool, onReplay }: Props & { onReplay: (p: Preset) => void }) {
  const list = functionsOf(review, canRun);
  const [fn, setFn] = useState(list[0]);
  const [runs, setRuns] = useState<Record<string, RunResult>>({});
  const asking = useAsk();
  const running = useAsk();
  if (!fn) return <p className="panel text-muted">{runnable(review).length ? 'There are no named functions to try inputs on.' : CANNOT_RUN}</p>;
  const key = keyOf(fn);
  const saved = review.ai!.learn?.tools?.break?.[key] as Tools['break'] | undefined;
  const run = runs[key];
  const start = (t: Tools['break']) => running.run(async () => { const r = await runCases(review.files, fn.fileName, t.cases); setRuns((all) => ({ ...all, [key]: r })); });
  const ask = () => asking.run(async () => { const t = await askTool(review.id, 'break', { fileName: fn.fileName, name: fn.name }); saveTool('break', key, t); if (t.cases.length) void start(t); });
  const broken = run?.results.filter((r) => r.status === 'fail' || r.status === 'slow').length ?? 0;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <FnPick list={list} value={fn} onChange={setFn} />
        {saved && saved.cases.length > 0 && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => start(saved)}>{running.busy ? 'Running…' : 'Run them'}</button>}
        <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={ask}>{saved ? 'Look for other inputs' : 'Try to break it'}</AskButton>
        <p className="w-full max-w-[90ch] text-sm text-muted">The AI suggests inputs this function may not survive. Your browser then really runs each one, so what you see is what your code did, not what the AI thinks.</p>
      </section>
      {running.error && <Message kind="error">{running.error}</Message>}
      {saved && !saved.cases.length && <p className="panel">The AI found no input worth trying.</p>}
      {saved && saved.cases.length > 0 && (
        <>
          {run && <p role="status" className="font-medium">{broken ? `${broken} of ${saved.cases.length} broke it.` : 'Every input gave what was expected.'} {broken > 0 && <span className="font-normal text-muted">Check that each expected result is right: the AI wrote those.</span>}</p>}
          {run && <RunNotes run={run} />}
          <ul className="grid gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">
            {saved.cases.map((c, i) => {
              const r = run?.results[i];
              const bad = r?.status === 'fail' || r?.status === 'slow';
              return (
                <li key={i} className={`panel flex min-w-0 flex-col items-start gap-2 text-sm ${bad ? '!border-danger' : ''}`}>
                  <p className="flex w-full flex-wrap justify-between gap-2 text-base font-medium"><span className="break-words">{c.name}</span>{r && <span className={bad ? 'text-danger' : r.status === 'pass' ? 'text-good' : 'text-warn'}>{bad ? 'Broke it' : r.status !== 'pass' ? 'Could not run' : c.outcome === 'throws' ? 'Stops, as expected' : 'Survived'}</span>}</p>
                  <pre className={mono}>{c.setup && `${c.setup}\n`}{c.call}</pre>
                  <p className="text-muted">{withCode(c.why)}</p>
                  <p>Should {c.outcome === 'throws' ? 'stop with' : 'give'} <code className={mono}>{c.expected}</code></p>
                  {r && r.status !== 'pass' && <p>{r.got ? (crashed(r) ? 'It ' : 'It gave ') : ''}<code className={`${mono} text-danger`}>{gave(r)}</code></p>}
                  {bad && <button type="button" className="btn-quiet mt-auto" onClick={() => onReplay({ fileName: fn.fileName, setup: c.setup, call: c.call })}>Replay it step by step</button>}
                </li>
              );
            })}
          </ul>
          <By model={saved.model} />
        </>
      )}
    </div>
  );
}

// ── Test strength and coverage, below the tests ─────────────────────────────
export function Strength({ review, fileName, cases }: { review: Review; fileName: string; cases: Case[] }) {
  const [planted, setPlanted] = useState<{ mutants: Mutant[]; caught: boolean[]; usable: number } | null>(null);
  const [cover, setCover] = useState<RunResult | null>(null);
  const strong = useAsk();
  const covering = useAsk();
  const file = review.files.find((f) => f.fileName === fileName)!;
  const plant = () => strong.run(async () => {
    // Only tests that pass on the real code can notice a planted mistake.
    const now = await runCases(review.files, fileName, cases);
    const good = cases.filter((_, i) => now.results[i].status === 'pass');
    if (!good.length) throw new Error('No test passes on your code yet, so there is nothing to measure. Fix the code or the tests first.');
    const mutants = await getMutants(review.id, fileName);
    if (!mutants.length) throw new Error('There is nothing in this file to plant a mistake in.');
    const all = mutants.flatMap((m, i) => good.map((c) => ({ ...c, patch: { fileName, content: m.content }, group: String(i) })));
    const { results } = await runCases(review.files, fileName, all, { patient: true });
    setPlanted({ mutants, usable: good.length, caught: mutants.map((_, i) => results.slice(i * good.length, (i + 1) * good.length).some((r) => r.status !== 'pass')) });
  });
  const measure = () => covering.run(async () => setCover(await runCases(review.files, fileName, cases, { trace: true })));
  const all = new Set(cover?.lines[fileName] ?? []);
  const ran = new Set((cover?.results ?? []).flatMap((r) => r.ran[fileName] ?? []).filter((l) => all.has(l)));
  const caught = planted?.caught.filter(Boolean).length ?? 0;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="panel flex min-w-0 flex-col items-start gap-3">
        <h2 className="font-semibold">How strong are these tests?</h2>
        <p className="text-sm text-muted">CodeVerity plants small mistakes in a copy of this file, one at a time, and runs the tests on each. A mistake no test notices shows what is still untested.</p>
        <button type="button" className="btn-quiet" disabled={strong.busy} onClick={plant}>{strong.busy ? 'Planting mistakes…' : planted ? 'Do it again' : 'Plant mistakes'}</button>
        {strong.error && <Message kind="error">{strong.error}</Message>}
        {planted && (
          <>
            <p role="status"><b className="text-3xl font-semibold tabular-nums">{caught} of {planted.mutants.length}</b> <span className="text-muted">planted mistakes were noticed by {planted.usable} {planted.usable === 1 ? 'test' : 'tests'}</span></p>
            {caught < planted.mutants.length && (
              <>
                <p className="text-sm font-medium">Not noticed. Write a test for each, unless the change really makes no difference:</p>
                <ul className="max-h-96 w-full divide-y divide-line overflow-y-auto border-t border-line text-sm">
                  {planted.mutants.map((m, i) => !planted.caught[i] && <li key={i} className="py-2.5"><span className="text-muted">Line {m.line}</span><pre className={`${mono} text-muted line-through`}>{m.before.trim()}</pre><pre className={mono}>{m.after.trim()}</pre></li>)}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      <section className="panel flex min-w-0 flex-col items-start gap-3">
        <h2 className="font-semibold">What do these tests reach?</h2>
        <p className="text-sm text-muted">Runs the tests and marks each line of this file that ran. A line that ran is not proved right, only visited.</p>
        <button type="button" className="btn-quiet" disabled={covering.busy} onClick={measure}>{covering.busy ? 'Running…' : cover ? 'Measure again' : 'Show coverage'}</button>
        {covering.error && <Message kind="error">{covering.error}</Message>}
        {cover && (
          <>
            <p role="status"><b className="text-3xl font-semibold tabular-nums">{all.size ? Math.round((ran.size / all.size) * 100) : 0}%</b> <span className="text-muted">{ran.size} of {all.size} lines that can run</span></p>
            <CodeLines code={file.content} label="Coverage" className="max-h-[28rem] w-full" tone={(n) => (!all.has(n) ? 'text-muted' : ran.has(n) ? '' : 'text-danger')} note={(n) => all.has(n) && !ran.has(n) && <span className="ml-auto shrink-0 pl-6 font-sans text-xs font-medium">never ran</span>} />
          </>
        )}
      </section>
    </div>
  );
}

// ── Behaviour diff ──────────────────────────────────────────────────────────
export function Behaviour({ review, fileName, cases }: { review: Review; fileName: string; cases: Case[] }) {
  const [rows, setRows] = useState<{ version: Version; pairs: { c: Case; before: CaseResult; after: CaseResult }[] } | null>(null);
  const { busy, error, run } = useAsk();
  if (!review.previousId) return null;
  const compare = () => run(async () => {
    const version = (await getHistory(review.id)).at(-2);
    if (!version) throw new Error('The version before this one is no longer there.');
    if (!version.files.some((f) => f.fileName === fileName)) throw new Error('This file was not in the version before.');
    const { language } = review.files.find((f) => f.fileName === fileName)!;
    const calls = cases.map((c) => probe(language, c.setup, c.call));
    const before = await runCases(version.files, fileName, calls);
    const after = await runCases(review.files, fileName, calls);
    setRows({ version, pairs: cases.map((c, i) => ({ c, before: before.results[i], after: after.results[i] })) });
  });
  const changed = rows?.pairs.filter((p) => gave(p.before) !== gave(p.after)) ?? [];
  return (
    <section className="panel flex min-w-0 flex-col items-start gap-3">
      <h2 className="font-semibold">Does it still do the same as before?</h2>
      <p className="max-w-[90ch] text-sm text-muted">Runs the calls of these tests on the version before and on this one, and shows every result that changed, whether you meant it or not.</p>
      <button type="button" className="btn-quiet" disabled={busy} onClick={compare}>{busy ? 'Running both…' : 'Compare the results'}</button>
      {error && <Message kind="error">{error}</Message>}
      {rows && <p role="status" className="font-medium">{changed.length ? `${changed.length} of ${rows.pairs.length} calls give something else now.` : `All ${rows.pairs.length} calls give the same as before.`}</p>}
      {changed.length > 0 && (
        <div className="w-full overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-muted"><tr>{['Call', 'Before', 'Now'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line border-t border-line align-top">{changed.map((p, i) => <tr key={i}><td className={`${mono} py-2.5 pr-4`}>{p.c.setup && `${p.c.setup}\n`}{p.c.call}</td><td className={`${mono} py-2.5 pr-4 text-muted`}>{gave(p.before)}</td><td className={`${mono} py-2.5`}>{gave(p.after)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ── Speed growth and energy ─────────────────────────────────────────────────
const SIZES = [10, 30, 100, 300, 1000, 3000, 10_000, 30_000];
type Point = { n: number; ms: number };
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} s` : v >= 1 ? `${v.toFixed(v >= 10 ? 0 : 1)} ms` : `${(v * 1000).toFixed(v >= 0.01 ? 0 : 2)} µs`);
// How the time grows: the slope of log(time) against log(size), over the larger sizes, where fixed costs no longer hide it.
function slope(points: Point[]): number | null {
  const p = points.filter((x) => x.ms > 0).slice(-4);
  if (p.length < 3) return null;
  const [x, y] = [p.map((q) => Math.log(q.n)), p.map((q) => Math.log(q.ms))];
  const [mx, my] = [x, y].map((l) => l.reduce((a, b) => a + b) / l.length);
  return x.reduce((s, v, i) => s + (v - mx) * (y[i] - my), 0) / x.reduce((s, v) => s + (v - mx) ** 2, 0);
}
const GROWTH: [number, string][] = [[0.25, 'It hardly slows down as the input grows.'], [0.8, 'It grows slower than the input.'], [1.3, 'It grows in step with the input: ten times the input, about ten times the time.'], [1.7, 'It grows faster than the input.'], [2.4, 'It grows with the square of the input: ten times the input, about a hundred times the time.'], [Infinity, 'It grows very fast. Large inputs will be a problem.']];

function GrowthChart({ points }: { points: Point[] }) {
  const [on, setOn] = useState<number | null>(null);
  const [W, H, L, R, T, B] = [640, 280, 64, 24, 20, 40];
  const log = (v: number) => Math.log10(Math.max(v, 1e-5));
  const [x0, x1] = [log(points[0].n), log(points.at(-1)!.n)];
  const y0 = Math.floor(Math.min(...points.map((p) => log(p.ms))));
  const y1 = Math.max(Math.ceil(Math.max(...points.map((p) => log(p.ms)))), y0 + 1);
  const x = (n: number) => L + ((log(n) - x0) / (x1 - x0 || 1)) * (W - L - R);
  const y = (v: number) => T + (1 - (log(v) - y0) / (y1 - y0)) * (H - T - B);
  const last = points.at(-1)!;
  return (
    <figure className="relative w-full">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Time per call for ${points.length} input sizes, from ${ms(points[0].ms)} to ${ms(last.ms)}. The list below has every number.`}>
        {Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).map((e) => <g key={e}><line x1={L} x2={W - R} y1={y(10 ** e)} y2={y(10 ** e)} className="stroke-line" /><text x={L - 8} y={y(10 ** e) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{ms(10 ** e)}</text></g>)}
        {points.map((p) => <text key={p.n} x={x(p.n)} y={H - 20} textAnchor="middle" className="fill-muted text-xs tabular-nums">{p.n.toLocaleString()}</text>)}
        <text x={(L + W - R) / 2} y={H - 3} textAnchor="middle" className="fill-muted text-xs">Size of the input</text>
        <polyline points={points.map((p) => `${x(p.n)},${y(p.ms)}`).join(' ')} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-data" />
        {points.map((p, i) => <g key={p.n} onPointerEnter={() => setOn(i)} onPointerLeave={() => setOn(null)}><circle cx={x(p.n)} cy={y(p.ms)} r={16} fill="transparent" /><circle cx={x(p.n)} cy={y(p.ms)} r={on === i ? 6 : 4.5} strokeWidth={2} className="fill-data stroke-panel" /></g>)}
        <text x={x(last.n)} y={y(last.ms) - 12} textAnchor="end" className="fill-ink text-xs font-semibold tabular-nums">{ms(last.ms)}</text>
      </svg>
      {on !== null && <p role="status" className="pointer-events-none absolute left-16 top-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm shadow-lg">{points[on].n.toLocaleString()} items: <b className="font-semibold tabular-nums">{ms(points[on].ms)}</b></p>}
      <figcaption className="text-sm text-muted">Each step up is ten times as long, and the sizes grow the same way, so a steep line means trouble.</figcaption>
    </figure>
  );
}

export function Speed({ review, saveTool }: Props) {
  const list = functionsOf(review, canRun);
  const [fn, setFn] = useState(list[0]);
  const [results, setResults] = useState<Record<string, { points: Point[]; ended: string }>>({});
  const [calls, setCalls] = useState('1000000');
  const asking = useAsk();
  const running = useAsk();
  if (!fn) return <p className="panel text-muted">{runnable(review).length ? 'There are no named functions to measure.' : CANNOT_RUN}</p>;
  const key = keyOf(fn);
  const saved = review.ai!.learn?.tools?.growth?.[key] as Tools['growth'] | undefined;
  const result = results[key];
  const measure = (t: Tools['growth']) => running.run(async () => {
    if (!t.test) return;
    const { language } = review.files.find((f) => f.fileName === fn.fileName)!;
    const put = (s: string, n: number) => s.replace(/\bN\b/g, String(n));
    const points: Point[] = [];
    let ended = '';
    // The largest sizes only after the others, so a slow function stops here before it takes minutes.
    for (const sizes of [SIZES.slice(0, 6), SIZES.slice(6)]) {
      const { results: got } = await runCases(review.files, fn.fileName, sizes.map((n) => ({ ...probe(language, put(t.test!.setup, n), put(t.test!.call, n)), group: 'all' })), { time: true });
      for (const [i, r] of got.entries()) {
        if (r.ms !== null) points.push({ n: sizes[i], ms: r.ms });
        else if (!ended && r.status !== 'skipped') ended = r.status === 'slow' ? `With ${sizes[i].toLocaleString()} items it was still running after 5 seconds.` : `With ${sizes[i].toLocaleString()} items it ${r.got || `could not run. ${r.message}`}`;
      }
      if (ended || (points.at(-1)?.ms ?? 0) > 700) break;
    }
    if (!points.length) throw new Error(ended || 'It could not be measured.');
    setResults((all) => ({ ...all, [key]: { points, ended } }));
  });
  const ask = () => asking.run(async () => { const t = await askTool(review.id, 'growth', { fileName: fn.fileName, name: fn.name }); saveTool('growth', key, t); if (t.test) void measure(t); });
  const grows = result ? slope(result.points) : null;
  const biggest = result?.points.at(-1);
  // 15 W: a rough figure for one busy core of a server, with its share of memory and cooling.
  const kwh = biggest ? ((biggest.ms / 1000) * Math.max(0, Number(calls) || 0) * 365 * 15) / 3_600_000 : 0;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <FnPick list={list} value={fn} onChange={setFn} />
        {saved?.test && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => measure(saved)}>{running.busy ? 'Measuring…' : 'Measure'}</button>}
        <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={ask}>{saved ? 'Write another input' : 'Measure how it slows down'}</AskButton>
        <p className="w-full max-w-[90ch] text-sm text-muted">The AI only writes an input that can grow. Your browser then times the function on larger and larger ones. The times are of this device; the shape of the curve is what matters.</p>
      </section>
      {running.error && <Message kind="error">{running.error}</Message>}
      {saved && !saved.test && <p className="panel">{withCode(saved.reason)}</p>}
      {result && biggest && saved?.test && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="panel flex min-w-0 flex-col gap-3">
            <h2 className="font-semibold">Time of one call</h2>
            <p role="status" className="font-medium">{grows === null ? 'Too few sizes to say how it grows.' : GROWTH.find(([most]) => grows < most)![1]} {result.ended}</p>
            {result.points.length > 1 && <GrowthChart points={result.points} />}
            <details className="text-sm"><summary className="link min-h-11 cursor-pointer py-2.5 sm:min-h-0 sm:py-0">All numbers</summary><table className="mt-2 text-left tabular-nums"><thead className="text-muted"><tr><th scope="col" className="pr-8 font-medium">Size</th><th scope="col" className="font-medium">Time</th></tr></thead><tbody>{result.points.map((p) => <tr key={p.n}><td className="pr-8">{p.n.toLocaleString()}</td><td>{ms(p.ms)}</td></tr>)}</tbody></table></details>
            <p className="text-sm text-muted">What grows: {withCode(saved.test.grows)}</p>
            <pre className={box}>{saved.test.setup && `${saved.test.setup}\n`}{saved.test.call}</pre>
          </section>
          <section className="panel flex min-w-0 flex-col gap-3">
            <h2 className="font-semibold">Energy <span className="font-normal text-warn">(a rough estimate)</span></h2>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Calls a day<input type="number" min={0} max={1e12} className="input font-normal" value={calls} onChange={(e) => setCalls(e.target.value)} /></label>
            <p><b className="text-3xl font-semibold tabular-nums">{kwh >= 10 ? Math.round(kwh).toLocaleString() : kwh >= 0.01 ? kwh.toFixed(2) : 'under 0.01'}</b> <span className="text-muted">kWh a year</span></p>
            <p className="text-sm text-muted">With {biggest.n.toLocaleString()} items a call, measured at {ms(biggest.ms)} in your browser, on a processor that uses 15 watts for this work. A real server can easily be three times better or worse. Use it to compare two versions, not as a fact.</p>
          </section>
        </div>
      )}
    </div>
  );
}

// ── Predict the output ──────────────────────────────────────────────────────
type Try = { call: string; guess: string; right: boolean; got: string };
export function Predict({ review }: { review: Review }) {
  const files = runnable(review);
  const [fileName, setFileName] = useState(files[0]?.fileName ?? '');
  const [setup, setSetup] = useState('');
  const [call, setCall] = useState('');
  const [guess, setGuess] = useState('');
  const [tries, setTries] = useState<Try[]>([]);
  const { busy, error, run } = useAsk();
  if (!files.length) return <p className="panel text-muted">{CANNOT_RUN}</p>;
  const known = review.ai?.learn?.tests?.[fileName]?.cases ?? [];
  const check = () => run(async () => {
    const crashes = guess.trim().toLowerCase() === 'error';
    const { language } = files.find((f) => f.fileName === fileName)!;
    const [r] = (await runCases(review.files, fileName, [crashes ? probe(language, setup, call) : { setup, call, outcome: 'returns', expected: guess }])).results;
    if (r.status === 'error') throw new Error(r.message);
    const right = crashes ? crashed(r) : r.status === 'pass';
    setTries((t) => [{ call: `${setup ? `${setup}\n` : ''}${call}`, guess, right, got: gave(r) }, ...t]);
    setGuess('');
    if (review.access === 'own') await practised(review.id, 'predict', right ? 1 : 0).catch(() => {});
  });
  const next = () => { const c = known[Math.floor(Math.random() * known.length)]; setSetup(c.setup); setCall(c.call); setGuess(''); };
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void check(); }}>
        <h2 className="font-semibold">What will it give?</h2>
        <p className="text-sm text-muted">Write a call and what you think comes out, before anything runs. Being wrong is the useful part: it shows where your picture of the code is off.</p>
        <FilePick review={review} value={fileName} only={canRun} onChange={setFileName} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">Prepare first (optional)<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" value={setup} onChange={(e) => setSetup(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">The call<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" required value={call} onChange={(e) => setCall(e.target.value)} /></label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">Your prediction<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" required value={guess} onChange={(e) => setGuess(e.target.value)} />
          <span className="font-normal text-muted">Write it as code: text in quotes, <code className="font-mono">[1, 2]</code>, <code className="font-mono">{fileName.endsWith('.py') ? '{"a": 1}' : '({ a: 1 })'}</code>. Write <code className="font-mono">error</code> if you think it stops.</span></label>
        {error && <Message kind="error">{error}</Message>}
        <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Running…' : 'Check it'}</button>{known.length > 0 && <button type="button" className="btn-quiet" onClick={next}>Give me a call</button>}</div>
        {!known.length && <p className="text-sm text-muted">After you let the AI write tests, this page can also suggest calls.</p>}
      </form>
      <section className="panel min-w-0">
        <h2 className="font-semibold" role="status">{tries.length ? `${tries.filter((t) => t.right).length} of ${tries.length} right` : 'Your predictions'}</h2>
        {!tries.length && <Empty art="cards" title="No predictions yet">Each one counts towards your understanding score.</Empty>}
        <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">
          {tries.map((t, i) => <li key={tries.length - i} className="py-3 text-sm"><pre className={mono}>{t.call}</pre><p className="mt-1">You said <code className={mono}>{t.guess}</code>. {t.right ? <b className="font-semibold text-good">Right.</b> : <>It {t.got.startsWith('stops') ? '' : 'gives '}<code className={`${mono} text-danger`}>{t.got}</code></>}</p></li>)}
        </ul>
      </section>
    </div>
  );
}
