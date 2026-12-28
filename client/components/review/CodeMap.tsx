'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Report } from '@/lib/api';
import { layout } from '@/lib/codemap';
import { getRipple, type Reached } from '@/lib/tools';

const W = 184, H = 52, GAP_X = 64, GAP_Y = 14, PAD = 16;
const MAX_DRAWN = 150; // more than this is unreadable; choosing one file narrows it down

export function CodeMap({ id, report, onOpen }: { id: string; report: Report; onOpen: (fileName: string, line: number) => void }) {
  const { functions, calls } = report;
  const [file, setFile] = useState('');
  const [picked, setPicked] = useState<number | null>(null);
  const [ripple, setRipple] = useState(false);
  const [reached, setReached] = useState<Reached[] | null>(null);
  useEffect(() => {
    if (!ripple || picked === null) return;
    let current = true;
    setReached(null);
    getRipple(id, picked).then((r) => { if (current) setReached(r); }, () => { if (current) setReached([]); });
    return () => { current = false; };
  }, [id, ripple, picked]);

  const map = useMemo(() => {
    const visible = (i: number) => !file || functions[i].fileName === file;
    const lines = calls.filter((c) => visible(c.from) || visible(c.to));
    const linked = [...new Set(lines.flatMap((c) => [c.from, c.to]))].sort((a, b) => a - b);
    // The busiest first when there is no room for all.
    const weight = (i: number) => lines.filter((c) => c.from === i || c.to === i).length;
    const drawn = linked.length > MAX_DRAWN ? linked.map((i) => [i, weight(i)]).sort((a, b) => b[1] - a[1]).slice(0, MAX_DRAWN).map(([i]) => i) : linked;
    const at = new Map(layout(drawn, lines).map((s) => [s.id, { x: PAD + s.column * (W + GAP_X), y: PAD + s.row * (H + GAP_Y) }]));
    return {
      at,
      left: linked.length - drawn.length,
      lines: lines.filter((c) => at.has(c.from) && at.has(c.to)),
      alone: functions.flatMap((_, i) => (visible(i) && !linked.includes(i) ? [i] : [])),
      // Room on the right for calls that loop back.
      width: Math.max(...[...at.values()].map((p) => p.x + W), 0) + PAD + 40,
      height: Math.max(...[...at.values()].map((p) => p.y + H), 0) + PAD + 16,
    };
  }, [functions, calls, file]);

  if (!functions.length) return <p className="panel text-muted">There are no named functions in this code, so there is nothing to draw.</p>;
  const hit = (i: number) => (ripple && picked !== null ? reached?.find((r) => r.index === i) : undefined);
  const touches = (i: number) => picked === null || i === picked || (ripple ? Boolean(hit(i)) : map.lines.some((c) => (c.from === picked && c.to === i) || (c.to === picked && c.from === i)));
  const chosen = picked === null ? null : functions[picked];
  const names = (ids: number[]) => ids.map((i) => (
    <li key={i}><button type="button" onClick={() => setPicked(i)} className="min-h-11 max-w-full truncate font-mono text-sm hover:text-accent sm:min-h-8">{functions[i].name}</button></li>
  ));
  const list = (title: string, ids: number[]) => (
    <div>
      <h3 className="text-sm font-medium text-muted">{title}</h3>
      {ids.length === 0 ? <p className="mt-1 text-sm">None found</p> : <ul className="mt-1">{names(ids)}</ul>}
    </div>
  );

  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <section className="panel flex min-w-0 flex-col">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-semibold">Which function calls which</h2>
            <p className="mt-1 text-sm text-muted">Each arrow runs from a function to one it calls. Choose a function to see only its connections.</p>
          </div>
          <label className="flex min-h-11 items-center gap-2.5 text-sm"><input type="checkbox" className="size-5 accent-[rgb(var(--accent))]" checked={ripple} onChange={(e) => setRipple(e.target.checked)} />Show what could break if I change it</label>
          {report.files.length > 1 && (
            <select aria-label="File" className="input sm:w-64" value={file} onChange={(e) => { setFile(e.target.value); setPicked(null); }}>
              <option value="">All files</option>
              {report.files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}
            </select>
          )}
        </div>
        {map.at.size === 0 ? <p className="mt-5 text-muted">None of these functions call each other.</p> : (
          <div className="mt-4 flex-1 overflow-auto rounded-lg border border-line bg-page" tabIndex={0} role="group" aria-label="Code map">
            <div className="relative" style={{ width: map.width, height: map.height }}>
              <svg width={map.width} height={map.height} className="absolute inset-0" aria-hidden="true">
                <defs>
                  <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 8 4 0 8Z" fill="context-stroke" /></marker>
                </defs>
                {map.lines.map((c) => {
                  const a = map.at.get(c.from)!;
                  const b = map.at.get(c.to)!;
                  const on = picked !== null && (ripple ? (c.to === picked || Boolean(hit(c.to))) && Boolean(hit(c.from)) : c.from === picked || c.to === picked);
                  const y1 = a.y + H / 2;
                  const y2 = b.y + H / 2;
                  // A call back to the left, or to itself, loops round the right side so it stays visible.
                  const d = b.x > a.x
                    ? `M${a.x + W} ${y1}C${a.x + W + GAP_X / 2} ${y1} ${b.x - GAP_X / 2} ${y2} ${b.x} ${y2}`
                    : `M${a.x + W} ${y1 - 8}C${a.x + W + 50} ${y1 - 8} ${b.x + W + 50} ${y2 + 14} ${b.x + W} ${y2 + 14}`;
                  return <path key={`${c.from}:${c.to}`} d={d} fill="none" markerEnd="url(#arrow)" strokeWidth={on ? 2 : 1.4} strokeDasharray={c.sure ? undefined : '5 4'} className={on ? 'stroke-data' : 'stroke-muted'} opacity={picked === null || on ? 0.9 : 0.15} />;
                })}
              </svg>
              {[...map.at].map(([i, p]) => (
                <button
                  key={i}
                  type="button"
                  aria-pressed={picked === i}
                  title={functions[i].name}
                  onClick={() => setPicked(picked === i ? null : i)}
                  style={{ left: p.x, top: p.y, width: W, height: H }}
                  className={`absolute rounded-lg border bg-panel px-3 text-left ${picked === i ? 'border-ink' : hit(i) ? 'border-warn' : 'border-line hover:border-muted'} ${touches(i) ? '' : 'opacity-35'}`}
                >
                  <span className="block truncate font-mono text-sm">{functions[i].name}</span>
                  <span className="block truncate text-xs text-muted">{functions[i].fileName}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-col gap-1 text-sm text-muted">
          {map.lines.some((c) => !c.sure) && <p>A dashed line is a likely match: only the name shows which function is meant.</p>}
          {report.unclearCalls > 0 && <p>{report.unclearCalls} {report.unclearCalls === 1 ? 'call is' : 'calls are'} left out because several functions share the name.</p>}
          {map.left > 0 && <p>The {MAX_DRAWN} busiest functions are shown; {map.left} are not. Choose a file to see fewer.</p>}
        </div>
      </section>
      <aside className="flex flex-col gap-5">
        {chosen && picked !== null && (
          <section className="panel flex flex-col gap-4" aria-live="polite">
            <div>
              <h2 className="break-all font-mono font-semibold">{chosen.name}</h2>
              <p className="mt-1 text-sm text-muted">{chosen.lines} lines, complexity {chosen.complexity}{chosen.runsOnLoad && ', called when the file runs'}</p>
            </div>
            {ripple && (
              <div>
                <h3 className="text-sm font-medium text-muted">If this changes, look at</h3>
                {!reached ? <p className="mt-1 text-sm">Looking…</p> : !reached.length ? <p className="mt-1 text-sm">Nothing else here uses it.</p> : (
                  <ul className="mt-1 max-h-72 overflow-y-auto text-sm">{reached.map((r) => <li key={r.index} className="py-1.5"><button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(r.fileName, r.line)}>{r.name}</button><span className="block text-muted">{r.depth === 1 ? 'Calls it directly' : `${r.depth} steps away${r.via !== null && functions[r.via] ? `, through ${functions[r.via].name}` : ''}`}{!r.sure && ', likely'}</span></li>)}</ul>
                )}
              </div>
            )}
            {list('Calls', calls.filter((c) => c.from === picked).map((c) => c.to))}
            {list('Called by', calls.filter((c) => c.to === picked).map((c) => c.from))}
            <button type="button" className="btn-quiet" onClick={() => onOpen(chosen.fileName, chosen.line)}>Open the code</button>
          </section>
        )}
        {map.alone.length > 0 && (
          <section className="panel">
            <h2 className="font-semibold">Not connected</h2>
            <p className="mt-1 text-sm text-muted">No call between these and the other functions was found. They may be used from outside this code.</p>
            <ul className="mt-2 max-h-72 overflow-y-auto">{names(map.alone)}</ul>
          </section>
        )}
      </aside>
    </div>
  );
}
