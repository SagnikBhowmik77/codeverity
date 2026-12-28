'use client';

import { useEffect, useState } from 'react';
import { MentorAsk } from '@/components/MentorAsk';
import { Loading, Message } from '@/components/ui';
import type { Review, SavedFinding } from '@/lib/api';
import { addCards, askTool, BANDS, bandOf, getAccuracy, getConnections, getTasks, getTwins, makeTicket, sayOutcome, setTask, shareTwin, type Accuracy, type Connection, type Task, type Tools, type Twin } from '@/lib/tools';
import { Chat } from './Discuss';
import { box, By, type SaveTool } from './parts';
import { AskButton, useAsk, withCode } from './shared';

// The same for every finding, so it is fetched once.
let accuracy: Promise<Accuracy | null> | null = null;
const loadAccuracy = () => (accuracy ??= getAccuracy().catch(() => { accuracy = null; return null; }));
let links: Promise<Connection[]> | null = null;
const loadLinks = () => (links ??= getConnections().then((r) => r.connections.filter((c) => c.kind === 'jira' || c.kind === 'linear'), () => { links = null; return []; }));
const tasks = new Map<string, ReturnType<typeof getTasks>>();

const ENOUGH = 5;
// How often findings like this one turned out to be right. Nothing is said before there are enough.
export function Record({ finding }: { finding: SavedFinding }) {
  const [data, setData] = useState<Accuracy | null>(null);
  useEffect(() => { let on = true; void loadAccuracy().then((d) => { if (on) setData(d); }); return () => { on = false; }; }, []);
  if (!data) return null;
  const band = bandOf(finding);
  const row = data.people.find((p) => p.band === band);
  return (
    <p className="text-muted">
      {row && row.total >= ENOUGH ? <>Findings from {BANDS[band]} held up <b className="font-semibold text-ink">{row.held} of {row.total}</b> times so far.</> : <>Too few people have judged findings like this one to say how often they are right.</>} <a href="/accuracy" className="link">How this is counted</a>
    </p>
  );
}

type Open = 'dispute' | 'basics' | 'attack' | 'twin' | 'chat' | 'task' | 'mentor' | null;
type Props = { review: Review; finding: SavedFinding; team: boolean; saveTool: SaveTool; onDismissed: () => void };

