import { Check, Clock, TriangleAlert, X } from 'lucide-react';
import { Message } from '@/components/ui';
import type { Case } from '@/lib/api';
import type { RunResult } from '@/lib/run';

const STATUS = {
  pass: { label: 'Passed', colour: 'text-good', Icon: Check },
  fail: { label: 'Failed', colour: 'text-danger', Icon: X },
  slow: { label: 'Stopped', colour: 'text-danger', Icon: Clock },
  skipped: { label: 'Not run', colour: 'text-muted', Icon: Clock },
  error: { label: 'Could not run', colour: 'text-warn', Icon: TriangleAlert },
};
const mono = 'whitespace-pre-wrap break-words font-mono text-[0.92em]';

const wanted = (c: Case) => (c.outcome === 'throws' ? `stops with ${c.expected}` : c.expected);

export const passed = (run: RunResult) => run.results.filter((r) => r.status === 'pass').length;

// Tests, and what happened to each when it was run. The ones that did not pass come first.
export function Cases({ cases, run, className = '' }: { cases: Case[]; run: RunResult | null; className?: string }) {
  const rows = cases.map((c, i) => ({ c, i, r: run?.results[i] })).sort((a, b) => Number(a.r?.status === 'pass') - Number(b.r?.status === 'pass'));
  return (
    <ul className={`divide-y divide-line ${className}`}>
      {rows.map(({ c, i, r }) => {
        const s = r && STATUS[r.status];
        return (
          <li key={i} className="py-3 text-sm">
            <p className="flex flex-wrap items-center justify-between gap-x-4">
              <span className="break-words font-medium">{c.name}</span>
              {s && <span className={`inline-flex items-center gap-1.5 font-medium ${s.colour}`}><s.Icon className="size-4" aria-hidden="true" />{s.label}</span>}
            </p>
            <pre className={`${mono} mt-1`}>{c.setup && `${c.setup}\n`}{c.call}</pre>
            <p className="mt-1 text-muted">Should give <code className={`${mono} text-ink`}>{r?.expected || wanted(c)}</code></p>
            {r?.status === 'fail' && <p className="text-muted">Gave <code className={`${mono} text-danger`}>{r.got}</code></p>}
            {r?.message && <p className="mt-1">{r.message}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function RunNotes({ run }: { run: RunResult }) {
  return (
    <>
      {run.note && <Message kind="warning"><p>The file itself stopped early: <span className="break-words font-mono text-[0.92em]">{run.note}</span></p><p>Code below that point was not reached.</p></Message>}
      {run.output && <details className="text-sm"><summary className="link min-h-11 cursor-pointer py-2.5 sm:min-h-0 sm:py-0">What the code printed</summary><pre className={`${mono} mt-2 max-h-60 overflow-auto rounded-lg border border-line bg-page p-2.5`}>{run.output}</pre></details>}
    </>
  );
}
