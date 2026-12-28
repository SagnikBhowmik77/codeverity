'use client';

import Link from '@/components/Link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { Cases, passed, RunNotes } from '@/components/learn/Cases';
import { modelName, Prose, useAsk, withCode } from '@/components/review/shared';
import { Loading, Message } from '@/components/ui';
import { getReview, setPractice, type Exercise } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { categoryLabel } from '@/lib/report';
import { runCases, type RunResult } from '@/lib/run';

type FixExercise = Extract<Exercise, { kind: 'fix' }>;
type SpotExercise = Extract<Exercise, { kind: 'spot' }>;
type Props<T> = { exercise: T; onState: (state: Exercise['state']) => Promise<void> };

const run = (e: FixExercise, content: string) => {
  const fileName = `exercise.${LANGUAGES[e.language].extensions[0]}`;
  return runCases([{ fileName, language: e.language, content }], fileName, e.cases);
};

function After({ exercise, solution }: { exercise: Exercise; solution?: string }) {
  return (
    <section className="panel flex min-w-0 flex-1 flex-col gap-3">
      <h2 className="font-semibold">What was wrong</h2>
      <Prose text={exercise.explanation} />
      {solution && <><h3 className="font-semibold">One way to solve it</h3><pre className="overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-sm">{solution}</pre></>}
      <p className="text-sm text-muted">Written by {modelName(exercise.model)}, from this finding: {withCode(exercise.about)}</p>
    </section>
  );
}

