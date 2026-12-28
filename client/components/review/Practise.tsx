'use client';

import { useEffect, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { Cases, passed } from '@/components/learn/Cases';
import { Message } from '@/components/ui';
import type { Review } from '@/lib/api';
import { isProgram } from '@/lib/files';
import { canRun, runCases, type RunResult } from '@/lib/run';
import Link from '@/components/Link';
import { saveSettings, addCards, practised, spotBugs, askTool, type SpotResult, type Tools, type Turn } from '@/lib/tools';
import { box, By, CodeLines, FilePick, FnPick, functionsOf, keyOf, sourceOf, type SaveTool, type ViewProps } from './parts';
import { AskButton, Prose, useAsk, withCode } from './shared';

type Props = { review: Review; saveTool: SaveTool };

// ── The first review, step by step ──────────────────────────────────────────
const TOUR = [
  ['spot', 'Look for the mistakes yourself', 'Read the program and choose the lines you think are wrong. Then check them. It does not matter how many you find.'],
  ['findings', 'See what was found', 'Open a finding. It quotes the line it is about, says why it matters and how to fix it. Fixes marked as tested were really tried.'],
  ['predict', 'Say what the code gives', 'Write a call such as passed([50, 40, 70]) and what you expect. Then it runs, and you see whether your picture of the code is right.'],
  ['explain', 'Read the explanation', 'It is written for your level and in your language. You choose both in the settings.'],
] as const;
export function Guide({ review, view, onView, onEnd }: { review: Review; view: string; onView: (view: (typeof TOUR)[number][0]) => void; onEnd: () => void }) {
  const [at, setAt] = useState(() => Math.max(0, TOUR.findIndex(([v]) => v === view)));
  const end = () => { saveSettings({ tourDone: true }).catch(() => {}); onEnd(); };
  const go = (n: number) => { setAt(n); onView(TOUR[n][0]); };
  const last = at === TOUR.length;
  return (
    <section aria-label="Your first review" className="flex flex-col gap-3 rounded-lg border-2 border-ink bg-panel p-5">
      <p className="text-sm text-muted">Your first review, step {at + 1} of {TOUR.length + 1}</p>
      <div><h2 className="font-semibold">{last ? 'Fix it and check it again' : TOUR[at][1]}</h2><p className="mt-1 max-w-[90ch]">{last ? 'Change the code, or apply the tested fixes. The next report tells you what is fixed, what is still open and what is new.' : TOUR[at][2]}</p></div>
      <div className="flex flex-wrap gap-2">
        {last ? <Link href={`/new?from=${review.id}`} className="btn-primary" onClick={end}>Fix and review again</Link> : <button type="button" className="btn-primary" onClick={() => (at + 1 < TOUR.length ? go(at + 1) : setAt(at + 1))}>Next step</button>}
        {at > 0 && !last && <button type="button" className="btn-quiet" onClick={() => go(at - 1)}>Back</button>}
        <button type="button" className="btn-quiet" onClick={end}>{last ? 'Finish' : 'Stop the tour'}</button>
      </div>
    </section>
  );
}

// ── Spot the bug before the AI ──────────────────────────────────────────────
export function Spot({ review, onOpen, onDone }: ViewProps & { onDone: () => void }) {
  const [fileName, setFileName] = useState(review.files[0].fileName);
  const [marks, setMarks] = useState<{ fileName: string; line: number }[]>([]);
  const [result, setResult] = useState<SpotResult | null>(null);
  const [cards, setCards] = useState<number | null>(null);
  const { busy, error, run } = useAsk();
  const file = review.files.find((f) => f.fileName === fileName)!;
  const has = (n: number) => marks.some((m) => m.fileName === fileName && m.line === n);
  const toggle = (line: number) => setMarks(has(line) ? marks.filter((m) => m.fileName !== fileName || m.line !== line) : [...marks, { fileName, line }]);
  const waiting = review.ai?.status === 'waiting' || review.ai?.status === 'running';
  const real = (id: string) => review.findings.find((f) => f.id === id);
  const at = (ids: string[], n: number) => ids.some((id) => real(id)?.fileName === fileName && real(id)?.line === n);
  const tone = (n: number) => {
    if (!result) return has(n) ? 'bg-sunken font-semibold text-warn' : '';
    return at(result.found, n) ? 'font-semibold text-good' : at(result.missed, n) ? 'font-semibold text-danger' : has(n) ? 'text-muted line-through' : '';
  };
  const total = result ? result.found.length + result.missed.length : 0;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <section className="panel flex min-w-0 flex-col gap-4">
        <FilePick review={review} value={fileName} onChange={setFileName} />
        <CodeLines code={file.content} label={`Code of ${fileName}. Choose the lines with a mistake.`} onLine={result ? undefined : toggle} tone={tone} className="max-h-[70vh] min-h-[24rem] flex-1" />
      </section>
      <section className="panel flex min-w-0 flex-col items-start gap-4">
        {!result ? (
          <>
            <h2 className="font-semibold">Where are the mistakes?</h2>
            <p className="text-muted">Choose every line you think is wrong, in all files. Then see what CodeVerity found. Nothing is given away before that.</p>
            {waiting && <Message kind="warning">The AI is still reading. If you check now, only the automatic checks are compared.</Message>}
            {marks.length > 0 && <ul className="w-full divide-y divide-line border-y border-line text-sm">{marks.map((m) => <li key={`${m.fileName}${m.line}`} className="flex items-center justify-between gap-3"><span className="break-all font-mono">{m.fileName}:{m.line}</span><button type="button" className="link min-h-11" onClick={() => setMarks(marks.filter((x) => x !== m))}>Remove</button></li>)}</ul>}
            {error && <Message kind="error">{error}</Message>}
            <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={busy || !marks.length} onClick={() => run(async () => setResult(await spotBugs(review.id, marks)))}>{marks.length ? `Check my ${marks.length} ${marks.length === 1 ? 'line' : 'lines'}` : 'Check my lines'}</button><button type="button" className="btn-quiet" onClick={onDone}>Just show me the findings</button></div>
          </>
        ) : (
          <>
            <h2 role="status" className="text-xl font-semibold">{total ? `You found ${result.found.length} of ${total}.` : 'CodeVerity found nothing serious in this code.'}</h2>
            <p className="text-sm text-muted">Only problems of medium weight or more count.{result.wrong.length > 0 && ` ${result.wrong.length} of your lines ${result.wrong.length === 1 ? 'has' : 'have'} no finding near. You may still be right: CodeVerity misses things too.`}</p>
            <ul className="w-full divide-y divide-line border-t border-line text-sm empty:hidden">
              {[...result.missed, ...result.found].map((id) => { const f = real(id); return f && <li key={id} className="py-3"><p className={`font-medium ${result.found.includes(id) ? 'text-good' : 'text-danger'}`}>{result.found.includes(id) ? 'Found' : 'Missed'}</p><p className="break-words font-medium">{withCode(f.issue)}</p><button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(f.fileName, f.line!)}>{f.fileName}:{f.line}</button></li>; })}
            </ul>
            {error && <Message kind="error">{error}</Message>}
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary" onClick={onDone}>See all findings</button>
              {result.missed.length > 0 && cards === null && <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => setCards(await addCards(review.id, result.missed)))}>Revise what I missed</button>}
              {cards !== null && <p className="min-h-11 content-center text-sm font-medium text-good">{cards ? `${cards} ${cards === 1 ? 'card' : 'cards'} added. You find them under Learn.` : 'Already in your revision cards.'}</p>}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// ── A talk with the AI, for teaching and for the chat ───────────────────────
function Bubbles({ turns, ai }: { turns: Turn[]; ai: string }) {
  return turns.map((t, i) => <li key={i} className={`max-w-[80ch] rounded-lg px-4 py-3 ${t.who === 'you' ? 'self-end bg-sunken' : 'self-start border border-line'}`}><p className="mb-1 text-sm font-medium text-muted">{t.who === 'you' ? 'You' : ai}</p><Prose text={t.text} /></li>);
}
// onSend: false when it failed, so the text comes back.
export function Talk({ turns, busy, error, placeholder, ai = 'AI', onSend }: { turns: Turn[]; busy: boolean; error: string | null; placeholder: string; ai?: string; onSend: (message: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState<string | null>(null);
  async function send() {
    const t = text.trim();
    if (!t || busy) return;
    setSent(t);
    setText('');
    if (!(await onSend(t))) setText(t);
    setSent(null);
  }
  return (
    <>
      <ol className="flex flex-col gap-4 empty:hidden" aria-live="polite"><Bubbles ai={ai} turns={[...turns, ...(sent ? [{ who: 'you' as const, text: sent }] : [])]} />{busy && <li className="text-sm text-muted">Thinking…</li>}</ol>
      {error && <Message kind="error">{error}</Message>}
      <form className="mt-auto flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea aria-label="Your message" className="input min-h-24 min-w-0 flex-1 basis-60" maxLength={3000} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void send(); } }} />
        <button type="submit" className="btn-primary" disabled={busy || !text.trim()}>Send</button>
      </form>
    </>
  );
}

// ── Teach the AI ────────────────────────────────────────────────────────────
export function Teach({ review, saveTool }: Props) {
  const saved = review.ai!.learn?.tools?.teach?.[''] as Tools['teach'] | undefined;
  const { busy, error, run } = useAsk();
  const say = async (message: string, restart = false) => {
    let ok = false;
    await run(async () => { saveTool('teach', '', await askTool(review.id, 'teach', { message, restart })); ok = true; });
    return ok;
  };
  const points = (title: string, colour: string, list?: string[]) => list && list.length > 0 && <div><h3 className={`font-medium ${colour}`}>{title}</h3><ul className="mt-1 list-disc pl-5 text-sm">{list.map((u, i) => <li key={i}>{withCode(u)}</li>)}</ul></div>;
  if (!saved) return (
    <section className="panel flex flex-1 flex-col items-start gap-4">
      <h2 className="font-semibold">Teach your code to a confused student</h2>
      <p className="max-w-[80ch] text-muted">The AI plays a beginner who does not understand your code. You explain it, the student asks back, and at the end you see what you explained well and what you left out. If you can teach it, you understand it.</p>
      <AskButton busy={busy} error={error} onClick={() => { void say('', true); }}>Meet the student</AskButton>
    </section>
  );
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <section className="panel flex min-h-[28rem] min-w-0 flex-col gap-4">
        {saved.finished || review.access !== 'own' ? <ol className="flex flex-col gap-4"><Bubbles turns={saved.turns} ai="Student" /></ol>
          : <Talk turns={saved.turns} busy={busy} error={error} ai="Student" placeholder="Explain it in your own words" onSend={(m) => say(m)} />}
      </section>
      <section className="panel flex min-w-0 flex-col items-start gap-3">
        {saved.finished ? (
          <>
            <h2 className="font-semibold">How clearly you explained it</h2>
            <p><b className="text-4xl font-semibold tabular-nums">{saved.score}</b><span className="text-muted"> / 100</span></p>
            {points('The student understood', 'text-good', saved.understood)}
            {points('Still unclear or wrong', 'text-warn', saved.missing)}
          </>
        ) : <p className="text-muted">After a few questions the student says what they learned and you get a score. There is no need to be formal.</p>}
        <AskButton quiet busy={busy} error={saved.finished ? error : null} onClick={() => { void say('', true); }}>Start again with a new student</AskButton>
        <By model={saved.model} />
      </section>
    </div>
  );
}

// ── Three ways to solve it ──────────────────────────────────────────────────
const STYLES = { simple: 'Simplest', fast: 'Fastest', readable: 'Easiest to read' };
export function Ways({ review, saveTool }: Props) {
  const list = functionsOf(review, isProgram);
  const [fn, setFn] = useState(list[0]);
  const { busy, error, run } = useAsk();
  if (!fn) return <p className="panel text-muted">There are no named functions in this code.</p>;
  const key = keyOf(fn);
  const saved = review.ai!.learn?.tools?.ways?.[key] as Tools['ways'] | undefined;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <FnPick list={list} value={fn} onChange={setFn} />
        <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool('ways', key, await askTool(review.id, 'ways', { fileName: fn.fileName, name: fn.name })))}>{saved ? 'Write them again' : 'Show three ways'}</AskButton>
        <p className="w-full max-w-[90ch] text-sm text-muted">The same job done the simplest, the fastest and the most readable way, with what each one costs you.</p>
      </section>
      {saved && (
        <>
          <p className="max-w-[90ch]"><b className="font-semibold">When to choose which.</b> {withCode(saved.when)}</p>
          <div className="grid gap-5 lg:grid-cols-2 min-[1700px]:grid-cols-4">
            <section className="panel flex min-w-0 flex-col gap-3"><h2 className="font-semibold">Yours</h2><pre className={`${box} flex-1`}>{sourceOf(review, fn)}</pre></section>
            {saved.versions.map((v) => <section key={v.style} className="panel flex min-w-0 flex-col gap-3"><h2 className="font-semibold">{STYLES[v.style]}</h2><p className="text-sm">{withCode(v.idea)}</p><pre className={`${box} flex-1`}>{v.code}</pre><p className="text-sm text-muted">{withCode(v.cost)}</p></section>)}
          </div>
          <By model={saved.model}> The new versions were not run, so test one before you use it.</By>
        </>
      )}
    </div>
  );
}

