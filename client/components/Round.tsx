'use client';

import { useEffect, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { Cases, passed, RunNotes } from '@/components/learn/Cases';
import { Ahead, Message } from '@/components/ui';
import type { Case } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { runCases, type RunResult } from '@/lib/run';
import { makeRound, markRound, type Marks, type Round as Task } from '@/lib/third';
import { Bullets, Tool } from './review/AiCode';
import { By, CodeLines } from './review/parts';
import { AskButton, Prose, useAsk, withCode } from './review/shared';

const LEVELS = { 1: 'Easy, 15 minutes', 2: 'Medium, 25 minutes', 3: 'Hard, 40 minutes' } as const;
const PARTS = { answer: ['Right answers', 50], clarity: ['Clear code', 20], edges: ['Unusual input', 20], speed: ['Speed', 10] } as const;
const clock = (s: number) => `${s < 0 ? '-' : ''}${Math.floor(Math.abs(s) / 60)}:${String(Math.floor(Math.abs(s) % 60)).padStart(2, '0')}`;
const toCase = (c: Task['cases'][number], show = true): Case => ({ name: show ? (c.edge ? 'Unusual input' : 'Ordinary input') : 'Hidden test', setup: '', call: c.call, outcome: 'returns', expected: c.expected });
const run1 = (t: Task, code: string, cases = t.cases) => { const fileName = `round.${LANGUAGES[t.language].extensions[0]}`; return runCases([{ fileName, language: t.language, content: code }], fileName, cases.map((c) => toCase(c))); };

// A task as in a placement test. The tests are checked against a working solution before anybody sees
// them, so a wrong test cannot cost marks.
export function CodingRound() {
  const [language, setLanguage] = useState<Task['language']>('python');
  const [level, setLevel] = useState<Task['level']>(1);
  const [task, setTask] = useState<Task | null>(null);
  const [code, setCode] = useState('');
  const [start, setStart] = useState(0);
  const [now, setNow] = useState(0);
  const [tried, setTried] = useState<RunResult | null>(null);
  const [end, setEnd] = useState<{ run: RunResult; marks: Marks | null; minutes: number } | null>(null);
  const making = useAsk();
  const working = useAsk();
  const going = task !== null && end === null;
  useEffect(() => { if (!going) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [going]);

  const begin = () => making.run(async () => {
    for (let n = 0; n < 2; n += 1) {
      const made = await makeRound(language, level);
      const { results } = await run1(made, made.solution);
      const cases = made.cases.filter((_, i) => results[i].status === 'pass');
      if (cases.length < 4 || !cases.some((c) => !c.edge)) continue; // the solution and the tests do not agree
      setTask({ ...made, cases });
      setCode(made.start);
      setTried(null);
      setEnd(null);
      setStart(Date.now());
      setNow(Date.now());
      return;
    }
    throw new Error('The AI wrote tests that its own solution does not pass, twice. Please try again.');
  });
  // Only the ordinary ones: in a real round nobody tells you about the others.
  const open = task?.cases.filter((c) => !c.edge).slice(0, 2) ?? [];
  const attempt = () => working.run(async () => setTried(await run1(task!, code, open)));
  const finish = () => working.run(async () => {
    const minutes = end?.minutes ?? Math.max(1, Math.round((Date.now() - start) / 60_000));
    const run = await run1(task!, code);
    setEnd({ run, marks: null, minutes });
    const right = (edge: boolean) => task!.cases.filter((c, i) => (!edge || c.edge) && run.results[i].status === 'pass').length;
    const { title, task: text, solution, cases } = task!;
    setEnd({ run, minutes, marks: await markRound({ title, task: text, solution, code, passed: right(false), of: cases.length, edgePassed: right(true), edgeOf: cases.filter((c) => c.edge).length, minutes: Math.min(240, minutes) }) });
  });
  const left = task ? task.minutes * 60 - (now - start) / 1000 : 0;

  if (!task) {
    return (
      <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <Tool title="Coding round practice" about="A task as companies give them, with the clock running. The right answer is only half of the marks: clear code, unusual input and speed count too, as they do in a real round.">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-48">Language<select className="input font-normal" value={language} onChange={(e) => setLanguage(e.target.value as Task['language'])}><option value="python">Python</option><option value="javascript">JavaScript</option></select></label>
          <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-56">Level<select className="input font-normal" value={level} onChange={(e) => setLevel(Number(e.target.value) as Task['level'])}>{Object.entries(LEVELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <AskButton busy={making.busy} error={making.error} onClick={begin}>Start</AskButton>
        </div>
        <p className="text-sm text-muted">The time starts when the task appears.{language === 'python' && ' The first time, Python itself has to be downloaded (about 13 MB).'}</p>
      </Tool>
      <Ahead art="review" title="How a round goes" steps={['The task appears and the clock starts', 'You run the open tests as often as you like. More tests are hidden', 'You hand in and get marks for right answers, clear code, unusual input and speed', 'You see one right solution, and what an interviewer would ask next']} />
      </div>
    );
  }
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_30rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section className="panel">
          <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="text-lg font-semibold">{task.title}</h2>{going && <p role="timer" className={`text-2xl font-semibold tabular-nums ${left < 0 ? 'text-danger' : left < 120 ? 'text-warn' : ''}`}>{clock(left)}<span className="sr-only"> left</span></p>}</div>
          <Prose text={task.task} className="mt-2 max-w-[90ch]" />
          {going && left < 0 && <p className="mt-2 text-sm font-medium text-danger">The time is over. You can still finish, and hand in what you have.</p>}
        </section>
        <section aria-label="Your code" className="relative min-h-[24rem] flex-1 overflow-hidden rounded-lg border border-line bg-panel"><CodeEditor path={`round/${start}`} label="Your solution" language={task.language} value={code} onChange={end ? undefined : setCode} /></section>
        <div className="flex flex-wrap gap-2">
          {going ? <><button type="button" className="btn-quiet" disabled={working.busy} onClick={attempt}>{working.busy ? 'Running…' : 'Run the open tests'}</button><button type="button" className="btn-primary" disabled={working.busy || code.trim() === task.start.trim()} onClick={finish}>Hand it in</button></> : <button type="button" className="btn-primary" disabled={working.busy} onClick={() => { setTask(null); setEnd(null); }}>Another task</button>}
        </div>
        {working.error && <Message kind="error"><p>{working.error}</p>{end && !end.marks && <button type="button" className="link min-h-11" onClick={finish}>Ask for the marks again</button>}</Message>}
        {end && <details className="panel text-sm"><summary className="link min-h-11 cursor-pointer content-center">One right solution</summary><CodeLines code={task.solution.trimEnd()} label="One right solution" className="mt-3" /></details>}
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        {end && (
          <section className="panel flex flex-col gap-4">
            {end.marks ? (
              <>
                <p><b className="text-4xl font-semibold tabular-nums">{end.marks.total}</b><span className="text-muted"> / 100, in {end.minutes} {end.minutes === 1 ? 'minute' : 'minutes'}</span></p>
                <dl className="divide-y divide-line border-y border-line text-sm">{(Object.keys(PARTS) as (keyof typeof PARTS)[]).map((k) => <div key={k} className="flex justify-between gap-4 py-2"><dt>{PARTS[k][0]}</dt><dd className="tabular-nums"><b className="font-semibold">{end.marks!.parts[k]}</b> of {PARTS[k][1]}</dd></div>)}</dl>
                <p className="text-sm"><b className="font-medium">Cost.</b> {withCode(end.marks.cost)}</p>
                <Bullets title="Good" list={end.marks.good} />
                <Bullets title="Better next time" list={end.marks.better} />
                {end.marks.ask && <Message kind="warning"><b className="font-medium">The interviewer would now ask:</b> {withCode(end.marks.ask)}</Message>}
                <By model={end.marks.model}> The marks for right answers come from the tests, not from the AI.</By>
              </>
            ) : working.busy ? <p role="status" className="text-muted">The interviewer is reading your code…</p> : <p className="font-medium">No marks yet.</p>}
          </section>
        )}
        <section className="panel flex min-w-0 flex-1 flex-col gap-3">
          <h2 role="status" className="font-semibold">{end ? `${passed(end.run)} of ${task.cases.length} tests pass` : tried ? `${passed(tried)} of ${open.length} open tests pass` : 'Open tests'}</h2>
          {!end && <p className="text-sm text-muted">{task.cases.length - open.length} more are hidden, some of them with unusual input. Think of those yourself.</p>}
          {(end?.run ?? tried) && <RunNotes run={(end?.run ?? tried)!} />}
          <Cases cases={(end ? task.cases : open).map((c) => toCase(c))} run={end?.run ?? tried} className="border-t border-line" />
        </section>
      </div>
    </div>
  );
}
