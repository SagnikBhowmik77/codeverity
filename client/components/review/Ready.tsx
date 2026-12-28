'use client';

import { Check, CircleHelp, Eye, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Empty, Message } from '@/components/ui';
import type { Review } from '@/lib/api';
import { canRun, type CaseResult } from '@/lib/run';
import { getReady, NETWORKS, tryNetworks, tryRace, type CodePlace, type NetworkResult, type Ready, type ReadyCheck } from '@/lib/third';
import { askTool as ask } from '@/lib/tools';
import { savedOf, Tool, type ToolProps } from './AiCode';
import { By, CANNOT_RUN, FnPick, functionsOf, gave, keyOf, List, mono, runnable, type ViewProps } from './parts';
import { AskButton, useAsk, withCode } from './shared';
import { Checked } from './Writing';

// The checks are made once for a review and used by several views.
const kept = new Map<string, Promise<Ready>>();
function useReady(id: string) {
  const [ready, setReady] = useState<Ready | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    if (!kept.has(id)) kept.set(id, getReady(id));
    kept.get(id)!.then((r) => { if (current) setReady(r); }, (e: Error) => { kept.delete(id); if (current) setError(e.message); });
    return () => { current = false; };
  }, [id]);
  return { ready, waiting: error ? <Message kind="error">{error}</Message> : <p role="status" className="text-muted">Checking…</p> };
}

const STATES = { ok: { label: 'Good', colour: 'text-good', Icon: Check }, fix: { label: 'Fix this', colour: 'text-danger', Icon: Wrench }, look: { label: 'Look at this', colour: 'text-warn', Icon: Eye }, unknown: { label: 'Cannot tell', colour: 'text-muted', Icon: CircleHelp } };
const Places = ({ places, more = 0, onOpen }: { places: CodePlace[]; more?: number; onOpen: ViewProps['onOpen'] }) => (
  <>
    <ul className="mt-1.5 flex flex-col gap-1 empty:hidden">{places.map((p, i) => <li key={i} className="min-w-0"><button type="button" className="min-h-11 max-w-full text-left hover:text-accent sm:min-h-0" onClick={() => onOpen(p.fileName, p.line)}><span className="link break-all font-mono">{p.fileName}:{p.line}</span> {p.code && <code className="break-all font-mono text-muted">{p.code}</code>}</button></li>)}</ul>
    {more > 0 && <p className="text-muted">and {more} more</p>}
  </>
);
function Checks({ list, onOpen, extra }: { list: ReadyCheck[]; onOpen: ViewProps['onOpen']; extra?: (c: ReadyCheck) => React.ReactNode }) {
  const order = { fix: 0, look: 1, unknown: 2, ok: 3 };
  return (
    <ul className="grid gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">
      {[...list].sort((a, b) => order[a.state] - order[b.state]).map((c) => {
        const s = STATES[c.state];
        return (
          <li key={c.id} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-line p-4 text-sm">
            <p className="flex flex-wrap items-center justify-between gap-2"><b className="text-base font-medium">{c.title}</b><span className={`inline-flex items-center gap-1.5 font-medium ${s.colour}`}><s.Icon className="size-4" aria-hidden="true" />{s.label}</span></p>
            <p>{withCode(c.text)}</p>
            <Places places={c.places} more={c.more} onOpen={onOpen} />
            {extra?.(c)}
          </li>
        );
      })}
    </ul>
  );
}
function Summary({ list }: { list: ReadyCheck[] }) {
  const n = (s: ReadyCheck['state']) => list.filter((c) => c.state === s).length;
  return <p role="status" className="font-medium">{n('fix') ? `${n('fix')} to fix` : 'Nothing has to be fixed'}{n('look') > 0 && `, ${n('look')} to look at`}{n('unknown') > 0 && `, ${n('unknown')} that cannot be told from the code`}. <span className="font-normal text-muted">{n('ok')} of {list.length} are good.</span></p>;
}

export function Launch({ review, onOpen }: ViewProps) {
  const { ready, waiting } = useReady(review.id);
  return (
    <Tool title="Before you go live" about="Looks for what people forget on the last evening: debug output, test keys, missing settings, addresses of your own computer. Read from the code, without the AI.">
      {ready ? <><Summary list={ready.launch} /><Checks list={ready.launch} onOpen={onOpen} /></> : waiting}
    </Tool>
  );
}

