'use client';

import { useEffect, useRef, useState } from 'react';
import { dismiss, undismiss, type Reason, type SavedFinding, type Severity } from '@/lib/api';
import { categoryLabel, EFFORT, REASONS, SEVERITIES, SEVERITY } from '@/lib/report';
import { hintFor, useHintFirst } from '@/lib/hints';
import { SlidersHorizontal } from 'lucide-react';
import { Empty, Loading, Message, Tent } from '@/components/ui';
import { CopyButton, useAsk, withCode } from './shared';

const SOURCES = { static: 'Automatic check', ai: 'AI review' };
const OPINIONS = { agree: 'A second AI model agrees.', disagree: 'A second AI model disagrees.', unsure: 'A second AI model is not sure.' };
const code = 'overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-[0.92em]';

// Without the indentation all lines share, so short quotes are not pushed to the right.
const dedent = (text: string) => {
  const lines = text.split('\n');
  const shared = Math.min(...lines.filter((l) => l.trim()).map((l) => l.search(/\S/)));
  return lines.map((l) => l.slice(shared)).join('\n');
};

function Fix({ fix }: { fix: SavedFinding['fix'] }) {
  if (!fix) return null;
  if (fix.status === 'rejected') return <p className="text-muted">The AI also wrote a code change, but it is not shown because {withCode(fix.reason)}.</p>;
  return (
    <div className="flex flex-col gap-2">
      {fix.edits.map((e, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <p className="font-semibold">Before</p>
          <pre className={code}>{e.find}</pre>
          <p className="font-semibold">After</p>
          <pre className={code}>{e.replace || '(removed)'}</pre>
          {e.replace && <div><CopyButton text={e.replace} label="Copy the new code" /></div>}
        </div>
      ))}
      <p className="text-muted"><b className="font-semibold text-good">Checked:</b> with this change the code passes the automatic checks with no new problems. Still test it yourself.</p>
    </div>
  );
}

