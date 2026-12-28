'use client';

import { Pause, Play, SkipBack, SkipForward, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlowPicture, TablesPicture } from '@/components/Diagrams';
import { Empty, Loading, Message } from '@/components/ui';
import type { Review } from '@/lib/api';
import { isProgram } from '@/lib/files';
import { canRun, type CallMade, type CaseResult } from '@/lib/run';
import { getFlow, getTables, type DataModel, type Flow } from '@/lib/third';
import { askTool as ask } from '@/lib/tools';
import { Bullets, newestOf, PlaceLink, savedOf, TextBox, Tool, type ToolProps } from './AiCode';
import { box, By, CANNOT_RUN, CodeLines, crashed, FnPick, functionsOf, gave, mono, sourceOf, tryCall, type ViewProps } from './parts';
import { AskButton, CanAsk, CopyButton, Prose, useAsk, withCode } from './shared';

// ── ask the codebase ────────────────────────────────────────────────────────
export function WhereIs({ review, saveTool, onOpen }: ToolProps) {
  const [question, setQuestion] = useState('');
  const { busy, error, run } = useAsk();
  const answers = newestOf(review, 'where');
  const go = (message: string) => run(async () => { const a = await ask(review.id, 'where', { message }); saveTool('where', message.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 200), a); setQuestion(''); });
  return (
    <div className="flex flex-1 flex-col gap-5">
      <CanAsk.Consumer>
        {(can) => can && (
          <Tool title="Ask the codebase" about="Ask where something happens and get the exact lines. Lines that are not really in your files are thrown away before you see them.">
            <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void go(question); }}>
              <label className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5 text-sm font-medium">Question<input className="input font-normal" maxLength={300} value={question} placeholder="Where is the login handled?" onChange={(e) => setQuestion(e.target.value)} /></label>
              <AskButton submit busy={busy} disabled={question.trim().length < 3} error={error}>Find it</AskButton>
            </form>
            {!answers.length && <div className="flex flex-wrap gap-2">{['Where does the program start?', 'Where is data saved?', 'Where are errors handled?'].map((q) => <button key={q} type="button" className="btn-quiet" disabled={busy} onClick={() => go(q)}>{q}</button>)}</div>}
          </Tool>
        )}
      </CanAsk.Consumer>
      <ul className="grid gap-5 empty:hidden xl:grid-cols-2">
        {answers.map((a) => (
          <li key={a.question} className="panel flex min-w-0 flex-col gap-3">
            <h3 className="break-words font-semibold">{a.question}</h3>
            <Prose text={a.answer} />
            {a.places.length ? (
              <ol className="divide-y divide-line border-y border-line text-sm">{a.places.map((p, i) => <li key={i} className="py-3"><PlaceLink at={p} onOpen={onOpen} /><p className="mt-1">{withCode(p.what)}</p><pre className={`${box} mt-2`}>{p.evidence}</pre></li>)}</ol>
            ) : <p className="text-sm text-muted">No line in your files could be shown for this.</p>}
            <By model={a.model}>{a.dropped > 0 && ` ${a.dropped} ${a.dropped === 1 ? 'place was' : 'places were'} left out, because the code there does not exist.`}</By>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ── error messages ──────────────────────────────────────────────────────────
export function ErrorHere({ review, saveTool, onOpen }: ToolProps) {
  const saved = savedOf(review, 'error');
  const [text, setText] = useState(saved?.text ?? '');
  const { busy, error, run } = useAsk();
  return (
    <div className={`grid flex-1 gap-5 ${saved ? 'xl:grid-cols-2' : ''}`}>
      <Tool title="What does this error mean?" about="Paste the whole message, with the lines above it. You get the cause in plain language and the line of your code it comes from. For an error of another program use Tools in the menu.">
        <TextBox code label="Error message" value={text} max={8000} rows={10} placeholder={'Traceback (most recent call last):\n  File "app.py", line 12, in <module>\nZeroDivisionError: division by zero'} onChange={setText} />
        <AskButton busy={busy} disabled={text.trim().length < 5} error={error} onClick={() => run(async () => saveTool('error', '', await ask(review.id, 'error', { text })))}>Explain it</AskButton>
      </Tool>
      {saved && (
        <Tool title="In plain language" about={saved.text.trim().split('\n').at(-1)!.slice(0, 200)}>
          <Explained answer={saved} />
          {saved.place ? (
            <div className="flex min-w-0 flex-col items-start gap-2">
              <h3 className="font-medium">It comes from here</h3>
              <PlaceLink at={saved.place} onOpen={onOpen} />
              <pre className={`${box} max-w-full self-stretch`}>{saved.place.evidence}</pre>
              {saved.better && <><h3 className="font-medium">Corrected</h3><pre className={`${box} max-w-full self-stretch`}>{saved.better}</pre></>}
            </div>
          ) : <p className="text-sm text-muted">No line of the submitted code could be named as the cause.</p>}
          <By model={saved.model} />
        </Tool>
      )}
    </div>
  );
}
export function Explained({ answer }: { answer: { meaning: string; cause: string; steps: string[]; avoid: string } }) {
  return (
    <>
      <Prose text={answer.meaning} className="max-w-[80ch] text-base" />
      <div><h3 className="font-medium">Why it happened</h3><Prose text={answer.cause} className="mt-1 max-w-[80ch] text-sm" /></div>
      {answer.steps.length > 0 && <div><h3 className="font-medium">What to do</h3><ol className="mt-1.5 max-w-[80ch] list-decimal space-y-1.5 pl-5 text-sm">{answer.steps.map((s, i) => <li key={i}>{withCode(s)}</li>)}</ol></div>}
      {answer.avoid && <p className="max-w-[80ch] text-sm"><b className="font-medium">Next time.</b> {withCode(answer.avoid)}</p>}
    </>
  );
}

// ── pictures ────────────────────────────────────────────────────────────────
export function Flowchart({ review, onOpen }: ViewProps) {
  const list = useMemo(() => functionsOf(review, isProgram), [review]);
  // The most branched one shows best what this is for.
  const [fn, setFn] = useState(() => [...review.report!.functions].filter((f) => list.includes(f)).sort((a, b) => (b.complexity ?? 0) - (a.complexity ?? 0)).find((f) => f.lines <= 60) ?? list[0]);
  const [flow, setFlow] = useState<{ of: object; flow: Flow } | null>(null);
  const { error, run } = useAsk();
  const index = fn ? review.report!.functions.findIndex((f) => f === fn) : -1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (index < 0) return; let current = true; void run(async () => { const f = await getFlow(review.id, index); if (current) setFlow({ of: fn, flow: f }); }); return () => { current = false; }; }, [review.id, index]);
  if (!fn) return <p className="panel text-muted">There are no named functions in this code to draw.</p>;
  const shown = flow?.of === fn ? flow.flow : null;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4"><FnPick list={list} value={fn} onChange={(f) => setFn(f as typeof fn)} /><p className="max-w-[90ch] flex-1 basis-72 text-sm text-muted">Drawn from the code itself, without the AI. Choose a shape to open its line.</p></section>
      {error && <Message kind="error">{error}</Message>}
      <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_32rem]">
        <section className="panel flex min-h-[28rem] min-w-0 flex-col gap-3">
          {shown ? <FlowPicture key={index} flow={shown} onOpen={(line) => onOpen(fn.fileName, line)} /> : !error && <p role="status" className="text-muted">Drawing…</p>}
          {shown && shown.more > 0 && <p className="text-sm text-muted">{shown.more} more steps are not drawn. A function this long is hard to follow: splitting it up would help.</p>}
        </section>
        <section aria-label="Its code" className="panel min-w-0"><CodeLines code={sourceOf(review, fn)} first={fn.line} label={`Code of ${fn.name}`} className="max-h-[40rem]" /></section>
      </div>
    </div>
  );
}

