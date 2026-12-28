'use client';

import { RotateCcw, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CodeText } from '../CodeText';
import { ScoreScale } from '../ScoreScale';
import { Tent } from '../ui';
import samples from './samples.json';

type Sample = (typeof samples)['java'];
const ALL = samples as Record<string, Sample>;
const NAMES: Record<string, string> = { python: 'Python', javascript: 'JavaScript', java: 'Java' };
export const PACE = 90; // milliseconds the scan spends on one line
const SEVERITY: Record<string, [string, string]> = { critical: ['Critical', 'text-danger'], high: ['High', 'text-danger'], medium: ['Medium', 'text-warn'], low: ['Low', 'text-muted'], info: ['Tip', 'text-muted'] };

// Replays a review that CodeVerity really made of each sample file. Nothing here is made up,
// and nothing is sent anywhere.
export function Demo() {
  const [language, setLanguage] = useState(Object.keys(ALL)[0]);
  const [run, setRun] = useState(0);
  const [fixed, setFixed] = useState(false);
  const [on, setOn] = useState(0);
  const [thread, setThread] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const s = ALL[language];
  const plain = (t: string) => t.replace(/ \((ESLint|Ruff) rule.*\)/, '').replaceAll('`', '');
  const lines = (fixed ? s.good : s.bad).split('\n');
  const start = (next: string) => { setLanguage(next); setFixed(false); setOn(0); setRun((n) => n + 1); };

  // The red thread from the marked line to the finding it proves.
  useEffect(() => {
    const root = box.current;
    if (!root) return;
    const draw = () => {
      const from = root.querySelector('[data-line="on"]')?.getBoundingClientRect();
      const to = root.querySelector('[data-finding="on"]')?.getBoundingClientRect();
      const sheet = root.querySelector('[data-code]')?.getBoundingClientRect();
      const r = root.getBoundingClientRect();
      if (!from || !to || !sheet || to.left < sheet.right) return setThread('');
      const [x1, y1, x2, y2] = [sheet.right - r.left - 8, from.top + from.height / 2 - r.top, to.left - r.left - 2, to.top + 24 - r.top];
      setThread(`M${x1} ${y1}C${x1 + 26} ${y1 + 14} ${x2 - 34} ${y2 + 22} ${x2} ${y2}`);
    };
    draw();
    const watch = new ResizeObserver(draw);
    watch.observe(root);
    return () => watch.disconnect();
  }, [on, fixed, language, run]);

  return (
    <div className="bg-panel text-ink shadow-up">
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b-2 border-ink px-2 sm:px-3">
        <div role="group" aria-label="Language of the sample" className="flex">
          {Object.keys(ALL).map((l) => <button key={l} type="button" aria-current={l === language || undefined} className="tab !px-3" onClick={() => start(l)}>{NAMES[l]}</button>)}
        </div>
        <button type="button" className="btn !px-2 text-muted hover:text-ink" onClick={() => start(language)}><RotateCcw className="size-4" aria-hidden="true" /><span className="max-sm:sr-only">Scan again</span></button>
      </div>
      <div ref={box} key={`${language}${run}`} className="relative grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div data-code className="relative overflow-hidden border-line max-lg:border-b lg:border-r">
          <div tabIndex={0} role="region" aria-label={`${s.file}, ${fixed ? 'fixed' : 'with its problems marked'}`} className="overflow-x-auto py-3 font-mono text-[0.8125rem] leading-[1.7rem] outline-offset-[-3px] lg:text-sm lg:leading-[2.2rem]">
            <div className="w-max min-w-full">
              {lines.map((text, i) => {
                const f = fixed ? -1 : s.findings.findIndex((x) => x.line === i + 1);
                const active = f >= 0 && f === on;
                const look = active ? 'bg-mark text-on-mark' : f >= 0 ? 'bg-mark/20' : '';
                return (
                  <div key={`${fixed}${i}`} data-line={active ? 'on' : undefined} onPointerEnter={() => f >= 0 && setOn(f)} className={`flex items-center whitespace-pre pr-3 transition-colors duration-100 ${look}`}>
                    <span className={`w-10 shrink-0 select-none pr-4 text-right text-xs ${active ? '' : 'text-muted'}`}>{i + 1}</span>
                    <span className="flex-1"><CodeText plain={active}>{text || ' '}</CodeText></span>
                    {f >= 0 && (
                      <button type="button" aria-label={`Finding ${f + 1}, line ${i + 1}`} onFocus={() => setOn(f)} onClick={() => setOn(f)} className="sticky right-2 ml-3 grid place-items-center px-1">
                        <span className="land" style={{ animationDelay: `${i * PACE}ms` }}><Tent n={f + 1} className={`text-base ${active ? '!bg-[#17171a] !text-[#ffd02e]' : ''}`} /></span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {!fixed && <i aria-hidden="true" className="scanner pointer-events-none absolute inset-x-0 top-0 block h-full border-t-2 border-danger opacity-0" style={{ animationDuration: `${lines.length * PACE}ms` }} />}
        </div>
        <div className="flex flex-col p-4 sm:p-5 lg:pl-9">
          <p className="flex items-baseline justify-between gap-3"><span className="text-sm text-muted">Score</span><b className="text-3xl font-bold tabular-nums">{fixed ? s.after : s.before}</b></p>
          <ScoreScale small value={fixed ? s.after : s.before} className="mt-1" />
          {fixed ? (
            <div className="rise flex flex-1 flex-col justify-center gap-3 py-6">
              <p className="text-2xl font-bold">All {s.findings.length} are gone.</p>
              <p className="text-muted">The same checks ran again on the corrected file and found nothing left to mark.</p>
              <button type="button" className="btn-quiet self-start" onClick={() => setFixed(false)}>Show the problems again</button>
            </div>
          ) : (
            <>
              <ol className="mt-3 flex-1">
                {s.findings.map((f, i) => (
                  <li key={i} data-finding={i === on ? 'on' : undefined} className="rise border-b border-line last:border-0" style={{ animationDelay: `${(f.line ?? 1) * PACE + 150}ms` }}>
                    <button type="button" aria-expanded={i === on} onPointerEnter={() => setOn(i)} onFocus={() => setOn(i)} onClick={() => setOn(i)} className="flex min-h-11 w-full items-start gap-3 py-2 text-left">
                      <Tent n={i + 1} className="text-lg" />
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="font-semibold">{plain(f.issue)}</span>
                        {i === on && <span className="mt-1 block text-muted">{plain(f.why)} <b className="font-semibold text-ink">{plain(f.fix)}</b></span>}
                      </span>
                      <span className={`shrink-0 text-xs font-semibold ${SEVERITY[f.severity][1]}`}>{SEVERITY[f.severity][0]}</span>
                    </button>
                  </li>
                ))}
              </ol>
              <button type="button" className="btn-primary mt-4" onClick={() => setFixed(true)}><Wrench className="size-4" aria-hidden="true" />See it fixed</button>
            </>
          )}
        </div>
        {!fixed && thread && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full"><path key={thread} className="trace" pathLength="1" d={thread} fill="none" stroke="rgb(var(--danger))" strokeWidth="2.5" /></svg>}
      </div>
    </div>
  );
}

// The same file before and after, under one handle that can be dragged or moved with the arrow keys.
export function BeforeAfter() {
  const [at, setAt] = useState(36);
  const s = ALL.javascript;
  const sheet = (code: string, marked: boolean) => (
    <div className="w-full pb-14 pt-4 font-mono text-[0.75rem] leading-6 sm:text-base sm:leading-8">
      {code.split('\n').map((t, i) => {
        const hit = marked && s.findings.some((f) => f.line === i + 1);
        return <div key={i} className={`flex items-center whitespace-pre px-3 ${hit ? 'bg-mark/20' : ''}`}><span className="w-8 shrink-0 text-xs text-muted">{i + 1}</span><CodeText>{t || ' '}</CodeText></div>;
      })}
    </div>
  );
  const score = at < 50 ? s.after : s.before;
  return (
    <div>
      <div className="relative overflow-hidden border-2 border-ink bg-panel has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent">
        <div aria-hidden="true">{sheet(s.good, false)}</div>
        <div aria-hidden="true" className="absolute inset-0 bg-panel" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>{sheet(s.bad, true)}</div>
        <span aria-hidden="true" className="absolute bottom-2 left-2 bg-ink px-2 py-0.5 text-sm font-semibold text-page">Before</span>
        <span aria-hidden="true" className="absolute bottom-2 right-2 bg-good px-2 py-0.5 text-sm font-semibold text-page">After</span>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ transform: `translateX(${at}%)` }}><i className="absolute inset-y-0 -ml-px w-0.5 bg-ink" /><span className="absolute top-1/2 grid h-12 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center bg-mark font-mono font-bold text-on-mark shadow-up">↔</span></div>
        <input type="range" min={0} max={100} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Slide between the file before and after the fixes" aria-valuetext={at < 50 ? 'Mostly the fixed file' : 'Mostly the file with problems'} className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0" />
      </div>
      <div className="mt-6 flex items-center gap-5"><ScoreScale value={score} className="flex-1" /><b className="w-20 text-right text-4xl font-bold tabular-nums">{score}</b></div>
    </div>
  );
}
