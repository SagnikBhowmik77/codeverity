'use client';

import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { CodeText } from '../CodeText';
import { Tent } from '../ui';

const CODE = ['def passed(marks):', '    result = []', '    for i in range(1, len(marks)):', '        if marks[i] >= 40:', '            result.append(marks[i])', '    return result'];
const FIXED = '    for i in range(len(marks)):';
const STEPS = [
  ['The problem', 'It runs. It even gives an answer. The first student in the list is simply never looked at, and no error says so.'],
  ['The evidence', 'CodeVerity marks the line and quotes it. An AI finding whose quote is not in your code is thrown away before you see it.'],
  ['The fix', 'You see the smallest change that solves it, checked against your own file. You decide whether to make it.'],
  ['The learning', 'The mistake becomes a card that comes back in a few days, so the next loop you write starts in the right place.'],
];

function Scene({ step }: { step: number }) {
  return (
    <div aria-hidden="true" className="overflow-hidden border-2 border-ink bg-panel text-ink">
      <div className="flex items-center justify-between border-b-2 border-ink px-4 py-2 text-sm font-semibold"><span className="font-mono">marks.py</span><span className="text-muted">passed([72, 35, 48])</span></div>
      <div className="py-4 font-mono text-[0.75rem] leading-8 sm:text-[0.9375rem] sm:leading-9">
        {CODE.map((t, i) => {
          const hit = i === 2 && step > 0;
          return (
            <div key={i} className={`flex items-center whitespace-pre px-4 transition-colors duration-300 ${hit ? (step >= 2 ? 'bg-good/15' : 'bg-mark text-on-mark') : ''}`}>
              <span className="w-8 shrink-0 text-xs opacity-60">{i + 7}</span>
              <span className="flex-1"><CodeText plain={hit && step < 2}>{i === 2 && step >= 2 ? FIXED : t}</CodeText></span>
              {hit && step === 1 && <Tent n={1} className="land !bg-[#17171a] text-xl !text-[#ffd02e]" />}
              {hit && step >= 2 && <Check className="size-5 text-good" />}
            </div>
          );
        })}
      </div>
      <div className="grid min-h-36 items-center border-t-2 border-ink bg-sunken p-4 sm:p-5">
        {step === 0 && <p className="rise"><span className="font-mono text-sm">[48]</span><span className="mt-1 block text-muted">72 passed too. Where is it?</span></p>}
        {step === 1 && <p className="rise"><b>The first item is skipped.</b><span className="mt-2 block border-l-4 border-mark pl-3 font-mono text-xs sm:text-sm">for i in range(1, len(marks)):</span></p>}
        {step === 2 && <p className="rise"><span className="font-mono text-sm">[72, 48]</span><span className="mt-1 block font-semibold text-good">Both are there now.</span></p>}
        {step === 3 && <div className="rise flex items-center gap-4"><Tent n="?" className="text-4xl" /><p><b>Which index does a list start at?</b><span className="mt-1 block text-sm text-muted">From your own code, marks.py, line 9</span></p></div>}
      </div>
    </div>
  );
}

// The picture stays in place while the four steps scroll past it. On a phone each step has its own.
export function Story({ children }: { children: React.ReactNode }) {
  const [step, setStep] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const watch = new IntersectionObserver((all) => { for (const e of all) if (e.isIntersecting) setStep(Number((e.target as HTMLElement).dataset.step)); }, { rootMargin: '-45% 0px -45% 0px' });
    list.current?.querySelectorAll('[data-step]').forEach((e) => watch.observe(e));
    return () => watch.disconnect();
  }, []);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-x-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] 2xl:gap-x-28">
      <div>{children}<ol ref={list}>
        {STEPS.map(([title, text], i) => (
          <li key={title} data-step={i} className="flex flex-col justify-center gap-6 py-10 lg:min-h-[56vh] lg:py-0">
            <div className="flex gap-5"><Tent n={i + 1} className={`hidden text-3xl transition-colors duration-300 lg:grid ${step === i ? '' : '!bg-sunken !text-muted'}`} /><div>
              <h3 className="text-4xl font-bold sm:text-5xl">{title}</h3>
              <p className="mt-4 max-w-[40ch] text-lg text-muted">{text}</p>
            </div></div>
            <div className="lg:hidden"><Scene step={i} /></div>
          </li>
        ))}
      </ol></div>
      <div className="hidden lg:block"><div className="sticky top-0 flex h-dvh max-h-[60rem] flex-col justify-center"><Scene step={step} /></div></div>
    </div>
  );
}
