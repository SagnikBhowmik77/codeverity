'use client';

import { Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/Link';
import { TextBox, Tool } from '@/components/review/AiCode';
import { AskButton, modelName, useAsk } from '@/components/review/shared';
import { Empty, Loading, Message } from '@/components/ui';
import type { Team, TeamWork } from '@/lib/api';
import { getMarking, getStruggling, saveRubric, saveVariants, suggestRubric, suggestVariants, type Criterion, type Marking as Data, type Struggling, type Variant } from '@/lib/fourth';
import { FeedbackBank } from './Bank';
import { named } from './Panels';

// Criteria, marks, versions of an assignment and saved comments: everything a teacher needs to mark.
export function MarkingPage({ team, work }: { team: Team; work: TeamWork }) {
  const [data, setData] = useState<Data | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => getMarking(team.id).then(setData, (e: Error) => setError(e.message)), [team.id]);
  useEffect(() => { void load(); }, [load]);
  const a = team.assignments.find((x) => x.id === chosen) ?? team.assignments[0];
  if (error) return <Message kind="error">{error}</Message>;
  if (!data) return <Loading>Loading…</Loading>;
  if (!a) return <div className="grid flex-1 gap-6 xl:grid-cols-2"><section className="panel flex"><Empty art="snippet" title="Nothing to mark yet">Write the first assignment under Work.</Empty></section><FeedbackBank /></div>;
  const students = team.members.filter((m) => m.id !== team.ownerId);
  const rubric = data.rubrics?.[a.id] ?? [];
  const versions = data.variants?.[a.id];
  return (
    <div className="flex flex-1 flex-col gap-6">
      <label className="flex flex-col gap-1.5 text-sm font-medium sm:max-w-lg">Assignment<select className="input font-normal" value={a.id} onChange={(e) => setChosen(e.target.value)}>{team.assignments.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
      <div className="grid flex-1 content-start gap-6 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-6">
        <Rubric key={`r ${a.id}`} teamId={team.id} assignment={a.id} hasBrief={a.brief.trim().length >= 20} saved={rubric} onSaved={(criteria) => setData({ ...data, rubrics: { ...data.rubrics, [a.id]: criteria } })} />
        <Versions key={`v ${a.id}`} teamId={team.id} assignment={a.id} hasBrief={a.brief.trim().length >= 40} handed={students.filter((s) => work.submissions?.some((x) => x.assignmentId === a.id && x.userId === s.id)).length} saved={versions?.variants ?? []} given={versions?.students ?? {}} students={students} onSaved={load} />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
        <Sheet students={students} assignment={a.id} work={work} data={data} ready={rubric.length > 0} />
        <FeedbackBank />
        </div>
      </div>
    </div>
  );
}

function Rubric({ teamId, assignment, hasBrief, saved, onSaved }: { teamId: string; assignment: string; hasBrief: boolean; saved: Criterion[]; onSaved: (c: Criterion[]) => void }) {
  const [list, setList] = useState<Criterion[]>(saved);
  const [text, setText] = useState('');
  const [by, setBy] = useState('');
  const save = useAsk();
  const ai = useAsk();
  const edit = (i: number, patch: Partial<Criterion>) => setList(list.map((c, n) => (n === i ? { ...c, ...patch } : c)));
  const good = list.every((c) => c.name.trim() && Number.isInteger(c.points) && c.points >= 1);
  const changed = JSON.stringify(list) !== JSON.stringify(saved);
  return (
    <section className="panel flex min-w-0 flex-col gap-4">
      <div><h2 className="font-semibold">Marking criteria</h2><p className="mt-1 text-sm text-muted">Write down what the points are for. Every submission can then get a draft mark for each one, with the line that proves it. You decide what the student sees.</p></div>
      <ol className="flex flex-col gap-3 empty:hidden">
        {list.map((c, i) => (
          <li key={i} className="flex items-start gap-2 rounded-lg border border-line p-3">
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_6rem]">
              <input className="input" aria-label={`Criterion ${i + 1}`} placeholder="Correct results" maxLength={120} value={c.name} onChange={(e) => edit(i, { name: e.target.value })} />
              <input className="input" type="number" min={1} max={1000} aria-label={`Points for criterion ${i + 1}`} value={Number.isNaN(c.points) ? '' : c.points} onChange={(e) => edit(i, { points: e.target.valueAsNumber })} />
              <textarea className="input min-h-20 sm:col-span-2" aria-label={`How to mark criterion ${i + 1}`} placeholder="Full points when…, half when…" maxLength={1000} value={c.how} onChange={(e) => edit(i, { how: e.target.value })} />
            </div>
            <button type="button" className="grid size-11 shrink-0 place-items-center text-muted hover:text-danger" aria-label={`Remove criterion ${i + 1}`} onClick={() => setList(list.filter((_, n) => n !== i))}><X className="size-4" aria-hidden="true" /></button>
          </li>
        ))}
      </ol>
      {by && changed && <p className="text-sm text-muted">Suggested by {modelName(by)}. Change what you like, then save.</p>}
      <div className="flex flex-wrap items-center gap-2"><button type="button" className="btn-quiet" disabled={list.length >= 15} onClick={() => setList([...list, { name: '', points: 10, how: '' }])}><Plus className="size-4" aria-hidden="true" />Add a criterion</button><button type="button" className="btn-primary" disabled={save.busy || !changed || !good} onClick={() => save.run(async () => { const r = await saveRubric(teamId, assignment, list.map((c) => ({ ...c, name: c.name.trim() }))); setList(r.criteria); onSaved(r.criteria); })}>Save</button><span className="text-sm text-muted">{list.reduce((n, c) => n + (c.points || 0), 0)} points in all</span></div>
      {save.error && <Message kind="error">{save.error}</Message>}
      <details className="mt-auto border-t border-line pt-2" open={!saved.length || undefined}><summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Let the AI turn your notes into criteria</summary>
        <div className="flex flex-col gap-3 pt-2"><TextBox label={hasBrief ? 'How you mark (empty: use the text of the assignment)' : 'How you mark'} value={text} max={8000} rows={4} placeholder="40 for correct results, 30 for clean code, 20 for tests, 10 for the README" onChange={setText} /><AskButton quiet busy={ai.busy} error={ai.error} disabled={!hasBrief && text.trim().length < 20} onClick={() => ai.run(async () => { const r = await suggestRubric(teamId, assignment, text); setList(r.criteria); setBy(r.model); })}>Suggest criteria</AskButton></div>
      </details>
    </section>
  );
}