export function Tables({ review, onOpen }: ViewProps) {
  const [model, setModel] = useState<DataModel | null>(null);
  const { error, run } = useAsk();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(async () => setModel(await getTables(review.id))); }, [review.id]);
  if (error) return <Message kind="error">{error}</Message>;
  if (!model) return <Loading>Looking for tables…</Loading>;
  if (!model.tables.length) return <section className="panel flex flex-1"><Empty wide art="snippet" title="No tables were found in this code">CodeVerity reads SQL files with CREATE TABLE, Prisma schemas, Mongoose and Sequelize models, Django and SQLAlchemy models. Submit those files too and they appear here.</Empty></section>;
  return (
    <section className="panel flex flex-1 flex-col gap-4">
      <p role="status" className="text-sm"><b className="font-medium">{model.tables.length} {model.tables.length === 1 ? 'table' : 'tables'}, {model.links.length} {model.links.length === 1 ? 'link' : 'links'}.</b> <span className="text-muted">● is the key, ? may be empty, a dashed line can lead to several rows. Choose a table to open its code.</span></p>
      <TablesPicture model={model} name={`database-${review.project.name}`} onOpen={(line, fileName) => onOpen(fileName!, line)} />
      <details className="text-sm"><summary className="link min-h-11 cursor-pointer content-center">As a list</summary><ul className="mt-2 grid gap-3 lg:grid-cols-2 min-[1700px]:grid-cols-3">{model.tables.map((t, i) => <li key={i} className="min-w-0 rounded-lg border border-line p-3"><b className="font-mono">{t.name}</b> <span className="text-muted">({t.kind})</span><p className="mt-1 break-words text-muted">{t.columns.map((k) => `${k.name}${k.type ? ` ${k.type}` : ''}${k.key ? ', key' : ''}${k.to ? ` → ${k.to}` : ''}`).join(' · ')}</p></li>)}</ul></details>
    </section>
  );
}

