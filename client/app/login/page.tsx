'use client';

import Link from '@/components/Link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { OtherSignIn } from '@/components/OtherSignIn';
import { Field, Message, Submit } from '@/components/ui';
import { authMessage, safeNext, supabaseReady } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';

const PROBLEMS: Record<string, string> = {
  link: 'That link has expired or was already used. Log in, or ask for a new one.',
  google: 'Signing in with Google did not work. Please try again, or use your email and password.',
  github: 'Signing in with GitHub did not work. Please try again, or use your email and password.',
};

export default function LoginPage() {
  return <Suspense><Login /></Suspense>;
}

function Login() {
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(PROBLEMS[params.get('error') ?? ''] ?? null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setError(authMessage(error));
      setBusy(false);
      return;
    }
    const { data: level } = await createClient().auth.mfa.getAuthenticatorAssuranceLevel();
    if (level?.nextLevel === 'aal2' && level.currentLevel !== 'aal2') {
      window.location.assign(`/verify?next=${encodeURIComponent(safeNext(params.get('next')))}`);
      return;
    }
    // A full page load, so the server sees the new session cookie.
    window.location.assign(safeNext(params.get('next')));
  }

  return (
    <AuthShell title="Log in" footer={<>New here? <Link href={params.get('next') ? `/signup?next=${encodeURIComponent(params.get('next')!)}` : '/signup'} className="link">Create an account</Link></>}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {error && <Message kind="error">{error}</Message>}
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <Link href="/forgot-password" className="link self-start text-sm">Forgot your password?</Link>
        <Submit busy={busy} disabled={!supabaseReady}>Log in</Submit>
      </form>
      <OtherSignIn />
    </AuthShell>
  );
}
