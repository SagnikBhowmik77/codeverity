'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/Link';
import { Empty, Loading as Bones, Message } from '@/components/ui';
import { formatDate, getReviews, type ReviewSummary } from '@/lib/api';
import { isProgram, LANGUAGE_IDS, LANGUAGES, type Language } from '@/lib/files';
import {
  answerAsk, askPeers, beMentor, getExchange, getHunt, getMentors, getPeerCode, getStarter, peerStep, ratePeer, sendPeerReview, stopMentor, tryHunt, withdrawAsk,
  type Exchange as ExchangeData, type Hunt as HuntData, type MentorAsk, type Mentors as MentorData, type PeerAnswer, type PeerNote, type Starter as StarterData,
} from '@/lib/third';
import { TextBox, Tool } from './review/AiCode';
import { CodeLines } from './review/parts';
import { Prose, useAsk, withCode } from './review/shared';

const Loading = ({ error }: { error: string | null }) => (error ? <Message kind="error">{error}</Message> : <Bones shape="cards">Loading…</Bones>);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const languagesOf = (list: Language[]) => list.map((l) => LANGUAGES[l]?.label ?? l).join(', ');
// Loads once, and again whenever something was changed.
function useLoaded<T>(get: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => { try { setData(await get()); setError(null); } catch (err) { setError((err as Error).message); } }, [get]);
  useEffect(() => { void load(); }, [load]);
  return { data, setData, error, load };
}