// ── loops and recursion ─────────────────────────────────────────────────────
type Pass = { vars: Map<string, string>; step: number };
type Loop = { line: number; text: string; where: string; rounds: Pass[][]; names: string[] };
const LOOP = /^\s*(?:\}?\s*(?:async\s+)?for\b|while\b|do\b)|\.(?:forEach|map|filter|reduce)\s*\(/;

// Each time the first line inside a loop runs is one pass. Passes of one call belong together.
export function loopsOf(result: CaseResult, files: { fileName: string; content: string }[], fileName: string): Loop[] {
  const lines = files.find((f) => f.fileName === fileName)?.content.split('\n') ?? [];
  const indent = (n: number) => /^\s*/.exec(lines[n - 1] ?? '')![0].replaceAll('\t', '    ').length;
  const steps = result.steps.map((s, i) => ({ ...s, i })).filter((s) => s.file === fileName);
  const heads = lines.flatMap((text, i) => (/^\s*(for|while|do|async for)\b/.test(text) && LOOP.test(text) ? [i + 1] : []));
  return heads.flatMap((line) => {
    const inside = steps.filter((s) => s.line > line && indent(s.line) > indent(line)).filter((s) => {
      // Up to the first line that is not deeper than the loop.
      for (let n = line + 1; n < s.line; n += 1) if (lines[n - 1]?.trim() && indent(n) <= indent(line)) return false;
      return true;
    });
    const first = Math.min(...inside.map((s) => s.line));
    // A loop on a single line has nothing below it.
    const body = inside.length ? inside.filter((s) => s.line === first) : steps.filter((s) => s.line === line);
    if (!body.length) return [];
    const byCall = new Map<number, Pass[]>();
    let last = -1;
    let round = 0;
    for (const s of body) {
      // An outer loop starts the inner one again: that is a new round of passes.
      if (steps.some((x) => x.i > last && x.i < s.i && x.call === s.call && x.where === s.where && x.line < line)) round += 1;
      last = s.i;
      const key = s.call * 10_000 + round;
      byCall.set(key, [...byCall.get(key) ?? [], { vars: new Map(s.vars), step: s.i }]);
    }
    const rounds = [...byCall.values()];
    const all = [...new Set(rounds.flat().flatMap((p) => [...p.vars.keys()]))].filter((n) => n !== 'gives back');
    // What stays the same from start to end is not worth a column.
    const names = all.filter((n) => rounds.some((r) => new Set(r.map((p) => p.vars.get(n) ?? '')).size > 1));
    return [{ line, text: lines[line - 1].trim(), where: body[0].where, rounds, names: (names.length ? names : all).slice(0, 8) }];
  });
}

function CallTree({ calls, upTo, repeated }: { calls: CallMade[]; upTo: number; repeated: Map<string, number> }) {
  const below = useMemo(() => { const m = new Map<number, number[]>(); calls.forEach((c, i) => m.set(c.up, [...m.get(c.up) ?? [], i])); return m; }, [calls]);
  const one = (i: number): React.ReactNode => {
    const k = calls[i];
    const label = `${k.name}(${k.args.map((a) => a[1]).join(', ')})`;
    const again = (repeated.get(label) ?? 0) > 1;
    const kids = below.get(i) ?? [];
    return (
      <li key={i} className={`flex flex-col items-center gap-2 ${i > upTo ? 'opacity-25' : ''}`}>
        <span className={`max-w-56 rounded-lg border bg-page px-2.5 py-1.5 text-center font-mono text-xs ${i === upTo ? 'border-ink bg-mark text-on-mark' : again ? 'border-warn' : 'border-line'}`}><span className="line-clamp-2 break-all">{label}</span>{k.gave && i <= upTo && <span className="line-clamp-2 break-all text-muted">→ {k.gave}</span>}</span>
        {kids.length > 0 && <><span aria-hidden="true" className="h-2 border-l border-muted" /><ul className="flex items-start gap-3 border-t border-muted pt-2">{kids.map(one)}</ul></>}
      </li>
    );
  };
  return <div className="max-h-[36rem] overflow-auto rounded-lg border border-line p-4" tabIndex={0} role="group" aria-label="Which call made which"><ul className="flex w-max min-w-full items-start justify-center gap-6">{(below.get(-1) ?? []).map(one)}</ul></div>;
}

export function Loops({ review }: { review: Review }) {
  const list = functionsOf(review, canRun);
  const [fn, setFn] = useState(list[0]);
  const [setup, setSetup] = useState('');
  const [call, setCall] = useState('');
  const [done, setDone] = useState<{ fileName: string; result: CaseResult } | null>(null);
  const [at, setAt] = useState(0);
  const [chosen, setChosen] = useState(0);
  const { busy, error, run } = useAsk();
  const loops = useMemo(() => (done ? loopsOf(done.result, review.files, done.fileName) : []), [done, review.files]);
  if (!fn) return <p className="panel text-muted">{CANNOT_RUN}</p>;
  const calls = done?.result.calls ?? [];
  const repeated = new Map<string, number>();
  for (const k of calls) { const l = `${k.name}(${k.args.map((a) => a[1]).join(', ')})`; repeated.set(l, (repeated.get(l) ?? 0) + 1); }
  const twice = [...repeated].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
  const deep = calls.some((k) => { for (let up = k.up; up >= 0; up = calls[up].up) if (calls[up].name === k.name) return true; return false; });
  const loop = loops[Math.min(chosen, loops.length - 1)];
  const start = () => run(async () => { const { result } = await tryCall(review, fn.fileName, setup, call, true); setDone({ fileName: fn.fileName, result }); setAt(result.calls.length - 1); setChosen(0); });
  return (
    <div className="flex flex-1 flex-col gap-5">
      <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void start(); }}>
        <div className="grid gap-4 lg:grid-cols-[20rem_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
          <FnPick list={list} value={fn} onChange={(f) => { setFn(f); if (!call || /^[\w$.]+\($/.test(call)) setCall(`${f.name}(`); }} />
          <label className="flex flex-col gap-1.5 text-sm font-medium">Prepare first (optional)<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" maxLength={2000} value={setup} onChange={(e) => setSetup(e.target.value)} /></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Then run this<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" required maxLength={2000} value={call} placeholder={`${fn.name}(4)`} onChange={(e) => setCall(e.target.value)} /></label>
          <button type="submit" className="btn-primary justify-self-start" disabled={busy || !call.trim()}>{busy ? 'Running…' : 'Show it'}</button>
        </div>
        <p className="max-w-[90ch] text-sm text-muted">Your code runs once in this browser. Loops become a table with one row for each pass, and functions that call themselves become a tree. Small inputs are the easiest to read.</p>
        {busy && fn.fileName.endsWith('.py') && <p role="status" className="text-sm text-muted">The first time, Python itself has to be downloaded (about 13 MB).</p>}
      </form>
      {error && <Message kind="error">{error}</Message>}
      {done && <Message kind={crashed(done.result) || done.result.status === 'error' ? 'warning' : 'success'}><p className={mono}>{crashed(done.result) ? 'It ' : done.result.status === 'error' ? '' : 'It gives '}{gave(done.result)}</p>{done.result.cut && <p>This ran for so long that only the last 800 steps are shown. Try a smaller input.</p>}</Message>}
      {done && !loops.length && calls.length < 2 && <p className="text-muted">No loop ran, and no call to another of your functions was recorded, so there is nothing to draw.</p>}
      {done && (
        <div className={`grid flex-1 gap-5 ${loops.length && calls.length > 1 ? 'xl:grid-cols-2' : ''}`}>
          {loop && (
            <Tool title="Loops, pass by pass" about="The values at the start of each pass. Only names that change have a column; what changed since the pass before is marked.">
              {loops.length > 1 && <div role="group" aria-label="Which loop" className="flex flex-wrap gap-2">{loops.map((l, i) => <button key={l.line} type="button" aria-pressed={l === loop} className="chip max-w-full font-mono" onClick={() => setChosen(i)}><span className="truncate">{l.line}: {l.text}</span></button>)}</div>}
              <p className="font-mono text-sm">Line {loop.line}: {loop.text}</p>
              {loop.rounds.slice(0, 12).map((passes, r) => (
                <div key={r} className="overflow-x-auto rounded-lg border border-line" tabIndex={0} role="group" aria-label={`Passes ${loop.rounds.length > 1 ? `of round ${r + 1}` : ''}`}>
                  <table className="w-full text-left text-sm">
                    {loop.rounds.length > 1 && <caption className="px-3 pt-2 text-left font-medium">Round {r + 1}, {passes.length} {passes.length === 1 ? 'pass' : 'passes'}</caption>}
                    <thead><tr className="border-b border-line"><th scope="col" className="px-3 py-2 font-medium text-muted">Pass</th>{loop.names.map((n) => <th key={n} scope="col" className="px-3 py-2 font-mono font-medium">{n}</th>)}</tr></thead>
                    <tbody>{passes.slice(0, 100).map((p, i) => <tr key={i} className="border-b border-line last:border-0"><td className="px-3 py-1.5 tabular-nums text-muted">{i + 1}</td>{loop.names.map((n) => { const [now, was] = [p.vars.get(n), passes[i - 1]?.vars.get(n)]; return <td key={n} className={`max-w-72 break-all px-3 py-1.5 font-mono ${i > 0 && now !== was ? 'font-semibold text-good' : ''}`}>{now ?? '–'}</td>; })}</tr>)}</tbody>
                  </table>
                  {passes.length > 100 && <p className="p-3 text-sm text-muted">{passes.length - 100} more passes are not shown.</p>}
                </div>
              ))}
              {loop.rounds.length > 12 && <p className="text-sm text-muted">The loop was started {loop.rounds.length} times. The first 12 are shown.</p>}
            </Tool>
          )}
          {calls.length > 1 && (
            <Tool title={deep ? 'Recursion: which call made which' : 'Which call made which'} about={deep ? 'The function calls itself with a smaller problem until it can answer at once. The results then travel back up.' : 'From top to bottom, in the order they happened.'}>
              <label className="flex flex-col gap-1 text-sm font-medium">Call {at + 1} of {calls.length}<input type="range" className="min-h-11 w-full accent-[rgb(var(--accent))] sm:min-h-6" min={0} max={calls.length - 1} value={at} onChange={(e) => setAt(Number(e.target.value))} /></label>
              {calls.length <= 150 ? <CallTree calls={calls} upTo={at} repeated={repeated} /> : <p className="text-sm text-muted">{calls.length >= 400 ? '400 or more' : calls.length} calls are too many to draw. Try a smaller input.</p>}
              {twice.length > 0 && <Message kind="warning"><p><code className="break-all font-mono">{twice[0][0]}</code> was worked out {twice[0][1]} times{twice.length > 1 && `, and ${twice.length - 1} other ${twice.length === 2 ? 'call' : 'calls'} more than once too`}.</p>{deep && <p>Remembering results that were worked out already would save that work.</p>}</Message>}
            </Tool>
          )}
        </div>
      )}
    </div>
  );
}

