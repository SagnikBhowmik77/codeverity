'use client';

import Link from '@/components/Link';
import { useState } from 'react';
import { CodeLines } from '@/components/review/parts';
import { AskButton, modelName, Prose, useAsk, withCode } from '@/components/review/shared';
import { formatDate, getReview, type Review, type Team } from '@/lib/api';
import { categoryLabel } from '@/lib/report';
import { getNote, getOwnership, getSimilar, makeNote, type Notes, type Ownership, type Similar } from '@/lib/tools';
import { Failed, leads, useLoad } from './Manage';
import { named } from './Panels';
import { Ahead, Empty, Loading } from '@/components/ui';

const percent = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

// ── Who wrote what, and what only one person knows ──────────────────────────
export function Shares({ team }: { team: Team }) {
  const { data, error } = useLoad<Ownership>(() => getOwnership(team.id), team.id);
  const [chosen, setChosen] = useState('');
  if (!data) return error ? <Failed error={error} /> : <Loading>Comparing the versions…</Loading>;
  const p = data.projects.find((x) => x.id === chosen) ?? data.projects[0];
  if (!p) return <section className="panel flex flex-1"><Empty wide art="team" title="Nothing to compare yet">This needs reviews that are shared with the team.</Empty></section>;
  const total = p.people.reduce((n, x) => n + x.now, 0);
  const nameOf = (id: string) => named(p.people.find((x) => x.id === id)?.name ?? '');
  return (
    <div className="grid flex-1 gap-6 xl:grid-cols-2">
      <section className="panel flex min-w-0 flex-col gap-4">
        <h2 className="font-semibold">Who wrote what</h2>
        <select aria-label="Project" className="input" value={p.id} onChange={(e) => setChosen(e.target.value)}>{data.projects.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.versions} {x.versions === 1 ? 'version' : 'versions'})</option>)}</select>
        <ul className="flex flex-col gap-4">{p.people.map((x) => <li key={x.id} className="text-sm"><p className="flex justify-between gap-3"><span className="font-medium">{named(x.name)}</span><span className="tabular-nums text-muted">{percent(x.now, total)}% of the lines now</span></p><div className="mt-1.5 h-2 rounded-full bg-sunken" aria-hidden="true"><div className="h-full rounded-full bg-data" style={{ width: `${percent(x.now, total)}%` }} /></div><p className="mt-1 text-muted">{x.added} lines added and {x.removed} removed in {x.versions} {x.versions === 1 ? 'version' : 'versions'}</p></li>)}</ul>
        <p className="text-sm text-muted">Counted from who sent in each version, so somebody who worked at another person&apos;s computer or in a live room is missing here. Lines are not effort: use this to start a talk, never to give a mark.{data.partial && ' Only the newest versions are counted.'}</p>
      </section>
      <section className="panel flex min-w-0 flex-col gap-3">
        <h2 className="font-semibold">What only one person knows</h2>
        <p className="text-sm text-muted">If that person is away, nobody else has worked on these files. Let somebody else make the next change.</p>
        {!data.alone.length && <p className="font-medium text-good">No large file depends on one person.</p>}
        <ul className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line text-sm empty:hidden">{data.alone.map((a) => <li key={`${a.project}${a.fileName}`} className="py-3"><p className="break-all font-mono">{a.fileName}</p><p className="text-muted">{a.project}: only {named(a.person)}, {a.lines} lines</p></li>)}</ul>
        <h3 className="mt-2 font-semibold">Files of {p.name}</h3>
        <ul className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line text-sm">{p.files.map((f) => <li key={f.fileName} className="flex flex-wrap justify-between gap-3 py-2.5"><span className="break-all font-mono">{f.fileName}</span><span className="text-muted">{f.people.slice(0, 3).map((x) => `${nameOf(x.id)} ${percent(x.lines, f.lines)}%`).join(', ')}</span></li>)}</ul>
      </section>
    </div>
  );
}

