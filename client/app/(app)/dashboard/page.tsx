'use client';

import { ArrowRight, X } from 'lucide-react';
import Link from '@/components/Link';
import { useEffect, useMemo, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { Today } from '@/components/dashboard/Tasks';
import { FixFirst, hasKind, Insights, kindLabel, type Kind } from '@/components/dashboard/Insights';
import { DeleteReview } from '@/components/DeleteReview';
import { ScoreScale } from '@/components/ScoreScale';
import { Empty, Loading, Message } from '@/components/ui';
import { formatDate, getReviews, getStats, STATUS_TEXT, type ReviewSummary, type Stats } from '@/lib/api';
import { LANGUAGE_IDS, LANGUAGES } from '@/lib/files';
import { scoreColour } from '@/lib/report';
import { useWords } from '@/lib/words';

const PERIODS = { all: 'All time', 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' };
const RESULTS: Record<string, [string, (r: ReviewSummary) => boolean]> = {
  good: ['Score 80 or more', (r) => r.score !== null && r.score >= 80],
  fair: ['Score 50 to 79', (r) => r.score !== null && r.score >= 50 && r.score < 80],
  poor: ['Score below 50', (r) => r.score !== null && r.score < 50],
  failed: ['Check failed', (r) => r.status === 'failed'],
};
const SORTS: Record<string, [string, (a: ReviewSummary, b: ReviewSummary) => number]> = {
  newest: ['Newest first', () => 0],
  oldest: ['Oldest first', (a, b) => a.createdAt.localeCompare(b.createdAt)],
  worst: ['Lowest score first', (a, b) => (a.score ?? 101) - (b.score ?? 101)],
  best: ['Highest score first', (a, b) => (b.score ?? -1) - (a.score ?? -1)],
};
const PAGE = 20;

export default function DashboardPage() {
  const { me } = useMe();
  const { t } = useWords();
  const [reviews, setReviews] = useState<ReviewSummary[] | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0); // loads again after a review was deleted
  const [now] = useState(() => Date.now());
  const [project, setProject] = useState('');
  const [period, setPeriod] = useState('all');
  const [kind, setKind] = useState<Kind>(null);
  const [text, setText] = useState('');
  const [language, setLanguage] = useState('');
  const [result, setResult] = useState('');
  const [sort, setSort] = useState('newest');
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    let current = true;
    Promise.all([getReviews(), getStats()]).then(([r, s]) => { if (current) { setReviews(r); setStats(s); } }, (err: Error) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [round]);

  const projects = useMemo(() => [...new Map((reviews ?? []).map((r) => [r.project.id, r.project.name]))], [reviews]);
  // The project may have lost its last review.
  const chosen = projects.some(([id]) => id === project) ? project : '';
  const inScope = (r: { project: { id: string }; createdAt: string }) => (!chosen || r.project.id === chosen) && (period === 'all' || now - Date.parse(r.createdAt) < Number(period) * 86_400_000);
  const charted = (stats?.reviews ?? []).filter(inScope);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const withKind = kind && new Set(charted.filter((r) => hasKind(r, kind)).map((r) => r.id));
  const found = (reviews ?? []).filter((r) => {
    const about = `${r.project.name} ${r.files.map((f) => f.fileName).join(' ')}`.toLowerCase();
    return inScope(r) && words.every((w) => about.includes(w)) && (!language || r.files.some((f) => f.language === language)) && (!result || RESULTS[result][1](r)) && (!withKind || withKind.has(r.id));
  }).sort(SORTS[sort][1]);
  const filtered = Boolean(words.length || language || result || kind);
  const select = (label: string, value: string, onChange: (v: string) => void, options: [string, string][]) => (
    <select aria-label={label} className="input" value={value} onChange={(e) => { onChange(e.target.value); setLimit(PAGE); }}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );

  return (
    <div className="flex flex-1 flex-col gap-6">
      <h1 className="font-bold">{me.fullName ? `${t('Welcome')}, ${me.fullName}` : t('Welcome')}</h1>
      {error && <Message kind="error">{error}</Message>}
      {reviews?.length === 0 && <Today />}
      {!reviews && !error && <Loading shape="cards">Loading your reviews…</Loading>}
      {reviews?.length === 0 && (
        <section className="panel flex flex-1">
          <Empty wide art="review" title="No reviews yet" action={<><Link href="/new" className="btn-primary">Check my code</Link><Link href="/new?sample=1" className="btn-quiet">Show me with sample code</Link></>}>Paste some code or upload files to start your first one. Not ready? The sample walks you through a small program with a few mistakes in it.</Empty>
        </section>
      )}
      {reviews && stats && reviews.length > 0 && (
        <>
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <FixFirst items={stats.fixFirst} />
            <div className="flex flex-col gap-5">
              {stats.reviews[0] && (
                <section aria-labelledby="latest" className="panel">
                  <div className="flex items-start justify-between gap-4"><div className="min-w-0"><h2 id="latest" className="text-2xl font-bold">Newest review</h2><p className="mt-1 break-words text-sm text-muted">{stats.reviews[0].project.name}, {formatDate(stats.reviews[0].createdAt)}</p></div><b className="text-5xl font-bold tabular-nums">{stats.reviews[0].score}</b></div>
                  <ScoreScale value={stats.reviews[0].score} className="mt-5" />
                  <Link href={`/reviews/${stats.reviews[0].id}`} className="link mt-2 inline-flex min-h-11 items-center gap-2 text-sm">Open the report<ArrowRight className="size-4" aria-hidden="true" /></Link>
                </section>
              )}
              <Today />
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3"><h2 className="text-2xl font-bold">How it is going</h2><div className="grid w-full gap-3 sm:w-auto sm:grid-cols-[16rem_12rem]">            {select('Project', chosen, setProject, [['', 'All projects'], ...projects])}
            {select('Period', period, setPeriod, Object.entries(PERIODS))}
          </div></div>
          {stats.reviews.length >= 60 && <p className="-mt-3 text-sm text-muted">The charts cover your 60 newest checked reviews.</p>}
          <Insights reviews={charted} oneProject={chosen !== '' || projects.length === 1} kind={kind} onKind={(k) => { setKind(k); setLimit(PAGE); }} />

          <section aria-labelledby="reviews" className="panel flex flex-1 flex-col">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="reviews" className="text-2xl font-bold">{t('Your reviews')}</h2>
              <p role="status" className="text-sm text-muted">{found.length === reviews.length ? `${reviews.length}` : `${found.length} of ${reviews.length}`}</p>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
              <input type="search" aria-label="Search by project or file name" placeholder="Search by project or file name" className="input" value={text} onChange={(e) => { setText(e.target.value); setLimit(PAGE); }} />
              {select('Language', language, setLanguage, [['', 'All languages'], ...LANGUAGE_IDS.map((l): [string, string] => [l, LANGUAGES[l].label])])}
              {select('Result', result, setResult, [['', 'Any result'], ...Object.entries(RESULTS).map(([v, [l]]): [string, string] => [v, l])])}
              {select('Order', sort, setSort, Object.entries(SORTS).map(([v, [l]]): [string, string] => [v, l]))}
            </div>
            {kind && <button type="button" className="btn-quiet mt-3 self-start" onClick={() => setKind(null)}>With findings: {kindLabel(kind)}<X className="size-4" aria-hidden="true" /><span className="sr-only">Remove this filter</span></button>}
            <ul className="mt-4 divide-y divide-line border-t border-line">
              {found.slice(0, limit).map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-x-2">
                  <Link href={`/reviews/${r.id}`} className="-ml-2 grid min-w-0 flex-1 basis-60 gap-1 rounded px-2 py-3 hover:bg-sunken md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)] md:items-center md:gap-4">
                    <span className="min-w-0"><span className="line-clamp-1 break-all font-medium">{r.project.name}</span><span className="block text-sm text-muted">{formatDate(r.createdAt)}</span></span>
                    <span className="min-w-0 text-sm text-muted"><span className="line-clamp-1 break-all font-mono">{r.files.map((f) => f.fileName).join(', ')}</span>{[...new Set(r.files.map((f) => LANGUAGES[f.language].label))].join(', ')}</span>
                    {r.score === null ? <span className="text-sm text-muted">{STATUS_TEXT[r.status]}</span> : <span className="flex items-center gap-3 text-sm"><span><b className={`text-xl font-bold tabular-nums ${scoreColour(r.score)}`}>{r.score}</b><span className="text-muted"> / 100</span></span><span aria-hidden="true" className="h-2 min-w-0 max-w-40 flex-1 bg-sunken"><span className="block h-2 bg-data" style={{ width: `${r.score}%` }} /></span></span>}
                  </Link>
                  <DeleteReview small id={r.id} name={r.project.name} onDeleted={() => setRound((n) => n + 1)} />
                </li>
              ))}
              {!found.length && <li className="py-6 text-muted">No review matches. {filtered && <button type="button" className="link min-h-11" onClick={() => { setText(''); setLanguage(''); setResult(''); setKind(null); }}>Clear the filters</button>}</li>}
            </ul>
            {found.length > limit && <button type="button" className="btn-quiet mt-4 self-start" onClick={() => setLimit(limit + PAGE)}>Show more</button>}
            {reviews.length >= 500 && <p className="mt-3 text-sm text-muted">Only your 500 newest reviews are listed.</p>}
          </section>
        </>
      )}
    </div>
  );
}
