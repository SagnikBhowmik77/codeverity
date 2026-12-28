'use client';

import { useEffect, useState } from 'react';
import { Ahead, Message } from '@/components/ui';
import { formatDate } from '@/lib/api';
import { getPlans, makePlan, removePlan, tickPlan, type AnyPlan, type EdgeList, type PlanCheck, type TaskList } from '@/lib/fourth';
import { Bullets, TextBox, Tool } from './review/AiCode';
import { By } from './review/parts';
import { AskButton, CopyButton, Prose, useAsk, withCode } from './review/shared';

type Kind = AnyPlan['kind'];
const TEXT: Record<Kind, { title: string; about: string; label: string; placeholder: string; go: string; saved: string }> = {
  plan: { title: 'Check your plan before you write code', about: 'Describe in your own words how you want to build it. Changing a sentence now is much cheaper than changing a program later.', label: 'Your plan', placeholder: 'I want to build a library system. Books and members are in two lists. When somebody borrows a book, I take it out of the list…', go: 'Check my plan', saved: 'Your plans' },
  tasks: { title: 'Turn a brief into a checklist', about: 'Paste what you were asked to build. You get tasks in the order you can do them, each with the words it comes from.', label: 'The brief', placeholder: 'Build a web app where students can sign up for courses. Teachers can…', go: 'Make the checklist', saved: 'Your checklists' },
  edges: { title: 'Tricky inputs to think of first', about: 'Describe a function or a feature you are about to write. You get the inputs that a first version usually gets wrong.', label: 'What it should do', placeholder: 'A function that takes a list of marks and gives back the average, rounded to one decimal.', go: 'Find tricky inputs', saved: 'Your lists' },
};
const AHEAD: Record<Kind, { art: 'review' | 'cards' | 'broken'; title: string; steps: string[] }> = {
  plan: { art: 'review', title: 'What you get', steps: ['A verdict: start, fix a few things first, or think again', 'The weak points, each with your own words next to it', 'A list you can tick off while you build'] },
  tasks: { art: 'cards', title: 'What you get', steps: ['The tasks in the order you can do them', 'For each one, how long it may take and when it is finished', 'The words of the brief it comes from'] },
  edges: { art: 'broken', title: 'What you get', steps: ['Inputs such as nothing at all, a very large one or the wrong kind', 'What should happen for each', 'A list you can tick off as you handle them'] },
};
const READY = { go: ['You can start', 'text-good'], fix_first: ['Fix a few things first', 'text-warn'], rethink: ['Think again before you start', 'text-danger'] } as const;
const WEIGHT = { must: ['Must', 'text-danger'], should: ['Should', 'text-warn'], could: ['Could', 'text-muted'] } as const;
const SIZES: Record<string, string> = { small: 'under an hour', medium: 'up to a day', large: 'more than a day' };
const KINDS: Record<string, string> = { empty: 'Nothing', limit: 'At the limit', wrong: 'Wrong kind', text: 'Text', time: 'Time', order: 'Order', size: 'Very large', other: 'Other' };
const Quote = ({ children }: { children: string }) => (children ? <p className="break-words text-sm text-muted">“{children}”</p> : null);

