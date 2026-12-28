'use client';

import { LoaderCircle } from 'lucide-react';
import { createContext, useContext, useState } from 'react';
import { Message } from '@/components/ui';

// Checkers and the AI write names in `backticks`.
export const withCode = (text: string) =>
  text.split(/`([^`]+)`/).map((part, i) => (i % 2 ? <code key={i} className="break-words rounded bg-sunken px-1 font-mono text-[0.92em]">{part}</code> : part));

export function Prose({ text, className = '' }: { text: string; className?: string }) {
  return <div className={`flex flex-col gap-2 ${className}`}>{text.split(/\n+/).filter((p) => p.trim()).map((p, i) => <p key={i} className="break-words">{withCode(p)}</p>)}</div>;
}

// Runs one AI request, keeping track of waiting and of what went wrong.
export function useAsk() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await work(); } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }
  return { busy, error, run };
}

// False on somebody else's review: what is there can be read, but not made again.
export const CanAsk = createContext(true);

type AskProps = { busy: boolean; error: string | null; quiet?: boolean; disabled?: boolean; children: React.ReactNode } & ({ submit: true; onClick?: never } | { submit?: false; onClick: () => void });
export function AskButton({ busy, error, quiet, disabled, submit, onClick, children }: AskProps) {
  if (!useContext(CanAsk)) return null;
  return (
    <div className="flex flex-col items-start gap-3">
      <button type={submit ? 'submit' : 'button'} className={quiet ? 'btn-quiet' : 'btn-primary'} disabled={busy || disabled} onClick={onClick}>
        {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
        {children}
      </button>
      {busy && <p role="status" className="text-sm text-muted">The AI is working on it. This can take up to a minute or two.</p>}
      {error && <Message kind="error">{error}</Message>}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready');
  return (
    <button type="button" className="btn-quiet" onClick={() => navigator.clipboard.writeText(text).then(() => setState('copied'), () => setState('failed'))}>
      {{ ready: label, copied: 'Copied', failed: 'Could not copy' }[state]}
    </button>
  );
}

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const Skipped = ({ files }: { files: string[] }) =>
  files.length > 0 && <p className="text-sm text-muted">Too large to send, so not read by the AI: <span className="break-all font-mono">{files.join(', ')}</span></p>;

export const modelName = (id: string | null) => (id ?? '').replace(/^gemini-/, 'Gemini ').replace(/^(?:openai\/)?gpt-/, 'GPT-').replace(/(?<!^GPT)-/g, ' ');
