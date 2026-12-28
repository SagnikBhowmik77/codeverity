'use client';

import { ArrowDown, Mic, Plus, Square, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { Empty, Loading, Message, Tent } from '@/components/ui';
import type { Review } from '@/lib/api';
import { FIELDS, getStructure, tryStructure, type Field, type Structure, type Structured, type StudioTools } from '@/lib/fourth';
import { useHintFirst } from '@/lib/hints';
import { categoryLabel, SEVERITY } from '@/lib/report';
import { askTool, type Tools, type Turn } from '@/lib/tools';
import { PlaceLink, Tool, type ToolProps } from './AiCode';
import { box, By, List, type SaveTool, type ViewProps } from './parts';
import { AskButton, modelName, Prose, useAsk, withCode } from './shared';
import { listenerOf, VOICES, type Listener } from './Viva';

const saved = <N extends keyof StudioTools>(review: Review, name: N) => review.ai?.learn?.tools?.[name]?.[''] as StudioTools[N] | undefined;
const thrown = (n: number) => (n > 0 ? ` ${n} ${n === 1 ? 'claim was' : 'claims were'} thrown away because the quoted code is not in your files.` : '');

// ── the three things that matter most ───────────────────────────────────────
export function TwoMinutes({ review, onOpen, onAll }: ViewProps & { onAll: () => void }) {
  const [hintFirst] = useHintFirst();
  // The same order as "Fix first". What a second AI doubts can wait.
  const open = review.findings.filter((f) => !f.dismissed && f.severity !== 'info' && f.opinion?.verdict !== 'disagree').toSorted((a, b) => b.priority - a.priority);
  // One of each kind, so the same mistake does not take all three places.
  const top = [...open.filter((f, i) => open.findIndex((x) => x.issue === f.issue) === i), ...open].filter((f, i, all) => all.indexOf(f) === i).slice(0, 3);
  const left = open.length - top.length;
  if (!top.length) return <section className="panel flex flex-1"><Empty wide art="done" title="Nothing here needs your time today" action={<button type="button" className="btn-quiet" onClick={onAll}>Show all findings</button>}>The checks found no problem worth fixing first. That does not prove the program does what it should, so run your tests as well.</Empty></section>;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <p className="max-w-[90ch] text-muted">{top.length === 1 ? 'This one problem matters most.' : `If you only have two minutes, fix ${top.length === 2 ? 'these two' : 'these three'}, from left to right.`} They were chosen by how much harm they do and how little work they are.</p>
      <ol className={`grid flex-1 gap-5 ${top.length > 1 ? 'lg:grid-cols-2' : ''} ${top.length > 2 ? 'xl:grid-cols-3' : ''}`}>
        {top.map((f, i) => (
          <li key={f.id} className={`panel flex min-w-0 flex-col gap-3 ${i === 2 ? 'lg:max-xl:col-span-2' : ''}`}>
            <p className="flex items-baseline justify-between gap-3 text-sm"><Tent n={i + 1} className="text-3xl" /><span className="text-right text-muted">{SEVERITY[f.severity].label} · {categoryLabel(f.category)}</span></p>
            <h2 className="break-words text-lg font-semibold">{hintFirst ? 'Something is wrong on this line' : withCode(f.issue)}</h2>
            {f.line && <PlaceLink at={{ fileName: f.fileName, line: f.line }} onOpen={onOpen} />}
            {!review.private && f.line && <pre className={box}>{review.files.find((x) => x.fileName === f.fileName)?.content.split('\n')[f.line - 1]?.trim() || ' '}</pre>}
            {!hintFirst && <><Prose text={f.explanation} className="text-sm" />{f.suggestedFix && <div className="mt-auto border-t border-line pt-3 text-sm"><b className="font-semibold">Do this.</b> {withCode(f.suggestedFix)}</div>}</>}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3"><button type="button" className="btn-quiet" onClick={onAll}>{left > 0 ? `Show the other ${left}` : 'Show all findings'}</button>{hintFirst && <p className="text-sm text-muted">“Hint first” is on, so the answers are hidden here too.</p>}{(review.ai?.status === 'waiting' || review.ai?.status === 'running') && <p role="status" className="text-sm text-muted">The AI is still reading, so this can change.</p>}</div>
    </div>
  );
}

// ── what went well ──────────────────────────────────────────────────────────
export function Praise({ review, saveTool, onOpen }: ToolProps) {
  const p = saved(review, 'praise');
  const { busy, error, run } = useAsk();
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="What you did well" about="Good choices in this code, each with the lines that prove it. Knowing why something is good helps you do it again.">
        {p && <Prose text={p.summary} className="max-w-[90ch]" />}
        <AskButton quiet={Boolean(p)} busy={busy} error={error} onClick={() => run(async () => saveTool('praise', '', await askTool(review.id, 'praise')))}>{p ? 'Look again' : 'Find what is good'}</AskButton>
      </Tool>
      {p && (
        <>
          {!p.items.length && <p className="font-medium">Nothing stood out this time. An honest “not yet” is more use to you than flattery.</p>}
          <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] gap-5 empty:hidden">
            {p.items.map((x, i) => (
              <li key={i} className="panel flex min-w-0 flex-col items-start gap-2.5">
                <span className="rounded-md bg-sunken px-2 py-0.5 text-sm font-medium text-good">{x.skill}</span>
                <h3 className="break-words font-semibold">{withCode(x.title)}</h3>
                <PlaceLink at={x} onOpen={onOpen} />
                <pre className={`${box} max-w-full self-stretch`}>{x.evidence}</pre>
                <p className="text-sm">{withCode(x.why)}</p>
              </li>
            ))}
          </ul>
          {p.next && <section className="panel"><h3 className="font-semibold">Almost there</h3><Prose text={p.next} className="mt-1 max-w-[90ch]" /></section>}
          <By model={p.model}>{thrown(p.dropped)}</By>
        </>
      )}
    </div>
  );
}

// ── design patterns ─────────────────────────────────────────────────────────
const VERDICT = { fits: ['It fits', 'text-good'], overkill: ['More than this needs', 'text-warn'], misused: ['Not used as it is meant', 'text-danger'] } as const;
export function Patterns({ review, saveTool, onOpen }: ToolProps) {
  const p = saved(review, 'patterns');
  const { busy, error, run } = useAsk();
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Design patterns" about="Patterns this code uses, whether each one earns its place, and where another one would be too much.">
        {p && <Prose text={p.summary} className="max-w-[90ch]" />}
        <AskButton quiet={Boolean(p)} busy={busy} error={error} onClick={() => run(async () => saveTool('patterns', '', await askTool(review.id, 'patterns')))}>{p ? 'Look again' : 'Find the patterns'}</AskButton>
      </Tool>
      {p && (
        <>
          {!p.used.length && <p className="font-medium">No design pattern is used here. For a small program that is often right.</p>}
          <ul className="grid gap-5 empty:hidden xl:grid-cols-2">
            {p.used.map((u, i) => (
              <li key={i} className="panel flex min-w-0 flex-col items-start gap-2.5 xl:last:odd:col-span-2">
                <p className="flex w-full flex-wrap items-baseline justify-between gap-x-4"><b className="text-lg font-semibold">{u.pattern}</b><span className={`text-sm font-medium ${VERDICT[u.verdict][1]}`}>{VERDICT[u.verdict][0]}</span></p>
                <PlaceLink at={u} onOpen={onOpen} />
                <pre className={`${box} max-w-full self-stretch`}>{u.evidence}</pre>
                <p className="text-sm">{withCode(u.does)}</p>
                <p className="text-sm text-muted">{withCode(u.why)}</p>
                {u.simpler && <div className="min-w-0 self-stretch"><b className="text-sm font-semibold">Simpler</b><pre className={`${box} mt-1.5`}>{u.simpler}</pre></div>}
              </li>
            ))}
          </ul>
          <div className="grid gap-5 empty:hidden xl:auto-cols-fr xl:grid-flow-col">
            {p.missing.length > 0 && <section className="panel"><h3 className="font-semibold">Could help here</h3><ul className="mt-2 divide-y divide-line text-sm">{p.missing.map((m, i) => <li key={i} className="flex flex-col items-start gap-1 py-3"><b className="font-medium">{m.pattern}</b><PlaceLink at={m} onOpen={onOpen} /><p>{withCode(m.why)}</p></li>)}</ul></section>}
            {p.tempting.length > 0 && <section className="panel"><h3 className="font-semibold">Would be overkill</h3><ul className="mt-2 divide-y divide-line text-sm">{p.tempting.map((m, i) => <li key={i} className="py-3"><b className="font-medium">{m.pattern}</b><span className="text-muted"> · {withCode(m.where)}</span><p className="mt-1">{withCode(m.why)}</p></li>)}</ul></section>}
          </div>
          <By model={p.model}>{thrown(p.dropped)}</By>
        </>
      )}
    </div>
  );
}