export function Planner({ kind }: { kind: Kind }) {
  const t = TEXT[kind];
  const [text, setText] = useState('');
  const [all, setAll] = useState<AnyPlan[]>([]);
  const [shown, setShown] = useState<AnyPlan | null>(null);
  const { busy, error, run } = useAsk();
  const other = useAsk();
  useEffect(() => { getPlans().then((p) => setAll(p.filter((x) => x.kind === kind)), () => {}); }, [kind]);
  const ask = () => run(async () => { const p = await makePlan(kind, text); setShown(p); if (p.id) setAll((list) => [p, ...list]); });
  const open = (p: AnyPlan) => { setShown(p); setText(p.text); };
  function tick(n: number) {
    if (!shown) return;
    const ticked = shown.ticked.includes(n) ? shown.ticked.filter((x) => x !== n) : [...shown.ticked, n];
    const now = { ...shown, ticked } as AnyPlan;
    setShown(now);
    setAll(all.map((p) => (p.id === now.id ? now : p)));
    if (now.id) void other.run(() => tickPlan(now.id!, ticked).then(() => {}));
  }
  return (
    <div className="grid flex-1 content-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] xl:content-stretch">
      <div className="flex min-w-0 flex-col gap-5">
        <Tool title={t.title} about={t.about}>
          <TextBox label={t.label} value={text} max={20_000} rows={12} placeholder={t.placeholder} onChange={setText} />
          <AskButton busy={busy} disabled={text.trim().length < 30} error={error} onClick={ask}>{t.go}</AskButton>
          <p className="text-sm text-muted">The text is sent to the AI. Leave out names and passwords.</p>
        </Tool>
        {all.length > 0 && <section className="panel min-w-0"><h2 className="font-semibold">{t.saved}</h2><ul className="mt-2 max-h-80 divide-y divide-line overflow-y-auto">{all.map((p) => <li key={p.id}><button type="button" aria-current={p.id === shown?.id || undefined} onClick={() => open(p)} className={`min-h-11 w-full py-2 text-left text-sm ${p.id === shown?.id ? 'text-good' : 'hover:text-accent'}`}><span className="block truncate font-medium">{p.title}</span><span className="text-muted">{formatDate(p.createdAt)}{p.kind !== 'plan' && ` · ${p.ticked.length} of ${p.kind === 'tasks' ? p.groups.reduce((n, g) => n + g.tasks.length, 0) : p.cases.length} done`}</span></button></li>)}</ul></section>}
      </div>
      {!shown ? <Ahead {...AHEAD[kind]} /> : (
        <section className="panel flex min-w-0 flex-col gap-5" aria-label="Answer">
          <div className="flex flex-wrap items-start justify-between gap-3"><h2 className="min-w-0 break-words text-xl font-semibold">{shown.title}</h2>
            <div className="flex flex-wrap gap-2"><CopyButton key={shown.id} text={asText(shown)} label="Copy as text" />{shown.id && <button type="button" className="btn-quiet" disabled={other.busy} onClick={() => other.run(async () => { await removePlan(shown.id!); setAll(all.filter((p) => p.id !== shown.id)); setShown(null); })}>Delete</button>}</div>
          </div>
          {!shown.id && <Message kind="warning">This answer could not be saved, so copy it before you leave the page.</Message>}
          {other.error && <Message kind="error">{other.error}</Message>}
          {shown.kind === 'plan' ? <Plan p={shown} /> : shown.kind === 'tasks' ? <Tasks p={shown} onTick={tick} /> : <Edges p={shown} onTick={tick} />}
          <By model={shown.model} />
        </section>
      )}
    </div>
  );
}

function Plan({ p }: { p: PlanCheck }) {
  const order = { must: 0, should: 1, could: 2 };
  return (
    <>
      <div><p className={`text-lg font-semibold ${READY[p.ready][1]}`}>{READY[p.ready][0]}</p><Prose text={p.summary} className="mt-1 max-w-[90ch]" /></div>
      {p.points.length > 0 && <ul className="divide-y divide-line border-y border-line">{[...p.points].sort((a, b) => order[a.weight] - order[b.weight]).map((x, i) => <li key={i} className="flex flex-col gap-1.5 py-4"><p className="flex justify-between gap-3"><b className="min-w-0 break-words font-medium">{withCode(x.problem)}</b><span className={`text-sm font-medium ${WEIGHT[x.weight][1]}`}>{WEIGHT[x.weight][0]}</span></p>{x.quote ? <Quote>{x.quote}</Quote> : <p className="text-sm text-muted">Your plan does not mention this.</p>}<p className="text-sm">{withCode(x.why)}</p><p className="text-sm"><b className="font-semibold">Better.</b> {withCode(x.better)}</p></li>)}</ul>}
      {p.simpler && <div className="rounded-lg border border-line p-4"><h3 className="font-medium">A simpler way</h3><Prose text={p.simpler} className="mt-1 text-sm" /></div>}
      <div className="grid gap-5 lg:grid-cols-2"><Bullets title="Already good" list={p.good} /><Bullets title="Answer these before you start" list={p.questions} /></div>
      {p.steps.length > 0 && <div><h3 className="font-medium">Build it in this order</h3><ol className="mt-1.5 max-w-[90ch] list-decimal space-y-1 pl-5 text-sm">{p.steps.map((s, i) => <li key={i}>{withCode(s)}</li>)}</ol></div>}
    </>
  );
}

