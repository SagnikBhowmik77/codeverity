'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CodeDiff } from '@/components/CodeDiff';
import Link from '@/components/Link';
import { Loading, Message } from '@/components/ui';
import { formatDate, type Review } from '@/lib/api';
import { LANGUAGES, withLanguage, type Language } from '@/lib/files';
import { canRun, runCases } from '@/lib/run';
import { FORMATS, KIND_NAMES, makeRows, type Format } from '@/lib/samples';
import { getChanges, getRemoval, handOver, plainCall, plainResult, removeFunction, rename, undoChange, type Change, type Evidence, type MoreTools, type Renamed, type SampleField, type SampleKind, type SampleSet, type Wish } from '@/lib/third';
import { askTool as ask } from '@/lib/tools';
import { Bullets, newestOf, PlaceLink, savedOf, Tool, type ToolProps } from './AiCode';
import { box, By, CANNOT_RUN, FilePick, FnPick, functionsOf, List, mono, runnable, type SaveTool, type ViewProps } from './parts';
import { AskButton, CopyButton, download, Prose, useAsk, withCode } from './shared';

// ── into another language ───────────────────────────────────────────────────
type Pair = { old: string | null; new: string | null; why: string };
export function Convert({ review, saveTool }: { review: Review; saveTool: SaveTool }) {
  const router = useRouter();
  const files = runnable(review);
  const last = newestOf(review, 'convert')[0];
  const [fileName, setFileName] = useState(last?.fileName ?? files[0]?.fileName ?? '');
  const language = files.find((f) => f.fileName === fileName)?.language;
  const targets = (['python', 'javascript', 'typescript'] as Language[]).filter((l) => l !== language);
  const [wanted, setTo] = useState<Language>(last?.to ?? 'python');
  const to = targets.includes(wanted) ? wanted : targets[0];
  const [pairs, setPairs] = useState<Record<string, Pair[]>>({});
  const asking = useAsk();
  const running = useAsk();
  if (!language) return <p className="panel text-muted">{CANNOT_RUN}</p>;
  const key = `${fileName} ${to}`;
  const saved = savedOf(review, 'convert', key);
  const results = pairs[key];
  const start = (t: MoreTools['convert']) => running.run(async () => {
    const name = withLanguage(fileName.split('/').pop()!, t.to);
    const before = await runCases(review.files, fileName, t.cases.map((x) => plainCall(language, x.oldSetup, x.oldCall)));
    const after = await runCases([{ fileName: name, language: t.to, content: t.code }], name, t.cases.map((x) => plainCall(t.to, x.newSetup, x.newCall)));
    setPairs((all) => ({ ...all, [key]: t.cases.map((_, i) => ({ old: plainResult(language, before.results[i]), new: plainResult(t.to, after.results[i]), why: before.results[i].message || after.results[i].message })) }));
  });
  const make = () => asking.run(async () => { const t = await ask(review.id, 'convert', { fileName, to }); saveTool('convert', key, t); void start(t); });
  const counted = results?.filter((p) => p.old !== null && p.new !== null) ?? [];
  const same = counted.filter((p) => p.old === p.new).length;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Into another language" about="The AI translates a file. Then your browser runs the old and the new version with the same inputs and compares what they give, so you see where they differ instead of hoping that they do not.">
        <div className="flex flex-wrap items-end gap-4">
          <FilePick review={review} value={fileName} only={canRun} onChange={setFileName} />
          <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-48">Into<select className="input font-normal" value={to} onChange={(e) => setTo(e.target.value as Language)}>{targets.map((l) => <option key={l} value={l}>{LANGUAGES[l].label}</option>)}</select></label>
          {saved && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => start(saved)}>{running.busy ? 'Comparing…' : 'Compare both versions'}</button>}
          <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={make}>{saved ? 'Translate again' : 'Translate it'}</AskButton>
        </div>
        {running.busy && <p role="status" className="text-sm text-muted">Running both versions. The first time, Python itself has to be downloaded (about 13 MB).</p>}
        {running.error && <Message kind="error">{running.error}</Message>}
      </Tool>
      {saved && (
        <div className="grid flex-1 gap-5 xl:grid-cols-2">
          <section className="panel flex min-w-0 flex-col gap-3">
            <h2 className="font-semibold">The new file</h2>
            <pre className={`${box} max-h-[40rem] flex-1`}>{saved.code}</pre>
            <div className="flex flex-wrap gap-2"><CopyButton key={saved.createdAt} text={saved.code} /><button type="button" className="btn-quiet" onClick={() => download(withLanguage(fileName.split('/').pop()!, saved.to), saved.code)}>Download</button><button type="button" className="btn-quiet" onClick={() => { handOver(withLanguage(fileName.split('/').pop()!, saved.to), saved.code); router.push('/new?hand=1'); }}>Review the new version</button></div>
            <Bullets title="Where the languages differ" list={saved.notes} />
            <By model={saved.model} />
          </section>
          <section className="panel flex min-w-0 flex-col gap-3">
            <h2 className="font-semibold">Do both behave the same?</h2>
            {results ? <p role="status" className={`font-medium ${counted.length && same === counted.length ? 'text-good' : 'text-danger'}`}>{counted.length ? `${same} of ${counted.length} inputs give the same result.` : 'None of the inputs could be run in both.'}</p> : <p className="text-sm text-muted">Not compared yet.</p>}
            <ul className="divide-y divide-line border-t border-line text-sm">
              {saved.cases.map((x, i) => {
                const p = results?.[i];
                const missing = p && (p.old === null || p.new === null);
                return (
                  <li key={i} className="py-3">
                    <p className="flex flex-wrap justify-between gap-x-4"><b className="font-medium">{x.name}</b>{p && <span className={`font-medium ${missing ? 'text-warn' : p.old === p.new ? 'text-good' : 'text-danger'}`}>{missing ? 'Could not run' : p.old === p.new ? 'The same' : 'Different'}</span>}</p>
                    <pre className={`${mono} mt-1 text-muted`}>{x.oldSetup && `${x.oldSetup}\n`}{x.oldCall}</pre>
                    <pre className={`${mono} text-muted`}>{x.newSetup && `${x.newSetup}\n`}{x.newCall}</pre>
                    {p && !missing && (p.old === p.new ? <p className="mt-1">Both give <code className={mono}>{p.old}</code></p> : <p className="mt-1">The old one {gives(p.old)}, the new one <span className="text-danger">{gives(p.new)}</span></p>)}
                    {missing && p.why && <p className="mt-1">{p.why}</p>}
                  </li>
                );
              })}
            </ul>
            {results && same === counted.length && counted.length > 0 && <p className="text-sm text-muted">Only these inputs were compared. Others can still differ.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

// ── a newer version ─────────────────────────────────────────────────────────
export function Upgrade({ review, saveTool, onOpen }: ToolProps) {
  const all = newestOf(review, 'upgrade');
  const [text, setText] = useState(all[0]?.text ?? '');
  const [shown, setShown] = useState<string | null>(null);
  const { busy, error, run } = useAsk();
  const saved = all.find((u) => u.text === shown) ?? all[0];
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Move to a newer version" about="Say where you want to go. You get the lines that would stop working or behave differently, with the new code, and the order to do it in. The AI may not know versions that came out recently, so check the official notes too.">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { const u = await ask(review.id, 'upgrade', { text }); saveTool('upgrade', text.toLowerCase().replace(/\s+/g, ' ').trim(), u); setShown(u.text); }); }}>
          <label className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5 text-sm font-medium">Language or framework, and version<input className="input font-normal" maxLength={120} value={text} placeholder="Python 3.13, React 19, Django 5…" onChange={(e) => setText(e.target.value)} /></label>
          <AskButton submit busy={busy} disabled={text.trim().length < 2} error={error}>Make the plan</AskButton>
        </form>
        {all.length > 1 && <div role="group" aria-label="Earlier plans" className="flex flex-wrap gap-2">{all.map((u) => <button key={u.text} type="button" aria-pressed={u === saved} className="chip" onClick={() => { setShown(u.text); setText(u.text); }}>{u.text}</button>)}</div>}
      </Tool>
      {saved && (
        <section className="panel flex flex-1 flex-col gap-5">
          <h2 className="font-semibold">To {saved.text}</h2>
          {saved.from && <p className="max-w-[90ch] text-sm"><b className="font-medium">Now.</b> {withCode(saved.from)}</p>}
          {saved.steps.length > 0 && <div><h3 className="font-medium">In this order</h3><ol className="mt-1.5 max-w-[90ch] list-decimal space-y-1.5 pl-5 text-sm">{saved.steps.map((s, i) => <li key={i} className="break-words">{withCode(s)}</li>)}</ol></div>}
          <List found={saved} onOpen={onOpen} none="It found no line that has to change." />
        </section>
      )}
    </div>
  );
}

// ── better names ────────────────────────────────────────────────────────────
const gives = (what: string | null) => (what?.startsWith('stops ') ? what : <>gives <code className={mono}>{what}</code></>);
const id = (w: Pick<Wish, 'fileName' | 'line' | 'old'>) => `${w.fileName} ${w.line} ${w.old}`;
export function Rename({ review, saveTool, onOpen, readOnly }: ToolProps & { readOnly: boolean }) {
  const router = useRouter();
  const saved = savedOf(review, 'names');
  const files = runnable(review);
    // The new name of each suggestion that is wanted.
  const [wishes, setWishes] = useState<Record<string, string>>(() => Object.fromEntries((saved?.items ?? []).map((i) => [id(i), i.new])));
  const [own, setOwn] = useState({ fileName: files[0]?.fileName ?? '', line: '', old: '', new: '' });
  const [added, setAdded] = useState<Wish[]>([]);
  const [look, setLook] = useState<{ of: string; found: Renamed } | null>(null);
  const [file, setFile] = useState('');
  const asking = useAsk();
  const trying = useAsk();
  if (!files.length) return <p className="panel text-muted">Names can be changed safely only in JavaScript, TypeScript and Python, and this code has none of them.</p>;
  const list: Wish[] = [...(saved?.items ?? []).filter((i) => id(i) in wishes).map(({ fileName, line, old }) => ({ fileName, line, old, new: wishes[id({ fileName, line, old })].trim() })), ...added];
  const key = JSON.stringify(list);
  const found = look?.of === key ? look.found : null;
  const shown = found?.files.find((f) => f.fileName === file) ?? found?.files[0];
  const addOwn = (e: React.FormEvent) => {
    e.preventDefault();
    setAdded([...added, { fileName: own.fileName, line: Number(own.line), old: own.old.trim(), new: own.new.trim() }]);
    setOwn({ ...own, line: '', old: '', new: '' });
  };
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <Tool title="Names that say more" about="The AI suggests, you choose. CodeVerity then changes the name everywhere it belongs, and leaves other things with the same name alone.">
          <AskButton quiet={Boolean(saved)} busy={asking.busy} error={asking.error} onClick={() => asking.run(async () => { const n = await ask(review.id, 'names'); saveTool('names', '', n); setWishes(Object.fromEntries(n.items.map((i) => [id(i), i.new]))); })}>{saved ? 'Suggest again' : 'Suggest names'}</AskButton>
          {saved && !saved.items.length && <p className="font-medium">The names are fine as they are.</p>}
          {saved && saved.items.length > 0 && (
            <ul className="divide-y divide-line border-y border-line text-sm">
              {saved.items.map((i) => {
                const k = id(i);
                return (
                  <li key={k} className="flex flex-col gap-1.5 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex min-h-11 cursor-pointer items-center gap-2.5"><input type="checkbox" className="size-5 accent-[rgb(var(--accent))]" checked={k in wishes} onChange={(e) => { const next = { ...wishes }; if (e.target.checked) next[k] = i.new; else delete next[k]; setWishes(next); }} /><code className="break-all font-mono">{i.old}</code></label>
                      <span aria-hidden="true">→</span>
                      <input aria-label={`New name for ${i.old}`} className="input !w-56 font-mono" spellCheck={false} autoCapitalize="off" maxLength={80} value={wishes[k] ?? i.new} disabled={!(k in wishes)} onChange={(e) => setWishes({ ...wishes, [k]: e.target.value })} />
                      <PlaceLink at={i} onOpen={onOpen} />
                    </div>
                    <p className="text-muted">{withCode(i.why)}</p>
                  </li>
                );
              })}
            </ul>
          )}
          {saved && <By model={saved.model} />}
        </Tool>
        <Tool title="A name of your own" about="Give the line where the name is defined, so that it is clear which one you mean.">
          <form className="grid gap-3 text-sm sm:grid-cols-2" onSubmit={addOwn}>
            <label className="flex flex-col gap-1.5 font-medium">File<select className="input font-mono font-normal" value={own.fileName} onChange={(e) => setOwn({ ...own, fileName: e.target.value })}>{files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}</select></label>
            <label className="flex flex-col gap-1.5 font-medium">Line<input type="number" min={1} required className="input font-normal" value={own.line} onChange={(e) => setOwn({ ...own, line: e.target.value })} /></label>
            <label className="flex flex-col gap-1.5 font-medium">Name now<input required className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" maxLength={80} value={own.old} onChange={(e) => setOwn({ ...own, old: e.target.value })} /></label>
            <label className="flex flex-col gap-1.5 font-medium">New name<input required className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" maxLength={80} value={own.new} onChange={(e) => setOwn({ ...own, new: e.target.value })} /></label>
            <div><button type="submit" className="btn-quiet" disabled={list.length >= 12}>Add it</button></div>
          </form>
          {added.length > 0 && <ul className="divide-y divide-line border-y border-line text-sm">{added.map((w, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-1.5"><span className="break-all font-mono">{w.old} → {w.new} ({w.fileName}:{w.line})</span><button type="button" className="link min-h-11" onClick={() => setAdded(added.filter((_, n) => n !== i))}>Remove</button></li>)}</ul>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={trying.busy || !list.length} onClick={() => trying.run(async () => setLook({ of: key, found: await rename(review.id, list, false) }))}>{trying.busy ? 'Working…' : list.length ? `See what ${list.length === 1 ? 'this change does' : `these ${list.length} changes do`}` : 'See what changes'}</button>
            {found && found.done.length > 0 && !readOnly && <button type="button" className="btn-quiet" disabled={trying.busy} onClick={() => trying.run(async () => { const r = await rename(review.id, list, true); router.push(`/reviews/${r.id}?view=changes`); })}>Save as a new version</button>}
          </div>
          {trying.error && <Message kind="error">{trying.error}</Message>}
          {found && found.done.length > 0 && <ul className="text-sm">{found.done.map((d) => <li key={id(d)} className="py-1"><span className="font-mono">{d.old} → {d.new}</span> <span className="text-muted">in {d.places} {d.places === 1 ? 'place' : 'places'}</span></li>)}</ul>}
          {found && found.refused.length > 0 && <Message kind="warning"><p className="font-medium">Left alone:</p><ul>{found.refused.map((d) => <li key={id(d)}><span className="font-mono">{d.old}</span>: {withCode(d.why)}</li>)}</ul></Message>}
        </Tool>
      </div>
      {shown && (
        <section aria-label="What changes" className="flex min-h-[32rem] flex-1 flex-col overflow-hidden rounded-lg border border-line bg-panel">
          <div className="flex flex-wrap gap-1 border-b border-line p-2">{found!.files.map((f) => <button key={f.fileName} type="button" aria-current={f === shown || undefined} className={`min-h-11 rounded-lg px-3 font-mono text-sm ${f === shown ? 'bg-sunken' : 'text-muted'}`} onClick={() => setFile(f.fileName)}>{f.fileName}</button>)}</div>
          <div className="relative flex-1"><CodeDiff key={key} path={`${review.id}/rename/${shown.fileName}`} language={review.files.find((f) => f.fileName === shown.fileName)!.language} before={review.files.find((f) => f.fileName === shown.fileName)!.content} after={shown.content} /></div>
        </section>
      )}
    </div>
  );
}

// ── safe to delete? ─────────────────────────────────────────────────────────
const VERDICT = { safe: ['Nothing uses it', 'success'], careful: ['Probably unused, but look at this first', 'warning'], no: ['It is still used', 'error'] } as const;
export function SafeToDelete({ review, onOpen, readOnly }: ViewProps & { readOnly: boolean }) {
  const router = useRouter();
  const list = functionsOf(review);
  const [fn, setFn] = useState(list[0]);
  const [proof, setProof] = useState<{ of: object; e: Evidence } | null>(null);
  const [sure, setSure] = useState(false);
  const { busy, error, run } = useAsk();
  const index = fn ? review.report!.functions.findIndex((f) => f === fn) : -1;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (index < 0) return; let current = true; setSure(false); void run(async () => { const e = await getRemoval(review.id, index); if (current) setProof({ of: fn, e }); }); return () => { current = false; }; }, [review.id, index]);
  if (!fn) return <p className="panel text-muted">There are no named functions in this code.</p>;
  const e = proof?.of === fn ? proof.e : null;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4"><FnPick list={list} value={fn} onChange={setFn} /><p className="max-w-[90ch] flex-1 basis-72 text-sm text-muted">Shows everything that speaks for and against deleting a function. Only the files of this review are searched, so think of other projects that may use it too.</p></section>
      {error && <Message kind="error">{error}</Message>}
      {!e && !error && <p role="status" className="text-muted">Looking for uses…</p>}
      {e && (
        <div className="grid flex-1 gap-5 xl:grid-cols-2">
          <section className="panel flex min-w-0 flex-col gap-4">
            <Message kind={VERDICT[e.verdict][1]}><b className="font-medium">{VERDICT[e.verdict][0]}</b></Message>
            <Bullets title="Why" list={e.reasons} />
            {e.callers.length > 0 && <div><h3 className="font-medium">Called by</h3><ul className="mt-1.5 text-sm">{e.callers.map((k, i) => <li key={i} className="flex flex-wrap items-center gap-x-3 py-1"><span className="font-mono">{k.name}</span><PlaceLink at={k} onOpen={onOpen} />{!k.sure && <span className="text-muted">perhaps another function with this name</span>}</li>)}</ul></div>}
            {e.uses.length > 0 && <div><h3 className="font-medium">Where the name appears</h3><ul className="mt-1.5 divide-y divide-line text-sm">{e.uses.map((u, i) => <li key={i} className="py-2"><PlaceLink at={u} onOpen={onOpen} /> <span className="text-muted">{{ code: 'in code', text: 'inside a text', comment: 'in a comment' }[u.how]}</span><pre className={`${mono} mt-1`}>{u.code}</pre></li>)}</ul></div>}
            {!readOnly && e.verdict !== 'no' && (sure ? (
              <div className="flex flex-wrap items-center gap-2"><button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => router.push(`/reviews/${await removeFunction(review.id, index)}?view=changes`))}>{busy ? 'Deleting…' : `Delete ${e.name} in a new version`}</button><button type="button" className="btn-quiet" onClick={() => setSure(false)}>Keep it</button><p className="w-full text-sm text-muted">This version stays as it is, and you can take the change back under “Undo”.</p></div>
            ) : <div><button type="button" className="btn-quiet" onClick={() => setSure(true)}>Delete it</button></div>)}
          </section>
          <section className="panel min-w-0"><h2 className="font-semibold">What would go: {e.lines} {e.lines === 1 ? 'line' : 'lines'}</h2><pre className={`${box} mt-3 max-h-[40rem]`}>{e.code}</pre></section>
        </div>
      )}
    </div>
  );
}

