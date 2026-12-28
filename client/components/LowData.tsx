'use client';

import { useEffect, useState } from 'react';
import { setLowData, slowConnection, useLowData } from '@/lib/lowdata';

export function LowDataSwitch() {
  const on = useLowData();
  return (
    <label className="mt-5 flex items-start gap-3 text-sm">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={on} onChange={(e) => setLowData(e.target.checked)} />
      <span><b className="block font-medium">Use less data</b><span className="text-muted">For slow or expensive connections, on this device. Code is shown in a simple viewer instead of the large editor, pages are not loaded ahead, and CodeVerity asks before it downloads Python. Live rooms still need the editor.</span></span>
    </label>
  );
}

const SAID = 'cv_low_data_asked';
// Offered once, when the browser reports a slow connection.
export function LowDataHint() {
  const on = useLowData();
  const [slow, setSlow] = useState(false);
  useEffect(() => { try { setSlow(slowConnection() && !localStorage.getItem(SAID)); } catch { /* then without the hint */ } }, []);
  if (on || !slow) return null;
  const done = (use: boolean) => { try { localStorage.setItem(SAID, '1'); } catch { /* asked again next time */ } setSlow(false); if (use) setLowData(true); };
  return (
    <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-sunken p-3 text-sm print:hidden">
      <p>Your connection looks slow. CodeVerity can use less data.</p>
      <div className="flex gap-2"><button type="button" className="btn-primary" onClick={() => done(true)}>Use less data</button><button type="button" className="btn-quiet" onClick={() => done(false)}>No thanks</button></div>
    </div>
  );
}
