'use client';

import { Check, Lock } from 'lucide-react';
import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { ScoreChart } from '@/components/dashboard/ScoreChart';
import { withCode } from '@/components/review/shared';
import { Ahead, Empty, Message } from '@/components/ui';
import { formatDate, getProjects, type Project } from '@/lib/api';
import { categoryLabel, scoreColour, SEVERITY } from '@/lib/report';
import { ACTIVITIES, getReplay, type Progress as Data, type Replayed, type Skill } from '@/lib/tools';

const LEVELS = ['Not started', 'Started', 'Good', 'Solid'];

function Days({ days }: { days: string[] }) {
  // Seventeen weeks, a column each, ending today.
  const [end] = useState(() => new Date());
  const has = new Set(days);
  const name = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const all = Array.from({ length: 17 * 7 }, (_, i) => { const d = new Date(end); d.setDate(d.getDate() - (17 * 7 - 1 - i)); return d; });
  return (
    <div role="img" aria-label={`You practised on ${all.filter((d) => has.has(name(d))).length} of the last ${all.length} days`} className="grid w-full max-w-md grid-flow-col grid-rows-7 gap-1">
      {all.map((d) => <span key={name(d)} title={`${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}${has.has(name(d)) ? ': practised' : ''}`} className={`aspect-square rounded-sm border ${has.has(name(d)) ? 'border-good bg-good' : 'border-line'}`} />)}
    </div>
  );
}

