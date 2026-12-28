'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/Link';
import { modelName } from '@/components/review/shared';
import { Figures, Loading, Message } from '@/components/ui';
import { getAiCosts, getAiUse, type ModelState, type Spending, type Sum } from '@/lib/fourth';

const PROBLEMS: Record<string, string> = { quota: 'Free limit used up', busy: 'Too busy', refused: 'Refused to answer', unreadable: 'Unreadable answer', offline: 'Not reachable', setup: 'Key not accepted', internal: 'Error in CodeVerity' };
const TOOLS: Record<string, string> = { ai: 'AI review', review: 'AI review', opinion: 'Second opinion', explanation: 'Explanation', docs: 'Documentation', repro: 'Showing a bug', break: 'Break it', growth: 'Speed', chat: 'Ask the AI', praise: 'What went well', patterns: 'Design patterns', ml: 'Machine learning review', react: 'React review', android: 'Android review', arduino: 'Arduino review', shellCheck: 'Shell script review', plans: 'Plans, tasks and tricky inputs', sheet: 'Spreadsheets', 'marks draft': 'Draft marks', 'assignments rubric suggest': 'Marking criteria', 'assignments variants suggest': 'Assignment versions' };
const toolName = (t: string) => TOOLS[t] ?? (t ? t[0].toUpperCase() + t.slice(1).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : 'Other');
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
// Most requests cost less than a cent, so small amounts keep more digits.
const money = (n: number) => (n === 0 ? '$0' : n < 0.0001 ? 'under $0.0001' : `$${n.toFixed(n < 0.1 ? 4 : 2)}`);
const costs = (s: Sum) => (s.unpriced > 0 ? (s.cost ? `${money(s.cost)} +` : 'Not known') : money(s.cost));
const many = (n: number) => n.toLocaleString('en');
const short = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
const times = (n: number, one: string, more = `${one}s`) => `${many(n)} ${n === 1 ? one : more}`;

function PerDay({ days }: { days: Spending['byDay'] }) {
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(...days.map((d) => d.cost));
  const top = days.find((d) => d.cost === most)!;
  const seen = at === null ? null : days[at];
  return (
    <section className="panel flex min-w-0 flex-col">
      <div className="flex flex-wrap justify-between gap-x-4"><h3 className="font-semibold">Cost per day on the paid plan</h3><p className="text-sm text-muted">{seen ? `${day(seen.day)}: ${costs(seen)}, ${times(seen.calls, 'request')}` : most > 0 ? `Highest: ${money(most)} on ${day(top.day)}` : 'Nothing yet'}</p></div>
      <div aria-hidden="true" className="mt-4 flex min-h-40 flex-1 items-stretch border-b border-line" onMouseLeave={() => setAt(null)}>
        {days.map((d, i) => <div key={d.day} className="flex flex-1 items-end px-px" onMouseEnter={() => setAt(i)} onClick={() => setAt(i)}>{d.cost > 0 && <div className={`w-full rounded-t bg-data ${at !== null && at !== i ? 'opacity-40' : ''}`} style={{ height: `${Math.max(3, (d.cost / most) * 100)}%` }} />}</div>)}
      </div>
      <p aria-hidden="true" className="mt-1.5 flex justify-between text-sm text-muted"><span>{day(days[0].day)}</span><span>{day(days.at(-1)!.day)}</span></p>
      <details className="mt-2 text-sm"><summary className="min-h-11 cursor-pointer py-3">Show as a table</summary><table className="w-full max-w-lg"><thead><tr><th scope="col" className="py-1 text-left font-medium">Day (UTC)</th><th scope="col" className="py-1 text-right font-medium">Requests</th><th scope="col" className="py-1 text-right font-medium">Cost</th></tr></thead><tbody>{days.filter((d) => d.calls || d.reused).map((d) => <tr key={d.day}><td className="py-1">{day(d.day)}</td><td className="py-1 text-right tabular-nums">{many(d.calls)}</td><td className="py-1 text-right tabular-nums">{costs(d)}</td></tr>)}</tbody></table></details>
    </section>
  );
}

