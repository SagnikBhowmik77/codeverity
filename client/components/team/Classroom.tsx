'use client';

import Link from '@/components/Link';
import { useState } from 'react';
import { useAsk } from '@/components/review/shared';
import { Empty, Field, Message } from '@/components/ui';
import { formatDate, removeAssignment, saveAssignment, type Submission, type Team, type TeamWork } from '@/lib/api';
import { categoryLabel, scoreColour } from '@/lib/report';
import { named, Sure, type PanelProps } from './Panels';

type Work = Team['assignments'][number];
const late = (s: Submission, a: Work) => Boolean(a.dueAt && Date.parse(s.createdAt) > Date.parse(a.dueAt));
// What <input type="datetime-local"> wants: the reader's own time, without a zone.
const local = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

function Editor({ team, work, onDone }: { team: Team; work: Work | null; onDone: (id: string | null) => Promise<void> }) {
  const [title, setTitle] = useState(work?.title ?? '');
  const [brief, setBrief] = useState(work?.brief ?? '');
  const [due, setDue] = useState(work?.dueAt ? local(work.dueAt) : '');
  const { busy, error, run } = useAsk();
  return (
    <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => onDone(await saveAssignment(team.id, work?.id ?? null, { title, brief, dueAt: due ? new Date(due).toISOString() : null }))); }}>
      <h2 className="font-semibold">{work ? 'Change the assignment' : 'New assignment'}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Title" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        <Field label="Due (optional)" type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <label className="flex flex-col gap-1.5 text-sm font-medium">What to build
        <textarea className="input min-h-40 font-normal" maxLength={12000} value={brief} onChange={(e) => setBrief(e.target.value)} />
        <span className="font-normal text-muted">Students see this text. The AI can compare a submission with it, one requirement at a time.</span>
      </label>
      {error && <Message kind="error">{error}</Message>}
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy}>Save</button><button type="button" className="btn-quiet" onClick={() => onDone(null)}>Cancel</button></div>
    </form>
  );
}

const Score = ({ s }: { s: Submission }) => <span><b className={`font-semibold tabular-nums ${scoreColour(s.score)}`}>{s.score}</b><span className="text-muted"> / 100</span></span>;

