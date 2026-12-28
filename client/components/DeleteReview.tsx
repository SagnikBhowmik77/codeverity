'use client';

import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { deleteReview } from '@/lib/api';

// Asks once more in place, because this cannot be undone.
export function DeleteReview({ id, name, small, onDeleted }: { id: string; name: string; small?: boolean; onDeleted: () => void }) {
  const [state, setState] = useState<'ready' | 'asking' | 'busy'>('ready');
  const [error, setError] = useState<string | null>(null);
  async function remove() {
    setState('busy');
    try { await deleteReview(id); onDeleted(); } catch (err) { setError((err as Error).message); setState('asking'); }
  }
  if (state === 'ready') {
    return small
      ? <button type="button" aria-label={`Delete the review of ${name}`} className="grid size-11 place-items-center rounded-lg text-muted hover:text-danger" onClick={() => setState('asking')}><Trash2 className="size-4" aria-hidden="true" /></button>
      : <button type="button" className="btn-quiet" onClick={() => setState('asking')}><Trash2 className="size-4" aria-hidden="true" />Delete</button>;
  }
  return (
    <span role="group" aria-label={`Delete the review of ${name}`} className="flex flex-wrap items-center gap-2 text-sm">
      <span>{error ?? 'Delete its code and findings for good?'}</span>
      <button type="button" className="btn-quiet !text-danger" disabled={state === 'busy'} onClick={remove}>Delete</button>
      <button type="button" autoFocus className="btn-quiet" disabled={state === 'busy'} onClick={() => { setState('ready'); setError(null); }}>Keep</button>
    </span>
  );
}
