'use client';

import { ArrowRight } from 'lucide-react';
import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { TASK_STATUS } from '@/components/review/FindingTools';
import { withCode } from '@/components/review/shared';
import { getMyTasks, getProgress, type MyTask, type Progress } from '@/lib/tools';

const day = (iso: string) => new Date(`${iso}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const NEXT = [['/tools?tab=before', 'Check your work before you hand it in'], ['/community', 'Find this week’s hidden bug']] as const;

// What to do today: findings somebody gave you, cards to revise, and the streak.
export function Today() {
  const [tasks, setTasks] = useState<MyTask[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  useEffect(() => { getMyTasks().then(setTasks, () => {}); getProgress().then(setProgress, () => {}); }, []);
  const u = progress?.understanding.value;
  return (
    <div className="flex flex-col gap-5 empty:hidden">
      {progress && (
        <section aria-label="Your day" className="panel grid grid-cols-2 items-end gap-x-6 gap-y-4">
          <Link href="/learn" className="group min-h-11"><b className="block text-4xl font-bold tabular-nums">{progress.streak.current}</b> <span className="text-sm text-muted group-hover:underline">{progress.streak.current === 1 ? 'day' : 'days'} in a row{!progress.streak.today && progress.streak.current > 0 && ', today is open'}</span></Link>
          <Link href="/learn" className="group min-h-11"><b className="block text-4xl font-bold tabular-nums">{u ?? '–'}</b> <span className="text-sm text-muted group-hover:underline">{u === null || u === undefined ? 'understanding, not measured yet' : 'understanding'}</span></Link>
          <span className="col-span-2 flex flex-wrap gap-2">{progress.due > 0 && <Link href="/learn?tab=revise" className="btn-quiet">Revise {progress.due} {progress.due === 1 ? 'card' : 'cards'}</Link>}<Link href="/learn?tab=daily" className="btn-quiet">Daily challenge</Link></span>
          <ul className="col-span-2 border-t border-line pt-2 text-sm">{NEXT.map(([href, text]) => <li key={href}><Link href={href} className="flex min-h-11 items-center justify-between gap-3 font-semibold underline-offset-4 hover:underline">{text}<ArrowRight className="size-4 shrink-0 text-muted" aria-hidden="true" /></Link></li>)}</ul>
        </section>
      )}
      {tasks.length > 0 && (
        <section aria-labelledby="tasks" className="panel min-w-0">
          <h2 id="tasks" className="font-semibold">For you to fix <span className="tabular-nums text-muted">({tasks.length})</span></h2>
          <ul className="mt-3 max-h-72 divide-y divide-line overflow-y-auto border-t border-line">{tasks.map((t) => <li key={t.id}><Link href={`/reviews/${t.reviewId}?finding=${t.findingId}`} className="-mx-2 block rounded-lg px-2 py-3 hover:bg-sunken"><span className="block break-words font-medium">{withCode(t.issue)}</span><span className="text-sm text-muted">{t.project} · {TASK_STATUS[t.status]}{t.dueOn && <span className={t.dueOn < today() ? 'font-medium text-danger' : ''}> · {t.dueOn < today() ? 'was due' : 'due'} {day(t.dueOn)}</span>}</span></Link></li>)}</ul>
        </section>
      )}
    </div>
  );
}
