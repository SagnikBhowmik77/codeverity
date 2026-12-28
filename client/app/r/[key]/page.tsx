import type { Metadata } from 'next';
import Link from 'next/link';
import { PrintButton } from '@/components/review/PrintButton';
import { ReportView } from '@/components/review/ReportView';
import { Empty, Logo } from '@/components/ui';
import type { SharedReview } from '@/lib/api';
import { API_URL } from '@/lib/shared';

export const metadata: Metadata = { title: 'Shared review', robots: { index: false, follow: false }, referrer: 'no-referrer' };

async function load(key: string): Promise<{ review: SharedReview } | { problem: string }> {
  try {
    const res = await fetch(`${API_URL}/api/shared/${encodeURIComponent(key)}`, { cache: 'no-store' });
    const body = await res.json();
    return res.ok ? body : { problem: body?.error?.message ?? 'This review could not be loaded.' };
  } catch {
    return { problem: 'The CodeVerity server could not be reached. Please try again in a minute.' };
  }
}

// Anyone with the link can read this, without an account.
export default async function SharedPage({ params }: { params: Promise<{ key: string }> }) {
  const result = await load(decodeURIComponent((await params).key));
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-line bg-sunken px-5 py-2 print:hidden sm:px-8">
        <Logo />
        {'review' in result && <PrintButton />}
      </header>
      <main className="flex flex-1 flex-col p-5 sm:p-8 print:p-0">
        {'review' in result ? (
          <div className="flex flex-col gap-6">
            {!result.review.hasCode && <p className="text-sm text-muted">The owner chose not to share the code itself, so quotes from it are left out.</p>}
            <ReportView review={result.review} />
          </div>
        ) : <Empty wide art="offline" title="This review does not open" action={<Link href="/" className="btn-primary">What is CodeVerity?</Link>}>{result.problem}</Empty>}
      </main>
    </div>
  );
}