// Rows with a bar for the cost. The amount is written out too, so nothing depends on the bar.
function Ranking({ title, note, rows }: { title: string; note?: string; rows: (Sum & { key: string; name: React.ReactNode; under?: string })[] }) {
  const [all, setAll] = useState(false);
  const most = Math.max(...rows.map((r) => r.cost), 0);
  return (
    <section className="panel min-w-0">
      <h3 className="font-semibold">{title}</h3>{note && <p className="mt-1 text-sm text-muted">{note}</p>}
      {!rows.length && <p className="mt-3 text-sm text-muted">Nothing yet.</p>}
      <ul className="mt-3 flex flex-col gap-3 text-sm empty:hidden">
        {rows.slice(0, all ? 200 : 6).map((r) => <li key={r.key}><p className="flex justify-between gap-3"><span className="min-w-0 break-words font-medium">{r.name}</span><span className="shrink-0 tabular-nums">{costs(r)}</span></p><span aria-hidden="true" className="mt-1 block h-2 rounded-r bg-data" style={{ width: most ? `${Math.max(1, (r.cost / most) * 100)}%` : '1%' }} /><p className="mt-1 text-muted">{[r.under, times(r.calls, 'request'), `${short(r.tokensIn + r.tokensOut)} tokens`, r.reused ? `${many(r.reused)} reused` : ''].filter(Boolean).join(' · ')}</p></li>)}
      </ul>
      {rows.length > 6 && <button type="button" className="link mt-3 min-h-11 text-sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </section>
  );
}

export function AiCosts() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ use: Spending | null; models: ModelState[] } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    getAiCosts(days).then((d) => { if (current) { setData(d); setError(''); } }, (e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [days]);
  if (error) return <Message kind="error">{error}</Message>;
  if (!data) return <Loading>Loading what the AI costs…</Loading>;
  const { use: u, models } = data;
  const backup = models.some((m) => m.backup);
  return (
    <section aria-labelledby="ai-costs" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h2 id="ai-costs" className="text-xl font-semibold">What the AI costs</h2><p className="mt-1 max-w-[90ch] text-sm text-muted">On the free plan you pay nothing. These amounts are what the same requests would cost on the paid plan, in US dollars{u && `, at the prices of ${day(u.pricesRead)}`}.</p></div>
        <div role="group" aria-label="Time" className="flex gap-1">{[7, 30, 90].map((d) => <button key={d} type="button" aria-pressed={d === days} className="chip" onClick={() => setDays(d)}>{d} days</button>)}</div>
      </div>
      {!u && <Message kind="warning">Nothing can be counted yet. Run db/006_studio.sql in Supabase first.</Message>}
      {u && (
        <>
          <Figures className="lg:grid-cols-4" items={[
              ['Would have cost', costs(u.total), u.total.unpriced ? `${times(u.total.unpriced, 'request')} without a known price` : `about ${money(u.total.calls ? u.total.cost / u.total.calls : 0)} a request`],
              ['Requests', many(u.total.calls), `${many(u.total.failed)} more failed`],
              ['Saved by reusing answers', money(u.total.saved), `${times(u.total.reused, 'answer')} about unchanged code`],
              ['Tokens', short(u.total.tokensIn + u.total.tokensOut), `${short(u.total.tokensIn)} read, ${short(u.total.tokensOut)} written`],
            ]} />
          <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"><PerDay days={u.byDay} /><Models models={models} backup={backup} use={u} /></div>
          <div className="grid items-start gap-4 md:grid-cols-2 min-[1700px]:grid-cols-4">
            <Ranking title="Per person" rows={u.byPerson.map((p) => ({ ...p, key: p.id, name: p.name || 'Without a name' }))} />
            <Ranking title="Per review" note="Everything asked about one version of the code." rows={u.byReview.map((r) => ({ ...r, key: r.id, name: r.project || 'Deleted', under: [r.person, r.createdAt && new Date(r.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })].filter(Boolean).join(', ') }))} />
            <Ranking title="Per tool" rows={u.byTool.map((t) => ({ ...t, key: t.tool, name: toolName(t.tool) }))} />
            <Ranking title="Per model" rows={u.byModel.map((m) => ({ ...m, key: m.model, name: modelName(m.model) }))} />
          </div>
          <details className="panel text-sm"><summary className="min-h-11 cursor-pointer content-center font-medium">The prices used</summary><div className="overflow-x-auto"><table className="mt-2 w-full max-w-2xl text-left"><thead className="text-muted"><tr><th scope="col" className="py-2 pr-4 font-medium">Model</th><th scope="col" className="py-2 pr-4 font-medium">1 million tokens read</th><th scope="col" className="py-2 font-medium">1 million tokens written</th></tr></thead><tbody className="divide-y divide-line border-t border-line">{u.prices.map((p) => <tr key={p.model}><td className="py-2 pr-4">{modelName(p.model)}</td><td className="py-2 pr-4 tabular-nums">${p.in}</td><td className="py-2 tabular-nums">${p.out}</td></tr>)}</tbody></table></div><p className="mt-3 text-muted">Read from Google’s price page on {new Date(`${u.pricesRead}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' })}. They can change. A model that is not in this list is counted, but shown without a price.</p></details>
        </>
      )}
    </section>
  );
}

function Models({ models, backup, use }: { models: ModelState[]; backup: boolean; use: Spending }) {
  const until = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <section className="panel min-w-0">
      <h3 className="font-semibold">Models, in the order they are asked</h3>
      <ol className="mt-3 divide-y divide-line text-sm">{models.map((m) => <li key={`${m.model} ${m.backup}`} className="flex flex-wrap justify-between gap-x-4 py-2"><span className="break-words">{modelName(m.model)}{m.backup && <span className="text-muted"> (backup)</span>}</span><span className={m.restsUntil ? 'font-medium text-warn' : 'text-muted'}>{m.restsUntil ? `${PROBLEMS[m.problem ?? ''] ?? 'Resting'}, again at ${until(m.restsUntil)}` : 'Ready'}</span></li>)}</ol>
      {!backup && <p className="mt-3 text-sm text-muted">No backup from another company is set up. With one, reviews go on when all of these are full. The README says how.</p>}
      {use.problems.length > 0 && <><h4 className="mt-4 text-sm font-medium">What went wrong</h4><ul className="mt-1 text-sm text-muted">{use.problems.slice(0, 8).map((p, i) => <li key={i}>{modelName(p.model)}: {PROBLEMS[p.problem] ?? p.problem} ({many(p.count)})</li>)}</ul></>}
    </section>
  );
}

// In Settings: what somebody used themselves.
export function MyAiUse() {
  const [use, setUse] = useState<Spending | null>(null);
  useEffect(() => { getAiUse().then(setUse, () => {}); }, []);
  if (!use) return null;
  const t = use.total;
  return (
    <section className="panel flex flex-col gap-3">
      <h2 className="font-semibold">Your AI use in 30 days</h2>
      <p className="text-sm">{times(t.calls, 'request')}{t.reused > 0 && ` and ${times(t.reused, 'answer')} reused because the code had not changed`}. You pay nothing. On the paid plan it would have cost {costs(t) === 'Not known' ? 'an amount that is not known' : `about ${money(t.cost)}`}.</p>
      {use.byReview.length > 0 && <ul className="divide-y divide-line border-t border-line text-sm">{use.byReview.slice(0, 5).map((r) => <li key={r.id} className="flex justify-between gap-3 py-2">{r.project ? <Link href={`/reviews/${r.id}`} className="link min-w-0 break-words">{r.project}</Link> : <span className="text-muted">Deleted review</span>}<span className="shrink-0 tabular-nums text-muted">{times(r.calls, 'request')} · {costs(r)}</span></li>)}</ul>}
    </section>
  );
}