export function Classroom({ team, me, work, reload }: PanelProps & { work: TeamWork }) {
  const teacher = team.role === 'owner' || team.role === 'admin';
  const [chosen, setChosen] = useState<string | null>(null);
  const [editing, setEditing] = useState<'new' | 'this' | null>(null);
  const current = team.assignments.find((a) => a.id === chosen) ?? team.assignments[0];
  const submissions = work.submissions!;
  const students = team.members.filter((m) => m.id !== team.ownerId);
  const of = (a: Work) => submissions.filter((s) => s.assignmentId === a.id);
  const mine = current && of(current).find((s) => s.userId === me);

  if (editing) return <Editor key={editing} team={team} work={editing === 'this' ? current! : null} onDone={async (id) => { if (id) { await reload(); setChosen(id); } setEditing(null); }} />;
  return (
    <>
      <section aria-labelledby="work" className="panel flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="work" className="font-semibold">Assignments</h2>
          {teacher && <button type="button" className="btn-primary" onClick={() => setEditing('new')}>New assignment</button>}
        </div>
        {!current && <Empty wide art="snippet" title={teacher ? 'Write the first assignment' : 'No assignment yet'}>{teacher ? 'Then send your students the invitation link.' : 'Your teacher has not set one.'}</Empty>}
        {current && (
          <>
            {team.assignments.length < 7 ? (
              <div role="group" aria-label="Assignment" className="grid gap-3 sm:grid-cols-2 min-[1700px]:grid-cols-3">
                {team.assignments.map((a) => { const n = of(a).length; return (
                  <button key={a.id} type="button" aria-pressed={a.id === current.id} onClick={() => setChosen(a.id)} className="flex min-w-0 flex-col rounded border border-line p-3 text-left text-sm hover:border-edge aria-pressed:border-ink aria-pressed:shadow-[inset_0_4px_0_rgb(var(--ink))]">
                    <span className="break-words text-base font-semibold">{a.title}</span>
                    <span className="text-muted">{teacher ? `${n} of ${students.length} handed in` : n ? 'Handed in' : 'Not handed in yet'}</span>
                    {teacher && students.length > 0 && <span aria-hidden="true" className="mt-2 block h-1.5 w-full bg-sunken"><span className="block h-full bg-data" style={{ width: `${(n / students.length) * 100}%` }} /></span>}
                  </button>); })}
              </div>
            ) : <select aria-label="Assignment" className="input" value={current.id} onChange={(e) => setChosen(e.target.value)}>
              {team.assignments.map((a) => <option key={a.id} value={a.id}>{a.title}{teacher ? ` (${of(a).length} of ${students.length} handed in)` : of(a).length ? ' (handed in)' : ''}</option>)}
            </select>}
            <div>
              {current.dueAt && <p className="text-sm font-medium">Due {formatDate(current.dueAt)}</p>}
              <p className="mt-1 max-h-60 max-w-[90ch] overflow-y-auto whitespace-pre-wrap break-words">{current.brief || <span className="text-muted">No description.</span>}</p>
            </div>
            {!teacher && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-line pt-4">
                <Link href={`/new?team=${team.id}&assignment=${current.id}`} className="btn-primary">{mine ? 'Hand in again' : 'Hand in your code'}</Link>
                {mine && <p className="text-sm"><Link href={`/reviews/${mine.reviewId}`} className="link">Your newest version</Link> · <Score s={mine} /> · {formatDate(mine.createdAt)}{late(mine, current) && <span className="font-medium text-warn"> · late</span>}</p>}
              </div>
            )}
            {teacher && (
              <>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-quiet" onClick={() => setEditing('this')}>Change it</button>
                  <Sure key={current.id} label="Delete it" question="The students keep their work, but you no longer see it." yes="Delete" onYes={async () => { await removeAssignment(team.id, current.id); await reload(); }} />
                </div>
                {!students.length ? <p className="text-muted">No students yet. Send them the invitation link.</p> : (
                  <div tabIndex={0} role="region" aria-label="What was handed in" className="overflow-x-auto">
                    <table className="w-full min-w-[34rem] text-left text-sm">
                      <thead className="text-muted"><tr>{['Student', 'Score', 'Serious', 'Requirements', 'Versions', 'Newest version'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
                      <tbody className="divide-y divide-line border-t border-line">
                        {students.map((m) => {
                          const s = of(current).find((x) => x.userId === m.id);
                          return (
                            <tr key={m.id}>
                              <th scope="row" className="break-words py-3 pr-4 font-medium">{s ? <Link className="link inline-flex min-h-11 items-center" href={`/reviews/${s.reviewId}`}>{named(m.name)}</Link> : named(m.name)}</th>
                              {s ? <>
                                <td className="py-3 pr-4"><Score s={s} /></td>
                                <td className={`py-3 pr-4 tabular-nums ${s.serious ? 'font-medium text-danger' : ''}`}>{s.serious}</td>
                                <td className="py-3 pr-4 tabular-nums">{s.requirements ? `${s.requirements.met} of ${s.requirements.total}` : <span className="text-muted">Not compared</span>}</td>
                                <td className="py-3 pr-4 tabular-nums">{s.versions}</td>
                                <td className="py-3 pr-4">{formatDate(s.createdAt)}{late(s, current) && <span className="font-medium text-warn"> · late</span>}</td>
                              </> : <td colSpan={5} className="py-3 pr-4 text-muted">Nothing handed in</td>}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-sm text-muted">The score comes from the automatic checks. It says how clean the code is, not whether it solves the task, so read the code before you give a mark.{work.partial && ' Only the 300 newest versions of this class are counted.'}</p>
              </>
            )}
          </>
        )}
      </section>
      {work.common && work.common.kinds.length > 0 && (
        <section aria-labelledby="common" className="panel min-w-0">
          <h2 id="common" className="font-semibold">What the class finds hard</h2>
          <p className="mt-1 text-sm text-muted">{work.common.of === 1 ? 'One student has handed something in so far. These problems are still in that code.' : `How many of the ${work.common.of} students who have handed something in still have each kind of problem.`}</p>
          <ul className="mt-4 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {work.common.kinds.map((k) => (
              <li key={k.category} className="text-sm">
                <p className="flex justify-between gap-3"><span className="font-medium">{categoryLabel(k.category)}</span><span className="tabular-nums text-muted">{k.students} of {work.common!.of}</span></p>
                <div className="mt-1.5 h-2 rounded-full bg-sunken" aria-hidden="true"><div className="h-full rounded-full bg-data" style={{ width: `${(k.students / work.common!.of) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
