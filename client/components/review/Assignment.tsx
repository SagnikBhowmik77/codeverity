'use client';

import { useState } from 'react';
import { formatDate, matchAssignment, type ClassWork, type Assignment as Result, type RequirementStatus, type Review } from '@/lib/api';
import { AskButton, modelName, Skipped, useAsk, withCode } from './shared';
import { Ahead } from '@/components/ui';

const STATUS: Record<RequirementStatus, { label: string; colour: string }> = {
  missing: { label: 'Missing', colour: 'text-danger' }, partly: { label: 'Partly done', colour: 'text-warn' }, unclear: { label: 'Check yourself', colour: 'text-warn' }, met: { label: 'Done', colour: 'text-good' },
};
const ORDER = Object.keys(STATUS) as RequirementStatus[];

// work: set when this was handed in for a class. The teacher's text is then used as it is.
export function Assignment({ review, work, onSaved, onOpen }: { review: Review; work: ClassWork | null; onSaved: (a: Result) => void; onOpen: (fileName: string, line: number) => void }) {
  const result = review.ai!.learn?.assignment;
  const [brief, setBrief] = useState(work ? work.brief : result?.brief ?? '');
  const { busy, error, run } = useAsk();
  const count = (s: RequirementStatus) => result?.items.filter((i) => i.status === s).length ?? 0;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void run(async () => onSaved(await matchAssignment(review.id, brief))); }}>
        <div>
          <label htmlFor="brief" className="font-semibold">{work?.title ?? 'The assignment'}</label>
          <p className="mt-1 text-sm text-muted">{work ? `From your class${work.dueAt ? `, due ${formatDate(work.dueAt)}` : ''}.` : 'Paste what you were asked to build.'} Each requirement is looked for in the code. The text is sent to Google Gemini, like your code.</p>
        </div>
        <textarea id="brief" className="input min-h-64" maxLength={12000} disabled={busy} readOnly={work !== null} value={brief} onChange={(e) => setBrief(e.target.value)} />
        <AskButton submit busy={busy} error={error} quiet={Boolean(result)} disabled={brief.trim().length < 20}>{result ? 'Compare again' : 'Compare with the code'}</AskButton>
      </form>
      {result ? (
        <section className="panel min-w-0">
          <h2 className="font-semibold" role="status">{count('met')} of {result.items.length} requirements done</h2>
          <p className="mt-1 text-sm text-muted">Compared by {modelName(result.model)} by reading, without running your code. “Done” is only used when it could point at the code.{result.dropped > 0 && ` ${result.dropped} ${result.dropped === 1 ? 'requirement was' : 'requirements were'} left out for not being in your text.`}</p>
          <Skipped files={result.skippedFiles} />
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {result.items.toSorted((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)).map((r, i) => (
              <li key={i} className="grid gap-x-5 gap-y-1 py-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <p className={`text-sm font-semibold ${STATUS[r.status].colour}`}>{STATUS[r.status].label}</p>
                <div className="flex min-w-0 flex-col gap-1.5">
                  <h3 className="break-words font-medium">{withCode(r.task)}</h3>
                  <blockquote className="break-words text-sm text-muted">“{r.quote}”</blockquote>
                  <p className="break-words text-sm">{withCode(r.note)}</p>
                  {r.proof && <button type="button" className="link min-h-11 self-start break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(r.proof!.fileName, r.proof!.line)}>{r.proof.fileName}:{r.proof.line}</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Ahead art="done" title="What you will see here" steps={['Everything the assignment asks for, in its own words', 'What is done and what is missing', 'Where in your code it was found']} />
      )}
    </div>
  );
}
