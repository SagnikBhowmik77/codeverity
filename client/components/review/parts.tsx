'use client';

import { useEffect, useRef } from 'react';
import type { Review } from '@/lib/api';
import type { Language } from '@/lib/files';
import { canRun, runCases, type CaseResult, type RunCase, type RunResult } from '@/lib/run';
import type { Listing } from '@/lib/tools';
import { modelName, Prose, withCode } from './shared';

export type ViewProps = { review: Review; onOpen: (fileName: string, line: number) => void };
// Keeps a new answer of an AI tool in the page, where the server also keeps it.
export type SaveTool = (tool: string, key: string, result: object) => void;
export const mono = 'whitespace-pre-wrap break-words font-mono text-[0.92em]';
export const box = 'overflow-auto rounded-lg border border-line bg-page p-3 font-mono text-sm';

// Code as plain numbered lines: lighter than the editor, and every line can be marked or chosen.
export function CodeLines({ code, first = 1, at, tone, note, onLine, label, className = '' }: {
  code: string; first?: number; label: string; className?: string;
  at?: number | null; // the line to bring into view
  tone?: (line: number) => string; // extra classes of a line
  note?: (line: number) => React.ReactNode; // shown behind a line
  onLine?: (line: number) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const row = at ? (list.current?.children[at - first] as HTMLElement | undefined) : undefined;
    if (!row || !list.current) return;
    const [top, height] = [row.offsetTop, list.current.clientHeight];
    if (top < list.current.scrollTop + 40 || top > list.current.scrollTop + height - 60) list.current.scrollTop = top - height / 2;
  }, [at, first, code]);
  return (
    <ol ref={list} aria-label={label} tabIndex={0} className={`relative overflow-auto rounded-lg border border-line bg-page py-2 font-mono text-sm ${className}`}>
      {code.split('\n').map((text, i) => {
        const n = first + i;
        const inner = <><span className="w-9 shrink-0 select-none text-right text-muted">{n}</span><span className="whitespace-pre">{text || ' '}</span>{note?.(n)}</>;
        const style = `flex w-max min-w-full items-baseline gap-3 px-3 text-left ${n === at ? 'bg-sunken font-semibold text-good' : ''} ${tone?.(n) ?? ''}`;
        return (
          <li key={n} aria-current={n === at || undefined}>
            {onLine ? <button type="button" className={`${style} min-h-8 py-1 hover:bg-sunken sm:min-h-6 sm:py-0.5`} onClick={() => onLine(n)}>{inner}</button> : <div className={`${style} py-0.5`}>{inner}</div>}
          </li>
        );
      })}
    </ol>
  );
}

export function FilePick({ review, value, only, onChange }: { review: Review; value: string; only?: (l: Language) => boolean; onChange: (fileName: string) => void }) {
  const files = review.files.filter((f) => !only || only(f.language));
  return (
    <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-72">File
      <select className="input font-mono font-normal" value={value} onChange={(e) => onChange(e.target.value)}>{files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}</select>
    </label>
  );
}

export type Fn = { fileName: string; name: string; line: number; lines: number };
export const functionsOf = (review: Review, only?: (l: Language) => boolean): Fn[] =>
  review.report!.functions.filter((f) => !only || only(review.files.find((x) => x.fileName === f.fileName)?.language ?? 'config'));
export const keyOf = (f: { fileName: string; name: string }) => `${f.fileName} ${f.name}`;
export function FnPick({ list, value, onChange }: { list: Fn[]; value: Fn; onChange: (f: Fn) => void }) {
  return (
    <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-80">Function
      <select className="input font-mono font-normal" value={list.findIndex((f) => keyOf(f) === keyOf(value) && f.line === value.line)} onChange={(e) => onChange(list[Number(e.target.value)])}>{list.map((f, i) => <option key={i} value={i}>{f.name} ({f.fileName}:{f.line})</option>)}</select>
    </label>
  );
}
export const sourceOf = (review: Review, f: Fn) => review.files.find((x) => x.fileName === f.fileName)!.content.split('\n').slice(f.line - 1, f.line - 1 + f.lines).join('\n');

export const CANNOT_RUN = 'Only JavaScript, TypeScript and Python can run in the browser, and this code has none of them.';
export const runnable = (review: Review) => review.files.filter((f) => canRun(f.language));

// Runs one call and says what it gives, without knowing the right answer.
export const probe = (language: Language, setup: string, call: string): RunCase => ({ setup, call, outcome: 'returns', expected: language === 'python' ? 'None' : 'null' });
export async function tryCall(review: Review, fileName: string, setup: string, call: string, trace = false): Promise<{ run: RunResult; result: CaseResult }> {
  const { language } = review.files.find((f) => f.fileName === fileName)!;
  const run = await runCases(review.files, fileName, [probe(language, setup, call)], { trace });
  return { run, result: run.results[0] };
}
export const gave = (r: CaseResult) => r.got || r.message;
export const crashed = (r: CaseResult) => r.status === 'slow' || r.got.startsWith('stops with ');

export const By = ({ model, children }: { model: string; children?: React.ReactNode }) => <p className="text-sm text-muted">Written by {modelName(model)}, which can be wrong.{children}</p>;

// Problems an AI tool found, each with the line it is about.
export function List({ found, onOpen, none, code = false }: { found: Listing; onOpen: ViewProps['onOpen']; none: string; code?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      <Prose text={found.summary} className="max-w-[90ch]" />
      {!found.items.length && <p className="font-medium">{none}</p>}
      <ul className="grid gap-4 empty:hidden xl:grid-cols-2">
        {found.items.map((x, i) => (
          <li key={i} className="flex min-w-0 flex-col items-start gap-2 rounded-lg border border-line p-4 text-sm">
            <p className="break-words text-base font-medium">{withCode(x.issue)}</p>
            <button type="button" className="link min-h-11 break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(x.fileName, x.line)}>{x.fileName}:{x.line}</button>
            <pre className={`${box} max-w-full self-stretch`}>{x.evidence}</pre>
            <p>{withCode(x.why)}</p>
            <div className="min-w-0 self-stretch"><b className="font-semibold">Better.</b> {code ? <pre className={`${box} mt-1.5`}>{x.better}</pre> : withCode(x.better)}</div>
          </li>
        ))}
      </ul>
      <By model={found.model}>{found.dropped > 0 && ` ${found.dropped} ${found.dropped === 1 ? 'claim was' : 'claims were'} thrown away because the quoted code is not in your files.`}</By>
    </div>
  );
}
