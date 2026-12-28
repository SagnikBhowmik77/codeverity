'use client';

import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { CodeLines } from '@/components/review/parts';
import { useAsk, withCode } from '@/components/review/shared';
import { Empty, Loading, Message } from '@/components/ui';
import { formatDate } from '@/lib/api';
import { getCards, gradeCard, removeCard, type Card } from '@/lib/tools';

// Your own old mistakes, shown again just before you would forget them.
export function Revise({ onCount }: { onCount: (due: number) => void }) {
  const [data, setData] = useState<{ due: Card[]; all: number; nextAt: string | null } | null>(null);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setData(await getCards())); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  if (!data) return error ? <Message kind="error">{error}</Message> : <Loading>Loading your cards…</Loading>;
  const [card] = data.due;
  const next = async (work: Promise<unknown>, gone = false) => {
    await work;
    const rest = data.due.slice(1);
    setShown(false);
    setDone(done + (gone ? 0 : 1));
    // The server sends some at a time, so ask again when they are finished.
    const fresh = rest.length ? { ...data, due: rest, all: data.all - (gone ? 1 : 0) } : await getCards();
    setData(fresh);
    onCount(fresh.due.length);
  };
  if (!card) {
    return (
      <section role="status" className="panel flex flex-1 flex-col">
        <Empty wide art={data.all ? 'done' : 'cards'} title={data.all ? 'Nothing to revise right now' : 'No cards yet'} action={<Link href="/dashboard" className="btn-quiet">Go to your reviews</Link>}>{data.all ? `You have ${data.all} ${data.all === 1 ? 'card' : 'cards'}.${data.nextAt ? ` The next one comes back ${formatDate(data.nextAt)}.` : ''}` : 'Open a finding in one of your reviews and choose “Revise it later”, or let “Find the bugs” add what you missed. Each one comes back after a day, then after longer and longer breaks.'}
        {done > 0 && <p className="mt-2 font-semibold text-good">{done} done just now.</p>}</Empty>
      </section>
    );
  }
  const { front, back } = card;
  return (
    <section className="panel grid flex-1 gap-5 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-3">
        <p className="text-sm text-muted">{data.due.length} to do now · <Link href={`/reviews/${card.reviewId}`} className="link">{front.fileName}</Link></p>
        <h2 className="text-xl font-semibold">What is wrong here?</h2>
        <CodeLines key={card.id} code={front.code} first={front.firstLine} at={shown ? front.line : null} label="Your code" className="max-h-[60vh]" />
        {!shown && front.hint && <details className="text-sm"><summary className="min-h-11 cursor-pointer content-center font-medium">Hint</summary>{withCode(front.hint)}</details>}
      </div>
      <div className="flex min-w-0 flex-col items-start gap-4">
        {!shown ? <><p className="text-muted">Say it to yourself first. Then look.</p><button type="button" className="btn-primary" onClick={() => setShown(true)}>Show the answer</button></> : (
          <>
            <h3 className="text-lg font-semibold">{withCode(back.issue)}</h3>
            <p>{withCode(back.why)}</p>
            <p><b className="font-semibold">Better.</b> {withCode(back.fix)}</p>
            <div role="group" aria-label="How well did you know it?" className="flex flex-wrap gap-2">
              {([['again', 'I did not know it'], ['hard', 'I had to think'], ['good', 'I knew it']] as const).map(([g, label]) => <button key={g} type="button" className={g === 'good' ? 'btn-primary' : 'btn-quiet'} disabled={busy} onClick={() => run(() => next(gradeCard(card.id, g)))}>{label}</button>)}
            </div>
          </>
        )}
        {error && <Message kind="error">{error}</Message>}
        <button type="button" className="link mt-auto min-h-11 text-sm" disabled={busy} onClick={() => run(() => next(removeCard(card.id), true))}>Remove this card</button>
      </div>
    </section>
  );
}
