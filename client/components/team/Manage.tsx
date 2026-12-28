'use client';

import Link from '@/components/Link';
import { useCallback, useEffect, useState } from 'react';
import { useAsk } from '@/components/review/shared';
import { Empty, Field, Initials, Message } from '@/components/ui';
import { addRule, formatDate, saveAssignment, type Role, type Team } from '@/lib/api';
import { addDecision, getConnections, getCourses, getCourseWork, getDecisions, getLog, getRoles, makeNote, getNote, removeDecision, ROLE_NAMES, setRole, type CourseWork, type Decision, type LogLine, type Notes } from '@/lib/tools';
import { named, Sure, type PanelProps } from './Panels';

export const leads = (team: Team) => team.role === 'owner' || team.role === 'admin';
export const Failed = ({ error }: { error: string | null }) => (error ? <Message kind="error">{error}</Message> : null);

// Loads something once, and says so while it does.
export function useLoad<T>(get: () => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => { try { setData(await get()); setError(null); } catch (err) { setError((err as Error).message); } }, [key]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, load };
}

const CAN: Record<Role, string> = {
  owner: 'Everything, and nobody can take that away.', admin: 'Rules, rooms, invitations, connections and removing people.', reviewer: 'Reads and comments, gives tasks, and judges findings.', member: 'Shares reviews, comments and works in rooms.', viewer: 'Reads only.',
};
const IN_CLASS = { Teacher: 'Everything, and nobody can take that away.', 'Second teacher': 'Assignments, marks, rules, rooms and invitations. Cannot change roles or delete the class.', Student: 'Hands in code and sees only their own. Works in live rooms.' };
export function Roles({ team, me }: PanelProps) {
  const { data: roles, error, load } = useLoad(() => getRoles(team.id), team.id);
  const { busy, error: problem, run } = useAsk();
  const isClass = team.kind === 'class';
  const choices: Role[] = isClass ? ['member', 'admin'] : ['viewer', 'member', 'reviewer', 'admin'];
  const label = (r: Role) => (isClass ? { owner: 'Teacher', admin: 'Second teacher' }[r as string] ?? 'Student' : ROLE_NAMES[r]);
  return (
    <section className="panel flex min-w-0 flex-col gap-3">
      <h2 className="font-semibold">Who may do what</h2>
      <Failed error={error ?? problem} />
      <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line">
        {roles && team.members.map((m) => {
          const role = roles[m.id] ?? 'member';
          return <li key={m.id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 py-1.5"><span className="flex min-w-0 items-center gap-3 break-words"><Initials name={m.name} me={m.id === me} />{named(m.name)}{m.id === me && ' (you)'}</span>{team.role === 'owner' && role !== 'owner' ? <select aria-label={`Role of ${named(m.name)}`} className="input !w-auto" disabled={busy} value={role} onChange={(e) => { const next = e.target.value as Role; void run(async () => { await setRole(team.id, m.id, next); await load(); }); }}>{choices.map((r) => <option key={r} value={r}>{label(r)}</option>)}</select> : <span className="text-sm text-muted">{label(role)}</span>}</li>;
        })}
      </ul>
      <div className="mt-4 border-t-2 border-ink pt-3"><h3 className="font-semibold">What each role may do</h3><dl className="mt-2 divide-y divide-line text-sm">{(isClass ? Object.entries(IN_CLASS) : (Object.keys(CAN) as Role[]).map((r) => [ROLE_NAMES[r], CAN[r]])).map(([r, can]) => <div key={r} className="grid gap-x-3 py-2 sm:grid-cols-[8.5rem_minmax(0,1fr)]"><dt className="font-medium">{r}</dt><dd className="text-muted">{can}</dd></div>)}</dl></div>
    </section>
  );
}

export function Log({ team }: { team: Team }) {
  const { data, error } = useLoad<LogLine[]>(() => getLog(team.id), team.id);
  return (
    <section className="panel flex min-w-0 flex-col">
      <h2 className="font-semibold">What happened here</h2>
      <Failed error={error} />
      {data && !data.length && <Empty art="cards" title="Nothing yet">Joining, leaving, roles, rules, connections and decisions are written down here.</Empty>}
      <ol className="mt-4 max-h-[36rem] overflow-y-auto pl-1.5 text-sm empty:hidden">{data?.map((l) => <li key={l.id} className="relative border-l-2 border-line pb-5 pl-5 before:absolute before:-left-[7px] before:top-1.5 before:size-3 before:rounded-full before:bg-ink last:border-transparent"><p className="break-words"><b className="font-medium">{named(l.who)}</b> <span className="text-muted">{l.action}</span> {l.detail}</p><p className="text-muted">{formatDate(l.createdAt)}</p></li>)}</ol>
    </section>
  );
}

const EMPTY = { title: '', why: '', insteadOf: '', fileName: '' };
export function Decisions({ team, me }: PanelProps) {
  const { data, error, load } = useLoad<Decision[]>(() => getDecisions(team.id), team.id);
  const [form, setForm] = useState(EMPTY);
  const [find, setFind] = useState('');
  const { busy, error: problem, run } = useAsk();
  const shown = data?.filter((d) => `${d.title} ${d.why} ${d.insteadOf} ${d.fileName}`.toLowerCase().includes(find.trim().toLowerCase())) ?? [];
  const area = (name: 'why' | 'insteadOf', label: string, required: boolean) => <label className="flex flex-col gap-1.5 text-sm font-medium">{label}<textarea className="input min-h-20 font-normal" required={required} maxLength={name === 'why' ? 3000 : 1000} value={form[name]} onChange={(e) => setForm({ ...form, [name]: e.target.value })} /></label>;
  return (
    <div className="grid flex-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold">Decisions</h2>
        <p className="text-sm text-muted">Why the code is the way it is, for whoever asks in half a year.</p>
        <Failed error={error} />
        {(data?.length ?? 0) > 3 && <input type="search" aria-label="Search the decisions" placeholder="Search the decisions" className="input" value={find} onChange={(e) => setFind(e.target.value)} />}
        {data && !data.length && <Empty wide art="cards" title="No decisions yet">Write down the first one, while everybody still remembers why.</Empty>}
        {data && data.length > 0 && !shown.length && <p>No decision matches.</p>}
        <ul className="divide-y divide-line border-t border-line empty:hidden">
          {shown.map((d) => <li key={d.id} className="flex items-start gap-3 py-4"><div className="min-w-0 flex-1 break-words"><h3 className="font-medium">{d.title}</h3><p className="mt-1 whitespace-pre-wrap">{d.why}</p>{d.insteadOf && <p className="mt-1 text-sm text-muted">Instead of: {d.insteadOf}</p>}<p className="mt-1 text-sm text-muted">{named(d.author)}, {formatDate(d.createdAt)}{d.fileName && <>, <span className="break-all font-mono">{d.fileName}</span></>}{d.reviewId && <>, <Link href={`/reviews/${d.reviewId}`} className="link">the review</Link></>}</p></div>{(d.authorId === me || leads(team)) && <Sure icon label={`Delete ${d.title}`} question="Delete it?" yes="Delete" onYes={async () => { await removeDecision(team.id, d.id); await load(); }} />}</li>)}
        </ul>
      </section>
      {team.role !== 'viewer' && (
        <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => { await addDecision(team.id, form); setForm(EMPTY); await load(); }); }}>
          <h2 className="font-semibold">Write one down</h2>
          <Field label="What was decided" required minLength={3} maxLength={160} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          {area('why', 'Why', true)}
          {area('insteadOf', 'What you decided against (optional)', false)}
          <Field label="File it is about (optional)" maxLength={260} spellCheck={false} value={form.fileName} onChange={(e) => setForm({ ...form, fileName: e.target.value })} />
          <Failed error={problem} />
          <div><button type="submit" className="btn-primary" disabled={busy}>Save it</button></div>
        </form>
      )}
    </div>
  );
}

