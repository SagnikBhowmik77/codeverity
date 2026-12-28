'use client';

import { useSyncExternalStore } from 'react';

// Low-data mode: a light viewer instead of the editor (about 5 MB), no pages loaded ahead,
// fewer questions to the server, and a question before Python is downloaded.
const KEY = 'cv_low_data';
const listeners = new Set<() => void>();
export const lowData = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function setLowData(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* only for this page then */ }
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l);
  return () => { listeners.delete(l); window.removeEventListener('storage', l); };
};
export const useLowData = () => useSyncExternalStore(subscribe, lowData, () => false);

// What the browser says about the connection. Firefox and Safari say nothing.
type Connection = { saveData?: boolean; effectiveType?: string };
export function slowConnection(): boolean {
  const c = typeof navigator === 'undefined' ? undefined : (navigator as { connection?: Connection }).connection;
  return Boolean(c && (c.saveData || c.effectiveType === 'slow-2g' || c.effectiveType === '2g' || c.effectiveType === '3g'));
}
// How long to wait before asking the server again.
export const pause = (ms: number) => (lowData() ? ms * 4 : ms);
