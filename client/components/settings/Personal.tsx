'use client';

import Link from '@/components/Link';
import { useEffect, useState } from 'react';
import { useAsk } from '@/components/review/shared';
import { Empty, Field, Message } from '@/components/ui';
import { formatDate, getProjects, type Project } from '@/lib/api';
import { addDevice, getSchedules, removeDevice, removeSchedule, saveSettings, type Schedule, type Settings } from '@/lib/tools';
import { LANGUAGE_NAMES, setWordLanguage, useWords, type WordLanguage } from '@/lib/words';
import { useMe } from '@/components/AppShell';
import { PagePreview } from './Extras';

const box = 'mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]';

export function InterfaceLanguage() {
  const { language } = useWords();
  return (
    <label className="mt-5 flex flex-col gap-1.5 text-sm font-medium">Language of the menus
      <select className="input font-normal" value={language} onChange={(e) => setWordLanguage(e.target.value as WordLanguage)}>{Object.entries(LANGUAGE_NAMES).map(([id, name]) => <option key={id} value={id} lang={id}>{name}</option>)}</select>
      <span className="font-normal text-muted">Menus, tabs and main buttons change. Longer help texts stay in English. Choose the language of explanations in your profile.</span>
    </label>
  );
}

// Notifications on this phone or computer, also while CodeVerity is closed.
export function Device({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<'unknown' | 'cannot' | 'off' | 'on'>('unknown');
  const { busy, error, run } = useAsk();
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) { setState('cannot'); return; }
    navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setState(s ? 'on' : 'off'), () => setState('off'));
  }, []);
  const turn = (on: boolean) => run(async () => {
    if (!on) {
      const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (s) { await removeDevice(s.endpoint); await s.unsubscribe(); }
      setState('off');
      return;
    }
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('The browser does not allow notifications for this site. You can change that in the address bar.');
    await navigator.serviceWorker.register('/sw.js');
    const ready = await navigator.serviceWorker.ready;
    const s = await ready.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey! });
    try { await addDevice(s.toJSON()); } catch (err) { await s.unsubscribe(); throw err; }
    setState('on');
  });
  return (
    <section className="panel flex flex-col gap-3">
      <h2 className="font-semibold">Notifications on this device</h2>
      <p className="text-sm text-muted">When a review is done, somebody mentions you, or gives you something to fix. They arrive even when CodeVerity is closed.</p>
      {!publicKey ? <p className="text-sm text-warn">Not set up on this server yet.</p> : state === 'cannot' ? <p className="text-sm text-muted">This browser cannot show them. On an iPhone, add CodeVerity to the home screen first.</p> : state !== 'unknown' && <div><button type="button" className={state === 'on' ? 'btn-quiet' : 'btn-primary'} disabled={busy} onClick={() => turn(state !== 'on')}>{state === 'on' ? 'Turn them off here' : 'Turn them on here'}</button></div>}
      {error && <Message kind="error">{error}</Message>}
      <p className="text-sm text-muted">You can install CodeVerity like an app: on a phone, open the browser menu and choose “Add to home screen”. On a computer, use the install button in the address bar.</p>
    </section>
  );
}

export function Weekly({ data, onSaved }: { data: Settings; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAsk();
  const { weeklyEmail } = data.settings;
  return (
    <section className="panel flex flex-col gap-3">
      <h2 className="font-semibold">Weekly email</h2>
      <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className={box} checked={weeklyEmail} disabled={busy || (!data.can.mail && !weeklyEmail)} onChange={(e) => { const on = e.target.checked; void run(async () => { await saveSettings({ weeklyEmail: on }); await onSaved(); }); }} /><span><span className="font-medium">Send me my progress once a week</span><span className="block text-muted">{data.can.mail ? 'Your scores, your streak and what to revise. Nothing is sent in a week without any activity.' : 'Emails are not set up on this server yet.'}</span></span></label>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

export function Schedules() {
  const [list, setList] = useState<Schedule[] | null>(null);
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setList(await getSchedules())); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <section className="panel flex flex-1 flex-col gap-3">
      <h2 className="font-semibold">Projects checked again on their own</h2>
      {list && !list.length && <Empty art="cards" title="None yet" action={<Link href="/dashboard" className="btn-quiet">Go to your reviews</Link>}>Open a review and choose “Check it again” under “More”. Newer checks can find something in code that did not change.</Empty>}
      <ul className="divide-y divide-line border-t border-line text-sm empty:hidden">{list?.map((s) => <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><Link href={`/reviews/${s.reviewId}`} className="link break-words font-medium">{s.project || 'A review'}</Link><span className="block text-muted">Every {s.everyDays === 1 ? 'day' : `${s.everyDays} days`}, next on {formatDate(s.nextAt)}</span></span><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await removeSchedule(s.id); setList(await getSchedules()); })}>Stop</button></li>)}</ul>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

