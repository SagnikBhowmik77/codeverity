'use client';

import { useState } from 'react';
import type { Report } from '@/lib/api';
import { complexityColour, complexityLabel } from '@/lib/report';

const FIRST = 50;

export function Metrics({ report, onOpen }: { report: Report; onOpen: (fileName: string, line: number) => void }) {
  const [all, setAll] = useState(false);
  const { files } = report;
  const sum = (key: 'codeLines' | 'commentLines' | 'functions' | 'classes') => files.reduce((n, f) => n + f[key], 0);
  const functions = [...report.functions].sort((a, b) => b.complexity - a.complexity || b.lines - a.lines);
  const average = functions.length ? (functions.reduce((n, f) => n + f.complexity, 0) / functions.length).toFixed(1) : 'none';
  const totals: [string, string | number][] = [['Lines of code', sum('codeLines')], ['Comment lines', sum('commentLines')], ['Functions', sum('functions')], ['Classes', sum('classes')], ['Average complexity', average]];
  const head = 'py-2 pr-4 font-medium';
  const cell = 'py-2 pr-4 tabular-nums';
  return (
    <div className="flex flex-col gap-5">
      <dl className="panel grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
        {totals.map(([label, value]) => <div key={label} className="flex flex-col-reverse"><dt className="text-sm text-muted">{label}</dt><dd className="text-2xl font-semibold tabular-nums">{value}</dd></div>)}
      </dl>
      <div className="grid gap-5 2xl:grid-cols-2">
        <section className="panel min-w-0">
          <h2 className="font-semibold">Functions, most complex first</h2>
          <p className="mt-1 text-sm text-muted">Complexity counts the paths through a function: 1, plus one for every if, loop, case, catch, and and/or.</p>
          {functions.length === 0 ? <p className="mt-4 text-muted">There are no named functions in this code.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-muted"><tr><th className={head}>Function</th><th className={head}>Complexity</th><th className={head}>Lines</th><th className={head}>Nesting</th></tr></thead>
                <tbody className="divide-y divide-line border-t border-line">
                  {functions.slice(0, all ? undefined : FIRST).map((f, i) => (
                    <tr key={i}>
                      <td className="max-w-[16rem] pr-4"><button type="button" onClick={() => onOpen(f.fileName, f.line)} className="min-h-11 w-full text-left hover:text-accent"><span className="block truncate font-mono">{f.name}</span><span className="block truncate text-muted">{f.fileName}:{f.line}</span></button></td>
                      <td className={cell}>{f.complexity} <span className={complexityColour(f.complexity)}>{complexityLabel(f.complexity)}</span></td>
                      <td className={cell}>{f.lines}</td><td className={cell}>{f.nesting}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!all && functions.length > FIRST && <button type="button" className="btn-quiet mt-3" onClick={() => setAll(true)}>Show all {functions.length}</button>}
              {report.hiddenFunctions > 0 && <p className="mt-3 text-sm text-muted">{report.hiddenFunctions} more functions are counted above but not listed.</p>}
            </div>
          )}
        </section>
        <section className="panel order-first min-w-0 2xl:order-none">
          <h2 className="font-semibold">Files</h2>
          <p className="mt-1 text-sm text-muted">A file&apos;s complexity adds up everything in it, so long files score higher.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted"><tr>{['File', 'Code', 'Comments', 'Blank', 'Functions', 'Classes', 'Complexity'].map((h) => <th key={h} className={head}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line border-t border-line">
                {files.map((f) => (
                  <tr key={f.fileName}><td className="py-3 pr-4 font-mono">{f.fileName}</td>{[f.codeLines, f.commentLines, f.blankLines, f.functions, f.classes, f.complexity].map((v, i) => <td key={i} className={cell}>{v}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
