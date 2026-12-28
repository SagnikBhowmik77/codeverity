'use client';

import { useEffect, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { CodeLines } from '@/components/review/parts';
import { CopyButton, useAsk } from '@/components/review/shared';
import { Sure } from '@/components/team/Panels';
import { Empty, Field, Loading, Message } from '@/components/ui';
import { formatDate, getTeams, type TeamSummary } from '@/lib/api';
import { LANGUAGE_IDS, LANGUAGES, withLanguage, type Language } from '@/lib/files';
import { getSnippets, removeSnippet, saveSnippet, type Snippet } from '@/lib/tools';
import { useWords } from '@/lib/words';

type Draft = Pick<Snippet, 'title' | 'language' | 'code' | 'note' | 'teamId'> & { id: string | null };
const NEW: Draft = { id: null, title: '', language: 'javascript', code: '', note: '', teamId: null };

export default function SnippetsPage() {
  const { t } = useWords();
  const [list, setList] = useState<Snippet[] | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [find, setFind] = useState('');
  const [language, setLanguage] = useState('');
  const [editing, setEditing] = useState<Draft | null>(null);
  const { busy, error, run } = useAsk();
  const load = async () => setList(await getSnippets());
  useEffect(() => { void run(load); getTeams().then((x) => setTeams(x.filter((y) => y.kind === 'team')), () => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list?.filter((s) => (!language || s.language === language) && words.every((w) => `${s.title} ${s.note} ${s.code}`.toLowerCase().includes(w))) ?? [];

  if (editing) {
    const change = (patch: Partial<Draft>) => setEditing({ ...editing, ...patch });
    return (
      <form className="flex flex-1 flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void run(async () => { const { id, ...s } = editing; await saveSnippet(id, s); await load(); setEditing(null); }); }}>
        <h1 className="text-4xl font-bold">{editing.id ? 'Change the snippet' : 'New snippet'}</h1>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr]">
          <Field label="Title" required maxLength={120} value={editing.title} onChange={(e) => change({ title: e.target.value })} />
          <label className="flex flex-col gap-1.5 text-sm font-medium">Language<select className="input font-normal" value={editing.language} onChange={(e) => change({ language: e.target.value as Language })}>{LANGUAGE_IDS.map((l) => <option key={l} value={l}>{LANGUAGES[l].label}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Who can see it<select className="input font-normal" value={editing.teamId ?? ''} onChange={(e) => change({ teamId: e.target.value || null })}><option value="">Only me</option>{teams.map((x) => <option key={x.id} value={x.id}>The team {x.name}</option>)}</select></label>
        </div>
        <Field label="Note (optional)" maxLength={500} value={editing.note} onChange={(e) => change({ note: e.target.value })} />
        <section aria-label="Code" className="relative min-h-[24rem] flex-1 overflow-hidden rounded-lg border border-line bg-panel"><CodeEditor path={`snippets/${editing.id ?? 'new'}/${withLanguage('snippet', editing.language)}`} label="Code of the snippet" language={editing.language} value={editing.code} onChange={(code) => change({ code })} /></section>
        {error && <Message kind="error">{error}</Message>}
        <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy || !editing.code.trim()}>Save</button><button type="button" className="btn-quiet" onClick={() => setEditing(null)}>Cancel</button></div>
      </form>
    );
  }
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-4xl font-bold">{t('Snippets')}</h1><p className="mt-1 text-muted">Code worth keeping, for you or for your team. Passwords and keys in it are masked.</p></div><button type="button" className="btn-primary" onClick={() => setEditing(NEW)}>New snippet</button></div>
      {error && <Message kind="error">{error}</Message>}
      {!list && !error && <Loading>Loading…</Loading>}
      {list && list.length > 0 && <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]"><input type="search" aria-label="Search the snippets" placeholder="Search titles, notes and code" className="input" value={find} onChange={(e) => setFind(e.target.value)} /><select aria-label="Language" className="input" value={language} onChange={(e) => setLanguage(e.target.value)}><option value="">All languages</option>{[...new Set(list.map((s) => s.language))].map((l) => <option key={l} value={l}>{LANGUAGES[l].label}</option>)}</select></div>}
      {list && !shown.length && <section className="panel flex flex-1"><Empty wide art="snippet" title={list.length ? 'No snippet matches' : 'Nothing saved yet'} action={list.length ? <button type="button" className="btn-quiet" onClick={() => { setFind(''); setLanguage(''); }}>Show them all</button> : <button type="button" className="btn-primary" onClick={() => setEditing(NEW)}>Save the first one</button>}>{list.length ? 'Try another word or language.' : 'Save a function you keep looking up, or a pattern your team should use.'}</Empty></section>}
      <ul className="grid gap-5 empty:hidden lg:grid-cols-2 min-[1700px]:grid-cols-3">
        {shown.map((s) => (
          <li key={s.id} className="panel flex min-w-0 flex-col gap-3">
            <div><h2 className="break-words font-semibold">{s.title}</h2><p className="text-sm text-muted">{LANGUAGES[s.language].label}, {formatDate(s.createdAt)}{s.teamId && `, ${teams.find((x) => x.id === s.teamId)?.name ?? 'team'}`}</p>{s.note && <p className="mt-1 break-words text-sm">{s.note}</p>}</div>
            <CodeLines code={s.code} label={`Code of ${s.title}`} className="max-h-72 flex-1" />
            <div className="flex flex-wrap items-center gap-2"><CopyButton text={s.code} />{s.mine && <><button type="button" className="btn-quiet" onClick={() => setEditing(s)}>Change</button><Sure icon label={`Delete ${s.title}`} question="Delete it for good?" yes="Delete" onYes={async () => { await removeSnippet(s.id); await load(); }} /></>}</div>
          </li>
        ))}
      </ul>
    </div>
  );
}