function Maker<K extends keyof Notes>({ team, kind, title, about, make, again, children }: { team: Team; kind: K; title: string; about: string; make: string; again: string; children: (note: Notes[K]) => React.ReactNode }) {
  const { data, error, load } = useLoad<Notes[K] | null>(() => getNote(team.id, kind), `${team.id}${kind}`);
  const { busy, error: problem, run } = useAsk();
  return (
    <div className="flex flex-1 flex-col gap-6">
      <section className="panel flex flex-col gap-3">
        <h2 className="font-semibold">{title}</h2>
        <p className="max-w-[90ch] text-muted">{about}</p>
        {leads(team) ? <AskButton quiet={Boolean(data)} busy={busy} error={problem} onClick={() => run(async () => { await makeNote(team.id, kind); await load(); })}>{data ? again : make}</AskButton> : data === null && !error && <p>Nobody has made one yet. The owner or an admin can.</p>}
        <Failed error={error} />
        {data && <p className="text-sm text-muted">Written by {modelName(data.model)}, {formatDate(data.createdAt)}. It can be wrong.</p>}
      </section>
      {!data && <Ahead {...(kind === 'tour' ? { art: 'team' as const, title: 'What new people get', steps: ['A welcome in a few sentences', 'The files to read, in a good order', 'What was decided, and good first jobs'] } : { art: 'cards' as const, title: 'What you get', steps: ['The wrong ideas that several students share', 'How many of them hold each one, without names', 'A short lesson for each: start, exercise and check'] })} />}
      {data && children(data)}
    </div>
  );
}

export const Tour = ({ team }: { team: Team }) => (
  <Maker team={team} kind="tour" title="Tour for new people" about="Where to start in this team’s code, in which order to read it, and what was decided. Written from your shared reviews and decisions." make="Write the tour" again="Write it again">
    {(t) => (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="panel min-w-0"><Prose text={t.welcome} /><ol className="mt-4 divide-y divide-line border-t border-line">{t.stops.map((s, i) => <li key={i} className="py-4"><h3 className="font-medium"><span className="mr-2 font-mono text-good">{i + 1}</span>{withCode(s.title)}</h3><Prose text={s.text} className="mt-1" />{s.fileName && <p className="mt-1 break-all font-mono text-sm">{s.reviewId ? <Link className="link" href={`/reviews/${s.reviewId}`}>{s.fileName}</Link> : s.fileName}</p>}</li>)}</ol></section>
        {t.first.length > 0 && <section className="panel"><h3 className="font-semibold">Good first jobs</h3><ul className="mt-3 list-disc pl-5">{t.first.map((f, i) => <li key={i} className="py-1">{withCode(f)}</li>)}</ul></section>}
      </div>
    )}
  </Maker>
);

export const Lessons = ({ team }: { team: Team }) => (
  <Maker team={team} kind="lessons" title="What the class believes, and what to teach next" about="Mistakes that several students share usually come from one wrong idea. This names the idea and suggests a short lesson for it. No student is named, and names never go to the AI." make="Find the ideas behind the mistakes" again="Look again">
    {(n) => (
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel min-w-0"><h3 className="font-semibold">Wrong ideas <span className="font-normal text-muted">(from {n.students} students)</span></h3>{!n.misconceptions.length && <p className="mt-2">None that enough students share.</p>}<ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">{n.misconceptions.map((m, i) => <li key={i} className="py-4"><p className="font-medium">{withCode(m.belief)}</p><p className="mt-1 text-sm">{withCode(m.sign)}</p><div className="mt-2 h-2 rounded-full bg-sunken" aria-hidden="true"><div className="h-full rounded-full bg-data" style={{ width: `${percent(m.students, n.students)}%` }} /></div><p className="mt-1 text-sm text-muted">{categoryLabel(m.category)}, {m.students} of {n.students} students</p></li>)}</ul></section>
        <section className="panel min-w-0"><h3 className="font-semibold">Short lessons</h3><ol className="mt-3 divide-y divide-line border-t border-line">{n.lessons.map((l, i) => <li key={i} className="flex flex-col gap-2 py-4 text-sm"><p className="flex justify-between gap-3 text-base font-medium"><span>{withCode(l.title)}</span><span className="shrink-0 text-sm font-normal text-muted">{l.minutes} min</span></p><p>{withCode(l.goal)}</p>{([['Start', l.start], ['Exercise', l.exercise], ['Check', l.check]] as const).map(([h, x]) => <div key={h}><b className="font-semibold">{h}</b><Prose text={x} /></div>)}</li>)}</ol></section>
      </div>
    )}
  </Maker>
);