// ── taking changes back ─────────────────────────────────────────────────────
const KINDS: Record<Change['kind'], string> = { fix: 'Fix', rename: 'New names', remove: 'Deleted', undo: 'Taken back' };
export function History({ review, readOnly }: { review: Review; readOnly: boolean }) {
  const router = useRouter();
  const [list, setList] = useState<Change[] | null>(null);
  const loading = useAsk();
  const { busy, error, run } = useAsk();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void loading.run(async () => setList(await getChanges(review.id))); }, [review.id]);
  return (
    <Tool title="Every change CodeVerity made for you" about="Fixes, new names and deleted functions of this project, newest first. Each can be taken back by itself, also when other things have changed since. That makes a new version; nothing old is lost.">
      {(loading.error || error) && <Message kind="error">{loading.error || error}</Message>}
      {!list && !loading.error && <Loading>Loading…</Loading>}
      {list && !list.length && <p className="font-medium">Nothing yet. Apply a tested fix, choose better names or delete an unused function, and it appears here.</p>}
      <ul className="divide-y divide-line empty:hidden">
        {list?.map((k) => (
          <li key={k.id} className="flex flex-col gap-2 py-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0"><p className="break-words text-base font-medium">{withCode(k.title)}</p><p className="text-muted">{KINDS[k.kind]} · {formatDate(k.createdAt)}{k.reviewId && k.reviewId !== review.id && <> · <Link className="link" href={`/reviews/${k.reviewId}`}>Open that version</Link></>}</p></div>
              {k.undone ? <span className="font-medium text-muted">Taken back</span> : !k.fits ? <span className="max-w-64 text-muted">Cannot be taken back from this version, because the code around it is different here</span> : !readOnly && <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => router.push(`/reviews/${await undoChange(review.id, k.id)}?view=changes`))}>Take it back</button>}
            </div>
            <details><summary className="link min-h-11 cursor-pointer content-center">What taking it back does</summary>{k.edits.map((e, i) => <div key={i} className="mt-2"><p className="break-all font-mono text-muted">{e.fileName}</p><pre className={box}><span className="text-danger line-through">{e.find}</span>{'\n'}<span className="text-good">{e.replace || '(removed)'}</span></pre></div>)}</details>
          </li>
        ))}
      </ul>
    </Tool>
  );
}