function Sheet({ students, assignment, work, data, ready }: { students: Team['members']; assignment: string; work: TeamWork; data: Data; ready: boolean }) {
  const of = (id: string) => work.submissions?.find((s) => s.assignmentId === assignment && s.userId === id);
  const marks = data.marks.filter((m) => m.assignmentId === assignment);
  const sent = students.filter((s) => marks.some((m) => m.studentId === s.id && m.sentAt)).length;
  return (
    <section className="panel flex min-w-0 flex-col gap-4">
      <div><h2 className="font-semibold">Marks</h2><p className="mt-1 text-sm text-muted">{ready ? `${sent} of ${students.length} sent. Open a submission to mark it, or to get a draft.` : 'Save the criteria first.'}</p></div>
      {!students.length && <p className="text-muted">No students yet.</p>}
      <ul className="divide-y divide-line border-t border-line empty:hidden">
        {students.map((s) => {
          const handed = of(s.id);
          // The newest version counts, but an older one can have been marked.
          const mark = marks.find((m) => m.reviewId === handed?.reviewId) ?? marks.find((m) => m.studentId === s.id);
          return <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm"><span className="min-w-0 break-words font-medium">{named(s.name)}</span><span className="flex flex-wrap items-center gap-x-4">{mark ? <span><b className="font-semibold tabular-nums">{mark.total}</b> of {mark.of} <span className={mark.sentAt ? 'text-good' : 'text-warn'}>· {mark.sentAt ? 'sent' : 'draft'}</span>{handed && mark.reviewId !== handed.reviewId && <span className="text-warn"> · for an older version</span>}</span> : <span className="text-muted">{handed ? 'Not marked' : 'Nothing handed in'}</span>}{handed && <Link href={`/reviews/${handed.reviewId}?view=marks`} className="link inline-flex min-h-11 items-center">{mark ? 'Open' : 'Mark it'}</Link>}</span></li>;
        })}
      </ul>
    </section>
  );
}

