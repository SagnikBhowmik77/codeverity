'use client';

import Link from '@/components/Link';
import { useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { Field, Message, Submit } from '@/components/ui';
import { authMessage, supabaseReady } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
    });
    setBusy(false);
    if (error) setError(authMessage(error));
    else setSentTo(email.trim());
  }

  return (
    <AuthShell title="Reset your password" subtitle={sentTo ? undefined : 'We will email you a link to choose a new one.'} footer={<Link href="/login" className="link">Back to log in</Link>}>
      {sentTo ? (
        // The same answer whether or not the account exists, so this page cannot be used to find out.
        <Message kind="success">If {sentTo} has an account, a reset link is on its way. Open it in this browser.</Message>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          {error && <Message kind="error">{error}</Message>}
          <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Submit busy={busy} disabled={!supabaseReady}>Send reset link</Submit>
        </form>
      )}
    </AuthShell>
  );
}
