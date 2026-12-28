'use client';

import { useState } from 'react';
import { Message } from '@/components/ui';
import { setShare, type Review, type Share } from '@/lib/api';
import { API_URL } from '@/lib/shared';
import { CopyButton, useAsk } from './shared';

export function SharePanel({ review, onChange }: { review: Review; onChange: (share: Share | null) => void }) {
  const { share } = review;
  const [code, setCode] = useState(share?.code ?? false);
  const { busy, error, run } = useAsk();
  const save = (wanted: { code: boolean } | null) => run(async () => onChange(await setShare(review.id, wanted)));
  const key = share && `${review.id}.${share.token}`;
  const link = `${window.location.origin}/r/${key}`;
  const badge = `${API_URL}/api/shared/${key}/badge.svg`;
  const markdown = `[![CodeVerity](${badge})](${link})`;
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const row = (label: string, text: string) => (
    <div>
      <p className="mb-1.5 text-sm font-medium">{label}</p>
      <div className="flex flex-wrap gap-2"><input readOnly aria-label={label} className="input min-w-0 flex-1 basis-60 font-mono" value={text} onFocus={(e) => e.target.select()} /><CopyButton key={text} text={text} /></div>
    </div>
  );

  return (
    <section aria-label="Share" className="panel flex flex-col gap-4">
      <div>
        <h2 className="font-semibold">Share this report</h2>
        <p className="mt-1 max-w-[90ch] text-sm text-muted">Anyone with the link can read the report without an account. Your name and email are not shown.</p>
      </div>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={code} disabled={busy} onChange={(e) => { setCode(e.target.checked); if (share) void save({ code: e.target.checked }); }} />
        <span><span className="font-medium">Include the code</span><span className="block text-muted">Without it, files, quotes and fixes are left out. Descriptions can still mention names from your code.</span></span>
      </label>
      {error && <Message kind="error">{error}</Message>}
      {share ? (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            {row('Link', link)}
            {row('Badge for a README', markdown)}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={badge} alt="CodeVerity badge" height={20} />
            <button type="button" className="btn-quiet" disabled={busy} onClick={() => save(null)}>Turn the link off</button>
            <p className="text-sm text-muted">The badge shows the score of this review and does not follow later ones.{local && ' While CodeVerity runs only on this computer, the link and badge work only here.'}</p>
          </div>
        </>
      ) : <div><button type="button" className="btn-primary" disabled={busy} onClick={() => save({ code })}>Create the link</button></div>}
    </section>
  );
}
