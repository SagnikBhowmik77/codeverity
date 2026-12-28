'use client';

import { useEffect, useState } from 'react';
import { TextBox, Tool } from '@/components/review/AiCode';
import { useAsk } from '@/components/review/shared';
import { Message } from '@/components/ui';
import { getBank, keepComment, removeBankComment, usedComment, type BankComment } from '@/lib/fourth';

const found = (list: BankComment[], search: string) => list.filter((c) => `${c.body} ${c.category}`.toLowerCase().includes(search.trim().toLowerCase()));

// Beside a text box: put in a saved comment, or keep the one that was just written.
export function BankPick({ text, onPick }: { text: string; onPick: (text: string) => void }) {
  const [list, setList] = useState<BankComment[] | null>(null);
  const [search, setSearch] = useState('');
  const { busy, error, run } = useAsk();
  const known = list?.some((c) => c.body === text.trim());
  if (!list) return <div className="flex flex-col items-start gap-2"><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => setList(await getBank()))}>Saved comments</button>{error && <Message kind="error">{error}</Message>}</div>;
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-0 flex-1 basis-40" type="search" aria-label="Search your comments" placeholder="Search your comments" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className="btn-quiet" disabled={busy || text.trim().length < 3 || known} onClick={() => run(async () => { const c = await keepComment(text); setList([c, ...list.filter((x) => x.id !== c.id)]); })}>{known ? 'This text is saved' : 'Save the text above'}</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
      {!list.length && <p className="text-muted">No saved comments yet. Write a good one, save it, and use it again for the next student.</p>}
      <ul className="max-h-60 divide-y divide-line overflow-y-auto empty:hidden">{found(list, search).map((c) => <li key={c.id}><button type="button" className="min-h-11 w-full whitespace-pre-wrap break-words py-2 text-left hover:text-accent" onClick={() => { onPick(c.body); void usedComment(c.id).catch(() => {}); }}>{c.body}</button></li>)}</ul>
    </div>
  );
}

// The whole collection, on the page of a class.
export function FeedbackBank() {
  const [list, setList] = useState<BankComment[]>([]);
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setList(await getBank())); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const topics = [...new Set(list.map((c) => c.category).filter(Boolean))].sort();
  return (
    <Tool title="Your best comments" about="Comments you write again and again. Only you see this list. You can put them into comments and marks with one click.">
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void run(async () => { const c = await keepComment(body, category); setList([c, ...list.filter((x) => x.id !== c.id)]); setBody(''); }); }}>
        <TextBox label="Comment" value={body} max={2000} rows={3} placeholder="Your function does three things. Give each one its own name, and it explains itself." onChange={setBody} />
        <div className="flex flex-wrap items-end gap-2"><label className="flex min-w-0 flex-1 basis-40 flex-col gap-1.5 text-sm font-medium">Topic (optional)<input className="input font-normal" list="bank-topics" maxLength={40} placeholder="Naming" value={category} onChange={(e) => setCategory(e.target.value)} /></label><datalist id="bank-topics">{topics.map((t) => <option key={t} value={t} />)}</datalist><button type="submit" className="btn-primary" disabled={busy || body.trim().length < 3}>Save it</button></div>
      </form>
      {error && <Message kind="error">{error}</Message>}
      {list.length > 4 && <input className="input" type="search" aria-label="Search your comments" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />}
      <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto border-t border-line empty:hidden">
        {found(list, search).map((c) => (
          <li key={c.id} className="flex items-start justify-between gap-3 py-3 text-sm">
            <div className="min-w-0"><p className="whitespace-pre-wrap break-words">{c.body}</p><p className="mt-1 text-muted">{[c.category, c.used ? `used ${c.used} ${c.used === 1 ? 'time' : 'times'}` : 'not used yet'].filter(Boolean).join(' · ')}</p></div>
            <button type="button" className="link min-h-11 shrink-0 sm:min-h-0" disabled={busy} onClick={() => run(async () => { await removeBankComment(c.id); setList(list.filter((x) => x.id !== c.id)); })}>Delete</button>
          </li>
        ))}
      </ul>
    </Tool>
  );
}
