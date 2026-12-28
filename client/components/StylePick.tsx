'use client';

import { useEffect, useState } from 'react';
import { useAsk } from '@/components/review/shared';
import { Message } from '@/components/ui';
import { FOCUS, getReviewers, isPlain, NO_STYLE, removeReviewer, saveReviewer, STRICTNESS, styleText, TONES, type Reviewer, type ReviewStyle } from '@/lib/fourth';

// What the AI should look at most and how it should say it, with the mixes somebody saved.
export function StylePick({ value, onChange, disabled }: { value: ReviewStyle; onChange: (s: ReviewStyle) => void; disabled?: boolean }) {
  const [mine, setMine] = useState<Reviewer[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const { busy, error, run } = useAsk();
  useEffect(() => { getReviewers().then(setMine, () => {}); }, []);
  const same = (r: ReviewStyle) => JSON.stringify([[...r.focus].sort(), r.strictness, r.tone, r.note.trim()]) === JSON.stringify([[...value.focus].sort(), value.strictness, value.tone, value.note.trim()]);
  const chosen = mine.find((r) => r.name === value.name && same(r));
  // Changing a saved mix makes it a new one until it is saved again.
  const set = (patch: Partial<ReviewStyle>) => onChange({ ...value, name: '', ...patch });
  const keep = () => run(async () => {
    const old = mine.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
    const saved = await saveReviewer({ ...value, name: name.trim() }, old?.id);
    setMine([saved, ...mine.filter((r) => r.id !== saved.id)]);
    onChange({ ...value, name: saved.name });
    setName('');
  });
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3 disabled:opacity-50">
      <legend className="mb-2 text-sm font-semibold">What should the AI look at most?</legend>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={!value.focus.length} className="chip" onClick={() => set({ focus: [] })}>Everything</button>
        {(Object.keys(FOCUS) as (keyof typeof FOCUS)[]).map((f) => <button key={f} type="button" aria-pressed={value.focus.includes(f)} className="chip" onClick={() => set({ focus: value.focus.includes(f) ? value.focus.filter((x) => x !== f) : [...value.focus, f] })}>{FOCUS[f]}</button>)}
        <button type="button" aria-expanded={open} className="link min-h-11 px-1 text-sm" onClick={() => setOpen(!open)}>{open ? 'Less' : 'Strictness, tone and your reviewers'}</button>
      </div>
      {mine.length > 0 && <div role="group" aria-label="Your reviewers" className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">Yours:</span>{mine.map((r) => <button key={r.id} type="button" aria-pressed={r === chosen} title={styleText({ ...r, name: '' })} className="chip" onClick={() => onChange(r === chosen ? NO_STYLE : { name: r.name, focus: r.focus, strictness: r.strictness, tone: r.tone, note: r.note })}>{r.name}</button>)}</div>}
      {open && (
        <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2 xl:grid-cols-1">
          <label className="flex flex-col gap-1.5 text-sm font-medium">Strictness<select className="input font-normal" value={value.strictness} onChange={(e) => set({ strictness: e.target.value as ReviewStyle['strictness'] })}>{Object.entries(STRICTNESS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Tone<select className="input font-normal" value={value.tone} onChange={(e) => set({ tone: e.target.value as ReviewStyle['tone'] })}>{Object.entries(TONES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Anything else it should know<input className="input font-normal" maxLength={600} placeholder="We may not use any libraries" value={value.note} onChange={(e) => set({ note: e.target.value })} /></label>
          <div className="flex flex-col gap-1.5 text-sm">
            {chosen ? <><span className="font-medium">“{chosen.name}” is saved</span><div><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await removeReviewer(chosen.id); setMine(mine.filter((r) => r !== chosen)); set({}); })}>Delete it</button></div></> : (
              <label className="flex flex-col gap-1.5 font-medium">Save as your own reviewer
                <span className="flex gap-2"><input className="input min-w-0 flex-1 font-normal" maxLength={60} placeholder="Strict senior" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (name.trim() && !isPlain(value)) void keep(); } }} /><button type="button" className="btn-quiet" disabled={busy || !name.trim() || isPlain(value)} onClick={keep}>Save</button></span>
              </label>
            )}
          </div>
          {error && <div className="sm:col-span-2 xl:col-span-1"><Message kind="error">{error}</Message></div>}
        </div>
      )}
      <p className="text-sm text-muted">Mistakes that break the program are reported whatever you choose. The automatic checks always look at everything.</p>
    </fieldset>
  );
}