// ── reviews in exchange ─────────────────────────────────────────────────────
export function PeerExchange() {
  const { data, error, load } = useLoaded(getExchange);
  if (!data) return <Loading error={error} />;
  return data.inHand ? <WriteReview id={data.inHand.id} onDone={load} /> : <Market data={data} onChange={load} />;
}
function Market({ data, onChange }: { data: ExchangeData; onChange: () => Promise<void> }) {
  const [reviews, setReviews] = useState<ReviewSummary[]>([]);
  const [chosen, setChosen] = useState('');
  const [ask, setAsk] = useState('');
  const { busy, error, run } = useAsk();
  const waiting = data.mine.some((p) => p.status !== 'done');
  useEffect(() => { getReviews().then((all) => setReviews(all.filter((r) => r.status === 'done' && !r.project.teamId)), () => {}); }, []);
  const does = (work: Promise<unknown>) => run(async () => { try { await work; } finally { await onChange(); } });
  return (
    <div className="flex flex-1 flex-col gap-5">
      {error && <Message kind="error">{error}</Message>}
      <div className="grid flex-1 gap-5 xl:grid-cols-2">
        <Tool title="Get a review from a person" about="Somebody you do not know reads your code and writes to you. Nobody sees a name on either side. Take names, keys and anything private out of the code first: the other person sees all of it.">
          <p className="text-sm"><b className="text-2xl font-semibold tabular-nums">{data.credits}</b> {data.credits === 1 ? 'review' : 'reviews'} to spend. <span className="text-muted">You start with one, and each review you write earns one.</span></p>
          {waiting ? <p className="text-sm font-medium">You are waiting for a review. It appears below.</p> : data.credits < 1 ? <p className="text-sm font-medium">Write a review for somebody first.</p> : reviews.length ? (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void does(askPeers(chosen, ask)); }}>
              <label className="flex flex-col gap-1.5 text-sm font-medium">Which code<select required className="input font-normal" value={chosen} onChange={(e) => setChosen(e.target.value)}><option value="">Choose one of your reviews</option>{reviews.map((r) => <option key={r.id} value={r.id}>{r.project.name}, {formatDate(r.createdAt)}</option>)}</select></label>
              <TextBox label="What should they look at? (optional)" value={ask} max={300} rows={2} placeholder="Is the part that saves the marks easy to follow?" onChange={setAsk} />
              <div><button type="submit" className="btn-primary" disabled={busy || !chosen}>Ask for a review</button></div>
            </form>
          ) : <p className="text-sm">Submit some code first. Code of a team or a class cannot be used here. <Link className="link" href="/new">New review</Link></p>}
        </Tool>
        <Tool title="Review for somebody" about="You have three days once you start, and one at a time. Reading code of others is one of the fastest ways to get better at writing your own.">
          {data.open.length ? (
            <ul className="divide-y divide-line border-y border-line text-sm">{data.open.map((p) => <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="font-medium">{languagesOf(p.languages)}, {p.lines} lines in {p.files} {p.files === 1 ? 'file' : 'files'}</p>{p.ask && <p className="break-words">“{p.ask}”</p>}<p className="text-muted">{formatDate(p.createdAt)}</p></div><button type="button" className="btn-quiet" disabled={busy} onClick={() => does(peerStep(p.id, 'take'))}>Review it</button></li>)}</ul>
          ) : <Empty art="people" title="Nobody is waiting right now">When somebody asks for a review, their code shows up here for you to take.</Empty>}
          {data.gave.length > 0 && <p className="text-sm text-muted">You have written {data.gave.length} {data.gave.length === 1 ? 'review' : 'reviews'}. {data.gave.filter((g) => g.useful).length} {data.gave.filter((g) => g.useful).length === 1 ? 'was' : 'were'} called useful.</p>}
        </Tool>
      </div>
      {data.mine.length > 0 && (
        <section className="flex flex-1 flex-col gap-3">
          <h2 className="text-xl font-semibold">What you asked for</h2>
          <ul className="grid gap-5 xl:grid-cols-2 xl:[&>li:only-child]:col-span-2">
            {data.mine.map((p) => (
              <li key={p.id} className="panel flex min-w-0 flex-col gap-3 text-sm">
                <p className="flex flex-wrap justify-between gap-2"><Link className="link" href={`/reviews/${p.reviewId}`}>{reviews.find((r) => r.id === p.reviewId)?.project.name ?? 'Your code'}</Link><span className="font-medium">{{ open: 'Waiting for somebody', taken: 'Somebody is reading it', done: 'Answered' }[p.status]}</span></p>
                {p.ask && <p className="text-muted">You asked: “{p.ask}”</p>}
                {p.answer && <PeerText answer={p.answer} reviewId={p.reviewId} />}
                {p.status === 'open' && <div><button type="button" className="btn-quiet" disabled={busy} onClick={() => does(withdrawAsk(p.id))}>Take it back</button></div>}
                {p.answer && p.useful === null && <div className="flex flex-wrap items-center gap-2"><span>Was this useful?</span><button type="button" className="btn-quiet" disabled={busy} onClick={() => does(ratePeer(p.id, true))}>Yes</button><button type="button" className="btn-quiet" disabled={busy} onClick={() => does(ratePeer(p.id, false))}>No, a waste of time</button></div>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
function PeerText({ answer: a, reviewId }: { answer: PeerAnswer; reviewId?: string }) {
  return (
    <>
      <div><h3 className="font-medium">Good</h3><Prose text={a.good} /></div>
      <div><h3 className="font-medium">Could be better</h3><Prose text={a.better} /></div>
      <ul className="divide-y divide-line border-y border-line">{a.notes.map((n, i) => <li key={i} className="py-2"><span className="break-all font-mono text-muted">{n.fileName}:{n.line}</span><p className="break-words">{n.text}</p></li>)}</ul>
      {reviewId && <p className="text-muted">Written by a person you do not know. Think about each point before you follow it.</p>}
    </>
  );
}

function WriteReview({ id, onDone }: { id: string; onDone: () => Promise<void> }) {
  const KEY = `cv_peer_${id}`;
  const [work, setWork] = useState<Awaited<ReturnType<typeof getPeerCode>> | null>(null);
  const [fileName, setFileName] = useState('');
  const [line, setLine] = useState<number | null>(null);
  const [note, setNote] = useState('');
  // Kept in this browser until it is sent: nobody likes to write a review twice.
  const [draft, setDraft] = useState<PeerAnswer>(() => { try { const d = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (d && Array.isArray(d.notes)) return d; } catch { /* start fresh */ } return { good: '', better: '', notes: [] }; });
  const loading = useAsk();
  const { busy, error, run } = useAsk();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loading.run(async () => setWork(await getPeerCode(id))); }, [id]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* only for this page then */ } }, [KEY, draft]);
  const forget = () => { try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ } };
  if (!work) return <Loading error={loading.error} />;
  const file = work.files.find((f) => f.fileName === fileName) ?? work.files.find((f) => isProgram(f.language)) ?? work.files[0];
  const here = draft.notes.filter((n) => n.fileName === file.fileName);
  const add = (e: React.FormEvent) => { e.preventDefault(); setDraft({ ...draft, notes: [...draft.notes, { fileName: file.fileName, line: line!, text: note.trim() } satisfies PeerNote] }); setNote(''); setLine(null); };
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-semibold">You are reviewing this</h2>
        {work.ask && <p>They ask: “{work.ask}”</p>}
        <p className="text-sm text-muted">Choose a line to write a note about it. You have time until {when(work.until)}.</p>
        <div className="flex flex-wrap gap-1">{work.files.map((f) => <button key={f.fileName} type="button" aria-current={f === file || undefined} className={`min-h-11 max-w-full truncate rounded-lg px-3 font-mono text-sm ${f === file ? 'bg-sunken' : 'text-muted hover:text-ink'}`} onClick={() => { setFileName(f.fileName); setLine(null); }}>{f.fileName}{draft.notes.some((n) => n.fileName === f.fileName) && <span className="ml-2 text-good">{draft.notes.filter((n) => n.fileName === f.fileName).length}</span>}</button>)}</div>
        <CodeLines code={file.content} label={`Code of ${file.fileName}`} at={line} onLine={setLine} note={(n) => here.some((x) => x.line === n) && <span className="font-sans text-xs font-medium text-good">note</span>} className="h-[32rem] xl:h-auto xl:min-h-[32rem] xl:flex-1 xl:basis-0" />
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        {line !== null && <form className="panel flex flex-col gap-3" onSubmit={add}><TextBox label={`Note about line ${line}`} value={note} max={1000} rows={3} placeholder="What do you notice, and what would you do instead?" onChange={setNote} /><div className="flex gap-2"><button type="submit" className="btn-primary" disabled={note.trim().length < 10}>Add the note</button><button type="button" className="btn-quiet" onClick={() => setLine(null)}>Cancel</button></div></form>}
        <section className="panel flex flex-1 flex-col gap-4">
          <h2 className="font-semibold">Your review</h2>
          {draft.notes.length ? <ul className="divide-y divide-line border-y border-line text-sm">{draft.notes.map((n, i) => <li key={i} className="py-2"><p className="flex items-center justify-between gap-2"><span className="break-all font-mono text-muted">{n.fileName}:{n.line}</span><button type="button" className="link min-h-11 sm:min-h-0" onClick={() => setDraft({ ...draft, notes: draft.notes.filter((_, k) => k !== i) })}>Remove</button></p><p className="break-words">{n.text}</p></li>)}</ul> : <p className="text-sm text-muted">No notes yet. At least one is needed.</p>}
          <TextBox label="What is good about it" value={draft.good} max={1500} rows={3} onChange={(good) => setDraft({ ...draft, good })} />
          <TextBox label="What could be better, and how" value={draft.better} max={3000} rows={5} onChange={(better) => setDraft({ ...draft, better })} />
          <p className="text-sm text-muted">Write about the code, not about the person. They cannot see who you are.</p>
          {error && <Message kind="error">{error}</Message>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={busy || !draft.notes.length || draft.good.trim().length < 20 || draft.better.trim().length < 40} onClick={() => run(async () => { await sendPeerReview(id, { good: draft.good.trim(), better: draft.better.trim(), notes: draft.notes }); forget(); await onDone(); })}>Send the review</button>
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await peerStep(id, 'release'); forget(); await onDone(); })}>Leave it to somebody else</button>
          </div>
        </section>
      </div>
    </div>
  );
}

