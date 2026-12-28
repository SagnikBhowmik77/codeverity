'use client';

import { GitPullRequest, GraduationCap, ListTodo, MessageSquare, Plus } from 'lucide-react';
import Link from '@/components/Link';
import { useCallback, useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { CopyButton, useAsk } from '@/components/review/shared';
import { Field, Message } from '@/components/ui';
import { formatDate, getTeams, type TeamSummary } from '@/lib/api';
import { API_URL } from '@/lib/shared';
import { addConnection, getConnections, getKeys, makeKey, removeConnection, removeKey, startClassroom, testConnection, type ApiKey, type Connection, type ConnectionKind } from '@/lib/tools';
import { KeyExample } from './Extras';

const Shown = ({ label, text }: { label: string; text: string }) => (
  <div><p className="mb-1.5 text-sm font-medium">{label}</p><div className="flex flex-wrap gap-2"><input readOnly aria-label={label} className="input min-w-0 flex-1 basis-60 font-mono" value={text} onFocus={(e) => e.target.select()} /><CopyButton key={text} text={text} /></div></div>
);

export function ApiKeys() {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<string | null>(null);
  const { busy, error, run } = useAsk();
  useEffect(() => { void run(async () => setKeys(await getKeys())); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return (
    <section className="panel grid flex-1 grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
      <div><h2 className="font-semibold">API keys</h2><p className="mt-1 text-sm text-muted">For the command line, the VS Code extension and your own programs. A key can start and read your reviews, and nothing else. <Link href="/developers" className="link">How to use one</Link></p></div>
      {fresh && <div className="flex flex-col gap-3 rounded-lg border-2 border-ink p-3"><p className="text-sm font-medium">Copy it now. It is not shown again.</p><Shown label="Your new key" text={fresh} /></div>}
      <ul className="divide-y divide-line border-t border-line text-sm empty:hidden">
        {keys?.map((k) => <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span className="min-w-0"><span className="break-words font-medium">{k.name}</span><span className="block font-mono text-muted">{k.start}…</span><span className="block text-muted">{k.usedAt ? `Last used ${formatDate(k.usedAt)}` : 'Never used'}</span></span><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await removeKey(k.id); setKeys(await getKeys()); })}>Remove</button></li>)}
      </ul>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { const made = await makeKey(name); setFresh(made.key); setName(''); setKeys(await getKeys()); }); }}>
        <input aria-label="Name of the new key" placeholder="What is it for? For example: my laptop" className="input min-w-0 flex-1 basis-56" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn-quiet" disabled={busy}>Make a key</button>
      </form>
      {error && <Message kind="error">{error}</Message>}
      </div>
      <KeyExample />
    </section>
  );
}

type Kind = Exclude<ConnectionKind, 'classroom'>;
const KINDS: Record<Kind, { name: string; does: string; how: string }> = {
  slack: { name: 'Slack', does: 'Posts each finished review into a channel.', how: 'In Slack, create an app, turn on Incoming Webhooks and add one to a channel. Paste its address.' },
  discord: { name: 'Discord', does: 'Posts each finished review into a channel.', how: 'In Discord, open the settings of the channel, then Integrations, then Webhooks. Create one and copy its address.' },
  msteams: { name: 'Microsoft Teams', does: 'Posts each finished review into a channel.', how: 'In Teams, open Workflows on the channel and choose “Send webhook alerts to a channel”. Copy the address it gives you.' },
  github: { name: 'GitHub', does: 'Opens private repositories, comments on pull requests, and checks new ones on its own.', how: 'On GitHub: Settings, Developer settings, Fine-grained tokens. Choose the one repository, with Contents: read and Pull requests: read and write.' },
  gitlab: { name: 'GitLab', does: 'Comments on merge requests and checks new ones on its own.', how: 'On GitLab: the project’s Settings, Access tokens. Give it the role Reporter or higher and the scope api.' },
  bitbucket: { name: 'Bitbucket', does: 'Comments on pull requests and checks new ones on its own.', how: 'On Bitbucket: Repository settings, Access tokens. Allow reading repositories and writing pull requests.' },
  jira: { name: 'Jira', does: 'Turns a finding into a ticket.', how: 'Make an API token at id.atlassian.com under Security. The project key is the short code in front of each ticket.' },
  linear: { name: 'Linear', does: 'Turns a finding into an issue.', how: 'In Linear: Settings, Security and access, Personal API keys. The team key is the short code in front of each issue.' },
  webhook: { name: 'Your own web hook', does: 'Sends a signed message to your server when a review is done.', how: 'The address of your own server. Each message is signed, so you can check that it comes from here.' },
};
const GROUPS: [string, typeof Plus, Kind[]][] = [['Chat', MessageSquare, ['slack', 'discord', 'msteams']], ['Code', GitPullRequest, ['github', 'gitlab', 'bitbucket']], ['Tickets', ListTodo, ['jira', 'linear']], ['School and your own', GraduationCap, ['webhook']]];
const FORGE = ['github', 'gitlab', 'bitbucket'];
const nameOf = (k: ConnectionKind) => (k === 'classroom' ? 'Google Classroom' : KINDS[k].name);

