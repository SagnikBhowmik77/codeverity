'use client';

import { useCallback, useEffect, useId, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { DeleteAccount, PlanAndUsage, Sessions, TakeAlong, TwoStep } from '@/components/settings/Account';
import { ApiKeys, Connections } from '@/components/settings/Connect';
import { LowDataSwitch } from '@/components/LowData';
import { Device, InterfaceLanguage, PortfolioForm, Schedules, Weekly } from '@/components/settings/Personal';
import { MyAiUse } from '@/components/AiCosts';
import { ThemePicker } from '@/components/ThemePicker';
import { Field, Message, Submit } from '@/components/ui';
import { mailIsSetUp, updateMe, type Me } from '@/lib/api';
import { authMessage, MIN_PASSWORD, parseTheme, type Theme } from '@/lib/shared';
import { createClient } from '@/lib/supabase/client';
import { getSettings, type Settings } from '@/lib/tools';
import { useWords } from '@/lib/words';
import { Explained, WhatArrives, WhatIsKept } from '@/components/settings/Extras';

type Result = { kind: 'error' | 'success'; text: string } | null;

const TABS = { profile: 'Profile', security: 'Security', notifications: 'Notifications', connections: 'Connections', page: 'Public page', data: 'Plan and data' } as const;
type Tab = keyof typeof TABS;

export default function SettingsPage() {
  const { t: word } = useWords();
  const [tab, setTab] = useState<Tab>('profile');
  const [data, setData] = useState<Settings | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => { try { setData(await getSettings()); } catch (err) { setProblem((err as Error).message); } }, []);
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t && t in TABS) setTab(t as Tab);
    void load();
  }, [load]);
  const open = (t: Tab) => { setTab(t); window.history.replaceState(null, '', t === 'profile' ? '/settings' : `/settings?tab=${t}`); };
  // Read after mounting: the server cannot see which theme this browser is showing.
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => { setTheme(parseTheme(document.documentElement.dataset.theme)); }, []);
  const { me } = useMe();
  const [sound, setSound] = useState<Sound>({ level: me.explainLevel, language: me.explainLanguage });

  return (
    <div className="flex flex-1 flex-col gap-6">
      <h1 className="text-4xl font-bold">{word('Settings')}</h1>
      <nav aria-label="Settings" className="tabs">
        {(Object.keys(TABS) as Tab[]).map((t) => <button key={t} type="button" aria-current={tab === t ? 'page' : undefined} onClick={() => open(t)} className="tab">{word(TABS[t])}</button>)}
      </nav>
      {problem && <Message kind="error">{problem}</Message>}
      {data && !data.can.database && <Message kind="warning">The newest tables are not in the database yet, so parts of this page cannot save. The owner of this server has to run db/006_studio.sql in Supabase.</Message>}
      {tab === 'security' && <div className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2"><div className="flex flex-col gap-6 [&>:last-child]:flex-1"><TwoStep /><Password /></div><Sessions /></div>}
      {tab === 'notifications' && data && <div className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]"><div className="flex min-w-0 flex-col gap-6"><WhatArrives /><Schedules /></div><div className="flex min-w-0 flex-col gap-6 [&>:last-child]:flex-1"><Device publicKey={data.can.push} /><Emails /><Weekly data={data} onSaved={load} /></div></div>}
      {tab === 'connections' && <div className="flex flex-1 flex-col gap-6"><Connections /><ApiKeys /></div>}
      {tab === 'page' && data && <PortfolioForm data={data} onSaved={load} />}
      {tab === 'data' && data && <div className="grid flex-1 gap-6 lg:grid-cols-2"><div className="flex flex-col gap-6 [&>:last-child]:flex-1"><PlanAndUsage usage={data.usage} /><MyAiUse /><DeleteAccount possible={data.can.removeAccount} /></div><div className="flex flex-col gap-6 [&>:last-child]:flex-1"><WhatIsKept /><TakeAlong /></div></div>}
      {tab === 'profile' && <div className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2">
        <ProfileForm onSound={setSound} />
        <div className="flex flex-col gap-6">
          <section className="panel">
            <h2 className="mb-4 font-semibold">Appearance</h2>
            <div className="min-h-11">{theme && <ThemePicker initial={theme} />}</div>
            <InterfaceLanguage />
            <LowDataSwitch />
          </section>
          <Explained level={sound.level} language={sound.language} />
        </div>
      </div>}
    </div>
  );
}