// ── reviewers who know one field ────────────────────────────────────────────
export function Special({ review, fields, saveTool, onOpen, canAsk }: ToolProps & { fields: Field[]; canAsk: boolean }) {
  const shown = canAsk ? fields : fields.filter((f) => saved(review, f));
  const [chosen, setChosen] = useState(shown.find((f) => saved(review, f)) ?? shown[0]);
  const { busy, error, run } = useAsk();
  if (!chosen) return null;
  const found = saved(review, chosen);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title={`${FIELDS[chosen].title} review`} about={`${FIELDS[chosen].about} A reviewer appears here only when your code belongs to its field.`}>
        {shown.length > 1 && <div role="group" aria-label="Field" className="flex flex-wrap gap-2">{shown.map((f) => <button key={f} type="button" aria-pressed={f === chosen} disabled={busy} onClick={() => setChosen(f)} className={`min-h-11 rounded-lg border px-4 text-sm font-medium ${f === chosen ? 'border-ink bg-sunken' : 'border-line text-muted hover:text-ink'}`}>{FIELDS[f].title}</button>)}</div>}
        <AskButton quiet={Boolean(found)} busy={busy} error={error} onClick={() => run(async () => saveTool(chosen, '', await askTool(review.id, chosen)))}>{found ? 'Look again' : 'Start the review'}</AskButton>
        {chosen === 'shellCheck' && !found && <p className="text-sm text-muted">The automatic checks have already looked for the best-known dangerous commands. Those are under Findings.</p>}
      </Tool>
      {found && <section className="panel"><List found={found} onOpen={onOpen} none={FIELDS[chosen].none} /></section>}
    </div>
  );
}

