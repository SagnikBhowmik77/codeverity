'use client';

import { useEffect, useState } from 'react';
import { AuthShell } from '@/components/AuthShell';
import { Field, Message, Submit } from '@/components/ui';
import { authMessage, safeNext } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';

// The second step of signing in, for accounts that turned it on.
export default function VerifyPage() {
  const [factor, setFactor] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = () => window.location.assign(safeNext(new URLSearchParams(window.location.search).get('next')));
  useEffect(() => {
    void (async () => {
      const { mfa, getSession } = createClient().auth;
      if (!(await getSession.call(createClient().auth)).data.session) { window.location.assign('/login'); return; }
      const { data } = await mfa.listFactors();
      if (data?.totp[0]) setFactor(data.totp[0].id);
      else if (data) go(); // nothing to ask for
      else setError('Your account could not be loaded. Check your connection and reload the page.');
    })();
  }, []);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error: problem } = await createClient().auth.mfa.challengeAndVerify({ factorId: factor!, code: code.trim() });
    if (!problem) { go(); return; }
    setError(problem.code === 'mfa_verification_failed' ? 'That code is not right. Codes change every 30 seconds.' : authMessage(problem));
    setCode('');
    setBusy(false);
  }
  async function leave() {
    await createClient().auth.signOut({ scope: 'local' });
    window.location.assign('/login');
  }
  return (
    <AuthShell title="Enter your code" subtitle="Open your authenticator app and type the 6 digits it shows for CodeVerity." footer={<button type="button" className="link min-h-11" onClick={leave}>Use another account</button>}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        {error && <Message kind="error">{error}</Message>}
        <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" autoFocus required pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <Submit busy={busy} disabled={!factor}>Continue</Submit>
      </form>
    </AuthShell>
  );
}