type Sound = { level: Me['explainLevel']; language: Me['explainLanguage'] };
function ProfileForm({ onSound }: { onSound: (s: Sound) => void }) {
  const { me, setMe } = useMe();
  const id = useId();
  const [form, setForm] = useState({ fullName: me.fullName, bio: me.bio, explainLevel: me.explainLevel, explainLanguage: me.explainLanguage });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  useEffect(() => { onSound({ level: form.explainLevel, language: form.explainLanguage }); }, [form.explainLevel, form.explainLanguage, onSound]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      setMe(await updateMe(form));
      setResult({ kind: 'success', text: 'Profile saved.' });
    } catch (err) {
      setResult({ kind: 'error', text: err instanceof Error ? err.message : 'Could not save your profile.' });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="panel flex flex-col gap-4">
      <h2 className="font-semibold">Profile</h2>
      <Field label="Name" autoComplete="name" required maxLength={80} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
      <Field label="Email" type="email" value={me.email} readOnly />
      <div>
        <label htmlFor={`${id}-bio`} className="mb-1.5 block text-sm font-medium">About you</label>
        <textarea id={`${id}-bio`} className="input" rows={4} maxLength={500} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-level`} className="mb-1.5 block text-sm font-medium">Explain things for</label>
          <select id={`${id}-level`} className="input" value={form.explainLevel} onChange={(e) => setForm({ ...form, explainLevel: e.target.value as Me['explainLevel'] })}>
            <option value="beginner">A beginner</option>
            <option value="intermediate">Someone with some experience</option>
            <option value="expert">An expert</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-lang`} className="mb-1.5 block text-sm font-medium">Explain things in</label>
          <select id={`${id}-lang`} className="input" value={form.explainLanguage} onChange={(e) => setForm({ ...form, explainLanguage: e.target.value as Me['explainLanguage'] })}>
            <option value="en">English</option>
            <option value="hi" lang="hi">हिन्दी (Hindi)</option>
            <option value="bn" lang="bn">বাংলা (Bengali)</option>
            <option value="ta" lang="ta">தமிழ் (Tamil)</option>
            <option value="te" lang="te">తెలుగు (Telugu)</option>
            <option value="mr" lang="mr">मराठी (Marathi)</option>
          </select>
        </div>
      </div>
      <p className="text-sm text-muted">The last two are used for AI reviews. You can still choose differently for each explanation.</p>
      {result && <Message kind={result.kind}>{result.text}</Message>}
      <div><Submit busy={busy}>Save profile</Submit></div>
    </form>
  );
}

function Emails() {
  const { me, setMe } = useMe();
  const [ready, setReady] = useState<boolean | null>(null); // null: not known yet
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { mailIsSetUp().then(setReady, () => {}); }, []);

  async function change(emailWhenDone: boolean) {
    setBusy(true);
    setError(null);
    try {
      setMe(await updateMe({ emailWhenDone }));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }
  return (
    <section className="panel flex flex-col gap-3">
      <h2 className="font-semibold">Emails</h2>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={me.emailWhenDone} disabled={busy || (ready !== true && !me.emailWhenDone)} onChange={(e) => change(e.target.checked)} />
        <span>
          <span className="font-medium">Email me when a review finishes</span>
          <span className="block text-muted">{ready === false ? 'Emails are not set up on this server yet.' : 'One email for each review, after its AI part. It has the project name, the score and how many problems were found, never your code. Brevo delivers it.'}</span>
        </span>
      </label>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

function Password() {
  // Someone who came with GitHub has no password to type in.
  const [viaGithub, setViaGithub] = useState<boolean | null>(null);
  useEffect(() => {
    createClient().auth.getSession().then(({ data }) => setViaGithub(!((data.session?.user.app_metadata.providers as string[] | undefined) ?? ['email']).includes('email')));
  }, []);
  if (viaGithub === null) return null;
  if (!viaGithub) return <PasswordForm />;
  return (
    <section className="panel">
      <h2 className="font-semibold">Password</h2>
      <p className="mt-2 text-sm text-muted">You sign in with GitHub or Google. If you want a password as well, log out and choose “Forgot your password?” on the log in page.</p>
    </section>
  );
}

function PasswordForm() {
  const { me } = useMe();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);

  async function change(): Promise<Result> {
    const { auth } = createClient();
    // Ask for the current password, so someone at an unlocked laptop cannot take the account.
    const check = await auth.signInWithPassword({ email: me.email, password: current });
    if (check.error) {
      return { kind: 'error', text: check.error.code === 'invalid_credentials' ? 'Your current password is not right.' : authMessage(check.error) };
    }
    const { error } = await auth.updateUser({ password: next });
    if (error) return { kind: 'error', text: authMessage(error) };
    setCurrent('');
    setNext('');
    return { kind: 'success', text: 'Password changed.' };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    setResult(await change());
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} className="panel flex flex-col gap-4">
      <h2 className="font-semibold">Change password</h2>
      <Field label="Current password" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Field label="New password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={72} hint={`At least ${MIN_PASSWORD} characters`} value={next} onChange={(e) => setNext(e.target.value)} />
      {result && <Message kind={result.kind}>{result.text}</Message>}
      <div><Submit busy={busy}>Change password</Submit></div>
    </form>
  );
}
