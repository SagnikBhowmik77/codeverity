import type { Report } from '@/lib/api';
import { SEVERITY } from '@/lib/report';
import { ScoreScale } from '@/components/ScoreScale';

export function Score({ score }: { score: Report['score'] }) {
  const lost = score.deductions.reduce((n, d) => n + d.points, 0) - score.limits.reduce((n, l) => n + l.points, 0);
  return (
    <div className="grid gap-5 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <section className="panel">
        <h2 className="font-semibold">Quality score</h2>
        <p className="mt-2 text-7xl font-bold tabular-nums">{score.value}</p>
        <ScoreScale value={score.value} className="mt-5" />
        <p className="mt-4 text-sm text-muted">It starts at 100 and loses points for each kind of problem. Repeats of the same problem cost less than the first. It measures what the checks can see, not whether the program does the right thing. AI findings are not counted, because an AI can be wrong and can answer differently each time.</p>
      </section>
      <section className="panel">
        <h2 className="font-semibold">Where the points went</h2>
        {score.deductions.length === 0 ? <p className="mt-3 text-muted">No points were lost.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted"><tr><th className="py-2 pr-4 font-medium">Problem</th><th className="py-2 pr-4 font-medium">Severity</th><th className="py-2 pr-4 text-right font-medium">Found</th><th className="py-2 text-right font-medium">Points</th></tr></thead>
              <tbody className="divide-y divide-line border-y border-line">
                {score.deductions.map((d) => (
                  <tr key={`${d.severity}${d.title}`}><td className="py-2.5 pr-4">{d.title}</td><td className={`py-2.5 pr-4 ${SEVERITY[d.severity].colour}`}>{SEVERITY[d.severity].label}</td><td className="py-2.5 pr-4 text-right tabular-nums">{d.count}</td><td className="py-2.5 text-right tabular-nums">−{d.points}</td></tr>
                ))}
                {score.limits.map((l) => (
                  <tr key={l.severity} className="text-muted"><td className="py-2.5 pr-4" colSpan={3}>{SEVERITY[l.severity].label} problems can only cost so much together</td><td className="py-2.5 text-right tabular-nums">+{l.points}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="font-semibold"><td className="pt-3" colSpan={3}>{lost > 100 ? 'More than 100 points lost, so the score is 0' : `100 − ${lost}`}</td><td className="pt-3 text-right tabular-nums">{score.value}</td></tr></tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