// ── Rebuild from memory ─────────────────────────────────────────────────────
const words = (s: string) => s.match(/[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) ?? [];
// How much of the original comes back, by its words in order (longest common subsequence).
function alike(a: string[], b: string[]): number {
  let row = new Uint16Array(b.length + 1);
  for (const x of a) {
    const next = new Uint16Array(b.length + 1);
    for (let j = 0; j < b.length; j += 1) next[j + 1] = x === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]);
    row = next;
  }
  return a.length + b.length ? (2 * row[b.length]) / (a.length + b.length) : 1;
}
export function Rebuild({ review }: { review: Review }) {
  const list = functionsOf(review, isProgram).filter((f) => f.lines >= 3 && f.lines <= 80);
  const [fn, setFn] = useState(list[0]);
  const [stage, setStage] = useState<'read' | 'write' | 'done'>('read');
  const [code, setCode] = useState('');
  const [outcome, setOutcome] = useState<{ share: number; run: RunResult | null } | null>(null);
  const { busy, error, run } = useAsk();
  if (!fn) return <p className="panel text-muted">There is no function of 3 to 80 lines to rebuild.</p>;
  const file = review.files.find((f) => f.fileName === fn.fileName)!;
  const original = sourceOf(review, fn);
  // The tests the AI wrote for this file, if they call this function.
  const short = fn.name.split(/\.|::/).at(-1)!;
  const calls = new RegExp(`(^|[^\\w$])${short.replace(/[^\w]/g, '\\$&')}\\s*\\(`);
  const tests = canRun(file.language) ? (review.ai?.learn?.tests?.[fn.fileName]?.cases ?? []).filter((c) => calls.test(`${c.setup}\n${c.call}`)) : [];
  const start = () => { setCode(`${original.split('\n')[0]}\n`); setOutcome(null); setStage('write'); };
  const check = () => run(async () => {
    const lines = file.content.split('\n');
    lines.splice(fn.line - 1, fn.lines, ...code.trimEnd().split('\n'));
    const result = tests.length ? await runCases(review.files.map((f) => (f === file ? { ...f, content: lines.join('\n') } : f)), file.fileName, tests) : null;
    const share = alike(words(original).slice(0, 3000), words(code).slice(0, 3000));
    setOutcome({ share, run: result });
    setStage('done');
    if (review.access === 'own') await practised(review.id, 'rebuild', result ? passed(result) / tests.length : share, fn.name.slice(0, 80)).catch(() => {});
  });
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <FnPick list={list} value={fn} onChange={(f) => { setFn(f); setStage('read'); setOutcome(null); }} />
        {stage === 'read' && <button type="button" className="btn-primary" onClick={start}>Hide it, I will rebuild it</button>}
        {stage === 'write' && <button type="button" className="btn-primary" disabled={busy || !code.trim()} onClick={check}>{busy ? 'Checking…' : 'I am done'}</button>}
        {stage !== 'read' && <button type="button" className="btn-quiet" onClick={() => setStage('read')}>Look at it again</button>}
        <p className="w-full max-w-[90ch] text-sm text-muted">Read the function until you could explain it, then write it again without looking. {tests.length ? `Your version is tested with ${tests.length} ${tests.length === 1 ? 'test' : 'tests'}, so it may look different as long as it works.` : 'There are no tests for it, so your version is only compared as text. Let the AI write tests first to have it really run.'}</p>
      </section>
      {error && <Message kind="error">{error}</Message>}
      {stage === 'read' ? <CodeLines code={original} first={fn.line} label={fn.name} className="flex-1" /> : (
        <div className={`grid flex-1 gap-5 ${stage === 'done' ? 'xl:grid-cols-2' : ''}`}>
          <section aria-label="Your version" className="relative min-h-[26rem] overflow-hidden rounded-lg border border-line bg-panel"><CodeEditor path={`rebuild/${review.id}/${keyOf(fn)}`} label="Your version" language={file.language} value={code} onChange={setCode} /></section>
          {stage === 'done' && outcome && (
            <section className="panel flex min-w-0 flex-col gap-3">
              <h2 role="status" className="text-xl font-semibold">{outcome.run ? `${passed(outcome.run)} of ${tests.length} tests pass` : `${Math.round(outcome.share * 100)}% the same text`}</h2>
              {outcome.run && <><p className="text-sm text-muted">{Math.round(outcome.share * 100)}% the same text as the original. A different way that works is just as good.</p><Cases cases={tests} run={outcome.run} className="border-t border-line" /></>}
              <h3 className="font-medium">The original</h3><pre className={box}>{original}</pre>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

// ── Interview mode ──────────────────────────────────────────────────────────
export function Interview({ review, saveTool }: Props) {
  const saved = review.ai!.learn?.tools?.interview?.[''] as Tools['interview'] | undefined;
  const [answers, setAnswers] = useState<string[]>([]);
  const [at, setAt] = useState<number | null>(null); // the question the clock runs for
  const [left, setLeft] = useState(0);
  const { busy, error, run } = useAsk();
  const ask = (body: object) => run(async () => saveTool('interview', '', await askTool(review.id, 'interview', body)));
  const question = at === null || !saved ? null : saved.questions[at];
  const mark = () => ask({ answers: saved!.questions.map((_, i) => answers[i] ?? '') });
  const next = () => {
    const to = at! + 1;
    if (to < saved!.questions.length) { setAt(to); setLeft(saved!.questions[to].minutes * 60); return; }
    setAt(null);
    void mark();
  };
  useEffect(() => {
    if (at === null) return;
    const timer = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(timer);
  }, [at]);
  // Time is up: on to the next question, as in a real interview.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (question && left <= 0) next(); }, [left]);

  if (question) return (
    <section className="panel flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3"><p className="text-sm text-muted">Question {at! + 1} of {saved!.questions.length} · {question.kind}</p><p role="timer" className={`text-2xl font-semibold tabular-nums ${left < 30 ? 'text-danger' : ''}`}>{Math.floor(left / 60)}:{String(Math.max(0, left % 60)).padStart(2, '0')}</p></div>
      <h2 className="max-w-[60ch] text-xl font-semibold">{withCode(question.question)}</h2>
      <textarea key={at} autoFocus aria-label="Your answer" className="input min-h-48 flex-1" maxLength={3000} value={answers[at!] ?? ''} onChange={(e) => { const all = [...answers]; all[at!] = e.target.value; setAnswers(all); }} />
      <div><button type="button" className="btn-primary" onClick={next}>{at! + 1 < saved!.questions.length ? 'Next question' : 'Finish'}</button></div>
    </section>
  );
  const open = saved && !saved.marked;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-col items-start gap-4">
        <h2 className="font-semibold">{saved?.marked ? 'Your interview' : 'A job interview about your own code'}</h2>
        {!saved && <p className="max-w-[80ch] text-muted">Questions an interviewer could ask about this project, one at a time and against the clock. You cannot go back. Afterwards each answer is marked, with advice.</p>}
        {open && !busy && <p className="max-w-[80ch] text-muted">{saved.questions.length} questions, {saved.questions.reduce((n, q) => n + q.minutes, 0)} minutes in all. The clock starts when you do.</p>}
        {saved?.marked && <p><b className="text-4xl font-semibold tabular-nums">{saved.questions.reduce((n, q) => n + (q.points ?? 0), 0)}</b><span className="text-muted"> / {saved.questions.length * 5}</span></p>}
        {saved?.advice && <p className="max-w-[90ch]">{withCode(saved.advice)}</p>}
        <div className="flex flex-wrap gap-2">
          {open && review.access === 'own' && !busy && (error && answers.length
            ? <button type="button" className="btn-primary" onClick={() => { void mark(); }}>Mark my answers again</button>
            : <button type="button" className="btn-primary" onClick={() => { setAnswers([]); setAt(0); setLeft(saved.questions[0].minutes * 60); }}>Start the clock</button>)}
          <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => { void ask({}); }}>{saved ? 'New questions' : 'Prepare the questions'}</AskButton>
        </div>
        {saved?.marked && <By model={saved.model} />}
      </section>
      {saved?.marked && (
        <ol className="grid gap-5 xl:grid-cols-2">
          {saved.questions.map((q, i) => <li key={i} className="panel flex min-w-0 flex-col gap-2 text-sm"><p className="flex justify-between gap-3 text-base font-medium"><span>{withCode(q.question)}</span><span className={`shrink-0 tabular-nums ${(q.points ?? 0) >= 4 ? 'text-good' : (q.points ?? 0) >= 2 ? 'text-warn' : 'text-danger'}`}>{q.points} / 5</span></p><p className="whitespace-pre-wrap break-words text-muted">{q.answer || 'No answer'}</p><p>{withCode(q.feedback)}</p></li>)}
        </ol>
      )}
    </div>
  );
}
