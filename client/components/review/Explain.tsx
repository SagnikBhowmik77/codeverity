'use client';

import { useId, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { explainCode, type Explanation, type Level, type Review, type Tongue } from '@/lib/api';
import { LEVELS, SEVERITY, TONGUES } from '@/lib/report';
import { AskButton, modelName, Prose, Skipped, useAsk, withCode } from './shared';

type Props = { review: Review; onOpen: (fileName: string, line: number) => void; onSaved: (key: string, e: Explanation) => void };

export function Explain({ review, onOpen, onSaved }: Props) {
  const id = useId();
  const { me } = useMe();
  const [level, setLevel] = useState<Level>(me.explainLevel);
  const [language, setLanguage] = useState<Tongue>(me.explainLanguage);
  const { busy, error, run } = useAsk();
  const key = `${language}-${level}`;
  const shown = review.ai!.explanations[key];
  const at = (fileName: string, line: number, text: string) => (
    <button type="button" className="link min-h-11 break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(fileName, line)}>{text}</button>
  );

  return (
    <div className="flex flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-64">
          <label htmlFor={`${id}-level`} className="mb-1.5 block text-sm font-medium">Explain it for</label>
          <select id={`${id}-level`} className="input" value={level} disabled={busy} onChange={(e) => setLevel(e.target.value as Level)}>
            {(Object.keys(LEVELS) as Level[]).map((l) => <option key={l} value={l}>{LEVELS[l]}</option>)}
          </select>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor={`${id}-language`} className="mb-1.5 block text-sm font-medium">In</label>
          <select id={`${id}-language`} className="input" value={language} disabled={busy} onChange={(e) => setLanguage(e.target.value as Tongue)}>
            {(Object.keys(TONGUES) as Tongue[]).map((t) => <option key={t} value={t} lang={t}>{TONGUES[t]}</option>)}
          </select>
        </div>
        {!shown && <AskButton busy={busy} error={error} onClick={() => run(async () => onSaved(key, await explainCode(review.id, level, language)))}>Explain this code</AskButton>}
      </section>

      {shown && (
        <div lang={language} className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-5">
            <section className="panel">
              <h2 lang="en" className="mb-3 font-semibold">What the code does</h2>
              <Prose text={shown.overview} />
            </section>
            {shown.files.map((f) => (
              <section key={f.fileName} className="panel">
                <h2 className="break-all font-mono font-semibold">{f.fileName}</h2>
                <Prose text={f.purpose} className="mt-2 text-muted" />
                <ol className="mt-4 divide-y divide-line border-t border-line">
                  {f.parts.map((p, i) => (
                    <li key={i} className="grid gap-x-5 gap-y-1 py-3.5 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
                      {at(f.fileName, p.startLine, p.endLine > p.startLine ? `Lines ${p.startLine}–${p.endLine}` : `Line ${p.startLine}`)}
                      <div><h3 className="font-medium">{withCode(p.title)}</h3><Prose text={p.text} className="mt-1" /></div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
          <section className="panel min-w-0">
            <h2 lang="en" className="font-semibold">The problems, explained</h2>
            {shown.findings.length === 0 && <p lang="en" className="mt-3 text-muted">There were no findings to explain.</p>}
            <ul className="mt-3 divide-y divide-line border-t border-line">
              {shown.findings.map((f, i) => (
                <li key={i} className="flex flex-col gap-2 py-4">
                  <h3 className="font-medium">{withCode(f.issue)}</h3>
                  <p lang="en" className="text-sm"><span className={`font-medium ${SEVERITY[f.severity].colour}`}>{SEVERITY[f.severity].label}</span> · {f.line ? at(f.fileName, f.line, `${f.fileName}:${f.line}`) : f.fileName}</p>
                  <Prose text={f.why} />
                  <Prose text={f.fix} />
                </li>
              ))}
            </ul>
          </section>
          <div lang="en" className="xl:col-span-2">
            <p className="text-sm text-muted">Written by {modelName(shown.model)}. It can be wrong; the code is what counts.</p>
            <Skipped files={shown.skippedFiles} />
          </div>
        </div>
      )}
    </div>
  );
}
