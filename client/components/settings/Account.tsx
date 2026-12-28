'use client';

import Link from '@/components/Link';
import { useCallback, useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { CopyButton, useAsk } from '@/components/review/shared';
import { Field, Message } from '@/components/ui';
import { formatDate } from '@/lib/api';
import { authMessage } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { deleteAccount, endSession, exportAll, getSessions, PLANS, type Session, type Settings } from '@/lib/tools';

// ── Two-step sign-in ────────────────────────────────────────────────────────
type Setup = { id: string; qr: string; secret: string };
export function TwoStep() {
  const [factor, setFactor] = useState<{ id: string; created: string } | null | undefined>(undefined);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState('');
  const [removing, setRemoving] = useState(false);
  const [saved, setSaved] = useState('');
  const { busy, error, run } = useAsk();
  const ok = <T,>({ data, error: e }: { data: T; error: { message: string; code?: string } | null }) => { if (e) throw new Error(e.code === 'mfa_verification_failed' ? 'That code is not right. Codes change every 30 seconds.' : authMessage(e)); return data!; };
  const load = useCallback(async () => {
    const { data } = await createClient().auth.mfa.listFactors();
    const f = data?.totp[0];
    setFactor(f ? { id: f.id, created: f.created_at } : null);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const begin = () => run(async () => {
    const { mfa } = createClient().auth;
    // One that was started before and never finished is in the way.
    for (const f of ok(await mfa.listFactors()).all.filter((x) => x.status === 'unverified')) await mfa.unenroll({ factorId: f.id });
    const made = ok(await mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'CodeVerity' }));
    setSetup({ id: made.id, qr: made.totp.qr_code, secret: made.totp.secret });
    setCode('');
    setSaved('');
  });
  const finish = () => run(async () => {
    ok(await createClient().auth.mfa.challengeAndVerify({ factorId: setup!.id, code: code.trim() }));
    setSetup(null);
    setCode('');
    setSaved('On. From now on, signing in needs your password and a code.');
    await load();
  });
  const remove = () => run(async () => {
    const { mfa } = createClient().auth;
    // Asks for a code once more, so somebody at an unlocked laptop cannot turn it off.
    ok(await mfa.challengeAndVerify({ factorId: factor!.id, code: code.trim() }));
    ok(await mfa.unenroll({ factorId: factor!.id }));
    setRemoving(false);
    setCode('');
    setSaved('Two-step sign-in is off.');
    await load();
  });
  const input = <Field label="6-digit code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/ /g, ''))} />;
  return (
    <section className="panel flex flex-col gap-4">
      <div><h2 className="font-semibold">Two-step sign-in {factor && <span className="text-good">(on)</span>}</h2><p className="mt-1 text-sm text-muted">A code from an app on your phone, on top of your password. A stolen password alone is then useless.</p></div>
      {saved && <Message kind="success">{saved}</Message>}
      {factor === null && !setup && <div><button type="button" className="btn-primary" disabled={busy} onClick={begin}>Turn it on</button></div>}
      {setup && (
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void finish(); }}>
          <p className="text-sm">Scan this with an authenticator app, such as Google Authenticator, Microsoft Authenticator or Aegis. Then type the code it shows.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code for the authenticator app" width={180} height={180} className="rounded-lg border border-line bg-white p-2" />
          <div><p className="mb-1.5 text-sm font-medium">Or type this key into the app</p><div className="flex flex-wrap gap-2"><input readOnly aria-label="Key" className="input min-w-0 flex-1 basis-56 font-mono" value={setup.secret} onFocus={(e) => e.target.select()} /><CopyButton text={setup.secret} /></div><p className="mt-1.5 text-sm text-muted">Keep this key somewhere safe. Without it, a lost phone locks you out.</p></div>
          {input}
          <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy}>Finish</button><button type="button" className="btn-quiet" onClick={() => setSetup(null)}>Cancel</button></div>
        </form>
      )}
      {factor && !removing && <div className="flex flex-wrap items-center gap-3"><button type="button" className="btn-quiet" onClick={() => { setRemoving(true); setSaved(''); setCode(''); }}>Turn it off</button><p className="text-sm text-muted">On since {formatDate(factor.created)}</p></div>}
      {factor && removing && <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void remove(); }}><p className="text-sm">Without it, your password alone opens this account.</p>{input}<div className="flex gap-2"><button type="submit" className="btn-quiet !text-danger" disabled={busy}>Turn it off</button><button type="button" className="btn-quiet" onClick={() => setRemoving(false)}>Keep it on</button></div></form>}
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

