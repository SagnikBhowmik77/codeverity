'use client';

import { useState } from 'react';
import { Cases, passed, RunNotes } from '@/components/learn/Cases';
import { Message } from '@/components/ui';
import type { Review } from '@/lib/api';
import { applyFixes } from '@/lib/fixes';
import { canRun, runCases, type RunResult } from '@/lib/run';
import { askTool as ask } from '@/lib/tools';
import type { MoreTools } from '@/lib/third';
import { box, By, type SaveTool, type ViewProps } from './parts';
import { AskButton, CopyButton, modelName, Prose, useAsk, withCode } from './shared';
import { Checked } from './Writing';

export type ToolProps = ViewProps & { saveTool: SaveTool };
// What a tool has answered before, if anything.
export const savedOf = <N extends keyof MoreTools>(review: Review, name: N, key = '') => review.ai?.learn?.tools?.[name]?.[key] as MoreTools[N] | undefined;
export const newestOf = <N extends keyof MoreTools>(review: Review, name: N) => (Object.values(review.ai?.learn?.tools?.[name] ?? {}) as MoreTools[N][]).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

// A heading, what it does, and a form or button to start it.
export function Tool({ title, about, children, wide }: { title: string; about: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <section className={`panel flex min-w-0 flex-col gap-4 ${wide ? 'xl:col-span-full' : ''}`}>
      <div><h2 className="font-semibold">{title}</h2><p className="mt-1 max-w-[90ch] text-sm text-muted">{about}</p></div>
      {children}
    </section>
  );
}
export const PlaceLink = ({ at, onOpen }: { at: { fileName: string; line: number }; onOpen: ViewProps['onOpen'] }) => <button type="button" className="link min-h-11 break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(at.fileName, at.line)}>{at.fileName}:{at.line}</button>;
export function Bullets({ title, list }: { title?: string; list: string[] }) {
  if (!list.length) return null;
  return <div>{title && <h3 className="font-medium">{title}</h3>}<ul className="mt-1.5 max-w-[90ch] list-disc space-y-1 pl-5 text-sm">{list.map((l, i) => <li key={i} className="break-words">{withCode(l)}</li>)}</ul></div>;
}
export function TextBox({ label, value, onChange, max, placeholder, rows = 6, code }: { label: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string; rows?: number; code?: boolean }) {
  return (
    <label className="flex w-full flex-col gap-1.5 text-sm font-medium">{label}
      <textarea className={`input min-h-32 !py-2.5 font-normal ${code ? 'font-mono' : ''}`} rows={rows} maxLength={max} spellCheck={!code} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

// ── the prompt and the code ─────────────────────────────────────────────────
const STATUS = { done: ['Done', 'text-good'], partly: ['Partly', 'text-warn'], missing: ['Missing', 'text-danger'], unsure: ['Not proven', 'text-muted'] } as const;
export function PromptCheck({ review, saveTool, onOpen }: ToolProps) {
  const [checked, coached] = [savedOf(review, 'prompt'), savedOf(review, 'promptCoach')];
  const [text, setText] = useState(checked?.text ?? coached?.text ?? '');
  const check = useAsk();
  const coach = useAsk();
  const go = (name: 'prompt' | 'promptCoach', a: ReturnType<typeof useAsk>) => a.run(async () => saveTool(name, '', await ask(review.id, name, { text })));
  const order = { missing: 0, partly: 1, unsure: 2, done: 3 };
  const count = (s: keyof typeof STATUS) => checked?.parts.filter((p) => p.status === s).length ?? 0;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="The prompt you gave the AI" about="Paste the prompt this code came from. You can compare the two, or learn how a better prompt would have avoided the problems found here.">
        <TextBox label="Prompt" value={text} max={12_000} placeholder="Write a Python function that…" onChange={setText} />
        <div className="flex flex-wrap items-start gap-3">
          <AskButton busy={check.busy} disabled={text.trim().length < 10 || coach.busy} error={check.error} onClick={() => go('prompt', check)}>What did the code miss?</AskButton>
          <AskButton quiet busy={coach.busy} disabled={text.trim().length < 10 || check.busy} error={coach.error} onClick={() => go('promptCoach', coach)}>How could I have asked better?</AskButton>
        </div>
      </Tool>
      <div className={`grid flex-1 gap-5 ${checked && coached ? 'xl:grid-cols-2' : ''}`}>
        {checked && (
          <Tool title="Asked for, and what is there" about="Every part of the prompt, with the code that does it. “Not proven” means that the AI said it was there but could not show where.">
            <p role="status" className="font-medium">{count('done')} of {checked.parts.length} done{count('partly') > 0 && `, ${count('partly')} partly`}{count('missing') > 0 && <span className="text-danger">, {count('missing')} missing</span>}{count('unsure') > 0 && <span className="text-muted">, {count('unsure')} not proven</span>}</p>
            <ul className="divide-y divide-line border-y border-line">
              {[...checked.parts].sort((a, b) => order[a.status] - order[b.status]).map((p, i) => (
                <li key={i} className="py-3 text-sm">
                  <p className="flex flex-wrap justify-between gap-x-4"><b className="break-words font-medium">{withCode(p.want)}</b><span className={`font-medium ${STATUS[p.status][1]}`}>{STATUS[p.status][0]}</span></p>
                  <p className="mt-1 break-words text-muted">You wrote: “{p.quote}”</p>
                  <p className="mt-1">{withCode(p.note)}</p>
                  {p.proof && <PlaceLink at={p.proof} onOpen={onOpen} />}
                </li>
              ))}
            </ul>
            {checked.extras.length > 0 && <div><h3 className="font-medium">Nobody asked for this</h3><ul className="mt-1.5 divide-y divide-line text-sm">{checked.extras.map((x, i) => <li key={i} className="py-2"><p>{withCode(x.what)}</p><PlaceLink at={x} onOpen={onOpen} /></li>)}</ul></div>}
            <By model={checked.model} />
          </Tool>
        )}
        {coached && (
          <Tool title="A better prompt" about="Written from the problems this review found.">
            {coached.lessons.length ? (
              <ol className="divide-y divide-line border-y border-line">
                {coached.lessons.map((l, i) => (
                  <li key={i} className="py-3 text-sm">
                    <p><b className="font-medium">Left open.</b> {withCode(l.gap)}</p>
                    <p className="mt-1"><b className="font-medium">Add.</b> {withCode(l.add)}</p>
                    {l.finding && <p className="mt-1 text-muted">It led to: {withCode(l.finding.issue)} <PlaceLink at={l.finding} onOpen={onOpen} /></p>}
                  </li>
                ))}
              </ol>
            ) : <p className="font-medium">The prompt had no gap that led to a problem.</p>}
            <pre className={`${box} max-h-96 whitespace-pre-wrap`}>{coached.better}</pre>
            <div><CopyButton key={coached.createdAt} text={coached.better} label="Copy the new prompt" /></div>
            {coached.note && <Message kind="warning"><b className="font-medium">No prompt prevents this:</b> {withCode(coached.note)}</Message>}
            <By model={coached.model} />
          </Tool>
        )}
      </div>
    </div>
  );
}

export const AiHabits = (p: ToolProps) => <div className="grid flex-1 gap-5 xl:grid-cols-2"><Checked {...p} name="over" /><Checked {...p} name="inject" /></div>;

// ── several models, the same tests ──────────────────────────────────────────
export function CompareFixes({ review, saveTool }: ToolProps) {
  const able = review.findings.filter((f) => !f.dismissed && f.severity !== 'info' && canRun(review.files.find((x) => x.fileName === f.fileName)?.language ?? 'config'));
  const [id, setId] = useState(Object.keys(review.ai?.learn?.tools?.fixes ?? {}).find((k) => able.some((f) => f.id === k)) ?? able[0]?.id ?? '');
  const [runs, setRuns] = useState<Record<string, { now: RunResult; each: (RunResult | null)[] }>>({});
  const asking = useAsk();
  const running = useAsk();
  if (!able.length) return <p className="panel text-muted">There is no problem in JavaScript, TypeScript or Python code here, so there are no fixes to compare. Other languages cannot run in the browser.</p>;
  const saved = savedOf(review, 'fixes', id);
  const run = runs[id];
  const start = (t: MoreTools['fixes']) => running.run(async () => {
    const file = review.files.find((f) => f.fileName === t.fileName)!;
    const now = await runCases(review.files, t.fileName, t.cases);
    const each: (RunResult | null)[] = [];
    // One after the other: each run starts its own copy of the language.
    for (const v of t.versions) each.push(v.fits ? await runCases(review.files.map((f) => (f === file ? { ...f, content: applyFixes(f.content, [{ fix: { status: 'checked', edits: v.edits } }]).content } : f)), t.fileName, t.cases) : null);
    setRuns((all) => ({ ...all, [id]: { now, each } }));
  });
  const make = () => asking.run(async () => { const t = await ask(review.id, 'fixes', { findingId: id }); saveTool('fixes', id, t); void start(t); });
  const best = run ? Math.max(...run.each.map((r) => (r ? passed(r) : -1))) : -1;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Which AI fixes it best?" about="Several AI models each fix the same problem without seeing each other’s answer. Then your browser runs the same tests on every version, so the result does not depend on anybody’s opinion.">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex w-full flex-col gap-1.5 text-sm font-medium lg:max-w-2xl">Problem
            <select className="input font-normal" value={id} onChange={(e) => setId(e.target.value)}>{able.map((f) => <option key={f.id} value={f.id}>{f.issue.replaceAll('`', '')} ({f.fileName}{f.line ? `:${f.line}` : ''})</option>)}</select>
          </label>
          {saved && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => start(saved)}>{running.busy ? 'Running the tests…' : 'Run the tests'}</button>}
          <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={make}>{saved ? 'Ask them again' : 'Ask the models'}</AskButton>
        </div>
        {running.error && <Message kind="error">{running.error}</Message>}
        {run && run.now.results.every((r) => r.status === 'pass') && <Message kind="warning">Every test already passes on your code, so these tests do not show the problem. Ask again for other tests.</Message>}
      </Tool>
      {saved && (
        <>
          {run && <p className="text-sm">Your code as it is now passes <b>{passed(run.now)} of {saved.cases.length}</b> tests.</p>}
          {run && <RunNotes run={run.now} />}
          <ul className="grid gap-5 lg:grid-cols-2 min-[1700px]:grid-cols-3">
            {saved.versions.map((v, i) => {
              const r = run?.each[i];
              const won = Boolean(r && passed(r) === best && best > passed(run.now));
              return (
                <li key={v.model} className={`panel flex min-w-0 flex-col gap-3 ${won ? '!border-ink' : ''}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-3"><h3 className="font-semibold capitalize">{modelName(v.model)}</h3>{r && <p className={`font-medium ${passed(r) === saved.cases.length ? 'text-good' : 'text-danger'}`}>{passed(r)} of {saved.cases.length} passed</p>}</div>
                  <p className="text-sm">{withCode(v.idea)}</p>
                  {!v.fits ? <Message kind="warning">Its change does not fit into your file, so it could not be tried.</Message> : v.edits.map((e, n) => <pre key={n} className={`${box} max-h-72`}><span className="text-danger line-through">{e.find}</span>{'\n'}<span className="text-good">{e.replace || '(removed)'}</span></pre>)}
                  {r && <details className="text-sm"><summary className="link min-h-11 cursor-pointer content-center">Each test</summary><Cases cases={saved.cases} run={r} /></details>}
                </li>
              );
            })}
          </ul>
          {saved.failed.length > 0 && <p className="text-sm text-muted">Did not answer: {saved.failed.map(modelName).join(', ')}.</p>}
          <By model={saved.model}> That is about the tests: check that they ask for the right thing.</By>
        </>
      )}
    </div>
  );
}

// ── an honest note ──────────────────────────────────────────────────────────
export function UseStatement({ review, saveTool }: ToolProps) {
  const saved = savedOf(review, 'statement');
  const [text, setText] = useState(saved?.text ?? '');
  const { busy, error, run } = useAsk();
  return (
    <div className={`grid flex-1 gap-5 ${saved ? 'xl:grid-cols-2' : ''}`}>
      <Tool title="How did you use AI?" about="Many colleges ask for a note about this. Say it in your own words, also what you are unsure about, and you get a clear statement to hand in. It never makes your use of AI sound smaller than you say it was.">
        <TextBox label="What you used and for what" value={text} max={4000} rows={9} placeholder="ChatGPT wrote the first version of the login. I changed the part that checks the password and wrote the tests myself…" onChange={setText} />
        <AskButton busy={busy} disabled={text.trim().length < 20} error={error} onClick={() => run(async () => saveTool('statement', '', await ask(review.id, 'statement', { text })))}>{saved ? 'Write it again' : 'Write the statement'}</AskButton>
      </Tool>
      {saved && (
        <Tool title="Your statement" about="Read it before you hand it in: you sign for it, not the AI.">
          <Prose text={saved.statement} className="max-w-[80ch]" />
          <div><CopyButton key={saved.createdAt} text={saved.statement} /></div>
          <Bullets title="A teacher may still ask" list={saved.unclear} />
          <Bullets title="What CodeVerity itself did for this code" list={saved.facts} />
          <By model={saved.model} />
        </Tool>
      )}
    </div>
  );
}
