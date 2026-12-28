'use client';

import { useEffect, useState } from 'react';
import { Empty, Message, Tent } from '@/components/ui';
import type { Review } from '@/lib/api';
import { categoryLabel } from '@/lib/report';
import { getHealth, getPackages, type HealthCheck, type HealthReport, type Package } from '@/lib/tools';
import type { ViewProps } from './parts';
import { useAsk, withCode } from './shared';

const CHECKS: Record<HealthCheck, { title: string; none: string; looked: string }> = {
  dead: { title: 'Dead code', none: 'Nothing looks unused.', looked: 'functions and names' },
  circular: { title: 'Files that import each other in a circle', none: 'No circles.', looked: 'imports between your files' },
  types: { title: 'Type safety', none: 'Nothing to add.', looked: 'functions and types' },
  errors: { title: 'Error handling', none: 'No errors are swallowed or left alone.', looked: 'places where something can fail' },
  memory: { title: 'Memory leaks', none: 'Nothing is left running.', looked: 'timers, listeners and open files' },
  api: { title: 'API design', none: 'Nothing to change.', looked: 'addresses' },
  database: { title: 'Database queries', none: 'Nothing to change.', looked: 'queries' },
  accessibility: { title: 'Accessibility', none: 'Nothing found by reading. Try the page with a keyboard and a screen reader too.', looked: 'elements' },
};
export const time = (minutes: number) => (minutes < 60 ? `${Math.max(1, Math.round(minutes))} min` : minutes < 8 * 60 ? `${(minutes / 60).toFixed(1).replace(/\.0$/, '')} ${minutes < 63 ? 'hour' : 'hours'}` : `${(minutes / 480).toFixed(1).replace(/\.0$/, '')} working ${minutes < 504 ? 'day' : 'days'}`);

function useHealth(id: string) {
  const [data, setData] = useState<HealthReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    getHealth(id).then((d) => { if (current) setData(d); }, (err: Error) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [id]);
  const waiting = error ? <Message kind="error">{error}</Message> : <p role="status" className="text-muted">Reading the whole project…</p>;
  return { data, waiting };
}