// ── Work that looks alike ───────────────────────────────────────────────────
export function Alike({ team }: { team: Team }) {
  const [id, setId] = useState(team.assignments[0]?.id ?? '');
  const [data, setData] = useState<Similar | null>(null);
  const [open, setOpen] = useState<{ pair: Similar['pairs'][number]; a: Review; b: Review } | null>(null);
  const { busy, error, run } = useAsk();
  if (!team.assignments.length) return <section className="panel flex flex-1"><Empty wide art="snippet" title="There are no assignments yet">Write the first one under Work.</Empty></section>;
  const text = (r: Review, p: { fileName: string; from: number; to: number }) => r.files.find((f) => f.fileName === p.fileName)?.content.split('\n').slice(p.from - 1, p.to).join('\n') ?? '';
  return (
    <div className="flex flex-1 flex-col gap-6">
      <section className="panel flex flex-col items-start gap-4">
        <h2 className="font-semibold">Work that looks alike</h2>
        <p className="max-w-[90ch] text-muted">Compares the structure of the code, so new names or comments hide nothing. Code that most of the class has in common, such as a template you gave them, is left out. It says that two pieces are alike and never why. Small tasks have few solutions, and working together may be allowed.</p>
        <div className="flex w-full flex-wrap gap-3"><select aria-label="Assignment" className="input sm:max-w-md" value={id} onChange={(e) => { setId(e.target.value); setData(null); setOpen(null); }}>{team.assignments.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}</select><button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => { setOpen(null); setData(await getSimilar(team.id, id)); })}>{busy ? 'Comparing…' : 'Compare'}</button></div>
        <Failed error={error} />
        {data && <p role="status" className="font-medium">{data.pairs.length ? `${data.pairs.length} ${data.pairs.length === 1 ? 'pair looks' : 'pairs look'} alike, out of ${data.compared} submissions.` : `Nothing looks alike among ${data.compared} submissions.`}</p>}
        {data && data.tooShort.length > 0 && <p className="text-sm text-muted">Too short to compare: {data.tooShort.map(named).join(', ')}</p>}
        <ul className="w-full divide-y divide-line border-t border-line empty:hidden">{data?.pairs.map((p) => <li key={`${p.reviewA}${p.reviewB}`} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><b className="font-semibold tabular-nums">{Math.round(p.share * 100)}%</b> {named(p.a)} and {named(p.b)}</span><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { const [a, b] = await Promise.all([getReview(p.reviewA), getReview(p.reviewB)]); setOpen({ pair: p, a: a.review, b: b.review }); })}>Look at both</button></li>)}</ul>
      </section>
      {!data && <Ahead art="people" title="How the comparison works" steps={['Every submission is compared with every other one', 'Code that most of the class has in common is left out', 'You see both pieces side by side and decide what it means']} />}
      {open && open.pair.places.map((p, i) => (
        <section key={i} className="grid gap-4 xl:grid-cols-2">{([[open.a, p.a, open.pair.a], [open.b, p.b, open.pair.b]] as const).map(([r, at, who]) => <div key={r.id} className="panel min-w-0"><p className="mb-2 break-words text-sm"><Link href={`/reviews/${r.id}`} className="link font-medium">{named(who)}</Link> <span className="break-all font-mono text-muted">{at.fileName}:{at.from}</span></p><CodeLines code={text(r, at)} first={at.from} label={`Code of ${named(who)}`} className="max-h-96" /></div>)}</section>
      ))}
    </div>
  );
}
