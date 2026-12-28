'use client';

import { CircleAlert, CircleCheck, Upload, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { Ahead, Message } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { ACCEPT, languageOf, LANGUAGE_IDS, LANGUAGES, MAX_FILES, MAX_TOTAL_BYTES, readSourceFiles, withLanguage, type Language } from '@/lib/files';
import { checkLive, checkQuickly, checkSheet, type LiveFinding, type QuickCheck, type SheetAnswer } from '@/lib/fourth';
import { SEVERITY } from '@/lib/report';
import { openSheet, type Opened } from '@/lib/sheet';
import { handOver, handOverAll } from '@/lib/third';
import { TextBox, Tool } from './review/AiCode';
import { box, By } from './review/parts';
import { AskButton, Prose, useAsk, withCode } from './review/shared';

// A place to drop or choose files, on phones too.
function Files({ accept, multiple, label, onFiles }: { accept: string; multiple?: boolean; label: string; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) onFiles([...e.dataTransfer.files]); }} className={`flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-6 text-center ${over ? 'border-ink bg-sunken' : 'border-line'}`}>
      <button type="button" className="btn-primary" onClick={() => input.current?.click()}><Upload className="size-4" aria-hidden="true" />{label}</button>
      <p className="text-sm text-muted">or drop {multiple ? 'them' : 'it'} here</p>
      <input ref={input} type="file" hidden multiple={multiple} accept={accept} onChange={(e) => { const chosen = [...(e.target.files ?? [])]; e.target.value = ''; if (chosen.length) onFiles(chosen); }} />
    </div>
  );
}

