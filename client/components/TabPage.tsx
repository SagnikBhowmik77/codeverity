'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { useCurrentTab } from '@/lib/current';
import { useWords } from '@/lib/words';

type Props = { title: string; about: string; path: string; tabs: Record<string, { label: string; show: React.ReactNode }> };

// A page with tabs. The address keeps the tab, so a notification can open the right one.
export const TabPage = (p: Props) => <Suspense><Inner {...p} /></Suspense>;
function Inner({ title, about, path, tabs }: Props) {
  const { t: word } = useWords();
  const asked = useSearchParams().get('tab');
  const names = Object.keys(tabs);
  const tab = asked && asked in tabs ? asked : names[0];
  const row = useCurrentTab<HTMLElement>(tab);
  const open = (t: string) => window.history.pushState(null, '', t === names[0] ? path : `${path}?tab=${t}`);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div><h1 className="text-4xl font-bold">{word(title)}</h1><p className="mt-1 text-muted">{about}</p></div>
      <nav ref={row} aria-label={title} className="tabs">
        {names.map((t) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => open(t)} className="tab">{word(tabs[t].label)}</button>)}
      </nav>
      {tabs[tab].show}
    </div>
  );
}
