'use client';

import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AiCosts } from '@/components/AiCosts';
import { useMe } from '@/components/AppShell';
import { Empty, Figures, Initials, Loading, Message, Tent } from '@/components/ui';
import { changePerson, getAdminStats, getPeople, STATUS_TEXT, type AdminPerson, type AdminStats, type People, type PersonChange, type ReviewStatus } from '@/lib/api';
import { LANGUAGES, type Language } from '@/lib/files';
import { getPlans, PLANS, setPlan, type Plan } from '@/lib/tools';

const AI_STATUS: Record<string, string> = { waiting: 'Waiting', running: 'Running', done: 'Finished', failed: 'Failed' };
const PROBLEMS: Record<string, string> = { quota: 'Free limit used up', busy: 'AI too busy', refused: 'AI refused', unreadable: 'Unreadable answer', offline: 'AI not reachable', setup: 'Key not accepted', internal: 'Error in CodeVerity' };
const FREE_DATABASE = 500 * 1024 * 1024; // Supabase's free plan
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' }) : 'Never');

export default function AdminPage() {
  const { me } = useMe();
  if (me.role !== 'admin') return <Message kind="error">This page is for admins.</Message>;
  return (
    <div className="flex flex-1 flex-col gap-6">
      <h1 className="text-4xl font-bold">Admin</h1>
      <Overview />
      <AiCosts />
      <Accounts myId={me.id} />
    </div>
  );
}

function Overview() {
  const [data, setData] = useState<{ stats: AdminStats; services: Record<string, boolean> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { getAdminStats().then(setData, (e: Error) => setError(e.message)); }, []);
  if (error) return <Message kind="error">{error}</Message>;
  if (!data) return <Loading>Loading the figures…</Loading>;
  const { stats: s, services } = data;
  const full = s.databaseBytes / FREE_DATABASE;
  // Only what the figures themselves say.
  const look: [string, string][] = [
    ...(services.ai ? [] : [['AI reviews are off', 'There is no Gemini key on this server.'] as [string, string]]),
    ...(services.mail ? [] : [['Emails are off', 'There is no Brevo key or sender on this server.'] as [string, string]]),
    ...(s.reviewStatus.failed ? [[`${s.reviewStatus.failed} ${s.reviewStatus.failed === 1 ? 'review' : 'reviews'} could not finish`, 'The automatic checks stopped before the end.'] as [string, string]] : []),
    ...Object.entries(s.aiProblems).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, n]) => [PROBLEMS[k] ?? k, `Stopped ${n} AI ${n === 1 ? 'review' : 'reviews'} in the last 30 days.`] as [string, string]),
    ...(full > 0.8 ? [['The database is nearly full', `${Math.round(full * 100)}% of the free plan is used.`] as [string, string]] : []),
  ];
  const counts: [string, Record<string, number>, (k: string) => string][] = [
    ['Automatic checks', s.reviewStatus, (k) => STATUS_TEXT[k as ReviewStatus] ?? k],
    ['AI reviews, last 30 days', s.aiStatus, (k) => AI_STATUS[k] ?? k],
    ['Why AI reviews failed', s.aiProblems, (k) => PROBLEMS[k] ?? k],
    ['Files by language', s.languages, (k) => LANGUAGES[k as Language]?.label ?? k],
  ];
  const shown = counts.filter(([, c]) => Object.keys(c).length);
  return (
    <>
      <Figures className="sm:grid-cols-4" items={[
        ['People', s.people, `${s.newPeople} new in the last 7 days`], ['Active people', s.activePeople, 'submitted code in the last 30 days'],
        ['Reviews', s.reviews, `${s.reviewStatus.failed ?? 0} could not finish`], ['Teams', s.teams, `and ${s.classes} ${s.classes === 1 ? 'class' : 'classes'}`],
      ]} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Days days={s.days} />
        <section className="panel flex flex-col">
          <h2 className="font-semibold">Needs a look</h2>
          {look.length ? <ol className="mt-3 flex flex-col gap-4 text-sm">{look.map(([what, more], i) => <li key={what} className="flex items-start gap-3.5"><Tent n={i + 1} className="text-base" /><span><span className="block font-semibold">{what}</span><span className="text-muted">{more}</span></span></li>)}</ol> : <p className="mt-3 flex items-center gap-2.5 font-medium text-good"><Check className="size-5" aria-hidden="true" />Nothing right now</p>}
          <h2 className="mt-6 border-t-2 border-ink pt-3 font-semibold">Services</h2>
          <ul className="mt-2 divide-y divide-line text-sm">
            {[['AI reviews', services.ai, 'On', 'Off'], ['Emails', services.mail, 'On', 'Off'], ['GitHub limit', services.githubToken, '5,000 requests an hour', '60 requests an hour']].map(([name, on, yes, no]) => (
              <li key={String(name)} className="flex justify-between gap-4 py-2.5"><span>{name}</span><span className={`text-right ${on ? 'font-medium text-good' : 'text-muted'}`}>{on ? yes : no}</span></li>
            ))}
            <li className="py-2.5"><span className="flex justify-between gap-4"><span>Database</span><span className="text-right text-muted">{Math.round(s.databaseBytes / 1024 / 1024)} of 500 MB</span></span><span role="meter" aria-label="Database used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(full * 100)} className="mt-2 block h-2 bg-sunken"><span className={`block h-full ${full > 0.8 ? 'bg-danger' : 'bg-data'}`} style={{ width: `${Math.min(100, Math.max(1, full * 100))}%` }} /></span></li>
          </ul>
        </section>
      </div>
      {shown.length > 0 && <section aria-label="Counted" className="panel grid gap-x-10 gap-y-8 md:grid-cols-2 min-[1500px]:auto-cols-fr min-[1500px]:grid-flow-col min-[1500px]:grid-cols-none">{shown.map(([title, c, name]) => <Counts key={title} title={title} counts={c} name={name} />)}</section>}
    </>
  );
}