// Teaches the reviewer: a dismissed finding stays away from later versions of the project too.
function Dismiss({ reviewId, finding, onDone }: { reviewId: string; finding: SavedFinding; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<Reason>('wrong');
  const [everywhere, setEverywhere] = useState(false);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAsk();
  if (!open) return <div><button type="button" className="btn-quiet" onClick={() => setOpen(true)}>Not a problem</button></div>;
  return (
    <form className="flex flex-col gap-3 rounded-lg border border-line p-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { await dismiss(reviewId, { findingId: finding.id, everywhere, reason, note }); onDone(); }); }}>
      <label className="flex flex-col gap-1.5 font-medium">Why?
        <select className="input font-normal" value={reason} onChange={(e) => setReason(e.target.value as Reason)}>{(Object.keys(REASONS) as Reason[]).map((r) => <option key={r} value={r}>{REASONS[r]}</option>)}</select>
      </label>
      <label className="flex flex-col gap-1.5 font-medium">Which ones?
        <select className="input font-normal" value={everywhere ? 'all' : 'one'} onChange={(e) => setEverywhere(e.target.value === 'all')}><option value="one">Only here, until this code changes</option><option value="all">This kind of problem, in the whole project</option></select>
      </label>
      <label className="flex flex-col gap-1.5 font-medium">Note (optional)<input className="input font-normal" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="text-muted">It stays dismissed in later versions of this project, and the AI is told about it. The score does not change.</p>
      {error && <Message kind="error">{error}</Message>}
      <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy}>Dismiss</button><button type="button" className="btn-quiet" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

function DismissedList({ reviewId, findings, onChange }: { reviewId: string; findings: SavedFinding[]; onChange: () => void }) {
  const { busy, error, run } = useAsk();
  if (!findings.length) return null;
  return (
    <details className="border-t border-line">
      <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-medium">Dismissed ({findings.length})</summary>
      {error && <div className="px-4 pb-3"><Message kind="error">{error}</Message></div>}
      <ul className="max-h-72 divide-y divide-line overflow-y-auto border-t border-line text-sm">
        {findings.map((f) => (
          <li key={f.id} className="flex flex-col items-start gap-1.5 px-4 py-3">
            <p className="break-words font-medium">{withCode(f.issue)}</p>
            <p className="break-words text-muted"><span className="break-all font-mono">{f.fileName}{f.line && `:${f.line}`}</span> · {REASONS[f.dismissed!.reason]}{f.dismissed!.by && `, says ${f.dismissed!.by}`}.{f.dismissed!.everywhere && ' Applies to the whole project.'}</p>
            {f.dismissed!.note && <p className="break-words">“{f.dismissed!.note}”</p>}
            <button type="button" className="link min-h-11" disabled={busy} onClick={() => run(async () => { await undismiss(reviewId, f.dismissed!.id); onChange(); })}>Bring it back</button>
          </li>
        ))}
      </ul>
    </details>
  );
}

type Props = { reviewId: string; onDismissed: () => void; findings: SavedFinding[]; hidden: number; waiting: boolean; asked: string | null;
  numbers: Map<string, number>; picked: string | null; onPick: (id: string | null) => void;
  tools: (f: SavedFinding) => React.ReactNode; // shown under an open finding
  onOpen: (fileName: string, line: number) => void };

export function Findings({ reviewId, onDismissed, findings: every, hidden, waiting, asked, numbers, picked: openId, onPick: setOpenId, tools, onOpen }: Props) {
  const findings = every.filter((f) => !f.dismissed);
  const dismissed = <DismissedList reviewId={reviewId} findings={every.filter((f) => f.dismissed)} onChange={onDismissed} />;
  const [hintFirst, setHintFirst] = useHintFirst();
  // With "hint first": how much of a finding is shown. 1 adds why it matters, 2 the whole answer.
  const [steps, setSteps] = useState<Record<string, number>>({});
  const [severity, setSeverity] = useState<Severity | null>(null);
  const [category, setCategory] = useState('');
  const [source, setSource] = useState<SavedFinding['source'] | ''>('');
  const fromPull = findings.some((f) => f.inChange !== undefined);
  const [onlyChange, setOnlyChange] = useState(false);
  const [order, setOrder] = useState<'first' | 'severity'>('first');
  // Brings a finding that was linked to into view, inside its own list.
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const item = asked && list.current?.querySelector<HTMLElement>(`[data-id="${asked}"]`);
    if (item) list.current!.scrollTop = item.offsetTop - list.current!.offsetTop;
  }, [asked]);
  // A marker was chosen in the code: its finding comes into view here.
  useEffect(() => {
    const box = list.current;
    const item = openId && box?.querySelector<HTMLElement>(`[data-id="${openId}"]`);
    if (!item || !box) return;
    const [a, b] = [item.getBoundingClientRect(), box.getBoundingClientRect()];
    if (box.scrollHeight > box.clientHeight + 1) { if (a.top < b.top || a.top > b.bottom - 120) box.scrollBy({ top: a.top - b.top - 8, behavior: 'smooth' }); }
    else if (a.top < innerHeight * 0.5 || a.top > innerHeight - 120) window.scrollBy({ top: a.top - innerHeight * 0.52, behavior: 'smooth' });
  }, [openId]);
  // The server sends them by severity.
  const shown = (order === 'first' ? findings.toSorted((a, b) => b.priority - a.priority) : findings).filter((f) => (!severity || f.severity === severity) && (!category || f.category === category) && (!source || f.source === source) && (!onlyChange || f.inChange));
  const sources = [...new Set(findings.map((f) => f.source))];
  // J and K move through the list, unless somebody is typing.
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const by = { j: 1, k: -1 }[e.key];
      if (!by || e.ctrlKey || e.metaKey || e.altKey || (!(e.target as HTMLElement).closest('[data-code]') && (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], .monaco-editor, dialog'))) return;
      const at = shown.findIndex((f) => f.id === openId);
      const next = shown[at < 0 ? (by > 0 ? 0 : shown.length - 1) : at + by];
      if (!next) return;
      e.preventDefault();
      e.stopPropagation(); // the code is read-only, so it has no use for these keys
      setOpenId(next.id);
      if (next.line) onOpen(next.fileName, next.line);
      list.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', press, true);
    return () => window.removeEventListener('keydown', press, true);
  });

  if (!findings.length && waiting) return <><div className="flex-1 p-5"><p className="mb-6 text-muted">The automatic checks found nothing. The AI review is still running.</p><Loading>Waiting for the AI review</Loading></div>{dismissed}</>;
  if (!findings.length) {
    return (
      <>
        <Empty art="done" className="p-5" title={every.length ? 'Nothing left to report' : 'Nothing to report'}>That does not prove the code is correct. CodeVerity does not know what your code is meant to do.</Empty>
        {dismissed}
      </>
    );
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-3 border-b border-line p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show by severity">
          {SEVERITIES.map((s) => {
            const count = findings.filter((f) => f.severity === s).length;
            return count > 0 && (
              <button key={s} type="button" aria-pressed={severity === s} onClick={() => setSeverity(severity === s ? null : s)} className="group chip sm:!min-h-9">
                <b className={`font-bold tabular-nums ${severity === s ? '' : SEVERITY[s].colour}`}>{count}</b> {SEVERITY[s].label}
              </button>
            );
          })}
        </div>
        <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-semibold sm:min-h-8 [&::-webkit-details-marker]:hidden"><SlidersHorizontal className="size-4 text-muted" aria-hidden="true" />Order and filters{(category || source || onlyChange) && <span className="rounded-sm bg-mark px-1.5 text-xs text-on-mark">on</span>}</summary>
        <div className="mt-2 flex flex-col gap-3">
        <label className="flex min-h-11 items-center gap-2.5 text-sm sm:min-h-0"><input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={hintFirst} onChange={(e) => { setHintFirst(e.target.checked); setSteps({}); }} />Hint first: let me find the problem myself</label>
        {fromPull && <label className="flex min-h-11 items-center gap-2.5 text-sm sm:min-h-0"><input type="checkbox" className="size-4 accent-[rgb(var(--accent))]" checked={onlyChange} onChange={(e) => setOnlyChange(e.target.checked)} />Only on lines this pull request changed ({findings.filter((f) => f.inChange).length})</label>}
        <select aria-label="Order" className="input" value={order} onChange={(e) => setOrder(e.target.value as typeof order)}>
          <option value="first">Fix first: most harm, least work</option>
          <option value="severity">Most serious first</option>
        </select>
        <div className="flex gap-2">
          {sources.length > 1 && (
            <select aria-label="Found by" className="input" value={source} onChange={(e) => setSource(e.target.value as typeof source)}>
              <option value="">Found by anything</option>
              {sources.map((s) => <option key={s} value={s}>{SOURCES[s]} ({findings.filter((f) => f.source === s).length})</option>)}
            </select>
          )}
          <select aria-label="Kind of problem" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All kinds of problem</option>
            {[...new Set(findings.map((f) => f.category))].map((c) => <option key={c} value={c}>{categoryLabel(c)} ({findings.filter((f) => f.category === c).length})</option>)}
          </select>
        </div>
        </div>
        </details>
      </div>
      <ul ref={list} className="min-h-0 flex-1 divide-y divide-line lg:overflow-y-auto">
        {shown.map((f) => {
          const open = openId === f.id;
          const step = hintFirst ? steps[f.id] ?? 0 : 2;
          return (
            <li key={f.id} data-id={f.id} data-picked={open || undefined}>
              <button type="button" aria-expanded={open} className="flex w-full items-start gap-3.5 px-4 py-3.5 text-left hover:bg-sunken" onClick={() => { setOpenId(open ? null : f.id); if (f.line && !open) onOpen(f.fileName, f.line); }}>
                <Tent n={numbers.get(f.id) ?? ''} className="text-xl" /><span className="min-w-0 flex-1">
                <span className="block break-words font-semibold">{step < 2 ? `Something ${f.line ? `on line ${f.line}` : 'in this file'}` : withCode(f.issue)}</span>
                <span className="mt-0.5 block break-words text-sm text-muted">
                  <span className={`font-medium ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span> · <span className="break-all font-mono">{f.fileName}{f.line && `:${f.line}`}</span>{f.source === 'ai' && ' · AI'} · {EFFORT[f.effort]}{f.opinion?.verdict === 'disagree' && ' · disputed'}
                </span></span>
              </button>
              {open && (
                <div className="rise flex flex-col gap-3 px-4 pb-5 text-sm lg:pl-[3.9rem]">
                  {f.evidence && <pre className="overflow-x-auto border-l-4 border-mark bg-sunken px-3 py-2 font-mono text-[0.92em]">{dedent(f.evidence)}</pre>}
                  {hintFirst && <p><b className="font-semibold">Hint.</b> {withCode(hintFor(f))}</p>}
                  {step > 0 && f.rule && <p><b className="font-semibold">Your team&apos;s rule.</b> {f.rule}</p>}
                  {step > 0 && <p><b className="font-semibold">Why it matters.</b> {withCode(f.explanation)}</p>}
                  {step < 2 && <div><button type="button" className="btn-quiet" onClick={() => setSteps({ ...steps, [f.id]: step + 1 })}>{step ? 'Show the answer' : 'Tell me why it matters'}</button></div>}
                  {step === 2 && <>
                  <p><b className="font-semibold">What to do.</b> {withCode(f.suggestedFix)}</p>
                  <Fix fix={f.fix} />
                  {f.opinion && <p><b className="font-semibold">{OPINIONS[f.opinion.verdict]}</b> {withCode(f.opinion.reason)}</p>}
                  {tools(f)}
                  <Dismiss reviewId={reviewId} finding={f} onDone={() => { setOpenId(null); onDismissed(); }} />
                  </>}
                </div>
              )}
            </li>
          );
        })}
        {!shown.length && <li className="p-4 text-sm text-muted">Nothing matches these filters.</li>}
        {hidden > 0 && <li className="p-4 text-sm text-muted">{hidden} more of the same kinds are counted in the score but not listed.</li>}
      </ul>
      {dismissed}
    </div>
  );
}