// Rules nobody wrote down, but which the team's reviews show again and again.
export function RuleFinder({ team, reload }: PanelProps) {
  const { data, error, load } = useLoad<Notes['rules'] | null>(() => getNote(team.id, 'rules'), team.id);
  const [added, setAdded] = useState<string[]>([]);
  const { busy, error: problem, run } = useAsk();
  const known = (rule: string) => added.includes(rule) || team.rules.some((r) => r.text === rule);
  return (
    <section className="panel flex min-w-0 flex-col items-start gap-3">
      <h2 className="font-semibold">Rules your reviews suggest</h2>
      <p className="text-sm text-muted">The AI looks at what keeps coming up and what you dismiss, and proposes rules. Only the ones you add count.</p>
      <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await makeNote(team.id, 'rules'); await load(); })}>{busy ? 'Working…' : data ? 'Look again' : 'Look for rules'}</button>
      <Failed error={error ?? problem} />
      {data && !data.rules.length && <p>It found no pattern that is clear enough.</p>}
      <ul className="w-full divide-y divide-line border-t border-line empty:hidden">{data?.rules.map((r) => <li key={r.rule} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0 flex-1 basis-56"><span className="block font-medium">{r.rule}</span><span className="block text-sm text-muted">{r.because}</span></span>{known(r.rule) ? <span className="text-sm font-medium text-good">Added</span> : <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await addRule(team.id, r.rule); setAdded([...added, r.rule]); await reload(); })}>Add it</button>}</li>)}</ul>
      {data && <p className="text-sm text-muted">From {data.reviews} reviews, {formatDate(data.createdAt)}</p>}
    </section>
  );
}

