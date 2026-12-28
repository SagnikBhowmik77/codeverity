'use client';

import { useEffect } from 'react';
import { Logo, Empty } from '@/components/ui';

// Shown when a page breaks while it is being drawn.
export default function Broken({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="flex min-h-dvh flex-col gap-6 px-5 py-8 sm:px-10">
      <Logo />
      <div role="alert" className="flex flex-1">
        <Empty wide art="broken" title="This page fell over" action={<><button type="button" className="btn-primary" onClick={reset}>Try again</button><a href="/dashboard" className="btn-quiet">Go to your dashboard</a></>}>
          The mistake is ours, not yours. Reviews you already saved are not touched.{error.digest && <> If you report it, mention <code className="font-mono">{error.digest}</code>.</>}
        </Empty>
      </div>
    </main>
  );
}