export function Health({ review, onOpen, children }: ViewProps & { children: React.ReactNode }) {
  const { data, waiting } = useHealth(review.id);
  if (!data) return waiting;
  const { items, looked, routes } = data.health;
  const checks = (Object.keys(CHECKS) as HealthCheck[]).filter((c) => looked[c] > 0).sort((a, b) => Number(items.some((i) => i.check === b)) - Number(items.some((i) => i.check === a)));
  const nothing = (Object.keys(CHECKS) as HealthCheck[]).filter((c) => !looked[c]);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <p className="max-w-[90ch] text-sm text-muted">These come from reading how the files fit together. They do not change the score.</p>
      <div className="grid gap-5 lg:grid-cols-2 min-[1700px]:grid-cols-3">
        {checks.map((c) => {
          const found = items.filter((i) => i.check === c);
          return (
            <section key={c} className="panel min-w-0">
              <h2 className="font-semibold">{CHECKS[c].title} {found.length > 0 && <span className="tabular-nums text-muted">({found.length})</span>}</h2>
              <p className="mt-1 text-sm text-muted">Looked at {looked[c]} {CHECKS[c].looked}.</p>
              {!found.length && <p className="mt-3 font-medium text-good">{CHECKS[c].none}</p>}
              <ul className="mt-3 max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line empty:hidden">
                {found.map((i, n) => (
                  <li key={n} className="flex min-w-0 flex-col items-start gap-1 py-3 text-sm">
                    <p className="break-words text-base font-medium">{withCode(i.issue)}</p>
                    <button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(i.fileName, i.line)}>{i.fileName}:{i.line}</button>
                    <p>{withCode(i.why)}</p><p className="text-muted">{withCode(i.fix)}</p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        <Packages review={review} onOpen={onOpen} />
        {routes.length > 0 && (
          <section className="panel min-w-0"><h2 className="font-semibold">Addresses of your API</h2><ul className="mt-3 max-h-[28rem] divide-y divide-line overflow-y-auto border-t border-line text-sm">{routes.map((r, i) => <li key={i}><button type="button" className="flex min-h-11 w-full items-center gap-3 text-left font-mono hover:text-accent" onClick={() => onOpen(r.fileName, r.line)}><b className="w-16 shrink-0 font-semibold">{r.method}</b><span className="break-all">{r.path}</span></button></li>)}</ul></section>
        )}
      </div>
      {nothing.length > 0 && <p className="text-sm text-muted">Not in this code, so not checked: {nothing.map((c) => CHECKS[c].title.toLowerCase()).join(', ')}.</p>}
      {children}
    </div>
  );
}

const problem = (p: Package) => p.exists === false || Boolean(p.looksLike) || Boolean(p.vulnerabilities?.length) || Boolean(p.licenceWarning) || (p.behind ?? 0) > 0;
function Packages({ review, onOpen }: ViewProps) {
  const [data, setData] = useState<Awaited<ReturnType<typeof getPackages>> | null>(null);
  const { busy, error, run } = useAsk();
  const look = () => run(async () => setData(await getPackages(review.id)));
  return (
    <section className="panel flex min-w-0 flex-col items-start gap-3 lg:col-span-2 min-[1700px]:col-span-3">
      <h2 className="font-semibold">Packages</h2>
      <p className="max-w-[90ch] text-sm text-muted">Asks npm, PyPI and the OSV database whether each package really exists, has known holes, is out of date, and which licence it has. Only the names and versions are sent, never your code.</p>
      <button type="button" className="btn-quiet" disabled={busy} onClick={look}>{busy ? 'Looking them up…' : data ? 'Look again' : 'Look them up'}</button>
      {error && <Message kind="error">{error}</Message>}
      {data && !data.packages.length && <p>This code names no packages.</p>}
      {data?.offline && <Message kind="warning">A registry could not be reached, so some answers are missing.</Message>}
      {data && data.packages.length > 0 && (
        <>
          <p role="status" className="font-medium">{data.packages.some(problem) ? `${data.packages.filter(problem).length} of ${data.packages.length} need a look.` : `Nothing wrong with these ${data.packages.length}.`}{data.more > 0 && <span className="font-normal text-muted"> {data.more} more were not looked up.</span>}</p>
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[46rem] text-left text-sm">
              <thead className="text-muted"><tr>{['Package', 'You have', 'Newest', 'Licence', 'What to know'].map((h) => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line border-t border-line align-top">
                {data.packages.toSorted((a, b) => Number(problem(b)) - Number(problem(a))).map((p) => (
                  <tr key={`${p.kind} ${p.name}`}>
                    <th scope="row" className="py-3 pr-4 font-medium"><button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(p.fileName, p.line)}>{p.name}</button></th>
                    <td className="py-3 pr-4 font-mono">{p.version ?? '?'}</td>
                    <td className="py-3 pr-4 font-mono">{p.latest ?? '?'}</td>
                    <td className="py-3 pr-4">{p.licence ?? (p.exists === false ? '' : 'Not stated')}</td>
                    <td className="py-3">
                      {p.exists === false && <p className="font-medium text-danger">This package does not exist. If an AI suggested it, it made it up, and somebody else could register the name to attack you.</p>}
                      {p.exists === null && <p className="text-muted">Could not be looked up.</p>}
                      {p.looksLike && <p className="font-medium text-danger">Its name is almost the same as <span className="font-mono">{p.looksLike}</span>. Did you mean that one?</p>}
                      {p.vulnerabilities?.map((v) => <p key={v.id}><a className="link font-mono" href={`https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`} target="_blank" rel="noreferrer">{v.id}</a> <span className="font-medium text-danger">{v.severity}</span> {v.summary}{v.fixedIn && ` Fixed in ${v.fixedIn}.`}</p>)}
                      {p.licenceWarning && <p className="text-warn">{p.licenceWarning}</p>}
                      {(p.behind ?? 0) > 0 && <p>{p.behind} big {p.behind === 1 ? 'version' : 'versions'} behind.</p>}
                      {!p.declared && p.exists !== false && <p className="text-muted">Used in the code, but in no list of packages you sent.</p>}
                      {p.note && <p className="text-muted">{p.note}</p>}
                      {!problem(p) && p.exists && p.declared && !p.note && <span className="text-good">Fine</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.ownLicence && <p className="text-sm text-muted">Your project says its own licence is {data.ownLicence}. The licence notes are not legal advice.</p>}
        </>
      )}
    </section>
  );
}

const RISK = { high: ['Likely', 'text-danger'], medium: ['Possible', 'text-warn'], low: ['Unlikely', 'text-good'] } as const;
export function Plan({ review, onOpen }: ViewProps) {
  const { data, waiting } = useHealth(review.id);
  if (!data) return waiting;
  const most = Math.max(...data.debt.parts.map((p) => p.minutes), 1);
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <section className="panel min-w-0 xl:row-span-2">
        <h2 className="font-semibold">What to do, in this order</h2>
        {!data.roadmap.length && <Empty art="done" title="Nothing left to plan" />}
        <ol className="mt-4 flex flex-col gap-6">
          {data.roadmap.map((s, i) => (
            <li key={i}>
              <h3 className="flex flex-wrap justify-between gap-2 font-medium"><span><Tent n={i + 1} className="mr-3 align-middle text-lg" />{s.title}</span><span className="text-sm font-normal text-muted">about {time(s.minutes)}</span></h3>
              <p className="mt-1 text-sm text-muted">{s.why}</p>
              <ul className="mt-2 divide-y divide-line border-t border-line text-sm">{s.items.map((x, n) => <li key={n} className="py-2"><span className="break-words">{withCode(x.text)}</span> {x.line ? <button type="button" className="link min-h-11 break-all font-mono sm:min-h-0" onClick={() => onOpen(x.fileName, x.line!)}>{x.fileName}:{x.line}</button> : <span className="break-all font-mono text-muted">{x.fileName}</span>}</li>)}</ul>
            </li>
          ))}
        </ol>
      </section>
      <section className="panel min-w-0">
        <h2 className="font-semibold">Technical debt <span className="font-normal text-warn">(an estimate)</span></h2>
        <p className="mt-2"><b className="text-3xl font-semibold tabular-nums">{data.debt.minutes ? time(data.debt.minutes) : 'None'}</b>{data.debt.minutes > 0 && <span className="text-muted"> to repair everything found</span>}</p>
        <ul className="mt-4 flex flex-col gap-3">{data.debt.parts.map((p) => <li key={p.category} className="text-sm"><p className="flex justify-between gap-3"><span className="font-medium">{categoryLabel(p.category)} ({p.count})</span><span className="tabular-nums text-muted">{time(p.minutes)}</span></p><div className="mt-1.5 h-2 rounded-full bg-sunken" aria-hidden="true"><div className="h-full rounded-full bg-data" style={{ width: `${(p.minutes / most) * 100}%` }} /></div></li>)}</ul>
        <p className="mt-4 text-sm text-muted">Each kind of problem has a usual repair time, added up. Someone who knows the code is faster.</p>
      </section>
      <section className="panel min-w-0">
        <h2 className="font-semibold">Where the next bug may come from <span className="font-normal text-warn">(an estimate)</span></h2>
        <ul className="mt-3 max-h-96 divide-y divide-line overflow-y-auto border-t border-line text-sm">{data.forecast.map((f) => <li key={f.fileName} className="py-3"><p className="flex justify-between gap-3"><button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(f.fileName, 1)}>{f.fileName}</button><b className={`shrink-0 font-semibold ${RISK[f.level][1]}`}>{RISK[f.level][0]}</b></p>{f.reasons.length > 0 && <p className="mt-1 text-muted">{f.reasons.join(' ')}</p>}</li>)}</ul>
        <p className="mt-3 text-sm text-muted">Based on size, complexity, open problems and {data.versions ? `how often each file changed in ${data.versions} earlier ${data.versions === 1 ? 'version' : 'versions'}` : 'nothing older yet, because this is the first version'}. It points at where to test first. It cannot see the future.</p>
      </section>
    </div>
  );
}
