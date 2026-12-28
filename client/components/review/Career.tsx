'use client';

import { useEffect, useRef, useState } from 'react';
import { svgPng, TablesPicture } from '@/components/Diagrams';
import { Message } from '@/components/ui';
import type { Review } from '@/lib/api';
import type { DocPart } from '@/lib/docx';
import { isProgram, LANGUAGES } from '@/lib/files';
import { getTables, type DataModel, type MoreTools, type Style } from '@/lib/third';
import { askTool as ask, getHealth } from '@/lib/tools';
import { Bullets, PlaceLink, savedOf, Tool, type ToolProps } from './AiCode';
import { By, List, type SaveTool } from './parts';
import { AskButton, CopyButton, download, Prose, useAsk, withCode } from './shared';

// ── resume bullets ──────────────────────────────────────────────────────────
export function ResumeLines({ review, saveTool, onOpen }: ToolProps) {
  const saved = savedOf(review, 'resume');
  const [role, setRole] = useState(saved?.role ?? '');
  const { busy, error, run } = useAsk();
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Lines for your resume" about="Written only from what the code really does. A line without code that proves it, or with a number that is nowhere in the project, is thrown away before you see it. To check a whole resume against your projects, open Tools in the menu.">
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => saveTool('resume', '', await ask(review.id, 'resume', { role }))); }}>
          <label className="flex min-w-0 flex-1 basis-72 flex-col gap-1.5 text-sm font-medium">The job you apply for (optional)<input className="input font-normal" maxLength={120} value={role} placeholder="Backend intern" onChange={(e) => setRole(e.target.value)} /></label>
          <AskButton submit quiet={Boolean(saved)} busy={busy} error={error}>{saved ? 'Write others' : 'Write them'}</AskButton>
        </form>
      </Tool>
      {saved && (
        <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <section className="panel flex min-w-0 flex-col gap-4">
            <h2 className="text-lg font-semibold">{saved.title}</h2>
            <ul className="divide-y divide-line border-y border-line">{saved.bullets.map((b, i) => <li key={i} className="py-3"><p className="max-w-[80ch]">{withCode(b.text)}</p><p className="mt-1 text-sm text-muted">Proof: <PlaceLink at={b} onOpen={onOpen} /></p></li>)}</ul>
            <div><CopyButton key={saved.createdAt} text={[saved.title, ...saved.bullets.map((b) => `• ${b.text.replaceAll('`', '')}`)].join('\n')} label="Copy all" /></div>
            <By model={saved.model}>{saved.dropped > 0 && ` ${saved.dropped} ${saved.dropped === 1 ? 'line was' : 'lines were'} thrown away because the code does not prove ${saved.dropped === 1 ? 'it' : 'them'}.`}</By>
          </section>
          <section className="panel min-w-0"><h2 className="font-semibold">Better not to write</h2><p className="mt-1 text-sm text-muted">People often claim these for such a project. This code does not show them, and an interviewer may ask.</p><Bullets list={saved.leave.length ? saved.leave : ['Nothing in particular.']} /></section>
        </div>
      )}
    </div>
  );
}

// ── the way a company reviews ───────────────────────────────────────────────
const STYLES: Record<Style, [string, string]> = { strict: ['Large company', 'Everything counts: tests, names, documentation, logging.'], startup: ['Startup', 'Only what would hurt users or the team next week.'], opensource: ['Open source', 'Friendly, but the change has to be small and useful to strangers.'] };
const VERDICTS = { approve: ['Approved', 'success'], comment: ['Comments, no decision yet', 'warning'], changes: ['Changes requested', 'error'] } as const;
export function CompanyReview({ review, saveTool, onOpen }: ToolProps) {
  const [style, setStyle] = useState<Style>((Object.keys(STYLES) as Style[]).find((s) => savedOf(review, 'style', s)) ?? 'strict');
  const { busy, error, run } = useAsk();
  const saved = savedOf(review, 'style', style);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="How would they review it?" about="The same code gets very different comments in different places. Try them before your first job or your first pull request.">
        <div role="group" aria-label="Kind of reviewer" className="grid gap-3 sm:grid-cols-3">{(Object.keys(STYLES) as Style[]).map((s) => <button key={s} type="button" aria-pressed={s === style} disabled={busy} className={`rounded-lg border p-4 text-left ${s === style ? 'border-ink bg-sunken' : 'border-line hover:bg-sunken'}`} onClick={() => setStyle(s)}><b className={`font-medium ${s === style ? 'text-good' : ''}`}>{STYLES[s][0]}</b><span className="mt-1 block text-sm text-muted">{STYLES[s][1]}</span></button>)}</div>
        <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool('style', style, await ask(review.id, 'style', { style })))}>{saved ? 'Review again' : 'Ask for the review'}</AskButton>
      </Tool>
      {saved && (
        <section className="panel flex flex-1 flex-col gap-4">
          <Message kind={VERDICTS[saved.verdict][1]}><b className="font-medium">{VERDICTS[saved.verdict][0]}</b></Message>
          <Bullets title="Praise" list={saved.good} />
          <List found={saved} onOpen={onOpen} none="No comments." />
        </section>
      )}
    </div>
  );
}

