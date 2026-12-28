'use client';

import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Message } from '@/components/ui';
import { finishClassroom } from '@/lib/tools';

// Google sends the browser back here after somebody allowed access to their Classroom.
export default function ClassroomPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false); // a code works only once
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const q = new URLSearchParams(window.location.search);
    const [code, state] = [q.get('code'), q.get('state')];
    window.history.replaceState(null, '', '/settings/classroom');
    if (!code || !state) { setError('Google Classroom was not connected.'); return; }
    finishClassroom(code, state).then(() => router.replace('/settings?tab=connections'), (err: Error) => setError(err.message));
  }, [router]);
  return error ? <Message kind="error"><p>{error}</p><Link href="/settings?tab=connections" className="link">Back to the settings</Link></Message> : <p role="status" className="text-muted">Connecting Google Classroom…</p>;
}