// Copies assignments of a Google Classroom course into this class.
export function FromGoogle({ team, reload }: Pick<PanelProps, 'team' | 'reload'>) {
  const [link, setLink] = useState<string | null | undefined>(undefined);
  const [courses, setCourses] = useState<{ id: string; name: string }[] | null>(null);
  const [work, setWork] = useState<CourseWork[] | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const { busy, error, run } = useAsk();
  useEffect(() => { getConnections().then((r) => setLink(r.connections.find((c) => c.kind === 'classroom' && c.mine)?.id ?? null), () => setLink(null)); }, []);
  if (link === undefined) return null;
  return (
    <section className="panel flex min-w-0 flex-col items-start gap-3">
      <h2 className="font-semibold">From Google Classroom</h2>
      {link === null ? <p className="text-sm text-muted">Bring over assignments you already wrote there. <Link href="/settings?tab=connections" className="link">Connect Google Classroom</Link> first.</p> : !courses ? <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => setCourses(await getCourses(link)))}>Show my courses</button> : (
        <>
          <select aria-label="Course" className="input" defaultValue="" disabled={busy} onChange={(e) => { const id = e.target.value; setWork(null); if (id) void run(async () => setWork(await getCourseWork(link, id))); }}><option value="">{courses.length ? 'Choose a course' : 'You teach no active course there'}</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          {work && !work.length && <p>That course has no assignments.</p>}
          <ul className="w-full divide-y divide-line border-t border-line empty:hidden">{work?.map((w) => <li key={w.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="block break-words font-medium">{w.title}</span>{w.dueAt && <span className="text-sm text-muted">Due {formatDate(w.dueAt)}</span>}</span>{done.includes(w.id) ? <span className="text-sm font-medium text-good">Added</span> : <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await saveAssignment(team.id, null, { title: w.title, brief: w.brief, dueAt: w.dueAt }); setDone([...done, w.id]); await reload(); })}>Add it here</button>}</li>)}</ul>
        </>
      )}
      <Failed error={error} />
    </section>
  );
}
