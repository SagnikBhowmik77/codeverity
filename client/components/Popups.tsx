'use client';

import { Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Question = { title: string; text?: string; yes: string; danger?: boolean };
type Asked = Question & { answer: (ok: boolean) => void };
const said = new EventTarget();
let count = 0;

// A short note that something was done. It goes away by itself.
export const toast = (text: string) => { said.dispatchEvent(new CustomEvent('toast', { detail: text })); };
// Asks before something that cannot be undone.
export const askFirst = (question: Question) => new Promise<boolean>((answer) => { said.dispatchEvent(new CustomEvent('ask', { detail: { ...question, answer } })); });

export function Popups() {
  const [notes, setNotes] = useState<{ id: number; text: string }[]>([]);
  const [asked, setAsked] = useState<Asked | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const note = (e: Event) => {
      const id = (count += 1);
      setNotes((all) => [...all.slice(-2), { id, text: (e as CustomEvent<string>).detail }]);
      setTimeout(() => setNotes((all) => all.filter((n) => n.id !== id)), 5000);
    };
    const ask = (e: Event) => { setAsked((e as CustomEvent<Asked>).detail); dialog.current?.showModal(); };
    said.addEventListener('toast', note);
    said.addEventListener('ask', ask);
    return () => { said.removeEventListener('toast', note); said.removeEventListener('ask', ask); };
  }, []);
  const answer = (ok: boolean) => { asked?.answer(ok); setAsked(null); dialog.current?.close(); };
  return (
    <>
      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex flex-col items-center gap-2 print:hidden sm:items-end lg:bottom-4">
        {notes.map((n) => (
          <div key={n.id} className="rise pointer-events-auto flex min-h-12 items-center gap-3 rounded-lg bg-ink py-1 pl-4 pr-1 text-sm font-semibold text-page shadow-up">
            <Check className="size-4" aria-hidden="true" />{n.text}
            <button type="button" aria-label="Close" className="grid size-10 place-items-center rounded" onClick={() => setNotes((all) => all.filter((x) => x.id !== n.id))}><X className="size-4" aria-hidden="true" /></button>
          </div>
        ))}
      </div>
      <dialog ref={dialog} aria-labelledby="question" onCancel={(e) => { e.preventDefault(); answer(false); }} onClick={(e) => { if (e.target === dialog.current) answer(false); }} className="m-auto w-[min(27rem,calc(100vw-2rem))] rounded-lg bg-panel p-0 text-ink shadow-up backdrop:bg-[#17171a]/60">
        <div className="p-6">
          <h2 id="question" className="text-xl font-bold">{asked?.title}</h2>
          {asked?.text && <p className="mt-2 text-muted">{asked.text}</p>}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className="btn-quiet" onClick={() => answer(false)}>Cancel</button>
            <button type="button" className={asked?.danger ? 'btn-danger' : 'btn-primary'} onClick={() => answer(true)}>{asked?.yes}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