export function Connections() {
  const { me } = useMe();
  const [data, setData] = useState<Awaited<ReturnType<typeof getConnections>> | null>(null);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [adding, setAdding] = useState<Kind | null>(null);
  const [once, setOnce] = useState<{ kind: Kind; signingKey?: string; hookUrl?: string; hookSecret?: string } | null>(null);
  const [tested, setTested] = useState<string | null>(null);
  const { busy, error, run } = useAsk();
  const load = useCallback(async () => setData(await getConnections()), []);
  useEffect(() => { void run(load); getTeams().then(setTeams, () => {}); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const mine = teams.filter((t) => t.kind === 'team' && t.ownerId === me.id);
  const place = (c: Connection) => (c.teamId ? teams.find((t) => t.id === c.teamId)?.name ?? 'a team' : 'only you');
  return (
    <section className="panel flex flex-col gap-4 xl:col-span-2">
      <div><h2 className="font-semibold">Connected services</h2><p className="mt-1 text-sm text-muted">Keys are stored encrypted and never shown again. You can remove a connection at any time.</p></div>
      {data && !data.ready && <Message kind="warning">Connections are not set up on this server yet. Its owner has to add SECRETS_KEY first.</Message>}
      {error && <Message kind="error">{error}</Message>}
      {once && (once.signingKey || once.hookUrl) && (
        <div className="flex flex-col gap-3 rounded-lg border-2 border-ink p-3">
          <p className="text-sm font-medium">{once.signingKey ? 'Your server needs this key to check the signature. It is not shown again.' : `One more step: add a web hook in ${KINDS[once.kind].name} for pull requests, with this address and secret. The secret is not shown again.`}</p>
          {once.signingKey && <Shown label="Signing key" text={once.signingKey} />}
          {once.hookUrl && <Shown label="Address" text={`${API_URL}${once.hookUrl}`} />}
          {once.hookSecret && <Shown label="Secret" text={once.hookSecret} />}
          {once.hookUrl && <p className="text-sm text-muted">{once.kind === 'github' ? 'Content type: application/json. Events: Pull requests.' : once.kind === 'gitlab' ? 'Trigger: Merge request events.' : 'Triggers: Pull request created and updated.'}{/localhost|127\.0\.0\.1/.test(API_URL) && ' It can only be reached after CodeVerity is online.'}</p>}
        </div>
      )}
      <ul className="grid gap-x-8 border-t border-line text-sm empty:hidden lg:grid-cols-2">
        {data?.connections.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3">
            <span className="min-w-0"><span className="break-words font-medium">{nameOf(c.kind)}</span>{c.name !== nameOf(c.kind) && <span className="break-all text-muted"> {c.name}</span>}<span className="block text-muted">For {place(c)}{c.settings.comment && ', comments'}{c.settings.auto && ', checks new ones'}</span>
              {tested === c.id ? <span className="block font-medium text-good">It works.</span> : c.lastAt && <span className={`block ${c.lastOk ? 'text-muted' : 'text-danger'}`}>{c.lastOk ? `Last used ${formatDate(c.lastAt)}` : c.lastNote}</span>}</span>
            <span className="flex gap-2"><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { setTested(null); try { await testConnection(c.id); setTested(c.id); } finally { await load(); } })}>Test</button><button type="button" className="btn-quiet" disabled={busy} onClick={() => run(async () => { await removeConnection(c.id); await load(); })}>Remove</button></span>
          </li>
        ))}
      </ul>
      {data?.ready && (adding ? <Add key={adding} kind={adding} teams={mine} onCancel={() => setAdding(null)} onAdded={async (o) => { setOnce({ kind: adding, ...o }); setAdding(null); await load(); }} /> : (
        <div className="grid gap-x-8 gap-y-7 md:grid-cols-2 min-[1500px]:grid-cols-4">
          {GROUPS.map(([title, Icon, kinds]) => (
          <div key={title}>
          <h3 className="flex items-center gap-2.5 border-t-2 border-ink pt-3 font-semibold"><Icon className="size-5" aria-hidden="true" />{title}</h3>
          <ul className="mt-2 divide-y divide-line">
          {kinds.map((k) => <li key={k}><button type="button" className="group -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-3 text-left text-sm hover:bg-sunken" onClick={() => { setAdding(k); setOnce(null); }}><span className="min-w-0 flex-1"><span className="block text-base font-medium">{KINDS[k].name}</span><span className="text-muted">{KINDS[k].does}</span></span><Plus className="size-5 shrink-0 text-muted group-hover:text-ink" aria-hidden="true" /></button></li>)}
          {title === 'School and your own' && <li className="flex flex-col gap-1 py-3 text-sm"><span className="text-base font-medium">Google Classroom</span><span className="text-muted">Brings your assignments into a class here. It reads and never changes anything.</span>{data.classroom ? <button type="button" className="link min-h-11 self-start" disabled={busy} onClick={() => run(async () => window.location.assign(await startClassroom()))}>Connect with Google</button> : <span className="text-warn">Not set up on this server yet.</span>}</li>}
          </ul>
          </div>))}
        </div>
      ))}
    </section>
  );
}