export function PortfolioForm({ data, onSaved }: { data: Settings; onSaved: () => Promise<void> }) {
  const { me } = useMe();
  const old = data.settings.portfolio;
  const [form, setForm] = useState({ on: old.on ?? false, headline: old.headline ?? '', link: old.link ?? '', projects: old.projects ?? [] });
  const [handle, setHandle] = useState(data.settings.handle ?? '');
  const [projects, setProjects] = useState<Project[]>([]);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAsk();
  useEffect(() => { getProjects().then((p) => setProjects(p.filter((x) => !x.teamId)), () => {}); }, []);
  const change = (patch: Partial<typeof form>) => { setForm({ ...form, ...patch }); setSaved(false); };
  const address = `${window.location.origin}/u/${data.settings.handle}`;
  return (
    <form className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await saveSettings({ handle: handle.trim() || null, portfolio: { ...form, link: form.link.trim(), projects: form.projects.filter((id) => projects.some((p) => p.id === id)) } }); setSaved(true); await onSaved(); }); }}>
      <section className="panel flex flex-col gap-4">
        <div><h2 className="font-semibold">Your public page</h2><p className="mt-1 text-sm text-muted">Something to show to a teacher or an employer: scores that really came from your code, your skills and your badges. Your code and your email address are never on it.</p></div>
        <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className={box} checked={form.on} onChange={(e) => change({ on: e.target.checked })} /><span className="font-medium">Anybody may see my page</span></label>
        <Field label="Address" required={form.on} pattern="[a-z0-9][a-z0-9\-]{2,29}" maxLength={30} autoCapitalize="off" spellCheck={false} hint={`${window.location.host}/u/${handle || 'your-name'}`} value={handle} onChange={(e) => { setHandle(e.target.value.toLowerCase()); setSaved(false); }} />
        <Field label="One line about you" maxLength={160} value={form.headline} onChange={(e) => change({ headline: e.target.value })} />
        <Field label="A link, such as your GitHub page" type="url" placeholder="https://" maxLength={200} value={form.link} onChange={(e) => change({ link: e.target.value })} />
        {error && <Message kind="error">{error}</Message>}
        <div className="flex flex-wrap items-center gap-3"><button type="submit" className="btn-primary" disabled={busy}>Save</button>{saved && <p role="status" className="font-medium text-good">Saved</p>}{data.settings.portfolio.on && data.settings.handle && <a href={address} target="_blank" rel="noreferrer" className="link min-h-11 content-center">Open your page</a>}</div>
      </section>
      <div className="flex min-w-0 flex-col gap-6">
      <PagePreview name={me.fullName} address={`${window.location.host}/u/${handle || 'your-name'}`} headline={form.headline} link={form.link} on={form.on} projects={projects.filter((x) => form.projects.includes(x.id)).map((x) => x.name)} />
      <section className="panel flex flex-1 flex-col gap-3">
        <h2 className="font-semibold">Projects to show</h2>
        <p className="text-sm text-muted">Up to 12. Each shows its name, languages and how its score changed. Team and class work cannot be shown.</p>
        {!projects.length && <p>You have no projects yet.</p>}
        <ul className="max-h-[32rem] divide-y divide-line overflow-y-auto border-t border-line empty:hidden">{projects.map((p) => { const on = form.projects.includes(p.id); return <li key={p.id}><label className="flex min-h-12 items-center gap-3"><input type="checkbox" className={`${box} !mt-0`} checked={on} disabled={!on && form.projects.length >= 12} onChange={() => change({ projects: on ? form.projects.filter((x) => x !== p.id) : [...form.projects, p.id] })} /><span className="break-words">{p.name}</span></label></li>; })}</ul>
      </section>
      </div>
    </form>
  );
}
