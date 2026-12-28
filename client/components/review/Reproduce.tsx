'use client';

import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Cases, RunNotes } from '@/components/learn/Cases';
import { makePractice, reproduce, type Repro, type Review, type SavedFinding } from '@/lib/api';
import { applyFixes } from '@/lib/fixes';
import { canRun, runCases, type RunResult } from '@/lib/run';
import { sayOutcome } from '@/lib/tools';
import type { Preset } from './Run';
import { AskButton, modelName, useAsk, withCode } from './shared';

type Outcome = { now: RunResult; fixed: RunResult | null };

function verdict({ now, fixed }: Outcome): string {
  const status = now.results[0].status;
  if (status === 'error') return 'The test could not run, so it shows nothing about this finding.';
  if (status === 'pass') return 'Not reproduced: your code gives the right result here. The finding may be wrong, or this test may miss it.';
  const said = 'Reproduced: the test fails on your code.';
  if (!fixed) return said;
  return fixed.results[0].status === 'pass' ? `${said} With the suggested change it passes.` : `${said} With the suggested change it still fails, so do not rely on that change.`;
}

// Shows a problem happening in the browser, and turns it into practice.
export function Reproduce({ review, finding, onSaved, onReplay }: { review: Review; finding: SavedFinding; onReplay: (p: Preset) => void; onSaved: (id: string, repro: Repro) => void }) {
  const router = useRouter();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const asking = useAsk();
  const practising = useAsk();
  const learn = review.ai!.learn;
  const repro = learn?.repros?.[finding.id];
  const mine = learn?.practice?.find((e) => e.findingId === finding.id && e.state !== 'broken');
  const file = review.files.find((f) => f.fileName === finding.fileName)!;

  const show = () => asking.run(async () => {
    let known = repro;
    if (!known) { known = await reproduce(review.id, finding.id); onSaved(finding.id, known); }
    if (!known.test) return;
    const now = await runCases(review.files, file.fileName, [known.test]);
    const { content, done } = applyFixes(file.content, [finding]);
    const fixed = done && now.results[0].status !== 'pass' ? await runCases(review.files.map((f) => (f === file ? { ...f, content } : f)), file.fileName, [known.test]) : null;
    setOutcome({ now, fixed });
    // A failing test shows the finding is right. A passing one proves nothing: the test may miss it.
    if (now.results[0].status === 'fail' || now.results[0].status === 'slow') await sayOutcome(review.id, finding.id, true, 'reproduced').catch(() => {});
  });
  const practise = () => practising.run(async () => { const e = await makePractice(review.id, finding.id); router.push(`/learn/${review.id}/${e.id}`); });

  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3">
      <div className="flex flex-wrap gap-2">
        {canRun(file.language) && !(repro && !repro.test) && <AskButton quiet busy={asking.busy} error={asking.error} onClick={show}>{outcome ? 'Run it again' : 'Reproduce it'}</AskButton>}
        {mine ? <Link href={`/learn/${review.id}/${mine.id}`} className="btn-quiet">Open your exercise</Link>
          : <AskButton quiet busy={practising.busy} error={practising.error} onClick={practise}>Practise this mistake</AskButton>}
      </div>
      {repro && !repro.test && <p className="text-muted">Running the code cannot show this problem. {withCode(repro.reason)}</p>}
      {outcome && repro?.test && (
        <div className="flex flex-col gap-2">
          <p role="status" className="font-medium">{verdict(outcome)}</p>
          <RunNotes run={outcome.now} />
          <Cases cases={[repro.test]} run={outcome.now} className="border-y border-line" />
          {outcome.now.results[0].status !== 'error' && <div><button type="button" className="btn-quiet" onClick={() => onReplay({ fileName: file.fileName, setup: repro.test!.setup, call: repro.test!.call })}>Walk through it in the time machine</button></div>}
          <p className="text-muted">Test written by {modelName(repro.model)} and run in your browser.</p>
        </div>
      )}
    </div>
  );
}
