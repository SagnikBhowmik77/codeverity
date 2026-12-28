'use client';

import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { Field, Message, Submit } from '@/components/ui';
import { authMessage, MIN_PASSWORD, supabaseReady } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';

// The emailed link signs the person in through /auth/callback, then sends them here.
export default function ResetPasswordPage() {
  const [state, setState] = useState<'checking' | 'ready' | 'no-link'>('checking');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabaseReady) {
      setState('no-link');
      return;
    }
    createClient().auth.getSession().then(({ data }) => setState(data.session ? 'ready' : 'no-link'));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setError(authMessage(error));
      setBusy(false);
      return;
    }
    window.location.assign('/dashboard');
  }

  return (
    <AuthShell title="Choose a new password">
      {state === 'no-link' && (
        <Message kind="error">Open this page from the link in your reset email. <Link href="/forgot-password" className="link">Send a new link</Link></Message>
      )}
      {state === 'ready' && (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {error && <Message kind="error">{error}</Message>}
          <Field label="New password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={72} hint={`At least ${MIN_PASSWORD} characters`} value={password} onChange={(e) => setPassword(e.target.value)} />
          <Submit busy={busy}>Save password</Submit>
        </form>
      )}
    </AuthShell>
  );
}