function Versions({ teamId, assignment, hasBrief, handed, saved, given, students, onSaved }: { teamId: string; assignment: string; hasBrief: boolean; handed: number; saved: Variant[]; given: Record<string, number>; students: Team['members']; onSaved: () => Promise<unknown> }) {
  const [list, setList] = useState<Variant[]>(saved);
  const [count, setCount] = useState(3);
  const [wish, setWish] = useState('');
  const [by, setBy] = useState('');
  const save = useAsk();
  const ai = useAsk();
  const edit = (i: number, patch: Partial<Variant>) => setList(list.map((v, n) => (n === i ? { ...v, ...patch } : v)));
  const changed = JSON.stringify(list) !== JSON.stringify(saved);
  const keep = (variants: Variant[]) => save.run(async () => { const r = await saveVariants(teamId, assignment, variants); setList(r.variants); setBy(''); await onSaved(); });
  return (
    <section className="panel flex min-w-0 flex-col gap-4">
      <div><h2 className="font-semibold">A different task for each student</h2><p className="mt-1 text-sm text-muted">Versions of this assignment that are equally hard. Each student is given one and sees only that one, so copying does not help.</p></div>
      {handed > 0 && changed && <Message kind="warning">{handed} {handed === 1 ? 'student has' : 'students have'} already handed in this assignment. From then on they see one of these versions instead of the task they worked on. For work that has begun, make a new assignment.</Message>}
      {list.map((v, i) => {
        const who = saved.length ? students.filter((s) => given[s.id] === i) : [];
        return (
          <details key={i} className="rounded-lg border border-line px-3"><summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3"><b className="min-w-0 break-words font-medium">{i + 1}. {v.title}</b>{!changed && <span className="text-sm text-muted">{who.length ? who.map((s) => named(s.name)).join(', ') : 'nobody yet'}</span>}</summary>
            <div className="flex flex-col gap-3 pb-3">{v.changed && <p className="text-sm text-muted">{v.changed}</p>}<input className="input" aria-label={`Title of version ${i + 1}`} maxLength={120} value={v.title} onChange={(e) => edit(i, { title: e.target.value })} /><textarea className="input min-h-48" aria-label={`Text of version ${i + 1}`} maxLength={12_000} value={v.brief} onChange={(e) => edit(i, { brief: e.target.value })} /></div>
          </details>
        );
      })}
      {by && changed && <p className="text-sm text-muted">Written by {modelName(by)}. Check that every version can be solved and is equally hard, then save.</p>}
      {list.length > 0 && <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={save.busy || !changed || list.some((v) => !v.title.trim() || !v.brief.trim())} onClick={() => keep(list)}>Use these versions</button>{saved.length > 0 ? <button type="button" className="btn-quiet" disabled={save.busy} onClick={() => keep([])}>Same task for everybody</button> : <button type="button" className="btn-quiet" onClick={() => setList([])}>Throw away</button>}</div>}
      {save.error && <Message kind="error">{save.error}</Message>}
      <div className="mt-auto flex flex-col gap-3 border-t border-line pt-4">
        <div className="grid gap-3 sm:grid-cols-[8rem_minmax(0,1fr)]"><label className="flex flex-col gap-1.5 text-sm font-medium">How many<select className="input font-normal" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select></label><label className="flex flex-col gap-1.5 text-sm font-medium">What may change (optional)<input className="input font-normal" maxLength={500} placeholder="The topic, not the data structures" value={wish} onChange={(e) => setWish(e.target.value)} /></label></div>
        {!hasBrief && <p className="text-sm text-muted">Write the text of the assignment under Work first. The versions are made from it.</p>}
        <AskButton quiet={list.length > 0} busy={ai.busy} error={ai.error} disabled={!hasBrief} onClick={() => ai.run(async () => { const r = await suggestVariants(teamId, assignment, count, wish); setList(r.variants); setBy(r.model); })}>{list.length ? 'Write other versions' : 'Write the versions'}</AskButton>
      </div>
    </section>
  );
}

// Only on the teacher's page, and never by a score alone.
export function MayNeedHelp({ team }: { team: Team }) {
  const [data, setData] = useState<Struggling | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { getStruggling(team.id).then(setData, (e: Error) => setError(e.message)); }, [team.id]);
  if (error) return <Message kind="error">{error}</Message>;
  if (!data) return <Loading>Looking at what was handed in…</Loading>;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title={data.list.length ? `${data.list.length} of ${data.students} ${data.students === 1 ? 'student' : 'students'} may need help` : 'Nobody stands out'} about="Only teachers of this class see this page, and students are not told about it. It counts late and missing work, low and falling scores, and many tries without getting further. It cannot know the reason, so ask before you judge.">
        {!data.list.length && <Empty wide art={data.students ? 'done' : 'people'} title={data.students ? 'No signs that somebody is stuck' : 'There are no students in this class yet'}>{data.students ? 'One late submission alone is not counted.' : 'Send them the invitation link under Work.'}</Empty>}
      </Tool>
      <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-5 empty:hidden">
        {data.list.map((s) => <li key={s.userId} className="panel flex min-w-0 flex-col gap-3"><h3 className="break-words text-lg font-semibold">{named(s.name)}</h3><ul className="flex flex-col gap-2 text-sm">{s.signs.map((x, i) => <li key={i} className="flex flex-wrap justify-between gap-x-4"><span className="min-w-0 break-words">{x.text}</span>{x.reviewId && <Link href={`/reviews/${x.reviewId}`} className="link">See the code</Link>}</li>)}</ul><p className="mt-auto border-t border-line pt-3 text-sm"><b className="font-semibold">A way to start.</b> {s.start}</p></li>)}
      </ul>
    </div>
  );
}

// For students: the marks they were sent, on the page of the class.
export function SentMarks({ team }: { team: Team }) {
  const [marks, setMarks] = useState<Data['marks']>([]);
  useEffect(() => { getMarking(team.id).then((d) => setMarks(d.marks), () => {}); }, [team.id]);
  if (!marks.length) return null;
  return <section className="panel min-w-0"><h2 className="font-semibold">Your marks</h2><ul className="mt-3 divide-y divide-line border-t border-line text-sm">{marks.map((m) => <li key={m.reviewId} className="flex flex-wrap items-center justify-between gap-x-4 py-1"><Link href={`/reviews/${m.reviewId}?view=marks`} className="link inline-flex min-h-11 min-w-0 items-center break-words">{team.assignments.find((a) => a.id === m.assignmentId)?.title ?? 'Assignment'}</Link><span className="tabular-nums"><b className="font-semibold">{m.total}</b> of {m.of}</span></li>)}</ul></section>;
}