// ── the structure somebody chose ────────────────────────────────────────────
export function Layers({ review, onOpen, canSave }: ViewProps & { canSave: boolean }) {
  const [data, setData] = useState<Structured | null>(null);
  const [draft, setDraft] = useState<{ name: string; match: string }[]>([]);
  const [skip, setSkip] = useState(true);
  const { busy, error, run } = useAsk();
  const take = (d: Structured) => { setData(d); setSkip(d.structure.skip); setDraft(d.structure.layers.map((l) => ({ name: l.name, match: l.match.join(', ') }))); };
  useEffect(() => {
    let current = true;
    void run(async () => { const d = await getStructure(review.id); if (current) take(d); });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.id]);
  if (!data) return error ? <Message kind="error">{error}</Message> : <Loading>Looking at the folders…</Loading>;
  const wanted = (): Structure => ({ skip, layers: draft.map((l) => ({ name: l.name.trim(), match: l.match.split(',').map((m) => m.trim()).filter(Boolean) })) });
  const edit = (i: number, patch: Partial<(typeof draft)[number]>) => setDraft(draft.map((l, n) => (n === i ? { ...l, ...patch } : l)));
  const move = (i: number) => setDraft(draft.map((l, n) => (n === i ? draft[i + 1] : n === i + 1 ? draft[i] : l)));
  const ready = draft.length >= 2 && draft.every((l) => l.name.trim() && l.match.trim());
  const changed = JSON.stringify(wanted()) !== JSON.stringify(data.structure);
  const go = (save: boolean) => run(async () => take(await tryStructure(review.id, wanted(), save)));
  const r = data.report;
  const files = r?.layers.reduce((n, l) => n + l.files.length, 0) ?? 0;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <form className="panel flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void go(canSave); }}>
        <div><h2 className="font-semibold">Your layers, from top to bottom</h2><p className="mt-1 text-sm text-muted">Code may use what is below it, never what is above it. {data.saved ? 'Saved for this project, so every new version is compared with it.' : draft.length ? 'This is a guess from the names of your folders. Change it until it is what you meant.' : 'Your folders do not show any layers, so write down the ones you want.'}</p></div>
        <ol className="flex flex-col gap-3">
          {draft.map((l, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg border border-line p-3">
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                <input className="input" aria-label={`Name of layer ${i + 1}`} placeholder="Name" maxLength={60} value={l.name} onChange={(e) => edit(i, { name: e.target.value })} />
                <input className="input font-mono" aria-label={`Folders or files of layer ${i + 1}`} placeholder="services, src/api/*" spellCheck={false} autoCapitalize="off" maxLength={500} value={l.match} onChange={(e) => edit(i, { match: e.target.value })} />
              </div>
              <div className="flex flex-col sm:flex-row">
                <button type="button" className="grid size-11 place-items-center text-muted hover:text-ink disabled:opacity-30" disabled={i === draft.length - 1} aria-label={`Move ${l.name || `layer ${i + 1}`} down`} onClick={() => move(i)}><ArrowDown className="size-4" aria-hidden="true" /></button>
                <button type="button" className="grid size-11 place-items-center text-muted hover:text-danger" aria-label={`Remove ${l.name || `layer ${i + 1}`}`} onClick={() => setDraft(draft.filter((_, n) => n !== i))}><X className="size-4" aria-hidden="true" /></button>
              </div>
            </li>
          ))}
        </ol>
        <div><button type="button" className="btn-quiet" disabled={draft.length >= 10} onClick={() => setDraft([...draft, { name: '', match: '' }])}><Plus className="size-4" aria-hidden="true" />Add a layer</button></div>
        <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={skip} onChange={(e) => setSkip(e.target.checked)} /><span><span className="font-medium">A layer may skip the one below it</span><span className="block text-muted">For example, a screen that reads the database directly.</span></span></label>
        <p className="text-sm text-muted">Write names of folders or files with commas between them. <span className="font-mono">*</span> stands for anything.</p>
        {error && <Message kind="error">{error}</Message>}
        <div className="mt-auto flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy || !ready || (data.saved && !changed)}>{canSave ? 'Save and check' : 'Check'}</button>{canSave && <button type="button" className="btn-quiet" disabled={busy || !ready || !changed} onClick={() => go(false)}>Only try it</button>}</div>
      </form>
      <section className="panel flex min-w-0 flex-col gap-4" aria-label="Result">
        {!r ? <p className="text-muted">Name at least two layers to see whether the code keeps to them.</p> : (
          <>
            <div><h2 role="status" className={`font-semibold ${r.broken.length ? 'text-danger' : ''}`}>{r.broken.length ? `${r.broken.length} ${r.broken.length === 1 ? 'import breaks' : 'imports break'} your structure` : files === 0 ? 'No file belongs to these layers' : r.imports ? 'The code keeps to your structure' : 'These files do not import each other, so there is nothing to break'}</h2><p className="mt-1 text-sm text-muted">{r.imports} {r.imports === 1 ? 'import' : 'imports'} between your own files were read.</p></div>
            <ol className="flex flex-col">
              {r.layers.map((l, i) => {
                const out = r.arrows.filter((a) => a.from === i);
                return (
                  <li key={i} className="border-l-2 border-line pb-3 pl-4 last:pb-0">
                    <details className="rounded-lg border border-line bg-page px-3"><summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3"><b className="break-words font-medium">{l.name}</b><span className="text-sm text-muted">{l.files.length} {l.files.length === 1 ? 'file' : 'files'}</span></summary><ul className="pb-3 font-mono text-sm text-muted">{l.files.map((f) => <li key={f} className="break-all">{f}</li>)}{!l.files.length && <li className="font-sans">No file fits.</li>}</ul></details>
                    {out.length > 0 && <ul className="mt-1.5 text-sm">{out.map((a) => <li key={a.to} className={a.ok ? 'text-muted' : 'font-medium text-danger'}>{a.ok ? 'uses' : 'wrongly uses'} {r.layers[a.to].name} ({a.count})</li>)}</ul>}
                  </li>
                );
              })}
            </ol>
            {r.broken.length > 0 && <ul className="divide-y divide-line border-t border-line text-sm">{r.broken.map((b, i) => <li key={i} className="flex min-w-0 flex-col items-start gap-1.5 py-3"><PlaceLink at={b} onOpen={onOpen} /><pre className={`${box} max-w-full self-stretch`}>{b.code}</pre><p>{b.why === 'up' ? <>“{b.from}” is below “{b.to}”, so it must not know about <span className="break-all font-mono">{b.target}</span>. Pass in what it needs, or move the shared part down.</> : <>“{b.from}” reaches past the layer below it, straight to “{b.to}”. Ask the layer in between instead.</>}</p></li>)}</ul>}
            {r.outside.length > 0 && <details className="text-sm"><summary className="min-h-11 cursor-pointer content-center font-medium">Not in any layer ({r.outside.length})</summary><ul className="font-mono text-muted">{r.outside.map((f) => <li key={f} className="break-all">{f}</li>)}</ul></details>}
          </>
        )}
      </section>
    </div>
  );
}