// ── mentors ─────────────────────────────────────────────────────────────────
const ASK_STATUS = { asked: 'Waiting for an answer', accepted: 'Accepted', declined: 'Cannot help this time', cancelled: 'Taken back' };
export function MentorBoard() {
  const { data, error, load } = useLoaded(getMentors);
  if (!data) return <Loading error={error} />;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="grid flex-1 gap-5 xl:grid-cols-2">
        <Tool title="People who help" about="To ask one of them, open a finding in a review and choose “Ask a mentor”. They see that finding, a few lines around it and your name, and nothing else of your code.">
          {data.mentors.length ? <ul className="divide-y divide-line border-y border-line text-sm">{data.mentors.map((m) => <li key={m.id} className="py-3"><b className="font-medium">{m.name}</b> <span className="text-muted">{languagesOf(m.languages)}</span><p className="mt-1 break-words">{m.about}</p></li>)}</ul> : <Empty art="people" title={data.me ? 'Nobody else offers help yet' : 'You could be the first'}>{data.me ? 'People who sign up to help are listed here.' : 'Nobody has offered to help yet.'}</Empty>}
        </Tool>
        <MentorForm key={JSON.stringify(data.me)} me={data.me} onSaved={load} />
      </div>
      {data.got.length > 0 && <section className="flex flex-col gap-3"><h2 className="text-xl font-semibold">Questions for you</h2><ul className="grid gap-5 xl:grid-cols-2 xl:[&>li:only-child]:col-span-2">{data.got.map((a) => <Question key={a.id} ask={a} toMe onChange={load} />)}</ul></section>}
      {data.asked.length > 0 && <section className="flex flex-1 flex-col gap-3"><h2 className="text-xl font-semibold">What you asked</h2><ul className="grid gap-5 xl:grid-cols-2 xl:[&>li:only-child]:col-span-2">{data.asked.map((a) => <Question key={a.id} ask={a} onChange={load} />)}</ul></section>}
    </div>
  );
}
function MentorForm({ me, onSaved }: { me: MentorData['me']; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState(me ?? { active: true, about: '', languages: [] as Language[] });
  const { busy, error, run } = useAsk();
  return (
    <Tool title={me ? 'You are a mentor' : 'Help others'} about="Your name and what you write here are shown to everybody who has an account. Questions come to your notifications, and you can say no to any of them.">
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await beMentor({ ...form, about: form.about.trim() }); await onSaved(); }); }}>
        <TextBox label="What you know and how you can help" value={form.about} max={500} rows={3} placeholder="Third-year student, two internships with Django. Happy to look at database code." onChange={(about) => setForm({ ...form, about })} />
        <fieldset><legend className="text-sm font-medium">Languages</legend><div className="mt-1.5 flex flex-wrap gap-2">{LANGUAGE_IDS.filter((l) => isProgram(l) || l === 'sql').map((l) => <label key={l} className="btn-quiet cursor-pointer has-[:checked]:border-ink has-[:checked]:bg-ink has-[:checked]:text-page has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent"><input type="checkbox" className="sr-only" checked={form.languages.includes(l)} onChange={(e) => setForm({ ...form, languages: e.target.checked ? [...form.languages, l] : form.languages.filter((x) => x !== l) })} />{LANGUAGES[l].label}</label>)}</div></fieldset>
        {me && <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 accent-[rgb(var(--accent))]" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} />I take new questions at the moment</label>}
        {error && <Message kind="error">{error}</Message>}
        <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy || form.about.trim().length < 30 || !form.languages.length}>{me ? 'Save' : 'Offer help'}</button>{me && <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await stopMentor(); await onSaved(); })}>Stop being a mentor</button>}</div>
      </form>
    </Tool>
  );
}
function Question({ ask: a, toMe, onChange }: { ask: MentorAsk; toMe?: boolean; onChange: () => Promise<void> }) {
  const [reply, setReply] = useState('');
  const [time, setTime] = useState(a.times.find((t) => Date.parse(t) > Date.now()) ?? '');
  const [link, setLink] = useState('');
  const { busy, error, run } = useAsk();
  const send = (body: Parameters<typeof answerAsk>[1]) => run(async () => { await answerAsk(a.id, body); await onChange(); });
  const f = a.finding;
  return (
    <li className="panel flex min-w-0 flex-col gap-3 text-sm">
      <p className="flex flex-wrap justify-between gap-2"><span>{toMe ? 'From' : 'To'} <b className="font-medium">{a.with}</b>, {formatDate(a.createdAt)}</span><span className="font-medium">{ASK_STATUS[a.status]}</span></p>
      <p className="break-words text-base font-medium">{withCode(f.issue)}</p>
      <p className="break-words">“{a.message}”</p>
      {f.code && <CodeLines code={f.code} first={f.firstLine} at={f.line} label={`${f.fileName}, around line ${f.line}`} className="max-h-80" />}
      {!toMe && a.reviewId && <p><Link className="link" href={`/reviews/${a.reviewId}`}>Open the review</Link></p>}
      {a.status === 'asked' && !toMe && <p className="text-muted">You suggested: {a.times.map(when).join(' · ')}</p>}
      {a.meetAt && <Message kind="success"><p>Meeting on <b className="font-medium">{when(a.meetAt)}</b></p>{a.link && <p><a className="link break-all" href={a.link} target="_blank" rel="noreferrer nofollow">{a.link}</a></p>}</Message>}
      {a.reply && <div><h3 className="font-medium">{toMe ? 'You wrote' : 'The answer'}</h3><Prose text={a.reply} /></div>}
      {toMe && a.status === 'asked' && (
        <div className="flex flex-col gap-3 border-t border-line pt-3">
          <TextBox label="Your answer. Often that is all it takes" value={reply} max={2000} rows={4} onChange={setReply} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 font-medium">Meet as well?<select className="input font-normal" value={time} onChange={(e) => setTime(e.target.value)}><option value="">No meeting, only my answer</option>{a.times.map((t) => <option key={t} value={t} disabled={Date.parse(t) < Date.now()}>{when(t)}</option>)}</select></label>
            {time && <label className="flex flex-col gap-1.5 font-medium">Link to the call (optional)<input type="url" className="input font-normal" maxLength={300} value={link} placeholder="https://meet.google.com/…" onChange={(e) => setLink(e.target.value)} /></label>}
          </div>
          <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={busy || (!time && reply.trim().length < 20)} onClick={() => send({ do: 'accept', meetAt: time || null, link: time ? link.trim() : '', reply: reply.trim() })}>{time ? 'Agree to meet' : 'Send the answer'}</button><button type="button" className="btn-quiet" disabled={busy} onClick={() => send({ do: 'decline', reply: reply.trim() })}>I cannot help this time</button></div>
        </div>
      )}
      {!toMe && (a.status === 'asked' || (a.status === 'accepted' && a.meetAt && Date.parse(a.meetAt) > Date.now())) && <div><button type="button" className="btn-quiet" disabled={busy} onClick={() => send({ do: 'cancel' })}>{a.status === 'asked' ? 'Take the question back' : 'Cancel the meeting'}</button></div>}
      {error && <Message kind="error">{error}</Message>}
    </li>
  );
}

