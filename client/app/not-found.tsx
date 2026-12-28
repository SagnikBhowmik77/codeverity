import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicShell } from '@/components/PublicShell';
import { Empty } from '@/components/ui';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <PublicShell>
      <h1 className="sr-only">Page not found</h1>
      <Empty wide art="lost" title="No evidence of this page" action={<><Link href="/dashboard" className="btn-primary">Go to your dashboard</Link><Link href="/" className="btn-quiet">Go to the start page</Link></>}>
        The address may have a typing mistake, or the page was moved or deleted.
      </Empty>
    </PublicShell>
  );
}