function SkillCard({ skill: s, all }: { skill: Skill; all: Skill[] }) {
  const needs = s.needs.map((n) => all.find((x) => x.id === n)?.title ?? n);
  return (
    <li className={`flex min-w-0 flex-col gap-1.5 rounded-lg border p-4 text-sm ${s.level === 3 ? 'border-ink' : 'border-line'}`}>
      <p className="flex items-center justify-between gap-2 text-base font-medium">{s.title}{!s.open ? <Lock className="size-4 shrink-0 text-muted" aria-label="Locked" /> : s.level === 3 && <Check className="size-4 shrink-0 text-good" aria-hidden="true" />}</p>
      <div className="flex gap-1" aria-hidden="true">{[1, 2, 3].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full ${s.level >= n ? 'bg-good' : 'bg-sunken'}`} />)}</div>
      <p className="font-medium text-muted">{s.open ? LEVELS[s.level] : `Opens after ${needs.join(' and ')}`}</p>
      {s.open && <p>{s.next}</p>}
    </li>
  );
}

export function Progress({ data }: { data: Data }) {
  const { understanding: u, code, streak, skills, badges, recent } = data;
  const earned = badges.filter((b) => b.earned);
  const gap = u.value !== null && code !== null && code - u.value >= 25;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-[1fr_1fr_1.4fr]">
        <section className="panel flex flex-col gap-2">
          <h2 className="font-semibold">Understanding</h2>
          <p>{u.value === null ? <b className="text-2xl font-semibold text-muted">Not measured yet</b> : <><b className={`text-5xl font-semibold tabular-nums ${scoreColour(u.value)}`}>{u.value}</b><span className="text-muted"> / 100</span></>}</p>
          <p className="text-sm text-muted">{u.value === null ? `Do ${u.needed} more ${u.needed === 1 ? 'exercise' : 'exercises'} to see it. A viva, a prediction or a rebuild counts.` : 'How well you explain, predict and rebuild code.'}{code !== null && ` Your code itself scores ${code}.`}</p>
          {gap && <Message kind="warning">Your code is better than your grasp of it. That happens when a tool wrote much of it. A viva or a rebuild closes the gap.</Message>}
          {u.parts.length > 0 && <ul className="mt-2 divide-y divide-line border-t border-line text-sm">{u.parts.map((p) => <li key={p.kind} className="flex justify-between gap-3 py-2"><span>{ACTIVITIES[p.kind]} <span className="text-muted">({p.times})</span></span><span className="tabular-nums">{p.value}%</span></li>)}</ul>}
        </section>
        <section className="panel flex flex-col gap-2">
          <h2 className="font-semibold">Streak</h2>
          <p><b className="text-5xl font-semibold tabular-nums">{streak.current}</b><span className="text-muted"> {streak.current === 1 ? 'day' : 'days'} in a row</span></p>
          <p className="text-sm text-muted">{streak.today ? 'Today counts already.' : streak.current ? 'Do one thing today to keep it.' : 'Check some code or do an exercise to start one.'} Your longest was {streak.longest}.</p>
          <div className="mt-2"><Days days={streak.days} /></div>
        </section>
        <section className="panel flex min-w-0 flex-col gap-2 md:col-span-2 xl:col-span-1">
          <h2 className="font-semibold">Badges <span className="tabular-nums text-muted">({earned.length} of {badges.length})</span></h2>
          <ul className="grid max-h-80 gap-x-6 overflow-y-auto text-sm sm:grid-cols-2">
            {[...earned, ...badges.filter((b) => !b.earned)].map((b) => <li key={b.id} className="border-t border-line py-2.5"><p className={`flex justify-between gap-2 font-medium ${b.earned ? 'text-good' : ''}`}><span>{b.title}</span><span className="tabular-nums">{b.earned ? <Check className="size-4" aria-label="Earned" /> : `${Math.min(b.have, b.need)}/${b.need}`}</span></p><p className="text-muted">{b.how}</p></li>)}
          </ul>
        </section>
      </div>
      <section className="panel">
        <h2 className="font-semibold">Skills</h2>
        <p className="mt-1 text-sm text-muted">They grow when that kind of problem stays out of your new code, and when you practise it.</p>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 min-[1700px]:grid-cols-5">{skills.map((s) => <SkillCard key={s.id} skill={s} all={skills} />)}</ul>
      </section>
      {recent.length > 0 && (
        <section className="panel"><h2 className="font-semibold">Lately</h2><ul className="mt-3 grid gap-x-8 text-sm sm:grid-cols-2 xl:grid-cols-3">{recent.map((a) => <li key={a.id} className="flex justify-between gap-3 border-t border-line py-2.5"><span className="min-w-0"><span className="font-medium">{a.reviewId ? <Link href={`/reviews/${a.reviewId}`} className="link">{ACTIVITIES[a.kind]}</Link> : ACTIVITIES[a.kind]}</span><span className="block text-muted">{a.topic && `${categoryLabel(a.topic)}, `}{formatDate(a.createdAt)}</span></span><span className="tabular-nums">{Math.round(a.points * 100)}%</span></li>)}</ul></section>
      )}
    </div>
  );
}

// ── Thinking replay: how one project grew ───────────────────────────────────
export function Thinking() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [id, setId] = useState('');
  const [data, setData] = useState<Replayed | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getProjects().then((p) => { setProjects(p); setId(p[0]?.id ?? ''); }, (e: Error) => setError(e.message)); }, []);
  useEffect(() => {
    if (!id) return;
    let current = true;
    setData(null);
    setError(null);
    getReplay(id).then((d) => { if (current) setData(d); }, (e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [id]);
  if (projects && !projects.length) return <section className="panel flex flex-1"><Empty wide art="review" title="No projects yet" action={<Link href="/new" className="btn-primary">New review</Link>}>Check some code twice, before and after you change it, and you can see here how it grew.</Empty></section>;
  const key = (f: { issue: string; fileName: string }) => `${f.fileName} ${f.issue}`;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-col gap-4">
        <h2 className="font-semibold">How a project grew</h2>
        <p className="max-w-[90ch] text-sm text-muted">Every version in order, with what you fixed, what came back and what you practised in between.</p>
        {projects && <select aria-label="Project" className="input sm:max-w-md" value={id} onChange={(e) => setId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        {error && <Message kind="error">{error}</Message>}
        {data && data.versions.length > 1 && <ScoreChart joined reviews={data.versions.map((v) => ({ id: v.id, createdAt: v.createdAt, score: v.score, project: { id, name: data.project } }))} />}
      </section>
      {data && (
        <ol className="grid flex-1 gap-5 lg:grid-cols-2 min-[1700px]:grid-cols-3">
          {data.versions.map((v, i) => {
            const old = data.versions[i - 1];
            const before = new Set(old?.findings.map(key));
            const now = new Set(v.findings.map(key));
            const fixed = old?.findings.filter((f) => !now.has(key(f))) ?? [];
            const fresh = v.findings.filter((f) => !before.has(key(f)));
            const back = old ? fresh.filter((f) => data.versions.slice(0, i - 1).some((x) => x.findings.some((y) => key(y) === key(f)))) : [];
            return (
              <li key={v.id} className="panel flex min-w-0 flex-col gap-2 text-sm">
                <p className="flex flex-wrap items-baseline justify-between gap-2"><Link href={`/reviews/${v.id}`} className="link min-h-11 content-center text-base font-semibold sm:min-h-0">Version {i + 1}</Link><span><b className={`text-lg font-semibold tabular-nums ${scoreColour(v.score)}`}>{v.score}</b>{old && <span className="text-muted"> ({v.score - old.score > 0 && '+'}{v.score - old.score})</span>}</span></p>
                <p className="text-muted">{formatDate(v.createdAt)}, {v.codeLines} lines of code</p>
                {v.did.length > 0 && <p><b className="font-semibold">You practised.</b> {[...new Set(v.did.map((d) => ACTIVITIES[d.kind]))].join(', ')}</p>}
                {fixed.length > 0 && <div><p className="font-semibold text-good">Fixed ({fixed.length})</p><ul className="list-disc pl-5">{fixed.slice(0, 5).map((f, n) => <li key={n} className="break-words">{withCode(f.issue)}</li>)}</ul></div>}
                {back.length > 0 && <p className="font-semibold text-warn">{back.length} came back after being fixed before</p>}
                {fresh.length > 0 && <div><p className="font-semibold">{old ? 'New' : 'Found'} ({fresh.length})</p><ul className="list-disc pl-5">{fresh.slice(0, 5).map((f, n) => <li key={n} className="break-words"><span className={SEVERITY[f.severity].colour}>{SEVERITY[f.severity].label}</span> {withCode(f.issue)}</li>)}</ul></div>}
                {old && !fixed.length && !fresh.length && <p className="text-muted">Nothing changed in what was found.</p>}
              </li>
            );
          })}
          {data.versions.length === 1 && <li className="flex min-[1700px]:col-span-2"><Ahead art="cards" title="Send in the next version to see it grow" steps={['Open the review and choose “Fix and review again”', 'Change the code and check it', 'Here you see what you fixed, what is new and what came back']} /></li>}
        </ol>
      )}
    </div>
  );
}
