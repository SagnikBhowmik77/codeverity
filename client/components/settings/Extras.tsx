'use client';

import { Check } from 'lucide-react';
import { CodeText } from '@/components/CodeText';
import { Tent } from '@/components/ui';
import type { Me } from '@/lib/api';
import { LEVEL_SAID, SAID } from '@/lib/said';
import { API_URL } from '@/lib/shared';

// The same finding, the way the chosen level and language would put it.
export function Explained({ level, language }: { level: Me['explainLevel']; language: Me['explainLanguage'] }) {
  const said = Object.values(SAID).find(([id]) => id === language)!;
  return (
    <section className="panel flex flex-1 flex-col gap-4">
      <div><h2 className="font-semibold">How a finding will sound</h2><p className="mt-1 text-sm text-muted">An example, for what is chosen in your profile.</p></div>
      <div tabIndex={0} role="region" aria-label="Example code" className="overflow-x-auto rounded bg-sunken py-3 font-mono text-sm leading-7">
        <p className="whitespace-pre px-4"><CodeText>{'def passed(marks):'}</CodeText></p>
        <p className="flex items-center gap-3 whitespace-pre bg-mark px-4 text-on-mark"><CodeText plain>{'    for i in range(1, len(marks)):'}</CodeText><Tent n={1} className="text-sm" /></p>
      </div>
      <div aria-live="polite" className="flex items-start gap-3.5">
        <Tent n={1} className="text-base" />
        {language === 'en' ? <p className="text-lg leading-snug">{LEVEL_SAID[level]}</p> : <div><p lang={said[0]} className="text-lg leading-snug">{said[1]}</p><p className="mt-2 text-sm text-muted">The level decides how much is explained around it.</p></div>}
      </div>
    </section>
  );
}

const EVENTS: [string, string, boolean][] = [
  ['A review is finished', 'or could not be done', true],
  ['Somebody mentions you', 'or comments on your code', false],
  ['Somebody asks you for something', 'a finding to fix, or help as a mentor', false],
  ['News from a team or class', 'your marks, your role, somebody joined', false],
  ['A project was checked again on its own', 'with what is new since the last time', false],
];
export function WhatArrives() {
  const yes = <><Check className="mx-auto size-5 text-good" aria-hidden="true" /><span className="sr-only">Yes</span></>;
  return (
    <section className="panel">
      <h2 className="font-semibold">What reaches you, and where</h2>
      <div className="mt-3">
        <table className="w-full text-left text-sm">
          <thead className="text-muted"><tr><th scope="col" className="py-2 pr-4 font-medium">What happens</th>{['Here', 'Device', 'Email'].map((h) => <th key={h} scope="col" className="w-16 px-1 py-2 text-center sm:w-24 font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-line border-t border-line">
            {EVENTS.map(([what, more, mail]) => <tr key={what}><th scope="row" className="py-3 pr-4 font-medium">{what}<span className="block font-normal text-muted">{more}</span></th><td className="px-1 text-center">{yes}</td><td className="px-1 text-center">If turned on</td><td className="px-1 text-center">{mail ? 'If turned on' : <span className="text-muted">No</span>}</td></tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const KEPT: [string, string][] = [
  ['Your code', 'Is saved with its review until you delete it. After a private review only the file names and findings stay.'],
  ['Passwords and keys in it', 'Are masked before anything is saved, as far as CodeVerity recognises them.'],
  ['The AI', 'Reads your code only when you include the AI review or use an AI tool. That is Google Gemini, or a backup company if this server has one.'],
  ['Other people', 'See a review only if you share it with a team, hand it in or make a link.'],
];
export function WhatIsKept() {
  return (
    <section className="panel">
      <h2 className="font-semibold">What happens to your code</h2>
      <dl className="mt-3 divide-y divide-line border-t border-line text-sm">{KEPT.map(([what, how]) => <div key={what} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)]"><dt className="font-medium">{what}</dt><dd className="text-muted">{how}</dd></div>)}</dl>
    </section>
  );
}

export function KeyExample() {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h3 className="font-semibold">Then, for example</h3>
      <pre tabIndex={0} aria-label="Example command" className="flex-1 overflow-x-auto rounded bg-sunken p-4 font-mono text-sm leading-6">{`curl ${API_URL}/api/v1/reviews \\
  -H "Authorization: Bearer YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"projectName":"demo","files":[
    {"fileName":"a.py",
     "content":"print(eval(input()))"}]}'`}</pre>
    </div>
  );
}

// The top of the public page while it is being filled in.
export function PagePreview({ name, address, headline, link, projects, on }: { name: string; address: string; headline: string; link: string; projects: string[]; on: boolean }) {
  return (
    <section aria-label="Preview of your public page" className="overflow-hidden rounded-lg border-2 border-ink bg-page">
      <p className="flex flex-wrap items-center justify-between gap-x-4 border-b-2 border-ink bg-panel px-4 py-2.5 text-sm"><span className="min-w-0 break-all font-mono">{address}</span><span className={on ? 'font-medium text-good' : 'text-muted'}>{on ? 'Everybody can open it after you save' : 'Only you see this preview'}</span></p>
      <div className="flex flex-col gap-2 p-5 sm:p-6">
        <p className="break-words font-head text-4xl font-bold">{name || 'A developer'}</p>
        {headline && <p className="break-words text-lg">{headline}</p>}
        {link && <p className="break-all text-sm text-accent underline">{link.replace(/^https:\/\//, '')}</p>}
        {projects.length ? <ul className="mt-3 grid gap-3 sm:grid-cols-2">{projects.slice(0, 4).map((p, i) => <li key={i} className="min-w-0 break-words rounded bg-panel p-4 font-medium">{p}</li>)}</ul> : <p className="mt-3 rounded bg-panel p-4 text-sm text-muted">The projects you choose come here, with their scores, then your skills and badges.</p>}
        {projects.length > 4 && <p className="text-sm text-muted">and {projects.length - 4} more</p>}
      </div>
    </section>
  );
}
