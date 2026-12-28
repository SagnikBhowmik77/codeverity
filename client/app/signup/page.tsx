'use client';

import Link from '@/components/Link';
import { useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { OtherSignIn } from '@/components/OtherSignIn';
import { Field, Message, Submit } from '@/components/ui';
import { authMessage, MIN_PASSWORD, safeNext, supabaseReady } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';

export default function SignupPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // An invitation to a team, for example.
    const next = safeNext(new URLSearchParams(window.location.search).get('next'));
    const { data, error } = await createClient().auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim() }, emailRedirectTo: `${window.location.origin}/auth/callback${next === '/dashboard' ? '' : `?next=${encodeURIComponent(next)}`}` },
    });
    if (error) {
      setError(authMessage(error));
      setBusy(false);
    } else if (data.session) {
      window.location.assign(next);
    } else {
      // Supabase is set to confirm emails first.
      setSentTo(email.trim());
    }
  }

  const footer = <>Already have an account? <Link href="/login" className="link">Log in</Link></>;
  if (sentTo) {
    return (
      <AuthShell title="Check your email" footer={footer}>
        <Message kind="success">If {sentTo} can be used for a new account, a confirmation link is on its way. Open it in this browser.</Message>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Create your account" footer={footer}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {error && <Message kind="error">{error}</Message>}
        <Field label="Name" autoComplete="name" required maxLength={80} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={72} hint={`At least ${MIN_PASSWORD} characters`} value={password} onChange={(e) => setPassword(e.target.value)} />
        <Submit busy={busy} disabled={!supabaseReady}>Create account</Submit>
      </form>
      <OtherSignIn />
    </AuthShell>
  );
}
