'use client';

import { useEffect, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { Cases, passed, RunNotes } from '@/components/learn/Cases';
import { CodeLines, gave, mono, probe, crashed } from '@/components/review/parts';
import { AskButton, modelName, Prose, useAsk, withCode } from '@/components/review/shared';
import { Ahead, Loading, Message } from '@/components/ui';
import type { Case } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { categoryLabel } from '@/lib/report';
import { runCases, type RunResult } from '@/lib/run';
import { didActivity, getChallenges, getSolution, makeReading, type Challenge, type Reading } from '@/lib/tools';

type Lang = 'python' | 'javascript';
const FIRST = 'The first time, Python itself has to be downloaded (about 13 MB).';
const LanguageSwitch = ({ value, onChange }: { value: Lang; onChange: (l: Lang) => void }) => (
  <div role="group" aria-label="Language" className="flex gap-2">{(['python', 'javascript'] as const).map((l) => <button key={l} type="button" aria-pressed={value === l} className="chip" onClick={() => onChange(l)}>{LANGUAGES[l].label}</button>)}</div>
);

// ── Daily challenge ─────────────────────────────────────────────────────────
export function Daily() {
  const [list, setList] = useState<Challenge[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [language, setLanguage] = useState<Lang>('python');
  useEffect(() => { getChallenges().then((r) => setList(r.challenges), (e: Error) => setError(e.message)); }, []);
  if (error) return <Message kind="error">{error}</Message>;
  if (!list) return <Loading>Loading today&apos;s challenge…</Loading>;
  const c = list.find((x) => x.language === language) ?? list[0];
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-muted">One small broken program a day, the same for everybody. A new one comes at midnight UTC.</p><LanguageSwitch value={language} onChange={setLanguage} /></div>
      <Attempt key={c.id} challenge={c} onDone={() => setList(list.map((x) => (x.id === c.id ? { ...x, done: true } : x)))} />
    </div>
  );
}
function Attempt({ challenge: c, onDone }: { challenge: Challenge; onDone: () => void }) {
  const [code, setCode] = useState(c.code);
  const [result, setResult] = useState<RunResult | null>(null);
  const [hint, setHint] = useState(false);
  const [solution, setSolution] = useState<string | null>(null);
  const { busy, error, run } = useAsk();
  const cases: Case[] = c.cases.map(([call, expected]) => ({ name: call, setup: '', call, outcome: 'returns', expected }));
  const solved = result !== null && passed(result) === cases.length;
  const check = () => run(async () => {
    const fileName = `challenge.${LANGUAGES[c.language].extensions[0]}`;
    const r = await runCases([{ fileName, language: c.language, content: code }], fileName, cases);
    setResult(r);
    if (passed(r) === cases.length && !c.done && solution === null) { await didActivity({ kind: 'challenge', id: c.id, points: 1 }); onDone(); }
  });
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <div className="flex min-w-0 flex-col gap-4">
        <section className="panel"><h2 className="text-lg font-semibold">{c.title}{c.done && <span className="ml-3 text-sm font-medium text-good">Done today</span>}</h2><p className="mt-1">{withCode(c.task)}</p><p className="mt-1 text-sm text-muted">{categoryLabel(c.topic)}</p></section>
        <section aria-label="Your code" className="relative min-h-[22rem] flex-1 overflow-hidden rounded-lg border border-line bg-panel"><CodeEditor path={`challenge/${c.id}`} label="Challenge" language={c.language} value={code} onChange={setCode} /></section>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={busy} onClick={check}>{busy ? 'Running…' : 'Run the tests'}</button>
          <button type="button" className="btn-quiet" disabled={busy || code === c.code} onClick={() => { setCode(c.code); setResult(null); }}>Start over</button>
          {!hint && !solved && <button type="button" className="btn-quiet" onClick={() => setHint(true)}>Show a hint</button>}
          {solution === null && (hint || solved || c.done) && <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => setSolution(await getSolution(c.id)))}>{solved || c.done ? 'Compare with a solution' : 'Give up and show the solution'}</button>}
        </div>
        {error && <Message kind="error">{error}</Message>}
        {hint && <p className="panel"><b className="font-semibold">Hint.</b> {withCode(c.hint)}</p>}
        {solution !== null && <CodeLines code={solution} label="One solution" />}
      </div>
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 role="status" className="font-semibold">{!result ? 'Tests' : solved ? (solution !== null && !c.done ? 'All tests pass. You saw the solution, so it does not count.' : 'Solved. All tests pass.') : `${passed(result)} of ${cases.length} tests pass`}</h2>
        {!result && c.language === 'python' && <p className="text-sm text-muted">{FIRST}</p>}
        {result && <RunNotes run={result} />}
        <Cases cases={cases} run={result} className="border-t border-line" />
      </section>
    </div>
  );
}