// ── listen ──────────────────────────────────────────────────────────────────
// Which voice reads it: the script decides, because findings can be in another language than the rest.
const voiceOf = (text: string, chosen: string) => (/[\u0980-\u09ff]/.test(text) ? 'bn-IN' : /[\u0b80-\u0bff]/.test(text) ? 'ta-IN' : /[\u0c00-\u0c7f]/.test(text) ? 'te-IN' : /[\u0900-\u097f]/.test(text) ? (chosen === 'mr' ? 'mr-IN' : 'hi-IN') : 'en-IN');
export function spoken(review: Review): string[] {
  const active = review.findings.filter((f) => !f.dismissed && f.severity !== 'info');
  const rank = ['critical', 'high', 'medium', 'low'];
  const say = (s: string) => s.replaceAll('`', '').replace(/_/g, ' ').trim();
  const grave = active.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
  const top = [...active].sort((a, b) => rank.indexOf(a.severity) - rank.indexOf(b.severity)).slice(0, 6);
  const { score, files, functions } = review.report!;
  const good = [...review.report!.files].sort((a, b) => b.codeLines - a.codeLines)[0];
  return [
    `This is the review of ${say(review.project.name)}.`,
    `It has ${files.length} ${files.length === 1 ? 'file' : 'files'} and ${functions.length} ${functions.length === 1 ? 'function' : 'functions'}. The automatic checks give it ${score.value} out of 100.`,
    active.length ? `${active.length} ${active.length === 1 ? 'thing was' : 'things were'} found. ${grave ? `${grave} of them ${grave === 1 ? 'is' : 'are'} serious.` : 'None of them is serious.'}` : 'Nothing was found that needs to be changed.',
    ...top.flatMap((f, i) => [`${i === 0 ? 'The most important one' : 'Next'}, in ${say(f.fileName)}${f.line ? `, line ${f.line}` : ''}.`, say(f.issue), ...say(f.explanation).split(/(?<=[.!?।])\s+/).slice(0, 2)]),
    ...(active.length > top.length ? [`${active.length - top.length} smaller ones are in the list on the screen.`] : []),
    ...(good && !active.some((f) => f.fileName === good.fileName) ? [`Well done: nothing was found in ${say(good.fileName)}, your largest file.`] : []),
    active.length ? 'Start with the first one. After you have fixed it, check the code again.' : 'Good work.',
  ].filter(Boolean);
}
export function Listen({ review }: { review: Review }) {
  const text = useMemo(() => spoken(review), [review]);
  const [at, setAt] = useState(0);
  const [state, setState] = useState<'still' | 'playing' | 'paused'>('still');
  const [rate, setRate] = useState(1);
  const [problem, setProblem] = useState('');
  const turn = useRef(0); // an older sentence that ends must not start the next one
  const can = typeof window !== 'undefined' && 'speechSynthesis' in window;
  useEffect(() => () => { turn.current += 1; if (can) speechSynthesis.cancel(); }, [can]);
  const play = useCallback((from: number, speed: number) => {
    const mine = (turn.current += 1);
    speechSynthesis.cancel();
    setAt(from);
    setState('playing');
    setProblem('');
    const lang = voiceOf(text[from], review.ai?.language ?? 'en');
    const voices = speechSynthesis.getVoices();
    const voice = voices.find((v) => v.lang.replace('_', '-') === lang) ?? voices.find((v) => v.lang.startsWith(lang.slice(0, 2)));
    if (voices.length && !voice) setProblem('This device has no voice for one of the languages in here, so it may sound odd. Voices can be added in the settings of the device.');
    const u = Object.assign(new SpeechSynthesisUtterance(text[from]), { lang, rate: speed, ...(voice && { voice }) });
    u.onend = () => { if (turn.current !== mine) return; if (from + 1 < text.length) play(from + 1, speed); else { setState('still'); setAt(0); } };
    u.onerror = (e) => { if (turn.current !== mine || e.error === 'canceled' || e.error === 'interrupted') return; setState('still'); setProblem('The browser could not read this aloud. The text is below.'); };
    speechSynthesis.speak(u);
  }, [text, review.ai?.language]);
  const stop = () => { turn.current += 1; speechSynthesis.cancel(); setState('still'); };
  const words = text.join(' ').split(/\s+/).length;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[24rem_minmax(0,1fr)]">
      <Tool title="Listen to your review" about={`About ${Math.max(1, Math.round(words / 150))} ${words < 225 ? 'minute' : 'minutes'}, read by the voice of this device. No sound is sent anywhere by CodeVerity.`}>
        {can ? (
          <>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-quiet !px-3" aria-label="One sentence back" disabled={state === 'still' || at === 0} onClick={() => play(at - 1, rate)}><SkipBack className="size-4" aria-hidden="true" /></button>
              {state === 'playing' ? <button type="button" className="btn-primary" onClick={() => { turn.current += 1; speechSynthesis.cancel(); setState('paused'); }}><Pause className="size-4" aria-hidden="true" />Pause</button> : <button type="button" className="btn-primary" onClick={() => play(at, rate)}><Play className="size-4" aria-hidden="true" />{state === 'paused' ? 'Go on' : 'Play'}</button>}
              <button type="button" className="btn-quiet !px-3" aria-label="Next sentence" disabled={state === 'still' || at === text.length - 1} onClick={() => play(at + 1, rate)}><SkipForward className="size-4" aria-hidden="true" /></button>
              {state !== 'still' && <button type="button" className="btn-quiet" onClick={() => { stop(); setAt(0); }}><Square className="size-4" aria-hidden="true" />Stop</button>}
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-medium">Speed<select className="input font-normal" value={rate} onChange={(e) => { const r = Number(e.target.value); setRate(r); if (state === 'playing') play(at, r); }}>{[0.75, 1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r === 1 ? 'Normal' : `${r} times`}</option>)}</select></label>
          </>
        ) : <Message kind="warning">This browser cannot read aloud. The text is beside this.</Message>}
        {problem && <Message kind="warning">{problem}</Message>}
      </Tool>
      <Tool title="What it says" about="Choose a sentence to hear it from there.">
        <ol className="max-w-[90ch] text-sm">{text.map((t, i) => <li key={i}><button type="button" disabled={!can} aria-current={state !== 'still' && i === at ? 'true' : undefined} className={`min-h-11 w-full rounded-lg px-3 py-2 text-left sm:min-h-0 ${state !== 'still' && i === at ? 'bg-sunken font-medium text-good' : 'hover:bg-sunken'}`} onClick={() => play(i, rate)}>{t}</button></li>)}</ol>
      </Tool>
    </div>
  );
}