export function FindingTools({ review, finding, team, saveTool, onDismissed }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [card, setCard] = useState<string | null>(null);
  const { busy, error, run } = useAsk();
  const own = review.access === 'own';
  const tools = review.ai?.learn?.tools;
  const toggle = (name: Exclude<Open, null>, label: string) => <button type="button" aria-expanded={open === name} className={`min-h-11 rounded-lg border px-3 text-sm font-medium sm:min-h-9 ${open === name ? 'border-ink bg-sunken' : 'border-line hover:border-muted'}`} onClick={() => setOpen(open === name ? null : name)}>{label}</button>;
  const ai = Boolean(review.ai && own);
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap gap-2">
        {ai && toggle('chat', 'Ask about it')}
        {ai && toggle('basics', 'What do I need to know first?')}
        {ai && finding.source === 'ai' && toggle('dispute', 'I disagree')}
        {ai && finding.category === 'security' && toggle('attack', 'How could it be abused?')}
        {own && toggle('twin', 'Same mistake, fixed')}
        {team && toggle('task', 'Who fixes it?')}
        {own && toggle('mentor', 'Ask a mentor')}
      </div>
      {open === 'chat' && <Chat review={review} saveTool={saveTool} findingId={finding.id} />}
      {open === 'basics' && <Basics review={review} finding={finding} saveTool={saveTool} saved={tools?.prerequisites?.[finding.id] as Tools['prerequisites'] | undefined} />}
      {open === 'dispute' && <Dispute review={review} finding={finding} saveTool={saveTool} saved={tools?.dispute?.[finding.id] as Tools['dispute'] | undefined} onDismissed={onDismissed} />}
      {open === 'attack' && <Attack review={review} finding={finding} saveTool={saveTool} saved={tools?.attack?.[finding.id] as Tools['attack'] | undefined} />}
      {open === 'twin' && <Twins review={review} finding={finding} />}
      {open === 'mentor' && <MentorAsk reviewId={review.id} findingId={finding.id} language={review.files.find((f) => f.fileName === finding.fileName)?.language} />}
      {open === 'task' && <TaskForm review={review} finding={finding} />}
      {own && (
        <div className="flex flex-wrap items-center gap-2">
          {said ? <p role="status" className="min-h-11 content-center font-medium text-good sm:min-h-9">{said}</p> : (
            <>
              <button type="button" className="link min-h-11 sm:min-h-9" disabled={busy} onClick={() => run(async () => { await sayOutcome(review.id, finding.id, true, 'judged'); setSaid('Thank you. It counts towards how often CodeVerity is right.'); })}>This is right</button>
              <span className="text-muted" aria-hidden="true">·</span>
              <button type="button" className="link min-h-11 sm:min-h-9" disabled={busy} onClick={() => run(async () => { await sayOutcome(review.id, finding.id, false, 'judged'); setSaid('Thank you. It counts as a miss for CodeVerity.'); })}>This is wrong</button>
              {finding.evidence && !card && <span className="text-muted" aria-hidden="true">·</span>}
            </>
          )}
          {finding.evidence && (card ? <p role="status" className="min-h-11 content-center font-medium text-good sm:min-h-9">{card}</p> : <button type="button" className="link min-h-11 sm:min-h-9" disabled={busy} onClick={() => run(async () => { setCard((await addCards(review.id, [finding.id])) ? 'Added. You find it under Learn when it is time.' : 'It is already in your revision cards.'); })}>Revise it later</button>)}
        </div>
      )}
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

type Part<N extends keyof Tools> = { review: Review; finding: SavedFinding; saveTool: SaveTool; saved?: Tools[N] };
const inner = 'flex flex-col items-start gap-3 rounded-lg border border-line p-3';

function Basics({ review, finding, saveTool, saved }: Part<'prerequisites'>) {
  const { busy, error, run } = useAsk();
  if (!saved) return <div className={inner}><p className="text-muted">The ideas you need to understand this finding, each with one question to test yourself.</p><AskButton quiet busy={busy} error={error} onClick={() => run(async () => saveTool('prerequisites', finding.id, await askTool(review.id, 'prerequisites', { findingId: finding.id })))}>Show me the basics</AskButton></div>;
  return (
    <div className={inner}>
      <ol className="flex flex-col gap-4">{saved.concepts.map((c, i) => <li key={i}><p className="font-semibold">{i + 1}. {withCode(c.name)}</p><p>{withCode(c.what)}</p><p className="text-muted">{withCode(c.why)}</p><details className="mt-1"><summary className="min-h-11 cursor-pointer py-2 font-medium sm:min-h-0">{withCode(c.question)}</summary><p>{withCode(c.answer)}</p></details></li>)}</ol>
      <By model={saved.model} />
    </div>
  );
}

const VERDICT = { stands: ['It stands by the finding.', 'text-ink'], withdrawn: ['You were right. It took the finding back.', 'text-good'], partly: ['You are partly right.', 'text-warn'] } as const;
function Dispute({ review, finding, saveTool, saved, onDismissed }: Part<'dispute'> & { onDismissed: () => void }) {
  const [reason, setReason] = useState('');
  const { busy, error, run } = useAsk();
  const send = () => run(async () => { const r = await askTool(review.id, 'dispute', { findingId: finding.id, reason }); saveTool('dispute', finding.id, r); setReason(''); if (r.verdict === 'withdrawn') onDismissed(); });
  return (
    <form className={inner} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {saved && <div className="flex flex-col gap-1"><p className="text-muted">You said: {saved.reason}</p><p className={`font-semibold ${VERDICT[saved.verdict][1]}`}>{VERDICT[saved.verdict][0]}</p><p>{withCode(saved.answer)}</p>{saved.input && <pre className={box}>{saved.input}</pre>}</div>}
      <label className="flex w-full flex-col gap-1.5 font-medium">{saved ? 'Anything to add?' : 'Why is it wrong?'}<textarea className="input min-h-24 font-normal" required minLength={5} maxLength={1500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <p className="text-muted">The AI has to defend the finding with an example, or take it back. A finding it takes back is dismissed.</p>
      <AskButton quiet submit busy={busy} error={error} disabled={reason.trim().length < 5}>Send</AskButton>
    </form>
  );
}

function Attack({ review, finding, saveTool, saved }: Part<'attack'>) {
  const { busy, error, run } = useAsk();
  if (!saved) return <div className={inner}><p className="text-muted">What somebody with bad intentions could do with this hole, step by step and in words, so you see why it matters. It gives no ready-made attack.</p><AskButton quiet busy={busy} error={error} onClick={() => run(async () => saveTool('attack', finding.id, await askTool(review.id, 'attack', { findingId: finding.id })))}>Tell me the story</AskButton></div>;
  return (
    <div className={inner}>
      {!saved.possible && <p className="font-semibold text-good">It cannot really be abused as the code stands.</p>}
      {saved.who && <p><b className="font-semibold">Who.</b> {withCode(saved.who)}</p>}
      {saved.steps.length > 0 && <ol className="list-decimal pl-5">{saved.steps.map((s, i) => <li key={i}>{withCode(s)}</li>)}</ol>}
      {saved.harm && <p><b className="font-semibold">The damage.</b> {withCode(saved.harm)}</p>}
      <p><b className="font-semibold">What stops it.</b> {withCode(saved.stop)}</p>
      <By model={saved.model} />
    </div>
  );
}

function Twins({ review, finding }: { review: Review; finding: SavedFinding }) {
  const [data, setData] = useState<{ mine: boolean; twins: Twin[] } | null>(null);
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setData(await getTwins(review.id, finding.id))); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [review.id, finding.id]);
  const fix = finding.fix?.status === 'checked' ? finding.fix : null;
  return (
    <div className={inner}>
      {!data && !error && <p role="status" className="text-muted">Looking for somebody with the same mistake…</p>}
      {data && !data.twins.length && <p>Nobody has shared a mistake like this one yet.</p>}
      {data?.twins.map((t) => <div key={t.id} className="w-full min-w-0"><p className="font-medium">{withCode(t.issue)}</p><p className="mt-1 text-muted">Somebody wrote</p><pre className={box}>{t.before}</pre><p className="mt-1 text-muted">and changed it to</p><pre className={box}>{t.after || '(removed)'}</pre></div>)}
      {data && fix && !data.mine && !asking && <button type="button" className="link min-h-11 text-left" onClick={() => setAsking(true)}>Share my mistake, so it helps somebody else</button>}
      {asking && fix && <><p>Exactly this would be shown to others, without your name:</p><pre className={`${box} w-full`}>{fix.edits.map((e) => `${e.find}\n→\n${e.replace || '(removed)'}`).join('\n\n')}</pre><div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => { await shareTwin(review.id, finding.id, true); setData({ ...data!, mine: true }); setAsking(false); })}>Share it</button><button type="button" className="btn-quiet" onClick={() => setAsking(false)}>Do not share</button></div></>}
      {data?.mine && <p>You share this one. <button type="button" className="link min-h-11" disabled={busy} onClick={() => run(async () => { await shareTwin(review.id, finding.id, false); setData({ ...data, mine: false }); })}>Stop sharing</button></p>}
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

