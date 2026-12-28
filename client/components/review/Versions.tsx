'use client';

import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { CodeDiff } from '@/components/CodeDiff';
import { Loading, Message } from '@/components/ui';
import { formatDate, type Review } from '@/lib/api';
import { addSchedule, getHistory, type Version } from '@/lib/tools';
import { useAsk } from './shared';

// Newer checks and newly known mistakes can find something in code that did not change.
export function Again({ reviewId }: { reviewId: string }) {
  const [days, setDays] = useState('7');
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAsk();
  return (
    <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); void run(async () => { await addSchedule(reviewId, Number(days)); setDone(true); }); }}>
      <label className="flex flex-wrap items-center gap-2">Check it again <select className="input !w-auto" value={days} onChange={(e) => { setDays(e.target.value); setDone(false); }}><option value="1">every day</option><option value="7">every week</option><option value="30">every month</option></select></label>
      <button type="submit" className="btn-quiet" disabled={busy}>Plan it</button>
      {done && <p role="status" className="font-medium text-good">Planned. You can stop it in Settings.</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </form>
  );
}

// Any two versions of this project next to each other.
export function Versions({ review }: { review: Review }) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(0);
  const [fileName, setFileName] = useState('');
  useEffect(() => {
    let current = true;
    getHistory(review.id).then((v) => { if (current) { setVersions(v); setLeft(Math.max(0, v.length - 2)); setRight(v.length - 1); } }, (err: Error) => { if (current) setError(err.message); });
    return () => { current = false; };
  }, [review.id]);
  if (!versions) return error ? <Message kind="error">{error}</Message> : <Loading>Loading the versions…</Loading>;
  const [a, b] = [versions[left], versions[right]];
  const of = (v: Version, name: string) => v.files.find((f) => f.fileName === name)?.content;
  const names = [...new Set([...b.files, ...a.files].map((f) => f.fileName))];
  const changed = names.filter((n) => of(a, n) !== of(b, n));
  const name = names.includes(fileName) ? fileName : changed[0] ?? names[0];
  const file = [...b.files, ...a.files].find((f) => f.fileName === name)!;
  const pick = (label: string, value: number, set: (n: number) => void) => (
    <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5 text-sm font-medium">{label}<select className="input font-normal" value={value} onChange={(e) => set(Number(e.target.value))}>{versions.map((v, i) => <option key={v.id} value={i}>Version {i + 1}, {formatDate(v.createdAt)}{v.score !== null && `, score ${v.score}`}, {v.findings} {v.findings === 1 ? 'finding' : 'findings'}</option>)}</select></label>
  );
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap gap-4">
        {pick('Before', left, setLeft)}{pick('After', right, setRight)}
        <label className="flex min-w-0 flex-1 basis-64 flex-col gap-1.5 text-sm font-medium">File<select className="input font-mono font-normal" value={name} onChange={(e) => setFileName(e.target.value)}>{names.map((n) => <option key={n} value={n}>{n}{of(a, n) === undefined ? ' (new)' : of(b, n) === undefined ? ' (removed)' : of(a, n) !== of(b, n) ? ' (changed)' : ''}</option>)}</select></label>
        <p className="w-full text-sm text-muted">{left === right ? 'These are the same version. Choose another one to compare.' : changed.length ? `${changed.length} of ${names.length} ${names.length === 1 ? 'file' : 'files'} changed.` : 'No file changed between these two.'} {b.id !== review.id && <Link href={`/reviews/${b.id}`} className="link">Open the version on the right</Link>}</p>
      </section>
      <section aria-label="Comparison" className="relative min-h-[34rem] flex-1 overflow-hidden rounded-lg border border-line bg-panel"><CodeDiff key={`${a.id}${b.id}${name}`} path={`versions/${a.id}/${b.id}/${name}`} language={file.language} before={of(a, name) ?? ''} after={of(b, name) ?? ''} /></section>
    </div>
  );
}