// ── test data ───────────────────────────────────────────────────────────────
const NEW_FIELD: SampleField = { name: 'name', kind: 'name', choices: [], min: 0, max: 0, optional: false };
export function Samples({ review, saveTool }: { review: Review; saveTool: SaveTool }) {
  const saved = savedOf(review, 'samples');
  const [text, setText] = useState(saved?.text ?? '');
  const [sets, setSets] = useState<SampleSet[]>(saved?.sets ?? []);
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(20);
  const [seed, setSeed] = useState(1);
  const [format, setFormat] = useState<Format>('json');
  const { busy, error, run } = useAsk();
  const set = sets[Math.min(at, sets.length - 1)];
  const change = (patch: Partial<SampleSet>) => setSets(sets.map((s) => (s === set ? { ...s, ...patch } : s)));
  const field = (i: number, patch: Partial<SampleField>) => change({ fields: set.fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const rows = set?.fields.length ? makeRows(set.fields, Math.min(5000, Math.max(1, count || 1)), seed) : [];
  const out = set && rows.length ? FORMATS[format].write(set, rows) : '';
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Test data for this code" about="The AI reads your code to find out which fields it needs. The rows are then made in your browser, with names, addresses and amounts from India. Nobody in them is real: the email addresses and phone numbers do not exist.">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { const s = await ask(review.id, 'samples', { text }); saveTool('samples', '', s); setSets(s.sets); setAt(0); }); }}>
          <label className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5 text-sm font-medium">What do you need? (optional)<input className="input font-normal" maxLength={500} value={text} placeholder="Customers with their orders" onChange={(e) => setText(e.target.value)} /></label>
          <AskButton submit quiet={Boolean(set)} busy={busy} error={error}>{set ? 'Read the code again' : 'Read the code'}</AskButton>
          {!set && <button type="button" className="btn-quiet" onClick={() => setSets([{ name: 'people', fields: [{ ...NEW_FIELD, name: 'id', kind: 'id' }, NEW_FIELD, { ...NEW_FIELD, name: 'email', kind: 'email' }] }])}>Choose the fields yourself</button>}
        </form>
      </Tool>
      {set && (
        <div className="grid flex-1 gap-5 xl:grid-cols-2">
          <section className="panel flex min-w-0 flex-col gap-4">
            {sets.length > 1 && <div role="group" aria-label="Kinds of row" className="flex flex-wrap gap-2">{sets.map((s, i) => <button key={i} type="button" aria-pressed={s === set} className="chip" onClick={() => setAt(i)}>{s.name}</button>)}</div>}
            <h2 className="font-semibold">Fields of {set.name}</h2>
            <ul className="divide-y divide-line border-y border-line text-sm">
              {set.fields.map((f, i) => (
                <li key={i} className="flex flex-wrap items-center gap-2 py-2">
                  <input aria-label="Name of the field" className="input !w-40 font-mono" spellCheck={false} autoCapitalize="off" maxLength={60} value={f.name} onChange={(e) => field(i, { name: e.target.value })} />
                  <select aria-label={`Kind of ${f.name}`} className="input !w-52" value={f.kind} onChange={(e) => field(i, { kind: e.target.value as SampleKind })}>{Object.entries(KIND_NAMES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  {f.kind === 'choice' && <input aria-label={`Values of ${f.name}, with commas between`} className="input !w-56" value={f.choices.join(', ')} onChange={(e) => field(i, { choices: e.target.value.split(/,\s*/) })} />}
                  {['integer', 'decimal', 'rupees'].includes(f.kind) && <><input type="number" aria-label={`Smallest ${f.name}`} className="input !w-24" value={f.min} onChange={(e) => field(i, { min: Number(e.target.value) })} /><span className="text-muted">to</span><input type="number" aria-label={`Largest ${f.name}`} className="input !w-28" value={f.max} onChange={(e) => field(i, { max: Number(e.target.value) })} /></>}
                  <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-5 accent-[rgb(var(--accent))]" checked={f.optional} onChange={(e) => field(i, { optional: e.target.checked })} />Sometimes empty</label>
                  <button type="button" className="link min-h-11 px-1" onClick={() => change({ fields: set.fields.filter((_, n) => n !== i) })}>Remove<span className="sr-only"> {f.name}</span></button>
                </li>
              ))}
            </ul>
            <div><button type="button" className="btn-quiet" disabled={set.fields.length >= 25} onClick={() => change({ fields: [...set.fields, { ...NEW_FIELD, name: `field${set.fields.length + 1}` }] })}>Add a field</button></div>
            {saved && <By model={saved.model}> That is about the fields. The rows are made without AI.</By>}
          </section>
          <section className="panel flex min-w-0 flex-col gap-4">
            <h2 className="font-semibold">Rows</h2>
            <div className="flex flex-wrap items-end gap-3 text-sm">
              <label className="flex w-28 flex-col gap-1.5 font-medium">How many<input type="number" min={1} max={5000} className="input font-normal" value={count || ''} onChange={(e) => setCount(Number(e.target.value))} /></label>
              <label className="flex w-28 flex-col gap-1.5 font-medium">Format<select className="input font-normal" value={format} onChange={(e) => setFormat(e.target.value as Format)}>{Object.entries(FORMATS).map(([v, f]) => <option key={v} value={v}>{f.label}</option>)}</select></label>
              <button type="button" className="btn-quiet" onClick={() => setSeed(seed + 1)}>Other values</button>
            </div>
            <pre className={`${box} max-h-[40rem] min-h-72 flex-1`} tabIndex={0} aria-label="The rows">{out.length > 20_000 ? `${out.slice(0, 20_000)}\n…` : out || 'Add a field first.'}</pre>
            {out && <div className="flex flex-wrap gap-2"><CopyButton key={out} text={out} /><button type="button" className="btn-quiet" onClick={() => download(`${set.name.replace(/[^\w-]+/g, '-') || 'rows'}.${format}`, out)}>Download</button></div>}
          </section>
        </div>
      )}
    </div>
  );
}