const Tick = ({ on, onChange, children }: { on: boolean; onChange: () => void; children: React.ReactNode }) => <label className="flex min-h-11 cursor-pointer items-start gap-3 py-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={on} onChange={onChange} /><span className={`flex min-w-0 flex-1 flex-col gap-1 ${on ? 'opacity-60' : ''}`}>{children}</span></label>;
function Bar({ done, all }: { done: number; all: number }) {
  return <div><p role="status" className="font-medium">{done} of {all} done</p><div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-sunken"><div className="h-full rounded-full bg-data" style={{ width: `${(done / all) * 100}%` }} /></div></div>;
}
function Tasks({ p, onTick }: { p: TaskList; onTick: (n: number) => void }) {
  let n = -1;
  return (
    <>
      <Bar done={p.ticked.length} all={p.groups.reduce((k, g) => k + g.tasks.length, 0)} />
      {p.unclear.length > 0 && <div className="rounded-lg border border-line p-4 text-sm"><h3 className="font-medium text-warn">Ask before you start</h3><ul className="mt-2 flex flex-col gap-2">{p.unclear.map((u, i) => <li key={i}><p>{withCode(u.question)}</p><Quote>{u.quote}</Quote></li>)}</ul></div>}
      {p.groups.map((g, i) => <div key={i}><h3 className="font-semibold">{g.title}</h3><ul className="mt-1 divide-y divide-line border-y border-line">{g.tasks.map((x) => { n += 1; const at = n; return <li key={at}><Tick on={p.ticked.includes(at)} onChange={() => onTick(at)}><span className="flex flex-wrap justify-between gap-x-4"><b className={`min-w-0 break-words font-medium ${p.ticked.includes(at) ? 'line-through' : ''}`}>{withCode(x.text)}</b><span className="text-muted">{SIZES[x.size] ?? x.size}</span></span>{x.done && <span>Finished when: {withCode(x.done)}</span>}<Quote>{x.quote}</Quote></Tick></li>; })}</ul></div>)}
    </>
  );
}
function Edges({ p, onTick }: { p: EdgeList; onTick: (n: number) => void }) {
  return (
    <>
      <Bar done={p.ticked.length} all={p.cases.length} />
      {p.first && <p className="max-w-[90ch]"><b className="font-semibold">Start with this.</b> {withCode(p.first)}</p>}
      <ul className="divide-y divide-line border-y border-line">{p.cases.map((c, i) => <li key={i}><Tick on={p.ticked.includes(i)} onChange={() => onTick(i)}><span className="flex flex-wrap items-baseline justify-between gap-x-4"><code className="break-all rounded bg-sunken px-1.5 py-0.5 font-mono font-medium">{c.input.replace(/^`|`$/g, '')}</code><span className="text-muted">{KINDS[c.kind] ?? c.kind}{c.risk === 'rare' && ' · rare'}</span></span><span>{withCode(c.why)}</span><span className="text-muted">Should: {withCode(c.expect)}</span></Tick></li>)}</ul>
    </>
  );
}

function asText(p: AnyPlan): string {
  const box = (n: number) => (p.ticked.includes(n) ? '[x]' : '[ ]');
  if (p.kind === 'edges') return [p.title, '', p.first, '', ...p.cases.map((c, i) => `- ${box(i)} ${c.input}: ${c.why} Should: ${c.expect}`)].join('\n');
  if (p.kind === 'plan') return [p.title, '', READY[p.ready][0], p.summary, '', ...p.points.map((x) => `- ${WEIGHT[x.weight][0]}: ${x.problem} ${x.better}`), '', ...p.questions.map((q) => `? ${q}`), '', ...p.steps.map((s, i) => `${i + 1}. ${s}`), ...(p.simpler ? ['', `Simpler: ${p.simpler}`] : [])].join('\n');
  let n = -1;
  return [p.title, ...p.groups.flatMap((g) => ['', `## ${g.title}`, ...g.tasks.map((x) => { n += 1; return `- ${box(n)} ${x.text} (${SIZES[x.size] ?? x.size})`; })]), ...(p.unclear.length ? ['', '## Ask first', ...p.unclear.map((u) => `- ${u.question}`)] : [])].join('\n');
}
