import Link from '@/components/Link';
import { formatDate, type Comparison, type SavedFinding } from '@/lib/api';
import { SEVERITY } from '@/lib/report';
import { withCode } from './shared';

type Item = Comparison['fixed'][number] & { reason?: string };
type Props = { comparison: Comparison; findings: SavedFinding[]; score: number; aiBusy: boolean; onOpen: (fileName: string, line: number) => void };

// What happened to the problems of the earlier version.
export function Changes({ comparison: c, findings, score, aiBusy, onOpen }: Props) {
  const added = findings.filter((f) => c.added.includes(f.id));
  const change = score - c.scoreBefore;
  const group = (title: string, hint: string, items: Item[], current: boolean) => (
    <section className="panel min-w-0">
      <h2 className="font-semibold">{title} <span className="tabular-nums text-muted">({items.length})</span></h2>
      <p className="mt-1 text-sm text-muted">{hint}</p>
      {items.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {items.map((f, i) => (
            <li key={i} className="py-3">
              <p className="break-words font-medium">{withCode(f.issue)}</p>
              <p className="mt-0.5 break-all text-sm text-muted">
                <span className={`font-medium ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span> ·{' '}
                {current && f.line ? <button type="button" className="link min-h-11 font-mono sm:min-h-0" onClick={() => onOpen(f.fileName, f.line!)}>{f.fileName}:{f.line}</button> : <span className="font-mono">{f.fileName}</span>}
                {f.source === 'ai' && ' · AI'}
              </p>
              {f.reason && <p className="mt-1 text-sm">{f.reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <div className="flex flex-col gap-5">
      <section className="panel flex flex-wrap items-center gap-x-8 gap-y-3">
        <p><b className="text-2xl font-semibold tabular-nums">{c.scoreBefore} → {score}</b> <span className="text-muted">{change === 0 ? 'same score' : `${change > 0 ? '+' : '−'}${Math.abs(change)} points`}</span></p>
        <p className="text-sm text-muted">Compared with the version from <Link className="link" href={`/reviews/${c.previousId}`}>{formatDate(c.previousDate)}</Link>.</p>
        {!c.aiCompared && <p className="text-sm text-muted">{aiBusy ? 'The AI review is still running. Its findings join this comparison when it finishes.' : 'Only the automatic checks can be compared, because one of the two versions has no finished AI review.'}</p>}
      </section>
      <div className="grid gap-5 lg:grid-cols-2 min-[1800px]:grid-cols-4">
        {group('Fixed', 'No longer found, and the code changed.', c.fixed, false)}
        {group('Still open', 'Found again, or the code did not change.', c.open, true)}
        {group('New', 'Not found in the earlier version.', added, true)}
        {c.unclear.length > 0 && group('Unclear', 'Check these yourself.', c.unclear, false)}
      </div>
    </div>
  );
}