// ── one page for everybody ──────────────────────────────────────────────────
export function Simply({ review, saveTool }: ToolProps) {
  const s = savedOf(review, 'simple');
  const { busy, error, run } = useAsk();
  const text = s && [s.name, s.what, `Who it is for: ${s.who}`, `How it works:\n${s.how.map((h, i) => `${i + 1}. ${h}`).join('\n')}`, s.compare, `What it does well:\n${s.good.map((g) => `- ${g}`).join('\n')}`, `What could go wrong:\n${s.risks.map((g) => `- ${g}`).join('\n')}`, `Words you may hear:\n${s.words.map((w) => `- ${w.word}: ${w.meaning}`).join('\n')}`].join('\n\n');
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Your project without technical words" about="One page for parents, managers, customers or anybody else who does not program. The language is the one you chose for explanations in Settings.">
        <div className="flex flex-wrap items-start gap-3"><AskButton quiet={Boolean(s)} busy={busy} error={error} onClick={() => run(async () => saveTool('simple', '', await ask(review.id, 'simple')))}>{s ? 'Write it again' : 'Write the page'}</AskButton>{text && <CopyButton key={s.createdAt} text={text} />}</div>
      </Tool>
      {s && (
        <article className="panel grid flex-1 gap-6 lg:grid-cols-2">
          <header className="lg:col-span-2"><h2 className="text-2xl font-semibold">{s.name}</h2><p className="mt-1 max-w-[80ch] text-lg">{s.what}</p><p className="mt-2 max-w-[80ch] text-muted">{s.compare}</p></header>
          <section><h3 className="font-semibold">Who it is for</h3><p className="mt-1.5 max-w-[70ch]">{s.who}</p></section>
          <section><h3 className="font-semibold">How it works</h3><ol className="mt-1.5 max-w-[70ch] list-decimal space-y-1 pl-5">{s.how.map((h, i) => <li key={i}>{h}</li>)}</ol></section>
          <section><Bullets title="What it does well" list={s.good} /></section>
          <section><Bullets title="What could go wrong" list={s.risks} /></section>
          {s.words.length > 0 && <section className="lg:col-span-2"><h3 className="font-semibold">Words you may hear</h3><dl className="mt-2 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">{s.words.map((w) => <div key={w.word}><dt className="font-medium">{w.word}</dt><dd className="text-muted">{w.meaning}</dd></div>)}</dl></section>}
          <div className="lg:col-span-2"><By model={s.model} /></div>
        </article>
      )}
    </div>
  );
}