// ── hands-free ──────────────────────────────────────────────────────────────
// The browser listens and speaks. The questions go to the same chat as "Ask the AI".
export function VoiceAsk({ review, saveTool }: { review: Review; saveTool: SaveTool }) {
  const { me } = useMe();
  const chat = review.ai!.learn?.tools?.chat?.code as Tools['chat'] | undefined;
  const [can] = useState(() => ({ speak: 'speechSynthesis' in window, listen: Boolean(listenerOf()) }));
  const [language, setLanguage] = useState(me.explainLanguage);
  const [phase, setPhase] = useState<'off' | 'listening' | 'thinking' | 'speaking'>('off');
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState('');
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const on = useRef(false);
  const listener = useRef<Listener | null>(null);
  const lang = VOICES[language] ?? 'en-IN';
  const stop = () => { on.current = false; listener.current?.abort(); if (can.speak) speechSynthesis.cancel(); setPhase('off'); };
  useEffect(() => () => { on.current = false; listener.current?.abort(); if ('speechSynthesis' in window) speechSynthesis.cancel(); }, []);

  function speak(text: string, then: () => void) {
    if (!can.speak) { then(); return; }
    speechSynthesis.cancel();
    // Code read letter by letter helps nobody.
    const words = text.replace(/```[\s\S]*?(```|$)/g, ' The code is on the screen. ').replace(/[`*_#]/g, '');
    const u = Object.assign(new SpeechSynthesisUtterance(words), { lang });
    u.onend = then;
    u.onerror = then;
    setPhase('speaking');
    speechSynthesis.speak(u);
  }
  async function send(message: string) {
    setPhase('thinking');
    setProblem('');
    setAsked(message);
    try {
      const answer = await askTool(review.id, 'chat', { findingId: null, message: message.slice(0, 1500), socratic: false });
      saveTool('chat', 'code', answer);
      const last = answer.turns.at(-1)!;
      if (on.current) speak(last.text, () => { if (on.current) listen(); }); else setPhase('off');
    } catch (err) { on.current = false; setProblem((err as Error).message); setPhase('off'); setTyped(message); } finally { setAsked(''); }
  }
  function listen() {
    const l = new (listenerOf()!)();
    let said = '';
    let failed = '';
    Object.assign(l, { lang, continuous: false, interimResults: true });
    l.onresult = (e) => {
      let now = '';
      for (let i = 0; i < e.results.length; i += 1) { if (e.results[i].isFinal && i >= e.resultIndex) said += `${e.results[i][0].transcript} `; else if (!e.results[i].isFinal) now += e.results[i][0].transcript; }
      setHeard((said + now).trim());
    };
    l.onerror = (e) => { failed = e.error; };
    l.onend = () => {
      if (!on.current || listener.current !== l) return;
      const text = said.trim();
      setHeard('');
      if (/^(stop|that is all|that's all|thank you|thanks)[.!]?$/i.test(text)) { stop(); return; }
      if (text) { void send(text); return; }
      // Silence ends it, so the microphone is never left on by accident.
      stop();
      setProblem(failed === 'not-allowed' || failed === 'service-not-allowed' ? 'The browser may not use the microphone here. Allow it in the address bar.' : failed && failed !== 'no-speech' ? 'Listening did not work in this browser. You can type below instead.' : 'Nothing was heard, so listening has stopped.');
    };
    listener.current = l;
    setHeard('');
    setPhase('listening');
    l.start();
  }
  const start = () => { on.current = true; setProblem(''); listen(); };
  const turns: Turn[] = [...(chat?.turns ?? []), ...(asked ? [{ who: 'you' as const, text: asked }] : [])];
  const SAYS = { off: can.listen ? 'Press the button, then ask out loud.' : 'This browser cannot listen. Type below, and the answer is still read aloud.', listening: heard || 'Listening…', thinking: 'The AI is reading your code…', speaking: 'Speaking. Press Stop to end.' };
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <section className="panel flex flex-col items-center gap-5 text-center">
        <div className="self-stretch text-left"><h2 className="font-semibold">Ask with your voice</h2><p className="mt-1 text-sm text-muted">Ask about this code while you look at something else. After each answer it listens again. Say “stop” to end.</p></div>
        <button type="button" disabled={!can.listen && phase === 'off'} onClick={phase === 'off' ? start : stop} aria-label={phase === 'off' ? 'Start listening' : 'Stop'} className={`grid size-32 place-items-center rounded-full border-2 disabled:opacity-40 ${phase === 'off' ? 'border-line bg-sunken hover:border-ink' : phase === 'listening' ? 'border-danger bg-danger/10 text-danger' : 'border-accent bg-data/10 text-good'}`}>
          {phase === 'off' ? <Mic className="size-10" aria-hidden="true" /> : phase === 'speaking' ? <Volume2 className="size-10" aria-hidden="true" /> : <Square className="size-10" aria-hidden="true" />}
        </button>
        <p role="status" className="min-h-12 max-w-full break-words font-medium">{SAYS[phase]}</p>
        {problem && <Message kind="error">{problem}</Message>}
        <label className="flex w-full flex-col gap-1.5 text-left text-sm font-medium">Language<select className="input font-normal" disabled={phase !== 'off'} value={language} onChange={(e) => setLanguage(e.target.value as typeof language)}>{Object.keys(VOICES).map((v) => <option key={v} value={v}>{new Intl.DisplayNames(['en'], { type: 'language' }).of(v)}</option>)}</select></label>
        <p className="mt-auto text-left text-sm text-muted">Chrome and Edge turn your voice into text on the servers of Google or Microsoft. CodeVerity only gets the text, and sends it to the AI together with your code.</p>
      </section>
      <section className="panel flex min-w-0 flex-col gap-4">
        <h2 className="font-semibold">What was said</h2>
        {!turns.length && <p className="text-muted">Nothing yet. Try “What happens when the list is empty?”</p>}
        <ol className="flex max-h-[40rem] flex-1 flex-col gap-4 overflow-y-auto" tabIndex={0} aria-label="Conversation">{turns.map((t, i) => <li key={i} className={t.who === 'you' ? 'max-w-[80%] self-end rounded-lg bg-sunken px-3 py-2' : 'max-w-[90ch]'}><Prose text={t.text} /></li>)}</ol>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const text = typed.trim(); if (!text) return; setTyped(''); on.current = false; listener.current?.abort(); void send(text); }}>
          <input className="input min-w-0 flex-1 basis-60" aria-label="Type a question" placeholder="Or type a question" maxLength={1500} value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button type="submit" className="btn-quiet" disabled={phase === 'thinking' || !typed.trim()}>Ask</button>
          {can.speak && turns.at(-1)?.who === 'ai' && phase === 'off' && <button type="button" className="btn-quiet" onClick={() => speak(turns.at(-1)!.text, () => setPhase('off'))}><Volume2 className="size-4" aria-hidden="true" />Read the answer</button>}
        </form>
        {chat && <p className="text-sm text-muted">Answered by {modelName(chat.model)}, which can be wrong. The same conversation is under “Ask the AI”.</p>}
      </section>
    </div>
  );
}