function Counts({ title, counts, name }: { title: string; counts: Record<string, number>; name: (key: string) => string }) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return (
    <div className="min-w-0">
      <h2 className="font-semibold">{title}</h2>
      {(
        <ul className="mt-3 flex flex-col gap-3 text-sm">
          {rows.map(([key, n]) => (
            <li key={key}>
              <span className="flex justify-between gap-3"><span>{name(key)}</span><span className="tabular-nums">{n}</span></span>
              <span aria-hidden="true" className="mt-1 block h-2 rounded-r bg-data" style={{ width: `${Math.max(1, (n / rows[0][1]) * 100)}%` }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Days({ days }: { days: AdminStats['days'] }) {
  const [at, setAt] = useState<number | null>(null);
  const most = Math.max(1, ...days.map((d) => d.reviews));
  const total = days.reduce((n, d) => n + d.reviews, 0);
  const count = (n: number) => `${n} ${n === 1 ? 'review' : 'reviews'}`;
  return (
    <section className="panel flex flex-col">
      <div className="flex flex-wrap justify-between gap-x-4">
        <h2 className="font-semibold">Reviews per day</h2>
        <p className="text-sm text-muted">{at === null ? `${count(total)} in 30 days${total ? `, at most ${most} a day` : ''}` : `${day(days[at].day)}: ${count(days[at].reviews)}`}</p>
      </div>
      <div aria-hidden="true" className="relative mt-4 flex min-h-56 flex-1 items-stretch border-b-2 border-ink bg-[linear-gradient(rgb(var(--line))_1px,transparent_1px)] bg-[length:100%_25%]" onMouseLeave={() => setAt(null)}>
        {!total && <p className="absolute inset-0 grid place-content-center"><span className="bg-panel px-3 text-muted">No reviews in these 30 days</span></p>}
        {days.map((d, i) => (
          <div key={d.day} className="flex flex-1 items-end px-px" onMouseEnter={() => setAt(i)}>
            {d.reviews > 0 && <div className={`w-full rounded-t bg-data ${at !== null && at !== i ? 'opacity-40' : ''}`} style={{ height: `${Math.max(3, (d.reviews / most) * 100)}%` }} />}
          </div>
        ))}
      </div>
      <p aria-hidden="true" className="mt-1.5 flex justify-between text-sm text-muted"><span>{day(days[0].day)}</span><span>{day(days[days.length - 1].day)}</span></p>
      <details className="mt-2 text-sm">
        <summary className="min-h-11 cursor-pointer py-3">Show as a table</summary>
        <table className="w-full max-w-sm">
          <thead><tr><th scope="col" className="py-1 text-left font-medium">Day (UTC)</th><th scope="col" className="py-1 text-right font-medium">Reviews</th></tr></thead>
          <tbody>{days.filter((d) => d.reviews).map((d) => <tr key={d.day}><td className="py-1">{day(d.day)}</td><td className="py-1 text-right tabular-nums">{d.reviews}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  );
}

const WARNINGS = {
  suspend: 'They will be locked out of CodeVerity. Their reviews are kept.',
  admin: 'They will see everybody’s email address, and can suspend people and make other admins.',
};

function Accounts({ myId }: { myId: string }) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState({ search: '', page: 1 });
  const [round, setRound] = useState(0);
  const [data, setData] = useState<People | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sure, setSure] = useState<{ person: AdminPerson; change: PersonChange; warning: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [plans, setPlans] = useState<Record<string, Plan>>({});
  useEffect(() => { getPlans().then(setPlans, () => {}); }, []);
  async function givePlan(id: string, plan: Plan) {
    setBusy(true);
    try { await setPlan(id, plan); setPlans({ ...plans, [id]: plan }); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  useEffect(() => {
    let current = true;
    getPeople(asked.search, asked.page).then((d) => { if (current) { setData(d); setError(null); } }, (e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [asked, round]);

  async function change(person: AdminPerson, what: PersonChange) {
    setBusy(true);
    try {
      await changePerson(person.id, what);
      setSure(null);
      setRound((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <section className="panel flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Accounts {data && <span className="tabular-nums text-muted">({data.total})</span>}</h2>
          <p className="mt-1 text-sm text-muted">Admins see accounts and figures, never anybody&apos;s code.</p>
        </div>
        <form className="flex w-full gap-2 sm:w-96" onSubmit={(e) => { e.preventDefault(); setAsked({ search: typed.trim(), page: 1 }); }}>
          <input type="search" aria-label="Search by name or email" placeholder="Name or email" className="input" maxLength={100} value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button type="submit" className="btn-quiet">Search</button>
        </form>
      </div>
      {error && <Message kind="error">{error}</Message>}
      {data && !data.people.length && <Empty wide art="people" title="Nobody matches that">Try a part of the name or the email address.</Empty>}
      {data && data.people.length > 0 && (
        <ul className="divide-y divide-line border-y border-line text-sm">
          {data.people.map((p) => (
            <li key={p.id} className="flex flex-col gap-3 py-3">
              <div className="grid items-center gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,1fr)_auto] xl:grid-cols-[minmax(0,1fr)_10rem_12rem_6rem_24rem]">
                <div className="flex min-w-0 items-center gap-3">
                  <Initials name={p.fullName} me={p.id === myId} />
                  <div className="min-w-0">
                  <p className="break-words font-medium">{p.fullName || 'No name'}{p.role === 'admin' && <span className="text-good"> · Admin</span>}{p.suspended && <span className="text-danger"> · Suspended</span>}</p>
                  <p className="break-all text-muted">{p.email}</p>
                  </div>
                </div>
                <p><span className="text-muted">Joined</span> {date(p.createdAt)}</p>
                <p><span className="text-muted">Last sign-in</span> {date(p.lastSeen)}</p>
                <p><span className="text-muted">Reviews</span> {p.reviews}</p>
                <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                  <select aria-label={`Plan of ${p.fullName || p.email}`} className="input !w-auto" disabled={busy} value={plans[p.id] ?? 'free'} onChange={(e) => givePlan(p.id, e.target.value as Plan)}>{(Object.keys(PLANS) as Plan[]).map((x) => <option key={x} value={x}>{PLANS[x]}</option>)}</select>
                  {p.id === myId ? <span className="text-muted">You</span> : <>
                    <button type="button" className="btn-quiet" disabled={busy} onClick={() => (p.role === 'admin' ? change(p, { role: 'user' }) : setSure({ person: p, change: { role: 'admin' }, warning: WARNINGS.admin }))}>{p.role === 'admin' ? 'Remove admin' : 'Make admin'}</button>
                    <button type="button" className="btn-quiet" disabled={busy} onClick={() => (p.suspended ? change(p, { suspended: false }) : setSure({ person: p, change: { suspended: true }, warning: WARNINGS.suspend }))}>{p.suspended ? 'Let back in' : 'Suspend'}</button>
                  </>}
                </div>
              </div>
              {sure?.person.id === p.id && (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-sunken p-3">
                  <p className="flex-1">{sure.warning}</p>
                  <button type="button" className="btn-primary" disabled={busy} onClick={() => change(p, sure.change)}>{'role' in sure.change ? 'Make admin' : 'Suspend'}</button>
                  <button type="button" className="btn-quiet" onClick={() => setSure(null)}>Cancel</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <button type="button" className="btn-quiet" disabled={asked.page <= 1} onClick={() => setAsked({ ...asked, page: asked.page - 1 })}>Previous</button>
          <span>Page {asked.page} of {pages}</span>
          <button type="button" className="btn-quiet" disabled={asked.page >= pages} onClick={() => setAsked({ ...asked, page: asked.page + 1 })}>Next</button>
        </div>
      )}
    </section>
  );
}