function Add({ kind, teams, onAdded, onCancel }: { kind: Kind; teams: TeamSummary[]; onAdded: (once: { signingKey?: string; hookUrl?: string; hookSecret?: string }) => Promise<void>; onCancel: () => void }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [comment, setComment] = useState(true);
  const [auto, setAuto] = useState(true);
  const [teamId, setTeamId] = useState('');
  const { busy, error, run } = useAsk();
  const forge = FORGE.includes(kind);
  const field = (name: string, label: string, props: Partial<React.ComponentProps<typeof Field>> = {}) => <Field label={label} required autoComplete="off" spellCheck={false} value={form[name] ?? ''} onChange={(e) => setForm({ ...form, [name]: e.target.value })} {...props} />;
  const save = () => run(async () => {
    const trimmed = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim()]));
    const { once } = await addConnection({ kind, ...trimmed, ...(forge ? { comment, auto } : { teamId: teamId || null }) });
    await onAdded(once);
  });
  return (
    <form className="flex flex-col gap-4 rounded-lg border border-line p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div><h3 className="font-semibold">Connect {KINDS[kind].name}</h3><p className="mt-1 max-w-[90ch] text-sm text-muted">{KINDS[kind].how}</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        {forge && field('repo', 'Repository', { placeholder: 'owner/name' })}
        {kind === 'jira' && <>{field('site', 'Site', { placeholder: 'yourteam.atlassian.net' })}{field('project', 'Project key', { placeholder: 'ABC' })}{field('email', 'Email of your Jira account', { type: 'email' })}</>}
        {kind === 'linear' && field('team', 'Team key', { placeholder: 'ENG' })}
        {forge || kind === 'jira' || kind === 'linear' ? field('token', 'Key', { type: 'password', autoComplete: 'new-password' }) : field('url', 'Address', { type: 'url', placeholder: 'https://' })}
        {!forge && teams.length > 0 && <label className="flex flex-col gap-1.5 text-sm font-medium">For<select className="input font-normal" value={teamId} onChange={(e) => setTeamId(e.target.value)}><option value="">My own reviews</option>{teams.map((t) => <option key={t.id} value={t.id}>The team {t.name}</option>)}</select></label>}
      </div>
      {forge && ([[comment, setComment, 'Write the result into the pull request', 'Everybody who can see the pull request can read it.'], [auto, setAuto, 'Check new pull requests on its own', 'Each check uses one of your daily AI requests.']] as const).map(([on, set, label, hint]) => <label key={label} className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={on} onChange={(e) => set(e.target.checked)} /><span><span className="font-medium">{label}</span><span className="block text-muted">{hint}</span></span></label>)}
      {error && <Message kind="error">{error}</Message>}
      <div className="flex gap-2"><button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Checking…' : 'Connect'}</button><button type="button" className="btn-quiet" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}
