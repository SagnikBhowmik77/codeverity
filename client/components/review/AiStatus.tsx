'use client';

import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { StylePick } from '@/components/StylePick';
import { formatDate, startAi, type Review } from '@/lib/api';
import { backupName, isPlain, NO_STYLE, styleText, type ReviewStyle } from '@/lib/fourth';
import { AI_PROBLEMS } from '@/lib/report';
import { useHintFirst } from '@/lib/hints';
import { AskButton, modelName, Prose, Skipped, useAsk } from './shared';

// What the AI review said as a whole, or why there is none.
export function AiStatus({ review, onStarted }: { review: Review; onStarted: () => void }) {
  const { busy, error, run } = useAsk();
  const [hintFirst] = useHintFirst();
  const { ai } = review;
  const [style, setStyle] = useState<ReviewStyle>(ai?.style ?? NO_STYLE);
  const [choosing, setChoosing] = useState(false);
  const [backup, setBackup] = useState<string | null>(null);
  useEffect(() => { if (!ai) backupName().then(setBackup, () => {}); }, [ai]);
  const start = () => run(async () => { await startAi(review.id, isPlain(style) ? null : style); onStarted(); });

  if (ai?.status === 'waiting' || ai?.status === 'running') {
    return <p role="status" className="panel flex items-center gap-2.5 text-muted"><LoaderCircle className="size-4 shrink-0 animate-spin" aria-hidden="true" />The AI is reading your code. This usually takes about a minute. The automatic checks are ready below.</p>;
  }
  if (!ai || ai.status === 'failed') {
    return (
      <section aria-label="AI review" className="panel flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-[80ch]">
          <h2 className="font-semibold">{ai ? 'The AI review did not finish' : 'No AI review yet'}</h2>
          <p className="mt-1 text-sm text-muted">{ai ? AI_PROBLEMS[ai.problem ?? 'internal'] : `It looks for mistakes the automatic checks cannot see. Your code is sent to ${backup ? `Google Gemini, or to ${backup} when Gemini has no room. Gemini’s` : 'Google Gemini, whose'} free tier may use it to improve Google products.`}</p>
        </div>
        <AskButton busy={busy} error={error} onClick={start}>{ai ? 'Try again' : 'Run the AI review'}</AskButton>
      </section>
    );
  }
  const { secondOpinion: second } = ai;
  return (
    <section aria-label="AI review" className="panel grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="flex flex-col gap-3">
      <h2 className="font-semibold">AI review</h2>
      {hintFirst ? <p className="text-muted">The summary is hidden while “Hint first” is on, because it names the problems.</p> : <Prose text={ai.summary} />}
      <p className="text-sm text-muted">
        Read by {modelName(ai.model)}.
        {second.status === 'done' && ` Serious findings were checked again by ${modelName(second.model)}.`}
        {second.status === 'unavailable' && ' No second model was free to check the serious findings.'}
        {ai.style && !isPlain(ai.style) && ` You asked for: ${styleText(ai.style)}.`}
        {ai.savedAt && ` This code has not changed since ${formatDate(ai.savedAt)}, so the answer from then is shown and no new one was paid for. “Run it again” asks for a new one.`}
        {ai.dropped > 0 && ` ${ai.dropped} ${ai.dropped === 1 ? 'claim was' : 'claims were'} thrown away because the quoted code is not in your files.`}
        {' '}It can still miss problems or be wrong, so it does not change the score.
      </p>
      <Skipped files={ai.skippedFiles} />
      </div>
      {review.access === 'own' && <div className="flex flex-wrap items-start gap-2"><AskButton quiet busy={busy} error={error} onClick={start}>Run it again</AskButton><button type="button" className="btn-quiet" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>Change what it looks at</button></div>}
      {choosing && <div className="lg:col-span-2"><StylePick value={style} onChange={setStyle} disabled={busy} /></div>}
    </section>
  );
}
