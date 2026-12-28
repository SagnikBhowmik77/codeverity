'use client';

import Link from '@/components/Link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ReportView } from '@/components/review/ReportView';
import { Loading, Message } from '@/components/ui';
import { getReview, type Review } from '@/lib/api';

export default function PrintPage() {
  const { id } = useParams<{ id: string }>();
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [withCode, setWithCode] = useState(false);
  useEffect(() => {
    getReview(id).then(({ review: r }) => (r.report ? setReview(r) : setError('This review has not been checked yet.')), (err: Error) => setError(err.message));
  }, [id]);
  // The browser suggests the page title as the file name.
  useEffect(() => { if (review) document.title = `CodeVerity ${review.project.name}`; }, [review]);

  if (error) return <Message kind="error"><p>{error}</p><Link href="/dashboard" className="link">Back to the dashboard</Link></Message>;
  if (!review?.report) return <Loading shape="page">Loading the report…</Loading>;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-4 print:hidden">
        <button type="button" className="btn-primary" onClick={() => window.print()}>Save as PDF</button>
        <Link href={`/reviews/${id}`} className="btn-quiet">Back to the review</Link>
        <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-[rgb(var(--accent))]" checked={withCode} onChange={(e) => setWithCode(e.target.checked)} />Add the full code at the end</label>
        <p className="w-full text-sm text-muted">Your browser&apos;s print window opens. Choose &ldquo;Save as PDF&rdquo; as the printer.</p>
      </div>
      <ReportView review={{ ...review, report: review.report, hasCode: true, findings: review.findings.filter((f) => !f.dismissed).toSorted((a, b) => b.priority - a.priority), dismissed: review.findings.filter((f) => f.dismissed).length, ai: review.ai?.status === 'done' ? review.ai : null, files: review.files.map((f) => ({ ...f, content: withCode ? f.content : null })) }} />
    </div>
  );
}