// ── would a recruiter get it running? ───────────────────────────────────────
function LiveLink({ review }: { review: Review }) {
  const links = [...new Set(review.files.filter((f) => /readme/i.test(f.fileName)).flatMap((f) => f.content.match(/https:\/\/[^\s)\]>"'`]+/g) ?? []))].filter((u) => !/^https:\/\/((www\.)?github\.com|img\.shields|[\w.]*npmjs|pypi|nodejs\.org|(www\.)?python\.org|docs\.)/.test(u)).slice(0, 4);
  const [state, setState] = useState<Record<string, 'asking' | 'open' | 'dead'>>({});
  const look = (u: string) => {
    setState((s) => ({ ...s, [u]: 'asking' }));
    const stop = AbortSignal.timeout(60_000);
    // The answer cannot be read from another site, but that there is one can be seen.
    fetch(u, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: stop }).then(() => setState((s) => ({ ...s, [u]: 'open' })), () => setState((s) => ({ ...s, [u]: 'dead' })));
  };
  return (
    <ul className="mt-1 flex flex-col gap-2 empty:hidden">
      {links.map((u) => <li key={u} className="flex flex-wrap items-center gap-x-3"><a href={u} target="_blank" rel="noreferrer nofollow" className="link break-all">{u}</a>{state[u] === 'asking' ? <span role="status" className="text-muted">Trying. Free servers can take a minute to wake up…</span> : state[u] ? <span role="status" className={state[u] === 'open' ? 'text-good' : 'text-danger'}>{state[u] === 'open' ? 'A server answers. Open it to see that the page is right.' : 'Nothing answers there.'}</span> : <button type="button" className="btn-quiet" onClick={() => look(u)}>Does it answer?</button>}</li>)}
    </ul>
  );
}
export function Readiness({ review, onOpen }: ViewProps) {
  const { ready, waiting } = useReady(review.id);
  return (
    <Tool title="Can a stranger get it running?" about="A recruiter or a teacher gives a project a few minutes. This checks what they look for: a README, how to install and start it, tests, a live demo. Submit the README together with the code, otherwise it cannot be seen.">
      {ready ? <><Summary list={ready.readiness} /><Checks list={ready.readiness} onOpen={onOpen} extra={(c) => c.id === 'demo' && <LiveLink review={review} />} /></> : waiting}
    </Tool>
  );
}

// ── personal data ───────────────────────────────────────────────────────────
const STEPS = { collected: 'Collected', stored: 'Stored', logged: 'Written to logs', sent: 'Sent to others' } as const;
export function PrivacyCheck({ review, onOpen }: ViewProps) {
  const { ready, waiting } = useReady(review.id);
  if (!ready) return waiting;
  const { data, checks } = ready.privacy;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Where personal data goes" about="Found by the names in your code, such as email, phone or aadhaar. Data under another name is not noticed, so read this as a start. Personal data should not be in logs, and India’s data protection law asks you to say what you collect and why.">
        {data.length ? (
          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Personal data">
            <table className="w-full min-w-[56rem] text-left text-sm">
              <thead><tr className="border-b border-line"><th scope="col" className="py-2 pr-4 font-medium">Data</th>{Object.values(STEPS).map((s) => <th key={s} scope="col" className="px-3 py-2 font-medium">{s}</th>)}</tr></thead>
              <tbody>{data.map((d) => <tr key={d.name} className="border-b border-line align-top"><th scope="row" className="py-3 pr-4 font-semibold">{d.name}{d.other > 0 && <span className="block font-normal text-muted">{d.other} other {d.other === 1 ? 'use' : 'uses'}</span>}</th>{(Object.keys(STEPS) as (keyof typeof STEPS)[]).map((s) => <td key={s} className="px-3 py-2">{d.places[s].length ? <><b className={`font-medium ${s === 'logged' ? 'text-danger' : ''}`}>{d.places[s].length} {d.places[s].length === 1 ? 'place' : 'places'}</b><Places places={d.places[s].slice(0, 5)} more={d.places[s].length - 5} onOpen={onOpen} /></> : <span className="text-muted">–</span>}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ) : <p className="font-medium">No personal data was found by its name.</p>}
      </Tool>
      {checks.length > 0 && <section className="panel flex-1"><Checks list={checks} onOpen={onOpen} /></section>}
    </div>
  );
}

// ── bad networks ────────────────────────────────────────────────────────────
const TONES = { good: ['Good', 'text-good'], look: ['Look at this', 'text-warn'], bad: ['Problem', 'text-danger'], none: ['Could not run', 'text-muted'] } as const;
export function BadNetwork({ review, saveTool }: ToolProps) {
  const asks = /\bfetch\s*\(|\baxios\b|\brequests\.|urlopen/;
  const list = functionsOf(review, canRun);
  const uses = (f: (typeof list)[number]) => { const file = review.files.find((x) => x.fileName === f.fileName)!; return asks.test(file.content.split('\n').slice(f.line - 1, f.line - 1 + f.lines).join('\n')); };
  const [fn, setFn] = useState(() => list.find(uses) ?? list[0]);
  const [runs, setRuns] = useState<Record<string, NetworkResult[]>>({});
  const asking = useAsk();
  const running = useAsk();
  if (!fn) return <p className="panel text-muted">{runnable(review).length ? 'There are no named functions to try.' : CANNOT_RUN}</p>;
  if (!review.files.some((f) => canRun(f.language) && asks.test(f.content))) return <section className="panel flex flex-1"><Empty wide art="offline" title="This code asks no other server for anything">The test works for functions that use fetch, axios, requests or urllib.</Empty></section>;
  const key = keyOf(fn);
  const saved = savedOf(review, 'network', key);
  const results = runs[key];
  const start = (t: NonNullable<typeof saved>) => running.run(async () => { const r = await tryNetworks(review.files, fn.fileName, t.test!); setRuns((all) => ({ ...all, [key]: r })); });
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="When the network is bad" about="Runs a function six times in your browser, each time with another kind of network. Nothing is really sent: the test answers in place of the other server, and its clock runs 20 times faster so that you do not have to wait.">
        <div className="flex flex-wrap items-end gap-4">
          <FnPick list={list} value={fn} onChange={setFn} />
          {saved?.test && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => start(saved)}>{running.busy ? 'Running…' : 'Run it'}</button>}
          <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={() => asking.run(async () => { const t = await ask(review.id, 'network', { fileName: fn.fileName, name: fn.name }); saveTool('network', key, t); if (t.test) void start(t); })}>{saved ? 'Prepare another call' : 'Try it'}</AskButton>
        </div>
        {running.error && <Message kind="error">{running.error}</Message>}
        {saved && !saved.test && <Message kind="warning">{saved.reason}</Message>}
        {saved?.test && <><p className="text-sm">The call: <code className={mono}>{saved.test.call}</code></p><By model={saved.model}> That is about the call and the normal answer. What happened below is what your code really did.</By></>}
      </Tool>
      {results && (
        <ul className="grid flex-1 gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">
          {results.map((r) => (
            <li key={r.network} className={`panel flex min-w-0 flex-col gap-2 text-sm ${r.tone === 'bad' ? '!border-danger' : ''}`}>
              <p className="flex flex-wrap justify-between gap-2 text-base"><b className="font-semibold">{NETWORKS[r.network].title}</b><span className={`font-medium ${TONES[r.tone][1]}`}>{TONES[r.tone][0]}</span></p>
              <p className="text-muted">{NETWORKS[r.network].about}</p>
              {r.got && <p>It {r.got.startsWith('stops with ') ? '' : 'gives '}<code className={mono}>{r.got}</code></p>}
              <p>{r.says}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── two people at once ──────────────────────────────────────────────────────
export function ManyUsers({ review, saveTool, onOpen }: ToolProps) {
  const saved = savedOf(review, 'users');
  const [seen, setSeen] = useState<{ inOrder: CaseResult; atOnce: CaseResult; differs: boolean } | null>(null);
  const asking = useAsk();
  const running = useAsk();
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Two people at the same moment" about="Two people buy the last ticket, or somebody clicks Pay twice. This finds code that only works when people take turns. Where it can, your browser runs both ways and shows the difference.">
        <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={() => asking.run(async () => { setSeen(null); saveTool('users', '', await ask(review.id, 'users')); })}>{saved ? 'Look again' : 'Look for it'}</AskButton>
        {saved?.race && (
          <div className="flex flex-col gap-3 rounded-lg border border-line p-4 text-sm">
            <h3 className="text-base font-medium">See it happen</h3>
            <pre className={mono}>{saved.race.setup && `${saved.race.setup}\n\n`}First person: {saved.race.first}{'\n'}Second person: {saved.race.second}{'\n'}Then look at: {saved.race.check}</pre>
            <div><button type="button" className="btn-primary" disabled={running.busy} onClick={() => running.run(async () => setSeen(await tryRace(review.files, saved.race!)))}>{running.busy ? 'Running both ways…' : 'Run it both ways'}</button></div>
            {running.error && <Message kind="error">{running.error}</Message>}
            {seen && (seen.inOrder.status === 'error' || seen.atOnce.status === 'error' ? <Message kind="warning">This could not be run here: {seen.inOrder.message || seen.atOnce.message}</Message> : (
              <>
                <dl className="grid gap-3 sm:grid-cols-2"><div className="rounded-lg border border-line p-3"><dt className="text-muted">One after the other</dt><dd className={`${mono} text-base`}>{gave(seen.inOrder)}</dd></div><div className={`rounded-lg border p-3 ${seen.differs ? 'border-danger' : 'border-line'}`}><dt className="text-muted">At the same moment</dt><dd className={`${mono} text-base ${seen.differs ? 'text-danger' : ''}`}>{gave(seen.atOnce)}</dd></div></dl>
                <p className="font-medium">{seen.differs ? 'The results differ, so the problem is real.' : 'No difference in this run. That does not prove that it is safe, but this example does not show a problem.'}</p>
              </>
            ))}
          </div>
        )}
      </Tool>
      {saved && <section className="panel flex-1"><List found={saved} onOpen={onOpen} none="It found nothing that breaks when two people act at once." /></section>}
    </div>
  );
}

export function RegionCheck(p: ToolProps) {
  const { ready, waiting } = useReady(p.review.id);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Time, names and money" about="Does it work for somebody in Kochi with a single name, at half past midnight, who pays ₹1,25,000? These are checked without the AI.">{ready ? <><Summary list={ready.region} /><Checks list={ready.region} onOpen={p.onOpen} /></> : waiting}</Tool>
      {p.review.ai && <Checked {...p} name="region" />}
    </div>
  );
}
export const LogReview = (p: ToolProps) => <Checked {...p} name="logging" />;