// ── college report ──────────────────────────────────────────────────────────
// The files as boxes with their functions, and who uses whom.
export function modulesOf(review: Review, imports: { from: string; to: string }[]): DataModel {
  const files = review.files.filter((f) => isProgram(f.language)).slice(0, 24);
  const at = (name: string) => files.findIndex((f) => f.fileName === name);
  return {
    tables: files.map((f) => ({ name: f.fileName, kind: 'file', fileName: f.fileName, line: 1, columns: review.report!.functions.filter((x) => x.fileName === f.fileName).slice(0, 7).map((x) => ({ name: x.name, type: `${x.lines} ${x.lines === 1 ? 'line' : 'lines'}`, key: false, optional: false, to: null })) })),
    links: [...new Map(imports.map((i) => [`${i.from} ${i.to}`, i])).values()].flatMap((i) => (at(i.from) >= 0 && at(i.to) >= 0 && i.from !== i.to ? [{ from: at(i.from), to: at(i.to), column: '', many: false }] : [])),
  };
}
function partsOf(r: MoreTools['report'], review: Review, modules: DataModel, tables: DataModel): (DocPart | { kind: 'here'; name: string; label: string })[] {
  const { files, functions } = review.report!;
  const languages = [...new Set(review.files.filter((f) => f.language !== 'config' && f.language !== 'docs').map((f) => LANGUAGES[f.language].label))].join(', ');
  return [
    { kind: 'title', text: r.title }, { kind: 'note', text: 'A draft made from the code. Rewrite it in your own words, and say where you used AI if your college asks for that.' },
    { kind: 'h1', text: 'Abstract' }, { kind: 'text', text: r.abstract }, { kind: 'h1', text: 'Problem statement' }, { kind: 'text', text: r.problem },
    { kind: 'h1', text: 'Objectives' }, ...r.objectives.map((text) => ({ kind: 'item' as const, text })),
    { kind: 'h1', text: 'System overview' }, { kind: 'text', text: `The project has ${files.length} ${files.length === 1 ? 'file' : 'files'} with ${files.reduce((n, f) => n + f.codeLines, 0)} lines of code and ${functions.length} ${functions.length === 1 ? 'function' : 'functions'}, written in ${languages}.` },
    ...(modules.tables.length ? [{ kind: 'here' as const, name: 'modules', label: 'Figure 1: the files, their first functions, and which file uses which' }] : []),
    { kind: 'h1', text: 'Modules' }, ...r.modules.flatMap((m) => [{ kind: 'h2' as const, text: `${m.name} (${m.fileName})` }, { kind: 'text' as const, text: m.text }]),
    ...(tables.tables.length ? [{ kind: 'h1' as const, text: 'Database design' }, { kind: 'here' as const, name: 'tables', label: 'Figure 2: the tables and how they are connected' }] : []),
    { kind: 'h1', text: 'Test cases' }, { kind: 'note', text: 'Carry these out yourself and fill in the last column. Do not write a result you have not seen.' },
    { kind: 'table', head: ['No.', 'What is tested', 'Input', 'Expected', 'Result'], rows: r.tests.map((t, i) => [String(i + 1), t.what, t.input, t.expected, '']), widths: [6, 28, 24, 28, 14] },
    { kind: 'h1', text: 'Limits' }, ...r.limits.map((text) => ({ kind: 'item' as const, text })), { kind: 'h1', text: 'Future work' }, ...r.future.map((text) => ({ kind: 'item' as const, text })),
  ];
}
const line = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
export function ReportDraft({ review, saveTool }: { review: Review; saveTool: SaveTool }) {
  const saved = savedOf(review, 'report');
  const pictures = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<{ modules: DataModel; tables: DataModel } | null>(null);
  const { busy, error, run } = useAsk();
  const loading = useAsk();
  const making = useAsk();
  const wanted = Boolean(saved);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (wanted) void loading.run(async () => { const [h, tables] = await Promise.all([getHealth(review.id), getTables(review.id)]); setDrawn({ modules: modulesOf(review, h.health.imports), tables }); }); }, [review.id, wanted]);
  const parts = saved && drawn ? partsOf(saved, review, drawn.modules, drawn.tables) : [];
  const markdown = parts.map((p) => (p.kind === 'table' ? [p.head, p.head.map(() => '---'), ...p.rows].map((r) => `| ${r.map(line).join(' | ')} |`).join('\n') : p.kind === 'here' ? `*${p.label}. Save the picture below and put it here.*` : p.kind === 'picture' ? '' : { title: '# ', h1: '## ', h2: '### ', text: '', item: '- ', note: '> ' }[p.kind] + p.text)).join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n');
  const word = () => making.run(async () => {
    const { makeDocx } = await import('@/lib/docx');
    const all: DocPart[] = [];
    for (const p of parts) {
      if (p.kind !== 'here') { all.push(p); continue; }
      const svg = pictures.current?.querySelector<SVGSVGElement>(`[data-picture="${p.name}"]`);
      if (svg) all.push({ kind: 'picture', ...await svgPng(svg), label: p.label });
    }
    const url = URL.createObjectURL(new Blob([makeDocx(all) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    Object.assign(document.createElement('a'), { href: url, download: 'project-report.docx' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="Project report, first draft" about="Abstract, objectives, a description of each module, diagrams drawn from your code, and a table of test cases. The results in that table stay empty until you have really done the tests.">
        <div className="flex flex-wrap items-start gap-3">
          <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool('report', '', await ask(review.id, 'report')))}>{saved ? 'Draft it again' : 'Draft the report'}</AskButton>
          {parts.length > 0 && <><button type="button" className="btn-primary" disabled={making.busy} onClick={word}>{making.busy ? 'Making the file…' : 'Download for Word'}</button><button type="button" className="btn-quiet" onClick={() => download('project-report.md', markdown)}>Download as Markdown</button></>}
        </div>
        {(making.error || loading.error) && <Message kind="error">{making.error || loading.error}</Message>}
      </Tool>
      {saved && !drawn && !loading.error && <p role="status" className="text-muted">Drawing the diagrams…</p>}
      {saved && drawn && (
        <div className="grid flex-1 gap-5 min-[1500px]:grid-cols-2">
          <article className="panel flex min-w-0 flex-col gap-3">
            {parts.map((p, i) => (p.kind === 'title' ? <h2 key={i} className="text-2xl font-semibold">{p.text}</h2> : p.kind === 'h1' ? <h3 key={i} className="mt-3 text-lg font-semibold">{p.text}</h3> : p.kind === 'h2' ? <h4 key={i} className="mt-1 break-words font-medium">{p.text}</h4>
              : p.kind === 'item' ? <p key={i} className="max-w-[80ch] pl-4 text-sm">• {withCode(p.text)}</p> : p.kind === 'note' ? <p key={i} className="max-w-[80ch] text-sm italic text-muted">{p.text}</p> : p.kind === 'here' ? <p key={i} className="text-sm italic text-muted">{p.label}</p>
              : p.kind === 'table' ? <div key={i} className="overflow-x-auto" tabIndex={0} role="group" aria-label="Test cases"><table className="w-full min-w-[36rem] text-left text-sm"><thead><tr className="border-b border-line">{p.head.map((h) => <th key={h} scope="col" className="px-2 py-2 font-medium">{h}</th>)}</tr></thead><tbody>{p.rows.map((r, n) => <tr key={n} className="border-b border-line align-top">{r.map((x, k) => <td key={k} className="break-words px-2 py-2">{x || <span className="text-muted">for you to fill in</span>}</td>)}</tr>)}</tbody></table></div>
              : p.kind === 'text' ? <Prose key={i} text={p.text} className="max-w-[80ch] text-sm" /> : null))}
            <By model={saved.model}> The numbers and diagrams come from the code itself.</By>
          </article>
          <div ref={pictures} className="flex min-w-0 flex-col gap-5">
            {drawn.modules.tables.length > 0 && <section className="panel flex min-w-0 flex-col gap-3"><h3 className="font-semibold">Figure 1: files</h3><TablesPicture model={drawn.modules} name="modules" /></section>}
            {drawn.tables.tables.length > 0 && <section className="panel flex min-w-0 flex-col gap-3"><h3 className="font-semibold">Figure 2: tables</h3><TablesPicture model={drawn.tables} name="tables" /></section>}
          </div>
        </div>
      )}
    </div>
  );
}

// ── demo ────────────────────────────────────────────────────────────────────
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function DemoScript({ review, saveTool }: { review: Review; saveTool: SaveTool }) {
  const saved = savedOf(review, 'demo');
  const { busy, error, run } = useAsk();
  const [from, setFrom] = useState<number | null>(null); // when the rehearsal started
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (from === null) return;
    const t = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(t);
  }, [from]);
  const total = saved?.parts.reduce((n, p) => n + p.seconds, 0) ?? 0;
  const gone = from === null ? 0 : Math.max(0, (now - from) / 1000);
  let end = 0;
  const ends = saved?.parts.map((p) => (end += p.seconds)) ?? [];
  const part = from === null ? -1 : ends.findIndex((e) => gone < e);
  const text = saved?.parts.map((p, i) => `${clock(ends[i] - p.seconds)} ${p.title}\nShow: ${p.show}\nSay: ${p.say}`).join('\n\n') ?? '';
  return (
    <div className="flex flex-1 flex-col gap-5">
      <Tool title="A three-minute demo" about="What to show and what to say, minute by minute. Then rehearse with the clock running.">
        <div className="flex flex-wrap items-start gap-3">
          <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool('demo', '', await ask(review.id, 'demo')))}>{saved ? 'Write another' : 'Write the script'}</AskButton>
          {saved && <><button type="button" className="btn-primary" onClick={() => { setNow(performance.now()); setFrom(from === null ? performance.now() : null); }}>{from === null ? 'Rehearse' : 'Stop'}</button><CopyButton key={saved.createdAt} text={text} /></>}
        </div>
        {from !== null && <p role="timer" className={`text-3xl font-semibold tabular-nums ${gone > total ? 'text-danger' : ''}`}>{clock(gone)} <span className="text-lg font-normal text-muted">of {clock(total)}{part < 0 && '. You are over the time.'}</span></p>}
      </Tool>
      {saved && (
        <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_26rem]">
          <ol className="flex min-w-0 flex-col gap-4">{saved.parts.map((p, i) => <li key={i} aria-current={i === part ? 'step' : undefined} className={`panel ${i === part ? '!border-ink' : ''}`}><p className="flex flex-wrap justify-between gap-3"><b className="font-semibold">{p.title}</b><span className="tabular-nums text-muted">{clock(ends[i] - p.seconds)} to {clock(ends[i])}</span></p><p className="mt-2 max-w-[90ch] text-sm text-muted">Show: {withCode(p.show)}</p><Prose text={p.say} className="mt-2 max-w-[80ch]" /></li>)}</ol>
          <div className="flex min-w-0 flex-col gap-5">
            <section className="panel"><Bullets title="Before you start" list={saved.ready} /></section>
            <section className="panel flex-1"><h2 className="font-semibold">They will probably ask</h2><dl className="mt-2 divide-y divide-line text-sm">{saved.questions.map((q, i) => <div key={i} className="py-3"><dt className="font-medium">{q.question}</dt><dd className="mt-1">{withCode(q.answer)}</dd></div>)}</dl><By model={saved.model} /></section>
          </div>
        </div>
      )}
      {!saved && <p className="text-sm text-muted">A good demo shows one thing that works, not every feature.</p>}
    </div>
  );
}