// ── open source ─────────────────────────────────────────────────────────────
export function OpenSource() {
  const [data, setData] = useState<StarterData | null>(null);
  const [language, setLanguage] = useState<Language | undefined>();
  const { busy, error, run } = useAsk();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(async () => setData(await getStarter(language))); }, [language]);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Your first contribution" about="Open issues on GitHub that their maintainers marked as good for beginners, in the language you write most here. Only the language is sent to GitHub, nothing about you.">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-56">Language<select className="input font-normal" value={data?.language ?? ''} disabled={busy} onChange={(e) => setLanguage(e.target.value as Language)}>{!data && <option value="">…</option>}{LANGUAGE_IDS.filter(isProgram).map((l) => <option key={l} value={l}>{LANGUAGES[l].label}{data?.mine.includes(l) ? ', yours' : ''}</option>)}</select></label>
          {busy && <p role="status" className="min-h-11 content-center text-sm text-muted">Asking GitHub…</p>}
        </div>
        <ol className="max-w-[90ch] list-decimal space-y-1 pl-5 text-sm"><li>Read the issue and its comments. Is somebody on it already?</li><li>Write a comment: say that you would like to do it, and how.</li><li>Read CONTRIBUTING in the repository, and get it running on your computer.</li><li>Make one small change, check it here in the open-source style (Career, Company review), then open the pull request.</li></ol>
      </Tool>
      {error && <Message kind="error">{error}</Message>}
      {data && !busy && !data.issues.length && <p className="font-medium">GitHub has no such issues for {data.name} at the moment.</p>}
      {data && !busy && data.issues.length > 0 && (
        <>
          <ul className="grid gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">{data.issues.map((i) => <li key={i.url} className="panel flex min-w-0 flex-col gap-2 text-sm"><a href={i.url} target="_blank" rel="noreferrer" className="link break-words text-base">{i.title}</a><p className="break-all text-muted">{i.repo} · {formatDate(i.createdAt)} · {i.comments ? `${i.comments} ${i.comments === 1 ? 'comment' : 'comments'}` : 'no comments yet'}</p>{i.about && <p className="line-clamp-4 break-words">{i.about}</p>}<p className="mt-auto flex flex-wrap gap-1.5">{i.labels.map((l) => <span key={l} className="rounded bg-sunken px-2 py-0.5 text-xs">{l}</span>)}</p></li>)}</ul>
          <p className="text-sm text-muted">Read from GitHub at {when(data.readAt)}. CodeVerity has not checked these projects.</p>
        </>
      )}
    </div>
  );
}

