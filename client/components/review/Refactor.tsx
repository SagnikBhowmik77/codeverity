'use client';

import { useState } from 'react';
import { CodeDiff } from '@/components/CodeDiff';
import { Message } from '@/components/ui';
import { refactorFile, type Measures, type Refactor as Result, type Review } from '@/lib/api';
import { AskButton, CopyButton, modelName, Prose, useAsk, withCode } from './shared';

const MEASURES: [keyof Measures, string][] = [['score', 'Score'], ['findings', 'Findings'], ['complexity', 'Complexity'], ['codeLines', 'Lines of code'], ['functions', 'Functions']];

export function Refactor({ review, onSaved }: { review: Review; onSaved: (fileName: string, r: Result) => void }) {
  const [fileName, setFileName] = useState(review.files[0].fileName);
  const { busy, error, run } = useAsk();
  const file = review.files.find((f) => f.fileName === fileName)!;
  const result = review.ai!.refactors[fileName];

  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-80">
          <label htmlFor="refactor-file" className="mb-1.5 block text-sm font-medium">File</label>
          <select id="refactor-file" className="input font-mono" value={fileName} disabled={busy} onChange={(e) => setFileName(e.target.value)}>
            {review.files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}
          </select>
        </div>
        <AskButton quiet={Boolean(result)} busy={busy} error={error} onClick={() => run(async () => onSaved(fileName, await refactorFile(review.id, fileName)))}>{result ? 'Refactor again' : 'Refactor this file'}</AskButton>
        {result && result.changes.length > 0 && <CopyButton key={result.content} text={result.content} label="Copy the new version" />}
        {!result && <p className="w-full max-w-[90ch] text-sm text-muted">The AI suggests changes, and CodeVerity applies them one at a time and checks the file again after each. A change that causes a new problem is left out. Your saved code stays as it is.</p>}
      </section>

      {result && (
        <>
          {result.changes.length > 0 && (
            <dl className="panel grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {MEASURES.map(([key, label]) => (
                <div key={key}>
                  <dt className="text-sm text-muted">{label}</dt>
                  <dd className="mt-1 text-xl font-semibold tabular-nums">{result.before[key]} <span aria-label="to" className="font-normal text-muted">→</span> {result.after[key]}</dd>
                </div>
              ))}
            </dl>
          )}
          {result.removedNames.length > 0 && <Message kind="warning"><p>These functions were renamed or removed. Update any other code that uses them: <span className="break-words font-mono">{result.removedNames.join(', ')}</span></p></Message>}
          <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
            {result.changes.length > 0 ? (
              <section aria-label="Before and after" className="relative min-h-[32rem] overflow-hidden rounded-lg border border-line bg-panel">
                <CodeDiff path={`${review.id}/refactor/${fileName}`} language={file.language} before={file.content} after={result.content} />
              </section>
            ) : <p className="panel text-muted">There is no change to show: {result.rejected.length ? 'none of the suggestions passed the checks.' : 'the AI had nothing to improve.'}</p>}
            <section className="panel min-w-0">
              <h2 className="font-semibold">What changed</h2>
              {result.changes.length > 0 && <Prose text={result.summary} className="mt-3" />}
              <ul className="mt-4 divide-y divide-line border-t border-line">
                {result.changes.map((c, i) => <li key={i} className="py-3"><h3 className="font-medium">{withCode(c.title)}</h3><Prose text={c.reason} className="mt-1 text-sm" /></li>)}
              </ul>
              {result.rejected.length > 0 && (
                <>
                  <h2 className="mt-5 font-semibold">Left out</h2>
                  <ul className="mt-3 divide-y divide-line border-t border-line text-sm">
                    {result.rejected.map((c, i) => <li key={i} className="py-3"><p className="font-medium">{withCode(c.title)}</p><p className="mt-1 text-muted">Because {withCode(c.reason)}</p></li>)}
                  </ul>
                </>
              )}
              <p className="mt-5 text-sm text-muted">Suggested by {modelName(result.model)}. The checks show it adds no known mistakes, not that it behaves the same, so test it before you use it.</p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
