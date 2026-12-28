'use client'; // it shares helpers with the interactive parts of the review page

import { useSyncExternalStore } from 'react';
import type { SharedReview } from '@/lib/api';
import { formatDate } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { SEVERITIES, SEVERITY } from '@/lib/report';
import { ScoreScale } from '@/components/ScoreScale';
import { Tent } from '@/components/ui';
import { Score } from './Score';
import { modelName, Prose, withCode } from './shared';

const code = 'overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-[0.92em]';

// The whole report as one plain document: for shared links, printing and PDF.
export function ReportView({ review }: { review: SharedReview }) {
  const { report, ai, findings } = review;
  // The server does not know the reader's time zone, so it writes the plain date first.
  const date = useSyncExternalStore(() => () => {}, () => formatDate(review.createdAt), () => review.createdAt.slice(0, 10));
  const counts = SEVERITIES.map((s) => [s, findings.filter((f) => f.severity === s).length] as const).filter(([, n]) => n > 0);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words text-4xl font-bold">{review.project.name}</h1>
          <p className="mt-1 text-muted">Reviewed by CodeVerity, {date}</p>
        </div>
        <div className="w-full max-w-sm"><p className="flex items-baseline justify-between gap-4"><span className="text-sm text-muted">Score, automatic checks only</span><b className="text-5xl font-bold tabular-nums">{report.score.value}</b></p><ScoreScale value={report.score.value} className="mt-2" /></div>
      </header>

      {ai && (
        <section className="panel">
          <h2 className="font-semibold">AI review</h2>
          <div lang={ai.language} className="mt-3"><Prose text={ai.summary} /></div>
          <p className="mt-3 text-sm text-muted">Read by {modelName(ai.model)}. AI findings can be wrong and do not change the score.</p>
        </section>
      )}

      <Score score={report.score} />

      <section className="panel">
        <h2 className="font-semibold">Files</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted"><tr>{['File', 'Language', 'Lines of code', 'Functions', 'Classes', 'Complexity'].map((h, i) => <th key={h} className={`py-2 pr-4 font-medium ${i > 1 ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line border-t border-line">
              {report.files.map((f) => (
                <tr key={f.fileName}>
                  <td className="break-all py-2.5 pr-4 font-mono">{f.fileName}</td>
                  <td className="py-2.5 pr-4">{LANGUAGES[review.files.find((x) => x.fileName === f.fileName)!.language].label}</td>
                  {[f.codeLines, f.functions, f.classes, f.complexity].map((n, i) => <td key={i} className="py-2.5 pr-4 text-right tabular-nums">{n}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {report.notes.map((n) => <p key={n} className="mt-3 text-sm text-warn">{n}</p>)}
      </section>

      <section className="panel">
        <h2 className="font-semibold">Findings ({findings.length})</h2>
        <p className="mt-1 text-sm text-muted">{counts.length ? counts.map(([s, n]) => `${n} ${SEVERITY[s].label.toLowerCase()}`).join(', ') : 'Nothing to report. That does not prove the code is correct.'}</p>
        <ol className="mt-4 divide-y divide-line border-t border-line">
          {findings.map((f, n) => (
            <li key={f.id} className="flex gap-4 py-5 text-sm"><Tent n={n + 1} className="text-2xl" /><div className="min-w-0 flex-1 space-y-2">
              <div className="break-inside-avoid break-after-avoid">
                <h3 className="break-words text-base font-medium">{withCode(f.issue)}</h3>
                <p className="text-muted"><span className={`font-medium ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span> · <span className="break-all font-mono">{f.fileName}{f.line && `:${f.line}`}</span>{f.source === 'ai' && ' · AI'}</p>
              </div>
              {f.evidence && <pre className="overflow-x-auto border-l-4 border-mark bg-sunken px-3 py-2 font-mono text-[0.92em]">{f.evidence}</pre>}
              {f.explanation && <p><b className="font-semibold">Why it matters.</b> {withCode(f.explanation)}</p>}
              {f.suggestedFix && <p><b className="font-semibold">What to do.</b> {withCode(f.suggestedFix)}</p>}
              {f.fix?.status === 'checked' && f.fix.edits.map((e, i) => <div key={i}><p className="mb-1 font-semibold">Checked fix</p><pre className={code}>{e.replace || '(remove these lines)'}</pre></div>)}
              {f.opinion && <p><b className="font-semibold">Second AI model: {{ agree: 'agrees', disagree: 'disagrees', unsure: 'not sure' }[f.opinion.verdict]}.</b> {withCode(f.opinion.reason)}</p>}
            </div></li>
          ))}
        </ol>
        {review.dismissed > 0 && <p className="text-sm text-muted">{review.dismissed} {review.dismissed === 1 ? 'finding was' : 'findings were'} dismissed by the people who wrote this code and {review.dismissed === 1 ? 'is' : 'are'} not listed. The score still counts {review.dismissed === 1 ? 'it' : 'them'}, if the automatic checks found {review.dismissed === 1 ? 'it' : 'them'}.</p>}
        {report.hiddenFindings > 0 && <p className="text-sm text-muted">{report.hiddenFindings} more of the same kinds are counted in the score but not listed.</p>}
      </section>

      {review.files.filter((f) => f.content !== null).map((f) => (
        <section key={f.fileName} className="panel min-w-0">
          <h2 className="break-all font-mono font-semibold">{f.fileName}</h2>
          <pre className="mt-3 overflow-x-auto font-mono text-sm leading-relaxed">
            {f.content!.split('\n').map((l, i) => <span key={i} className={`print-colour block ${findings.some((x) => x.fileName === f.fileName && x.line === i + 1) ? 'bg-mark/30' : ''}`}>{findings.map((x, n) => x.fileName === f.fileName && x.line === i + 1 && <Tent key={x.id} n={n + 1} className="float-right mr-2 text-base" />)}<span className="mr-4 inline-block w-8 select-none text-right text-muted">{i + 1}</span>{l}</span>)}
          </pre>
        </section>
      ))}
    </div>
  );
}
