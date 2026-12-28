'use client';

import Link from '@/components/Link';
import { useState } from 'react';
import { formatDate, type Severity, type Stats } from '@/lib/api';
import { categoryLabel, EFFORT, SEVERITIES, SEVERITY } from '@/lib/report';
import { withCode } from '@/components/review/shared';
import { Empty, Tent } from '@/components/ui';
import { Bars, type Bar } from './Bars';
import { ScoreChart } from './ScoreChart';

// A choice in one of the bar charts, which also filters the list of reviews.
export type Kind = { by: 'severities' | 'categories'; id: string } | null;
export const hasKind = (r: Stats['reviews'][number], kind: NonNullable<Kind>) => ((r[kind.by] as Record<string, number>)[kind.id] ?? 0) > 0;

type Props = { reviews: Stats['reviews']; oneProject: boolean; kind: Kind; onKind: (kind: Kind) => void };

export function Insights({ reviews, oneProject, kind, onKind }: Props) {
  const [table, setTable] = useState(false);
  if (!reviews.length) return <p className="panel text-muted">No checked reviews match these filters.</p>;
  const oldestFirst = reviews.toReversed();
  const newest = [...new Map(oldestFirst.map((r) => [r.project.id, r])).values()];
  const severities: Bar[] = SEVERITIES.map((s) => ({ id: s, label: SEVERITY[s].label, value: reviews.reduce((n, r) => n + r.severities[s], 0) }));
  const totals = new Map<string, number>();
  for (const r of reviews) for (const [c, n] of Object.entries(r.categories)) totals.set(c, (totals.get(c) ?? 0) + n);
  const categories: Bar[] = [...totals].map(([id, value]) => ({ id, label: categoryLabel(id), value })).sort((a, b) => b.value - a.value);
  const change = oldestFirst[oldestFirst.length - 1].score - oldestFirst[0].score;
  const tiles: [string, string | number, string][] = [
    ['Checked reviews', reviews.length, newest.length === 1 ? 'in 1 project' : `in ${newest.length} projects`],
    ['Average score', Math.round(reviews.reduce((n, r) => n + r.score, 0) / reviews.length), 'out of 100, automatic checks only'],
    ['Serious problems now', newest.reduce((n, r) => n + r.severities.critical + r.severities.high, 0), `critical or high, in the newest review${newest.length === 1 ? '' : ' of each project'}`],
    ...(oneProject && reviews.length > 1 ? [['Change in score', `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change)}`, 'from the first review shown to the last'] as [string, string, string]] : []),
  ];
  const choose = (by: 'severities' | 'categories') => (id: string | null) => onKind(id === null ? null : { by, id });

  return (
    <div className="flex flex-col gap-5">
      <dl className={`grid grid-cols-2 gap-5 sm:grid-cols-3 ${tiles.length > 3 ? 'xl:grid-cols-4' : ''}`}>
        {tiles.map(([label, value, note]) => (
          <div key={label} className="border-t-2 border-ink pt-3"><dt className="font-semibold">{label}</dt><dd><span className="mt-1 block text-5xl font-bold tabular-nums">{value}</span><span className="text-sm text-muted">{note}</span></dd></div>
        ))}
      </dl>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <section className="panel min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Score over time</h2>
            <button type="button" className="link min-h-11 text-sm sm:min-h-0" onClick={() => setTable(!table)}>{table ? 'Show the chart' : 'Show as a table'}</button>
          </div>
          {table ? (
            <div className="max-h-[230px] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted"><tr><th className="py-1.5 pr-4 font-medium">Date</th><th className="py-1.5 pr-4 font-medium">Project</th><th className="py-1.5 text-right font-medium">Score</th></tr></thead>
                <tbody className="divide-y divide-line border-t border-line">{reviews.map((r) => <tr key={r.id}><td className="py-2 pr-4"><Link className="link" href={`/reviews/${r.id}`}>{formatDate(r.createdAt)}</Link></td><td className="break-words py-2 pr-4">{r.project.name}</td><td className="py-2 text-right tabular-nums">{r.score}</td></tr>)}</tbody>
              </table>
            </div>
          ) : <ScoreChart key={`${reviews.length}${reviews[0].id}`} reviews={oldestFirst} joined={oneProject} />}
          {!oneProject && !table && <p className="mt-2 text-sm text-muted">Each dot is a review. Choose one project to see its scores joined by a line.</p>}
        </section>
        <section className="panel min-w-0">
          <h2 className="mb-2 font-semibold">Findings by severity</h2>
          <Bars bars={severities} chosen={kind?.by === 'severities' ? kind.id : null} onChoose={choose('severities')} />
        </section>
        <section className="panel min-w-0">
          <h2 className="mb-2 font-semibold">Findings by kind</h2>
          {categories.length ? <Bars bars={categories.slice(0, 8)} chosen={kind?.by === 'categories' ? kind.id : null} onChoose={choose('categories')} /> : <p className="text-muted">No findings yet.</p>}
          {categories.length > 8 && <p className="mt-2 text-sm text-muted">And {categories.length - 8} more kinds with fewer findings.</p>}
        </section>
      </div>
    </div>
  );
}

export const kindLabel = (kind: NonNullable<Kind>) => (kind.by === 'severities' ? `${SEVERITY[kind.id as Severity].label} severity` : categoryLabel(kind.id));

export function FixFirst({ items }: { items: Stats['fixFirst'] }) {
  if (!items.length) return <section className="panel flex"><Empty wide art="done" title="Nothing left to fix" action={<Link href="/new" className="btn-quiet">Check something new</Link>}>The newest review of each project has no open findings.</Empty></section>;
  return (
    <section className="panel">
      <h2 className="text-2xl font-bold">Fix first</h2>
      <p className="mt-1 text-sm text-muted">The most harm for the least work, from the newest review of each project.</p>
      <ol className={`mt-3 grid gap-x-8 ${items.length > 5 ? '2xl:grid-cols-2' : ''}`}>
        {items.map((f, i) => (
          <li key={f.id} className="border-t border-line">
            <Link href={`/reviews/${f.reviewId}?finding=${f.id}`} className="-mx-2 flex gap-4 rounded px-2 py-3 hover:bg-sunken">
              <Tent n={i + 1} className="text-xl" /><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{withCode(f.issue)}</span>
              <span className="mt-0.5 block break-words text-sm text-muted"><span className={`font-medium ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span> · {EFFORT[f.effort]} · {f.project} · <span className="font-mono">{f.fileName}{f.line && `:${f.line}`}</span></span></span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
