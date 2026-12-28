'use client';

import { Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { getReviews, getTeams } from '@/lib/api';
import { useWords } from '@/lib/words';

type Item = { label: string; hint: string; go: string };
const PLACES: [label: string, go: string, keys: string][] = [
  ['Dashboard', '/dashboard', 'G D'], ['New review', '/new', 'N'], ['Learn', '/learn', 'G L'], ['Revise', '/learn?tab=revise', ''], ['Daily challenge', '/learn?tab=daily', ''], ['Reading', '/learn?tab=reading', ''],
  ['Tools', '/tools', 'G O'], ['Before you submit', '/tools?tab=before', ''], ['Check as you type', '/tools?tab=live', ''], ['Check my plan', '/tools?tab=plan', ''], ['Brief to tasks', '/tools?tab=tasks', ''], ['Tricky inputs', '/tools?tab=edges', ''], ['Spreadsheet', '/tools?tab=sheet', ''], ['Coding round', '/tools?tab=round', ''], ['Photo to code', '/tools?tab=photo', ''], ['Merge conflict', '/tools?tab=merge', ''], ['Regex', '/tools?tab=regex', ''], ['Resume check', '/tools?tab=resume', ''],
  ['Community', '/community', 'G C'], ['Bug of the week', '/community', ''], ['Review exchange', '/community?tab=exchange', ''], ['Mentors', '/community?tab=mentors', ''], ['Open source', '/community?tab=opensource', ''],
  ['Snippets', '/snippets', 'G N'], ['Teams', '/teams', 'G T'], ['Settings', '/settings', 'G S'], ['Security', '/settings?tab=security', ''], ['Connections', '/settings?tab=connections', ''],
];
const KEYS = [['Ctrl K', 'Open this menu'], ['N', 'New review'], ['G then D, L, O, C, N, T or S', 'Go to the dashboard, learn, tools, community, snippets, teams or settings'], ['J and K', 'Next and previous finding in a review'], ['?', 'Show these shortcuts']];
const typing = (e: KeyboardEvent) => (e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable="true"], .monaco-editor, dialog');

// The command menu: Ctrl+K anywhere, plus single keys while nothing is being typed.
export function Palette() {
  const router = useRouter();
  const { t } = useWords();
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const [more, setMore] = useState<Item[] | null>(null);
  const [help, setHelp] = useState(false);

  const load = () => { Promise.all([getReviews(), getTeams()]).then(([r, teams]) => setMore([...teams.map((x) => ({ label: x.name, hint: x.kind === 'class' ? 'Class' : 'Team', go: `/teams/${x.id}` })), ...r.map((x) => ({ label: x.project.name, hint: `${new Date(x.createdAt).toLocaleDateString()}${x.score === null ? '' : `, ${x.score}`}`, go: `/reviews/${x.id}` }))]), () => setMore([])); };
  const open = (withHelp = false) => { if (dialog.current?.open) return; setText(''); setAt(0); setHelp(withHelp); load(); dialog.current?.showModal(); };
  useEffect(() => {
    let g = 0; // when G was pressed
    const press = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const key = e.key.toLowerCase();
      if (g && Date.now() - g < 1200) {
        g = 0;
        const place = PLACES.find((p) => p[2] === `G ${key.toUpperCase()}`);
        if (place) { e.preventDefault(); router.push(place[1]); }
        return;
      }
      if (key === 'g') g = Date.now();
      else if (key === 'n') { e.preventDefault(); router.push('/new'); }
      else if (e.key === '?') { e.preventDefault(); open(true); }
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const found = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const places = PLACES.map(([label, go, keys]) => ({ label: t(label), hint: keys, go, search: `${label} ${t(label)}` }));
    const all: (Item & { search?: string })[] = [...places, ...(more ?? [])];
    return all.filter((i) => words.every((w) => (i.search ?? i.label).toLowerCase().includes(w))).slice(0, 12);
  }, [text, more, t]);
  const go = (i?: Item) => { if (!i) return; dialog.current?.close(); router.push(i.go); };

  return (
    <>
      <button type="button" onClick={() => open()} className="flex min-h-11 items-center gap-3 rounded px-3 text-sm font-semibold text-side-muted hover:bg-side-on hover:text-side-ink lg:w-full" aria-label={`${t('Search')} Ctrl K`}>
        <Search className="size-[1.15rem] shrink-0" aria-hidden="true" /><span className="hidden lg:inline">{t('Search')}</span><kbd className="key ml-auto hidden lg:inline-grid">Ctrl K</kbd>
      </button>
      <dialog ref={dialog} aria-label="Command menu" onClick={(e) => { if (e.target === dialog.current) dialog.current?.close(); }} className="mx-auto mt-[10vh] w-[min(42rem,calc(100vw-1.5rem))] rounded-lg bg-panel p-0 text-ink shadow-up backdrop:bg-[#17171a]/60">
        <div className="flex max-h-[75vh] flex-col p-3">
          <input autoFocus type="search" role="combobox" aria-expanded="true" aria-controls="commands" aria-activedescendant={found[at] ? `command-${at}` : undefined} aria-label="Go to" placeholder="Go to a page, a review or a team" className="input !min-h-14 !text-lg" value={text}
            onChange={(e) => { setText(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
              if (step && found.length) { e.preventDefault(); setAt((at + step + found.length) % found.length); }
              if (e.key === 'Escape') { e.preventDefault(); dialog.current?.close(); } // the browser would only clear the text
              if (e.key === 'Enter') { e.preventDefault(); go(found[at]); }
            }} />
          <ul id="commands" role="listbox" aria-label="Results" className="mt-2 min-h-0 overflow-y-auto">
            {found.map((i, n) => <li key={`${i.go}${n}`} id={`command-${n}`} role="option" aria-selected={n === at} onPointerMove={() => setAt(n)} onClick={() => go(i)} className={`flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm ${n === at ? 'bg-mark text-on-mark' : ''}`}><span className="truncate font-semibold">{i.label}</span>{/^(G .|N)$/.test(i.hint) ? <kbd className="flex gap-1">{i.hint.split(' ').map((k) => <span key={k} className="key">{k}</span>)}</kbd> : <span className={`shrink-0 ${n === at ? '' : 'text-muted'}`}>{i.hint}</span>}</li>)}
          </ul>
          {!found.length && <p className="p-3 text-sm text-muted">{more ? 'Nothing matches.' : 'Loading…'}</p>}
          {help ? <dl className="mt-2 grid gap-x-4 gap-y-2 border-t border-line p-3 text-sm sm:grid-cols-[12rem_1fr]">{KEYS.map(([k, what]) => <div key={k} className="contents"><dt className="font-medium">{k}</dt><dd className="text-muted">{what}</dd></div>)}</dl>
            : <button type="button" className="link min-h-11 self-start px-3 text-sm" onClick={() => setHelp(true)}>All shortcuts</button>}
        </div>
      </dialog>
    </>
  );
}