// ── just before a deadline ──────────────────────────────────────────────────
type Sent = { fileName: string; content: string };
export function BeforeSubmit() {
  const router = useRouter();
  const [files, setFiles] = useState<Sent[]>([]);
  const [wanted, setWanted] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [result, setResult] = useState<{ checks: QuickCheck[]; score: number; took: number } | null>(null);
  const { busy, error, run } = useAsk();
  const names = wanted.split(/[\n,]/).map((w) => w.trim()).filter(Boolean).slice(0, 20);
  const check = (list: Sent[]) => run(async () => { const start = performance.now(); const r = await checkQuickly(list, names); setResult({ checks: r.checks, score: r.score.value, took: (performance.now() - start) / 1000 }); });
  async function add(chosen: File[]) {
    const read = (await Promise.all(chosen.map(readSourceFiles))).flat();
    const kept = new Map(files.map((f) => [f.fileName, f]));
    const said: string[] = [];
    for (const r of read) {
      if (!r.ok) said.push(r.problem);
      else kept.set(r.name, { fileName: r.name, content: r.content }); // the newer one of two with the same name
    }
    let size = 0;
    const list = [...kept.values()].filter((f, i) => (size += f.content.length) <= MAX_TOTAL_BYTES && i < MAX_FILES);
    if (list.length < kept.size) said.push(`Only the first ${list.length} files fit.`);
    setNotes(said);
    setFiles(list);
    if (list.length) void check(list); // the deadline is close, so nobody has to press again
  }
  const count = (s: QuickCheck['status']) => result?.checks.filter((c) => c.status === s).length ?? 0;
  const [bad, look] = [count('bad'), count('look')];
  return (
    <div className="grid flex-1 content-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] xl:content-stretch">
      <Tool title="Can I hand this in?" about="A look of a few seconds at what costs marks for no good reason: files left out, code that cannot start, passwords, paths from your own computer. Nothing is saved, and no AI reads it.">
        <Files multiple accept={ACCEPT} label={files.length ? 'Add more files' : 'Choose your files or a ZIP'} onFiles={(f) => void add(f)} />
        {notes.length > 0 && <Message kind="warning">{notes.map((n) => <p key={n}>{n}</p>)}</Message>}
        {files.length > 0 && <ul className="max-h-60 divide-y divide-line overflow-y-auto border-y border-line text-sm">{files.map((f) => <li key={f.fileName} className="flex items-center justify-between gap-2"><span className="min-w-0 break-all py-1 font-mono">{f.fileName}</span><button type="button" aria-label={`Remove ${f.fileName}`} className="grid size-11 shrink-0 place-items-center text-muted hover:text-danger" onClick={() => { setFiles(files.filter((x) => x !== f)); setResult(null); }}><X className="size-4" aria-hidden="true" /></button></li>)}</ul>}
        <TextBox code label="Files you have to hand in (optional)" value={wanted} max={2000} rows={3} placeholder={'main.py\nREADME.md'} onChange={setWanted} />
        <AskButton quiet={Boolean(result)} busy={busy} error={error} disabled={!files.length} onClick={() => check(files)}>{result ? 'Check again' : 'Check now'}</AskButton>
      </Tool>
      {!result ? <Ahead art="done" title="What is looked at" steps={['Files that are missing or were left in by accident', 'Code that cannot start, and paths from your own computer', 'The score of the automatic checks']} /> : (
        <section className="panel flex min-w-0 flex-col gap-5" aria-label="Result">
          <div role="status"><h2 className={`text-xl font-semibold ${bad ? 'text-danger' : look ? 'text-warn' : 'text-good'}`}>{bad ? `Fix ${bad === 1 ? 'one thing' : `${bad} things`} before you hand it in` : look ? 'You can hand it in. Have a look at the rest if you have time' : 'Ready to hand in'}</h2><p className="mt-1 text-sm text-muted">{files.length} {files.length === 1 ? 'file' : 'files'} in {result.took < 1 ? 'under a second' : `${result.took.toFixed(1)} seconds`}. Score of the automatic checks: {result.score} of 100. This does not say whether the program solves the task.</p></div>
          <ul className="divide-y divide-line border-y border-line">
            {result.checks.map((c) => (
              <li key={c.id} className="flex gap-3 py-3 text-sm">
                {c.status === 'ok' ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-good" aria-label="Fine" /> : <CircleAlert className={`mt-0.5 size-5 shrink-0 ${c.status === 'bad' ? 'text-danger' : 'text-warn'}`} aria-label={c.status === 'bad' ? 'Fix this' : 'Have a look'} />}
                <div className="min-w-0"><p className={c.status === 'ok' ? 'text-muted' : 'font-medium'}>{c.title}</p>{c.status !== 'ok' && <><p className="mt-1">{c.note}</p><ul className="mt-1.5 flex flex-col gap-1">{c.places.map((p, i) => <li key={i} className="break-words"><span className="break-all font-mono text-muted">{p.fileName}{p.line > 0 && `:${p.line}`}</span>{p.text && p.text !== p.fileName && <> {withCode(p.text)}</>}</li>)}{c.more > 0 && <li className="text-muted">and {c.more} more</li>}</ul></>}</div>
              </li>
            ))}
          </ul>
          <div><button type="button" className="btn-quiet" onClick={() => { handOverAll(files); router.push('/new?hand=1'); }}>Make it a full review</button></div>
        </section>
      )}
    </div>
  );
}

// ── while you type ──────────────────────────────────────────────────────────
const KEPT = 'cv_live';
const isSerious = (f: LiveFinding) => f.severity === 'critical' || f.severity === 'high';
export function LiveCheck() {
  const router = useRouter();
  const [file, setFile] = useState({ name: 'main.py', content: '' });
  const [ready, setReady] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [found, setFound] = useState<{ of: string; score: number | null; list: LiveFinding[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [goTo, setGoTo] = useState<{ line: number } | null>(null);
  useEffect(() => {
    try { const k = JSON.parse(sessionStorage.getItem(KEPT) ?? 'null'); if (typeof k?.name === 'string' && typeof k?.content === 'string') setFile(k); setQuiet(localStorage.getItem(`${KEPT}_quiet`) === '1'); } catch { /* starts empty */ }
    setReady(true);
  }, []);
  const language = languageOf(file.name);
  const key = JSON.stringify(file);
  useEffect(() => {
    if (!ready) return;
    try { sessionStorage.setItem(KEPT, key); } catch { /* too large to keep */ }
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    const { name, content } = JSON.parse(key) as typeof file;
    const look = async () => {
      try {
        const r = await checkLive(name, content);
        if (current) { setFound({ of: key, score: r.score?.value ?? null, list: r.findings }); setProblem(''); }
      } catch (err) {
        if (!current) return;
        setProblem((err as Error).message);
        if (err instanceof ApiError && err.status === 429) timer = setTimeout(look, 15_000);
      }
    };
    // Only once the typing stops for a moment.
    if (language) timer = setTimeout(look, 1000);
    return () => { current = false; clearTimeout(timer); };
  }, [key, ready, language]);
  const list = useMemo(() => found?.list.filter((f) => !quiet || isSerious(f)) ?? [], [found, quiet]);
  const marks = useMemo(() => list.filter((f) => f.line).map((f) => ({ line: f.line!, serious: isSerious(f), message: f.issue })), [list]);
  const hidden = (found?.list.length ?? 0) - list.length;
  const waiting = Boolean(file.content.trim()) && found?.of !== key && !problem;
  return (
    <div className="grid flex-1 gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_28rem]">
      <section aria-label="Code" className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-panel">
        <div className="grid gap-3 border-b border-line p-3 sm:grid-cols-[1fr_12rem]">
          <input aria-label="File name" className="input font-mono" maxLength={260} value={file.name} onChange={(e) => setFile({ ...file, name: e.target.value })} />
          <select aria-label="Language" className="input" value={language ?? ''} onChange={(e) => setFile({ ...file, name: withLanguage(file.name, e.target.value as Language) })}>{!language && <option value="" disabled>Choose a language</option>}{LANGUAGE_IDS.map((l) => <option key={l} value={l}>{LANGUAGES[l].label}</option>)}</select>
        </div>
        <div className="relative min-h-[26rem] flex-1">{ready && <CodeEditor path={`live/${language}`} label="Your code" language={language} value={file.content} onChange={(content) => setFile((f) => ({ ...f, content }))} goTo={goTo} marks={marks} />}{!file.content && <p className="pointer-events-none absolute left-14 top-3 text-sm text-muted">Start typing. It is checked each time you pause.</p>}</div>
      </section>
      <section className="panel flex min-w-0 flex-col gap-4" aria-label="What was found">
        <div className="flex items-start justify-between gap-3"><h2 className="font-semibold">{quiet ? 'Quiet mode' : 'As you type'}</h2><p role="status" className="text-sm text-muted">{waiting ? 'Checking…' : found?.score != null && file.content.trim() ? `${found.score} of 100` : ''}</p></div>
        <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={quiet} onChange={(e) => { setQuiet(e.target.checked); try { localStorage.setItem(`${KEPT}_quiet`, e.target.checked ? '1' : '0'); } catch { /* only for now */ } }} /><span><span className="font-medium">Quiet</span><span className="block text-muted">Only serious problems interrupt you. The rest is just counted.</span></span></label>
        {problem && <Message kind="error">{problem}</Message>}
        <ul className="flex max-h-[34rem] flex-col divide-y divide-line overflow-y-auto border-t border-line empty:hidden lg:max-h-none lg:flex-1">
          {file.content.trim() && list.map((f, i) => (
            <li key={i} className="py-3 text-sm"><p className="flex justify-between gap-3"><b className="min-w-0 break-words font-medium">{withCode(f.issue)}</b><span className={`shrink-0 ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span></p>{f.line && <button type="button" className="link min-h-11 sm:min-h-0" onClick={() => setGoTo({ line: f.line! })}>Line {f.line}</button>}{!quiet && <p className="text-muted">{withCode(f.suggestedFix || f.explanation)}</p>}</li>
          ))}
        </ul>
        {file.content.trim() && found?.of === key && !list.length && <p className="text-muted">{hidden ? 'Nothing serious. Keep going.' : 'Nothing found so far.'}</p>}
        {hidden > 0 && file.content.trim() && <p className="text-sm text-muted">{hidden} smaller {hidden === 1 ? 'thing' : 'things'} for later.</p>}
        <div className="mt-auto flex flex-col items-start gap-2 pt-2"><button type="button" className="btn-quiet" disabled={!file.content.trim() || !language} onClick={() => { handOver(file.name, file.content); router.push('/new?hand=1'); }}>Submit it for a review</button><p className="text-sm text-muted">Only the automatic checks look at it here. It is not saved, and no AI reads it.</p></div>
      </section>
    </div>
  );
}

// ── spreadsheets ────────────────────────────────────────────────────────────
export function SheetCheck() {
  const [sheet, setSheet] = useState<Opened | null>(null);
  const [answer, setAnswer] = useState<SheetAnswer | null>(null);
  const { busy, error, run } = useAsk();
  const ai = useAsk();
  const open = (file: File) => run(async () => { setSheet(null); setAnswer(null); const s = await openSheet(file); setSheet(s); setAnswer(await checkSheet(s.name, s.cells, false)); });
  const r = answer?.report;
  return (
    <div className="grid flex-1 content-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] xl:content-stretch">
      <Tool title="Check the formulas of a spreadsheet" about="Finds errors, ranges that stop too early, a number typed over a formula, and formulas that differ from their neighbours. The file is opened in your browser. Only the cells are sent, and nothing is saved.">
        <Files accept=".xlsx,.xlsm,.csv,.tsv" label={busy ? 'Reading…' : 'Choose an Excel or CSV file'} onFiles={([f]) => { if (!busy) void open(f); }} />
        <p className="text-sm text-muted">From Google Sheets: File, Download, Microsoft Excel. A CSV file usually has only the results, not the formulas.</p>
        {error && <Message kind="error">{error}</Message>}
        {sheet && r && <p className="break-words text-sm"><b className="font-medium">{sheet.name}</b>: {r.cells.toLocaleString('en')} filled cells and {r.formulas.toLocaleString('en')} formulas in {r.sheets.length} {r.sheets.length === 1 ? 'sheet' : 'sheets'}.{sheet.left > 0 && <span className="text-warn"> {sheet.left.toLocaleString('en')} more cells did not fit and were not checked.</span>}</p>}
        {sheet && r && r.formulas > 0 && <><AskButton quiet busy={ai.busy} error={ai.error} onClick={() => ai.run(async () => setAnswer(await checkSheet(sheet.name, sheet.cells, true)))}>{answer?.ai ? 'Ask the AI again' : 'Ask the AI what the formulas mean'}</AskButton><p className="text-sm text-muted">This sends the cells to the AI. Do not do it with names, salaries or marks of real people.</p></>}
      </Tool>
      {!r ? <Ahead art="cards" title="What is looked for" steps={['Errors, and ranges that stop too early', 'A number typed over a formula', 'Formulas that differ from their neighbours']} /> : (
        <div className="flex min-w-0 flex-col gap-5">
          <section className="panel min-w-0 flex-1"><h2 role="status" className="font-semibold">{!r.formulas ? 'There are no formulas in this file' : r.hits.length ? `${r.hits.length} ${r.hits.length === 1 ? 'thing' : 'things'} to look at` : 'No mistakes found in the formulas'}</h2>
            <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">{r.hits.map((h, i) => <li key={i} className="flex min-w-0 flex-col gap-1.5 py-4 text-sm"><p className="flex justify-between gap-3"><b className="min-w-0 break-words text-base font-medium">{h.title}</b><span className={`shrink-0 ${SEVERITY[h.severity].colour}`}>{SEVERITY[h.severity].label}</span></p><p className="break-words font-mono text-muted">{h.sheet}!{h.ref}{h.also.length > 0 && `, also ${h.also.slice(0, 8).join(', ')}${h.also.length > 8 ? ` and ${h.also.length - 8} more` : ''}`}</p>{h.formula && <pre className={box}>{h.formula}</pre>}<p>{h.why}</p><p><b className="font-semibold">Do this.</b> {h.fix}</p></li>)}</ul>
          </section>
          {answer?.ai && <section className="panel flex min-w-0 flex-col gap-3"><h2 className="font-semibold">What the AI thinks of it</h2><Prose text={answer.ai.summary} className="max-w-[90ch]" />{!answer.ai.items.length && <p className="font-medium">It found nothing more.</p>}<ul className="divide-y divide-line empty:hidden">{answer.ai.items.map((x, i) => <li key={i} className="flex min-w-0 flex-col gap-1.5 py-3 text-sm"><b className="break-words text-base font-medium">{withCode(x.issue)}</b><p className="break-words font-mono text-muted">{x.sheet}!{x.ref}</p><pre className={box}>{x.formula}</pre><p>{withCode(x.why)}</p><p><b className="font-semibold">Better.</b> {withCode(x.better)}</p></li>)}</ul><By model={answer.ai.model}>{answer.ai.partial && ' The file was too large to send all of it.'}{answer.ai.dropped > 0 && ` ${answer.ai.dropped} ${answer.ai.dropped === 1 ? 'claim was' : 'claims were'} thrown away because the cell does not exist.`}</By></section>}
        </div>
      )}
    </div>
  );
}