function FixIt({ exercise: e, onState }: Props<FixExercise>) {
  const [code, setCode] = useState(e.code);
  const [result, setResult] = useState<RunResult | null>(null);
  const [shown, setShown] = useState<'nothing' | 'hint' | 'solution'>('nothing');
  const { busy, error, run: work } = useAsk();
  const done = result !== null && passed(result) === e.cases.length;

  // The AI wrote both versions, so make sure of them before anyone spends time on it.
  const checking = useAsk();
  const { run: check } = checking;
  const fresh = e.state === 'new';
  useEffect(() => {
    if (!fresh) return;
    let current = true;
    void check(async () => {
      const solved = await run(e, e.solution);
      const start = await run(e, e.code);
      if (current) await onState(passed(solved) === e.cases.length && passed(start) < e.cases.length ? 'ready' : 'broken');
    });
    return () => { current = false; };
    // Once for each new exercise.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh]);

  if (fresh) return checking.error ? <Message kind="error">{checking.error}</Message> : <p role="status" className="panel text-muted">Trying out the exercise first, to be sure that it can be solved…{e.language === 'python' && ' The first time, Python itself has to be downloaded (about 13 MB).'}</p>;
  if (e.state === 'broken') return <Message kind="warning"><p>This exercise does not work: the AI’s own solution did not pass its tests, or the start had no mistake in it. Make a new one from the review.</p></Message>;
  const check1 = () => work(async () => {
    const r = await run(e, code);
    setResult(r);
    if (passed(r) === e.cases.length && shown !== 'solution' && e.state !== 'solved') await onState('solved');
  });
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section aria-label="Your code" className="relative min-h-[26rem] flex-1 overflow-hidden rounded-lg border border-line bg-panel">
          <CodeEditor path={`practice/${e.id}`} label="Exercise" language={e.language} value={code} onChange={setCode} />
        </section>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={check1}>{busy ? 'Running…' : 'Run the tests'}</button>
          <button type="button" className="btn-quiet" disabled={busy || code === e.code} onClick={() => { setCode(e.code); setResult(null); }}>Start over</button>
          {shown === 'nothing' && !done && <button type="button" className="btn-quiet" onClick={() => setShown('hint')}>Show a hint</button>}
          {shown === 'hint' && !done && <button type="button" className="btn-quiet" onClick={() => setShown('solution')}>Show the solution</button>}
        </div>
        {error && <Message kind="error">{error}</Message>}
        {shown !== 'nothing' && <p className="panel"><b className="font-semibold">Hint.</b> {withCode(e.hint)}</p>}
        {(done || shown === 'solution') && <After exercise={e} solution={e.solution} />}
      </div>
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold" role="status">{!result ? 'Tests' : done ? (shown === 'solution' ? 'All tests pass. You saw the solution, so it does not count as solved.' : 'Solved. All tests pass.') : `${passed(result)} of ${e.cases.length} tests pass`}</h2>
        {result && <RunNotes run={result} />}
        <Cases cases={e.cases} run={result} className="border-t border-line" />
      </section>
    </div>
  );
}

function Spot({ exercise: e, onState }: Props<SpotExercise>) {
  const [tried, setTried] = useState<number[]>([]);
  const [hint, setHint] = useState(false);
  const { error, run: work } = useAsk();
  const last = tried[tried.length - 1];
  const found = last === e.line;
  function choose(line: number) {
    setTried([...tried, line]);
    if (line === e.line && e.state !== 'solved') void work(() => onState('solved'));
  }
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <section aria-label="Code" className="overflow-x-auto rounded-lg border border-line bg-panel py-2">
        <ol className="w-max min-w-full">
          {e.code.split('\n').map((text, i) => {
            const n = i + 1;
            const wrong = tried.includes(n) && n !== e.line;
            return (
              <li key={n}>
                <button type="button" disabled={found || wrong || !text.trim()} aria-label={`Line ${n}: ${text}`} onClick={() => choose(n)} className={`flex min-h-11 w-full items-center gap-4 px-4 text-left font-mono text-sm enabled:hover:bg-sunken sm:min-h-8 ${found && n === e.line ? 'bg-sunken font-semibold text-good' : wrong ? 'text-muted line-through' : ''}`}>
                  <span className="w-6 shrink-0 text-right text-muted">{n}</span><span className="whitespace-pre">{text}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      <div className="flex min-w-0 flex-col gap-4">
        <section className={`panel flex flex-col items-start gap-3 ${found ? '' : 'flex-1'}`}>
          <h2 className="font-semibold" role="status">{found ? `Found it: line ${e.line}.` : last ? `Line ${last} is fine. Try another one.` : 'Which line is wrong?'}</h2>
          {!found && <p className="text-sm text-muted">{LANGUAGES[e.language].label} cannot run in the browser, so here you read the code and choose the line with the mistake.</p>}
          {error && <Message kind="error">{error}</Message>}
          {!found && (hint ? <p><b className="font-semibold">Hint.</b> {withCode(e.hint)}</p> : <button type="button" className="btn-quiet" onClick={() => setHint(true)}>Show a hint</button>)}
        </section>
        {found && <After exercise={e} />}
      </div>
    </div>
  );
}

export default function ExercisePage() {
  const { review, exercise: id } = useParams<{ review: string; exercise: string }>();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getReview(review).then(({ review: r }) => {
      const found = r.ai?.learn?.practice?.find((e) => e.id === id);
      if (found) setExercise(found);
      else setError('This exercise does not exist. Reviews keep their 20 newest exercises.');
    }, (err: Error) => setError(err.message));
  }, [review, id]);

  if (error) return <Message kind="error"><p>{error}</p><Link href="/learn" className="link">Back to Learn</Link></Message>;
  if (!exercise) return <Loading>Loading the exercise…</Loading>;
  const onState = async (state: Exercise['state']) => { await setPractice(review, id, state); setExercise({ ...exercise, state }); };
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div>
        <Link href="/learn" className="link text-sm">Learn</Link>
        <h1 className="mt-1 break-words text-4xl font-bold">{exercise.title}</h1>
        <p className="mt-1 text-sm text-muted">{categoryLabel(exercise.category)} · {LANGUAGES[exercise.language].label} · <Link className="link" href={`/reviews/${review}?finding=${exercise.findingId}`}>the finding it comes from</Link>{exercise.state === 'solved' && <span className="font-medium text-good"> · Solved</span>}</p>
      </div>
      <section className="panel"><Prose text={exercise.task} className="max-w-[100ch]" /></section>
      {exercise.kind === 'fix' ? <FixIt exercise={exercise} onState={onState} /> : <Spot exercise={exercise} onState={onState} />}
    </div>
  );
}