// ── bug of the week ─────────────────────────────────────────────────────────
export function BugHunt() {
  const { data, setData, error: failed } = useLoaded<HuntData>(getHunt);
  const [line, setLine] = useState<number | null>(null);
  const { busy, error, run } = useAsk();
  if (!data) return <Loading error={failed} />;
  const { bug, answer } = data;
  const left = data.most - data.tries;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_28rem]">
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 className="text-lg font-semibold">{bug.title}</h2>
        <p className="max-w-[90ch]">{withCode(bug.story)}</p>
        <CodeLines code={bug.code.trimEnd()} label={`${LANGUAGES[bug.language].label} code with one bug`} at={answer ? null : line} onLine={answer ? undefined : setLine} tone={(n) => (answer?.line === n ? 'bg-data/15 font-semibold' : data.lines.includes(n) ? 'text-danger line-through' : '')} note={(n) => (answer?.line === n ? <span className="font-sans text-xs font-medium text-good">here</span> : data.lines.includes(n) && <span className="font-sans text-xs">not here</span>)} />
      </section>
      <div className="flex min-w-0 flex-col gap-5">
        <section className="panel flex flex-col gap-3">
          <h2 role="status" className="font-semibold">{data.solved ? `Found, at try ${data.tries}` : answer ? 'Not this time' : 'Which line is wrong?'}</h2>
          {!answer && <><p className="text-sm">Choose the one line that causes it. You have {left} {left === 1 ? 'try' : 'tries'} left.</p><div><button type="button" className="btn-primary" disabled={busy || line === null || data.lines.includes(line)} onClick={() => run(async () => { setData(await tryHunt(line!)); setLine(null); })}>{line === null ? 'Choose a line' : `It is line ${line}`}</button></div></>}
          {!answer && data.tries > 0 && <p className="text-sm font-medium text-danger">Line {data.lines.at(-1)} is fine.</p>}
          {answer && <><p className="text-sm">Line {answer.line} should be:</p><pre className="overflow-x-auto rounded-lg border border-line bg-page p-3 font-mono text-sm">{answer.right}</pre><p className="text-sm">{withCode(answer.why)}</p></>}
          {error && <Message kind="error">{error}</Message>}
        </section>
        <section className="panel flex-1 text-sm"><h2 className="text-base font-semibold">Everybody this week</h2><p className="mt-2"><b className="text-3xl font-semibold tabular-nums">{data.people.solved}</b> <span className="text-muted">of {data.people.tried} {data.people.tried === 1 ? 'person' : 'people'} found it</span></p><p className="mt-3 text-muted">The next bug comes on {when(data.until)}. Please do not tell the others.</p></section>
      </div>
    </div>
  );
}