// ── Reading trainer: say what code gives before it runs ─────────────────────
type Answer = { guess: string; right: boolean; got: string };
export function ReadingTrainer() {
  const [language, setLanguage] = useState<Lang>('python');
  const [level, setLevel] = useState(1);
  const [reading, setReading] = useState<Reading | null>(null);
  const [answers, setAnswers] = useState<(Answer | null)[]>([]);
  const [guess, setGuess] = useState('');
  const [hint, setHint] = useState(false);
  const making = useAsk();
  const { busy, error, run } = useAsk();
  const at = answers.findIndex((a) => a === null);
  const q = reading && at >= 0 ? reading.questions[at] : null;
  const right = answers.filter((a) => a?.right).length;
  const fresh = () => making.run(async () => {
    const r = await makeReading(language, level);
    setReading(r); setAnswers(r.questions.map(() => null)); setGuess(''); setHint(false);
  });
  const check = () => run(async () => {
    const fileName = `reading.${LANGUAGES[reading!.language].extensions[0]}`;
    const stops = guess.trim().toLowerCase() === 'error';
    const [r] = (await runCases([{ fileName, language: reading!.language, content: reading!.code }], fileName, [stops ? probe(reading!.language, q!.setup, q!.call) : { setup: q!.setup, call: q!.call, outcome: 'returns', expected: guess }])).results;
    if (r.status === 'error') throw new Error(r.message);
    const next = answers.map((a, i) => (i === at ? { guess, right: stops ? crashed(r) : r.status === 'pass', got: gave(r) } : a));
    setAnswers(next); setGuess(''); setHint(false);
    if (next.every(Boolean)) await didActivity({ kind: 'reading', points: next.filter((a) => a!.right).length / next.length }).catch(() => {});
  });
  return (
    <div className={reading ? 'flex flex-1 flex-col gap-5' : 'grid flex-1 gap-5 xl:grid-cols-2'}>
      {!reading && <Ahead art="review" title="How it goes" className="xl:order-last" steps={['You read a short program', 'You say what each call gives, before anything runs', 'It runs in your browser and shows who was right']} />}
      <section className="panel flex flex-col gap-4">
        <div><h2 className="font-semibold">Read code without running it</h2><p className="mt-1 max-w-[90ch] text-sm text-muted">The AI writes a short program. You say what each call gives. Then it really runs in your browser, so the answer comes from the code and not from the AI.</p></div>
        <div className="flex flex-wrap items-center gap-3">
          <LanguageSwitch value={language} onChange={setLanguage} />
          <select aria-label="How hard" className="input !w-auto" value={level} onChange={(e) => setLevel(Number(e.target.value))}><option value={1}>Easy</option><option value={2}>Medium</option><option value={3}>Hard</option></select>
        </div>
        <AskButton quiet={reading !== null} busy={making.busy} error={making.error} onClick={fresh}>{reading ? 'Another one' : 'Give me code to read'}</AskButton>
      </section>
      {reading && (
        <div className="grid flex-1 gap-5 xl:grid-cols-2">
          <section className="panel flex min-w-0 flex-col gap-3"><h3 className="font-semibold">{reading.title}</h3><CodeLines code={reading.code} label="The code to read" className="max-h-[60vh]" /></section>
          <section className="panel flex min-w-0 flex-col gap-4">
            {q ? (
              <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void check(); }}>
                <p className="text-sm text-muted">Question {at + 1} of {answers.length}</p>
                <p className="font-medium">What does this give?</p>
                <pre className={`${mono} rounded-lg border border-line bg-page p-3`}>{q.setup && `${q.setup}\n`}{q.call}</pre>
                <label className="flex flex-col gap-1.5 text-sm font-medium">Your answer<input className="input font-mono font-normal" required autoCapitalize="off" spellCheck={false} value={guess} onChange={(e) => setGuess(e.target.value)} /><span className="font-normal text-muted">Write it as code, with quotes around text. Write <code className="font-mono">error</code> if it stops.</span></label>
                {hint && <p className="text-sm">{withCode(q.hint)}</p>}
                {error && <Message kind="error">{error}</Message>}
                <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Running…' : 'Check'}</button>{!hint && <button type="button" className="btn-quiet" onClick={() => setHint(true)}>Hint</button>}</div>
                {reading.language === 'python' && !answers.some(Boolean) && <p className="text-sm text-muted">{FIRST}</p>}
              </form>
            ) : <><h3 role="status" className="text-xl font-semibold">{right} of {answers.length} right</h3><Prose text={reading.explain} /><p className="text-sm text-muted">Written by {modelName(reading.model)}.</p></>}
            <ul className="divide-y divide-line border-t border-line empty:hidden">{answers.map((a, i) => a && <li key={i} className="py-3 text-sm"><pre className={mono}>{reading.questions[i].call}</pre><p className="mt-1">You said <code className={mono}>{a.guess}</code>. {a.right ? <b className="font-semibold text-good">Right.</b> : <>It {!a.got.startsWith('stops') && 'gives '}<code className={`${mono} text-danger`}>{a.got}</code></>}</p></li>)}</ul>
          </section>
        </div>
      )}
    </div>
  );
}
