'use client';

import { LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Field, Message } from '@/components/ui';
import { lookAtPull, type PullLook } from '@/lib/api';

const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

// Files a pull request has that are not in the review, and why.
export function LeftOut({ pull }: { pull: PullLook['pull'] }) {
  const count = pull.leftOut.length + pull.moreFiles;
  if (!count) return null;
  return (
    <details className="text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">{files(count)} left out</summary>
      <ul className="max-h-60 overflow-y-auto pb-2">
        {pull.leftOut.map((f) => <li key={f.fileName} className="break-words py-1"><span className="break-all font-mono">{f.fileName}</span> <span className="text-muted">{f.why}</span></li>)}
        {pull.moreFiles > 0 && <li className="py-1 text-muted">and {pull.moreFiles} more, because the pull request is very large</li>}
      </ul>
    </details>
  );
}

// The address of a public pull request, and what is in it before it is checked.
export function PullPicker({ url, onUrl, onFound }: { url: string; onUrl: (url: string) => void; onFound: (look: PullLook) => void }) {
  const [look, setLook] = useState<PullLook | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function show() {
    setBusy(true);
    setError(null);
    try {
      const found = await lookAtPull(url);
      setLook(found);
      onFound(found);
    } catch (err) {
      setLook(null);
      setError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <section aria-label="Pull request" className="panel flex flex-1 flex-col gap-4">
      <div className="grid items-end gap-4 sm:grid-cols-[1fr_auto]">
        <Field
          label="Address of the pull request" type="url" required maxLength={500} placeholder="https://github.com/owner/project/pull/12" value={url}
          onChange={(e) => { onUrl(e.target.value); setLook(null); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (url && !busy) void show(); } }}
        />
        <button type="button" className="btn-quiet" disabled={!url.trim() || busy} onClick={show}>{busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}Show the files</button>
      </div>
      {error && <Message kind="error">{error}</Message>}
      {look ? (
        <div className="flex flex-1 flex-col gap-3">
          <div>
            <h2 className="break-words text-lg font-semibold">{look.pull.title}</h2>
            <p className="text-sm text-muted">{look.pull.repo} #{look.pull.number}, at commit <span className="font-mono">{look.pull.sha.slice(0, 7)}</span></p>
          </div>
          <p className="text-sm">{files(look.files.length)} will be checked in full. Afterwards you can show only what is on the lines this pull request changed.</p>
          <ul className="divide-y divide-line border-y border-line text-sm">
            {look.files.map((f) => (
              <li key={f.fileName} className="flex flex-wrap justify-between gap-x-4 py-2.5">
                <span className="min-w-0 break-all font-mono">{f.fileName}</span>
                <span className="text-muted">{f.changedLines === null ? 'changes too large to show' : `${f.changedLines} changed ${f.changedLines === 1 ? 'line' : 'lines'}`}</span>
              </li>
            ))}
          </ul>
          <LeftOut pull={look.pull} />
        </div>
      ) : (
        <p className="max-w-[90ch] text-sm text-muted">Pull requests on GitHub and Bitbucket and merge requests on GitLab work. Public ones need no account there. For private ones, connect the repository in the settings first. CodeVerity only writes a comment if you allowed that in the connection.</p>
      )}
    </section>
  );
}
