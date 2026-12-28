'use client';

import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Progress, Thinking } from '@/components/learn/Progress';
import { Revise } from '@/components/learn/Revise';
import { Daily, ReadingTrainer } from '@/components/learn/Train';
import { AskButton, useAsk, withCode } from '@/components/review/shared';
import { Empty, Loading, Message } from '@/components/ui';
import { formatDate, getLearning, makePractice, type Habit, type Learning } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { categoryLabel } from '@/lib/report';
import { useCurrentTab } from '@/lib/current';
import { useWords } from '@/lib/words';
import { getProgress, type Progress as ProgressData } from '@/lib/tools';

const TRENDS: Record<Habit['trend'], { label: string; colour: string }> = {
  early: { label: 'Too early for a trend', colour: 'text-muted' },
  gone: { label: 'Not in your last 3 reviews', colour: 'text-good' },
  better: { label: 'Getting rarer', colour: 'text-good' },
  steady: { label: 'About the same', colour: 'text-muted' },
  worse: { label: 'Coming up more often', colour: 'text-danger' },
};
const rate = (n: number) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10);

function HabitCard({ habit: h }: { habit: Habit }) {
  const router = useRouter();
  const { busy, error, run } = useAsk();
  const { example: e } = h;
  const practise = () => run(async () => { const made = await makePractice(e.reviewId, e.findingId); router.push(`/learn/${e.reviewId}/${made.id}`); });
  return (
    <li className="panel flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-lg font-semibold">{categoryLabel(h.category)}</h3>
        <p className={`text-sm font-medium ${TRENDS[h.trend].colour}`}>{TRENDS[h.trend].label}</p>
      </div>
      <p className="text-sm text-muted">
        In {h.seen} of {h.of} reviews.
        {h.trend !== 'early' && ` Per 100 lines of code: ${rate(h.before)} in the older half, ${rate(h.now)} in the newer half.`}
      </p>
      <ol aria-label="Your reviews, oldest first" className="flex flex-wrap items-center gap-1">
        {h.strip.map((s) => (
          <li key={s.reviewId}>
            <Link href={`/reviews/${s.reviewId}`} title={`${formatDate(s.date)}: ${s.count || 'none'}`} aria-label={`${formatDate(s.date)}: ${s.count || 'none'}`} className={`flex size-11 items-center justify-center rounded-lg border text-sm tabular-nums sm:size-9 ${s.count ? 'border-mark bg-mark font-semibold text-on-mark' : 'border-line text-muted'}`}>{s.count}</Link>
          </li>
        ))}
      </ol>
      <p className="text-sm">
        <span className="text-muted">Example: </span>
        <Link href={`/reviews/${e.reviewId}?finding=${e.findingId}`} className="link break-words">{withCode(e.issue)}</Link>
        <span className="break-words text-muted"> in {e.project}, {e.fileName}{e.line && `:${e.line}`}</span>
      </p>
      <div className="mt-auto">
        {e.canPractise ? <AskButton quiet busy={busy} error={error} onClick={practise}>Practise this</AskButton> : <p className="text-sm text-muted">Practice needs a review with the AI part.</p>}
      </div>
    </li>
  );
}

const TABS = { progress: 'Progress', revise: 'Revise', daily: 'Daily challenge', reading: 'Reading', habits: 'Habits and exercises', replay: 'How projects grew' } as const;
type Tab = keyof typeof TABS;

export default function LearnPage() {
  const { t: word } = useWords();
  const [tab, setTab] = useState<Tab>('progress');
  const [progress, setProgress] = useState<ProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [due, setDue] = useState(0);
  const row = useCurrentTab<HTMLElement>(tab);
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t && t in TABS) setTab(t as Tab); }, []);
  // Counted again whenever the overview opens, because the other tabs change it.
  useEffect(() => { if (tab === 'progress') getProgress().then((p) => { setProgress(p); setDue(p.due); }, (e: Error) => setError(e.message)); }, [tab]);
  const open = (t: Tab) => { setTab(t); window.history.replaceState(null, '', t === 'progress' ? '/learn' : `/learn?tab=${t}`); };
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div>
        <h1 className="text-4xl font-bold">{word('Learn')}</h1>
        <p className="mt-1 text-muted">What you understand, what keeps coming back in your code, and exercises for both.</p>
      </div>
      <nav ref={row} aria-label="Learn" className="tabs">
        {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => open(t)} className="tab">{word(TABS[t])}{t === 'revise' && due > 0 && ` (${due})`}</button>)}
      </nav>
      {tab === 'progress' && (progress ? <Progress data={progress} /> : error ? <Message kind="error">{error}</Message> : <Loading>Loading your progress…</Loading>)}
      {tab === 'revise' && <Revise onCount={setDue} />}
      {tab === 'daily' && <Daily />}
      {tab === 'reading' && <ReadingTrainer />}
      {tab === 'habits' && <Habits />}
      {tab === 'replay' && <Thinking />}
    </div>
  );
}

function Habits() {
  const [data, setData] = useState<Learning | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getLearning().then(setData, (err: Error) => setError(err.message)); }, []);

  if (error) return <Message kind="error">{error}</Message>;
  if (!data) return <Loading>Loading what you can learn from…</Loading>;
  const { reviews, habits, practice } = data;
  return (
      <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="habits" className="flex min-w-0 flex-col gap-3">
          <h2 id="habits" className="text-xl font-semibold">Habits</h2>
          {habits.length ? (
            <>
              <p className="text-sm text-muted">Kinds of problem found in at least two of your {reviews} reviews of new code. Reviews of a fixed version are not counted again.</p>
              <ul className={`grid flex-1 gap-5 ${habits.length > 1 ? 'lg:grid-cols-2 min-[1900px]:grid-cols-3' : ''}`}>{habits.map((h) => <HabitCard key={h.category} habit={h} />)}</ul>
            </>
          ) : (
            <div className="panel flex flex-1">
              <Empty wide art={reviews < 2 ? 'cards' : 'done'} title={reviews < 2 ? 'Habits show up after two reviews' : 'No kind of problem has come back so far'} action={<Link href="/new" className="btn-primary">New review</Link>}>{reviews < 2 ? `You have ${reviews === 0 ? 'none' : 'one'} so far. Reviews of a fixed version of the same code do not count.` : `That is across ${reviews} reviews.`}</Empty>
            </div>
          )}
        </section>
        <section aria-labelledby="practice" className="flex min-w-0 flex-col gap-3">
          <h2 id="practice" className="text-xl font-semibold">Exercises</h2>
          <div className="panel flex flex-1 flex-col">
            {practice.length ? (
              <ul className="-my-3 divide-y divide-line">
                {practice.map((p) => (
                  <li key={p.id}>
                    <Link href={`/learn/${p.reviewId}/${p.id}`} className="-mx-2 block rounded-lg px-2 py-3 hover:bg-sunken">
                      <span className="block break-words font-medium">{p.title}</span>
                      <span className="mt-0.5 block break-words text-sm text-muted">{p.state === 'solved' ? <span className="font-medium text-good">Solved</span> : 'Not solved yet'} · {categoryLabel(p.category)} · {LANGUAGES[p.language].label} · from {p.project}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty art="review" title="No exercises yet">Open a finding in a review with the AI part and choose “Practise this mistake”. You get a new little problem with the same kind of mistake in it.</Empty>}
          </div>
        </section>
      </div>
  );
}