export const TASK_STATUS = { todo: 'To do', doing: 'Being fixed', done: 'Done' };
function TaskForm({ review, finding }: { review: Review; finding: SavedFinding }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getTasks>> | null>(null);
  const [task, setLocal] = useState<Pick<Task, 'assigneeId' | 'dueOn' | 'status' | 'ticket'>>({ assigneeId: null, dueOn: null, status: 'todo', ticket: '' });
  const [trackers, setTrackers] = useState<Connection[]>([]);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsk();
  useEffect(() => {
    if (!tasks.has(review.id)) tasks.set(review.id, getTasks(review.id));
    void run(async () => {
      try { const d = await tasks.get(review.id)!; setData(d); const t = d.tasks.find((x) => x.findingId === finding.id); if (t) setLocal(t); } catch (err) { tasks.delete(review.id); throw err; }
    });
    void loadLinks().then(setTrackers);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.id, finding.id]);
  if (!data) return error ? <Message kind="error">{error}</Message> : <Loading>Loading…</Loading>;
  const change = (patch: Partial<typeof task>) => { setLocal({ ...task, ...patch }); setSaved(false); };
  return (
    <form className={inner} onSubmit={(e) => { e.preventDefault(); void run(async () => { await setTask(review.id, finding.id, { assigneeId: task.assigneeId, dueOn: task.dueOn, status: task.status }); tasks.delete(review.id); setSaved(true); }); }}>
      <div className="grid w-full gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 font-medium sm:col-span-2">Person<select className="input font-normal" value={task.assigneeId ?? ''} onChange={(e) => change({ assigneeId: e.target.value || null })}><option value="">Nobody yet</option>{data.people.map((p) => <option key={p.id} value={p.id}>{p.name || 'Someone without a name'}</option>)}</select></label>
        <label className="flex flex-col gap-1.5 font-medium">Due<input type="date" className="input font-normal" value={task.dueOn ?? ''} onChange={(e) => change({ dueOn: e.target.value || null })} /></label>
        <label className="flex flex-col gap-1.5 font-medium">Status<select className="input font-normal" value={task.status} onChange={(e) => change({ status: e.target.value as Task['status'] })}>{Object.entries(TASK_STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>Save</button>
        {task.ticket ? <a className="link min-h-11 content-center" href={task.ticket} target="_blank" rel="noreferrer">Open the ticket</a>
          : trackers.map((c) => <button key={c.id} type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { const url = await makeTicket(c.id, review.id, finding.id); tasks.delete(review.id); setLocal({ ...task, ticket: url }); })}>Make a {c.kind === 'jira' ? 'Jira' : 'Linear'} ticket</button>)}
        {saved && <p role="status" className="font-medium text-good">Saved</p>}
      </div>
      {error && <Message kind="error">{error}</Message>}
    </form>
  );
}