// "Chrome on Windows" out of what a browser says about itself.
function deviceName(agent: string | null): string {
  if (!agent) return 'Unknown device';
  const browser = /Edg/.test(agent) ? 'Edge' : /OPR/.test(agent) ? 'Opera' : /Firefox/.test(agent) ? 'Firefox' : /Chrome/.test(agent) ? 'Chrome' : /Safari/.test(agent) ? 'Safari' : 'A program';
  const system = /Android/.test(agent) ? 'Android' : /iPhone|iPad/.test(agent) ? 'iPhone or iPad' : /Windows/.test(agent) ? 'Windows' : /Mac OS/.test(agent) ? 'Mac' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser === 'A program' ? 'Signed in through the website’s server' : browser;
}

export function Sessions() {
  const [list, setList] = useState<Session[] | null>(null);
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setList(await getSessions())); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const end = (ids: string[]) => run(async () => { for (const id of ids) await endSession(id); setList(await getSessions()); });
  const others = list?.filter((s) => !s.current) ?? [];
  return (
    <section className="panel flex flex-col gap-3">
      <h2 className="font-semibold">Where you are signed in</h2>
      {error && <Message kind="error">{error}</Message>}
      <ul className="max-h-[34rem] divide-y divide-line overflow-y-auto border-t border-line text-sm empty:hidden">
        {list?.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0 flex-1 basis-48"><span className="font-medium">{deviceName(s.device)}</span>{s.current && <span className="text-good"> (this one)</span>}<span className="block text-muted">Since {formatDate(s.createdAt)}, last used {formatDate(s.usedAt)}</span></span>{!s.current && <button type="button" className="btn-quiet" disabled={busy} onClick={() => end([s.id])}>Sign out</button>}</li>)}
      </ul>
      {others.length > 1 && <div><button type="button" className="btn-quiet" disabled={busy} onClick={() => end(others.map((s) => s.id))}>Sign out everywhere else</button></div>}
      <p className="text-sm text-muted">If you do not know one of them, sign it out and change your password.</p>
    </section>
  );
}

export function PlanAndUsage({ usage: u }: { usage: Settings['usage'] }) {
  const rows = [['Requests to the AI today', u.used.ai, u.most.ai], ['Reviews today', u.used.reviews, u.most.reviews]] as const;
  return (
    <section className="panel flex flex-col gap-4">
      <h2 className="font-semibold">Your plan: {PLANS[u.plan]}</h2>
      {rows.map(([label, used, most]) => (
        <div key={label} className="text-sm">
          <p className="flex justify-between gap-3"><span className="font-medium">{label}</span><span className="tabular-nums text-muted">{used} of {most}</span></p>
          <div className="mt-1.5 h-2 rounded-full bg-sunken" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={most} aria-valuenow={used}><div className={`h-full rounded-full ${used >= most ? 'bg-danger' : 'bg-data'}`} style={{ width: `${Math.min(100, (used / most) * 100)}%` }} /></div>
        </div>
      ))}
      <p className="text-sm text-muted">Both start again at midnight UTC. <Link href="/plans" className="link">What the plans include</Link></p>
    </section>
  );
}

export function TakeAlong() {
  const { busy, error, run } = useAsk();
  return (
    <section className="panel flex flex-col items-start gap-3">
      <h2 className="font-semibold">Take your data along</h2>
      <p className="text-sm text-muted">One JSON file with your profile, every review with its code and findings, your progress, cards and snippets. Keys and passwords are not in it.</p>
      <button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(await exportAll(), null, 2)], { type: 'application/json' }));
        Object.assign(document.createElement('a'), { href: url, download: 'codeverity-export.json' }).click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      })}>{busy ? 'Collecting…' : 'Download everything'}</button>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

export function DeleteAccount({ possible }: { possible: boolean }) {
  const { me } = useMe();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const { busy, error, run } = useAsk();
  const go = () => run(async () => {
    await deleteAccount(typed);
    await createClient().auth.signOut({ scope: 'local' });
    window.location.assign('/');
  });
  return (
    <section className="panel flex flex-col items-start gap-3">
      <h2 className="font-semibold">Delete your account</h2>
      <p className="text-sm text-muted">Deletes your profile, reviews, code, progress and connections for good. Nobody can bring them back. Download your data first if you may want it.</p>
      {!possible ? <p className="text-sm text-muted">This is not set up on this server.</p> : !open ? <button type="button" className="btn-quiet !text-danger" onClick={() => setOpen(true)}>Delete my account</button> : (
        <form className="flex w-full flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <Field label={`Type ${me.email} to confirm`} type="email" autoComplete="off" required value={typed} onChange={(e) => setTyped(e.target.value)} />
          <div className="flex flex-wrap gap-2"><button type="submit" className="btn-quiet !text-danger" disabled={busy || typed.trim().toLowerCase() !== me.email.toLowerCase()}>{busy ? 'Deleting…' : 'Delete everything for good'}</button><button type="button" className="btn-quiet" disabled={busy} onClick={() => setOpen(false)}>Keep my account</button></div>
        </form>
      )}
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}
