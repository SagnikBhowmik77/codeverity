'use client';

import { Check, X } from 'lucide-react';
import { useState } from 'react';
import samples from './samples.json';
import { SAID } from '@/lib/said';

const Card = ({ title, text, children, className = '' }: { title: string; text: string; children: React.ReactNode; className?: string }) => (
  <article className={`flex flex-col bg-panel p-5 text-ink sm:p-7 ${className}`}>
    <h3 className="text-2xl font-bold">{title}</h3>
    <p className="mt-2 max-w-[52ch] text-muted">{text}</p>
    <div className="mt-6 flex flex-1 flex-col justify-end">{children}</div>
  </article>
);

// average([0 marks]) step by step, exactly as Python runs it.
const TRACE = [
  { line: 'def average(marks):', note: 'The function is called with an empty list.', vars: { marks: '[]' } },
  { line: '    total = sum(marks)', note: 'There is nothing to add, so the sum is 0.', vars: { marks: '[]', total: '0' } },
  { line: '    return total / len(marks)', note: 'ZeroDivisionError: division by zero', vars: { marks: '[]', total: '0', 'len(marks)': '0' } },
];
function Backwards() {
  const [at, setAt] = useState(2);
  const now = TRACE[at];
  return (
    <>
      <div className="font-mono text-xs leading-8 sm:text-sm sm:leading-9">{TRACE.map((t, i) => <div key={t.line} className={`whitespace-pre px-3 ${i === at ? 'bg-mark text-on-mark' : 'text-muted'}`}>{t.line}</div>)}</div>
      <div className="mt-4 grid items-center sm:grid-cols-[auto_1fr] gap-x-5 gap-y-1 border-t border-line pt-4">
        <dl className="flex flex-wrap gap-x-4 font-mono text-sm">{Object.entries(now.vars).map(([k, v]) => <div key={k} className="flex gap-2"><dt className="text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
        <input type="range" min={0} max={2} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label="Step through the crash" aria-valuetext={`Step ${at + 1} of 3: ${now.note}`} className="h-11 w-full accent-[rgb(var(--ink))]" />
        <p role="status" className={`text-sm sm:col-span-2 font-semibold ${at === 2 ? 'text-danger' : ''}`}>{now.note}</p>
      </div>
    </>
  );
}

function QuoteCheck() {
  const [quote, setQuote] = useState('return eval(rule);');
  const line = quote.trim() ? samples.javascript.bad.split('\n').findIndex((l) => l.includes(quote.trim())) + 1 : 0;
  return (
    <>
      <label className="text-sm font-semibold" htmlFor="quote">What the AI claims it saw in cart.js</label>
      <input id="quote" className="input mt-1.5 font-mono" value={quote} onChange={(e) => setQuote(e.target.value)} spellCheck={false} />
      <p role="status" className={`mt-3 flex items-start gap-2 text-sm font-semibold ${line ? 'text-good' : 'text-danger'}`}>{line ? <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <X className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}{line ? `Found on line ${line}. You see this finding.` : 'Not in the file. You never see this finding.'}</p>
      <button type="button" className="link mt-2 inline-flex min-h-11 items-center self-start text-sm" onClick={() => setQuote(line ? 'exec(userInput)' : 'return eval(rule);')}>{line ? 'Try a line that is not there' : 'Try one that is'}</button>
    </>
  );
}

function Languages() {
  const [l, setL] = useState<keyof typeof SAID>('हिन्दी');
  return (
    <>
      <p lang={SAID[l][0]} aria-live="polite" className="min-h-[5.5rem] text-lg font-semibold leading-snug">{SAID[l][1]}</p>
      <div className="mt-4 flex flex-wrap gap-2">{(Object.keys(SAID) as (keyof typeof SAID)[]).map((k) => <button key={k} type="button" lang={SAID[k][0]} aria-pressed={k === l} className="chip" onClick={() => setL(k)}>{k}</button>)}</div>
    </>
  );
}

// Both numbers are worked out here: comparing every pair, and looking once at each item.
function Growth() {
  const [n, setN] = useState(100);
  const pairs = (n * (n - 1)) / 2;
  const path = (f: (x: number) => number) => Array.from({ length: 21 }, (_, i) => `${i ? 'L' : 'M'}${i * 15} ${110 - (f(i * 10) / 19900) * 104}`).join('');
  return (
    <>
      <svg viewBox="-4 0 312 116" className="w-full" aria-hidden="true">
        <path d="M0 0v112h306" fill="none" stroke="rgb(var(--edge))" strokeWidth="1.5" />
        <path d={path((x) => (x * (x - 1)) / 2)} fill="none" stroke="rgb(var(--danger))" strokeWidth="3" /><path d={path((x) => x)} fill="none" stroke="rgb(var(--good))" strokeWidth="3" />
        <path d={`M${n * 1.5} 0v112`} stroke="rgb(var(--ink))" strokeWidth="1.5" strokeDasharray="4 4" />
        <circle cx={n * 1.5} cy={110 - (pairs / 19900) * 104} r="5" fill="rgb(var(--danger))" /><circle cx={n * 1.5} cy={110 - (n / 19900) * 104} r="5" fill="rgb(var(--good))" />
      </svg>
      <input type="range" min={10} max={200} step={10} value={n} onChange={(e) => setN(Number(e.target.value))} aria-label="How many items are in the list" className="mt-2 h-11 w-full accent-[rgb(var(--ink))]" />
      <p className="text-sm"><b>{n} items.</b> Comparing every pair takes <b className="tabular-nums text-danger">{pairs.toLocaleString('en')}</b> steps, one pass takes <b className="tabular-nums text-good">{n}</b>.</p>
    </>
  );
}

function Viva() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="border-l-4 border-mark pl-4 text-lg font-semibold leading-snug">Your loop starts at 1. Which student does that leave out, and when would you not notice?</p>
      <button type="button" aria-expanded={open} className="btn-quiet mt-5 self-start" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'What would a good answer say?'}</button>
      {open && <p className="rise mt-3 text-sm text-muted">The one at index 0. You would not notice if the first mark in your test list was a fail, because it would be missing either way.</p>}
    </>
  );
}

export function Previews() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-6 lg:gap-5">
      <Card className="md:col-span-6 lg:col-span-4 lg:row-span-2" title="Walk backwards from a crash" text="Run Python, JavaScript or TypeScript in your browser and move back in time to where it went wrong. Drag the handle."><Backwards /></Card>
      <Card className="md:col-span-3 lg:col-span-2 lg:row-span-2" title="No quote, no finding" text="Every AI finding has to quote your code word for word. Try to fool it."><QuoteCheck /></Card>
      <Card className="md:col-span-3 lg:col-span-2" title="In the language you think in" text="Explanations come in six languages, for beginners or for experts."><Languages /></Card>
      <Card className="md:col-span-3 lg:col-span-2" title="See it slow down before your users do" text="CodeVerity runs a function on larger and larger inputs."><Growth /></Card>
      <Card className="md:col-span-3 lg:col-span-2" title="Defend your code" text="Practise the viva with questions about the code you handed in."><Viva /></Card>
    </div>
  );
}
