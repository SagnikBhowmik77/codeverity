'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { TeamCard } from '@/components/team/TeamCard';
import { useAsk } from '@/components/review/shared';
import { Ahead, Empty, Field, Loading, Message, Submit } from '@/components/ui';
import { createTeam, getTeams, type TeamKind, type TeamSummary } from '@/lib/api';

const KINDS: Record<TeamKind, [string, string]> = {
  team: ['A team', 'Everybody sees the shared projects, comments on them and adds versions.'],
  class: ['A class', 'You are the teacher. You set assignments and see all submissions. Students see only their own.'],
};

export default function TeamsPage() {
  const { me } = useMe();
  const router = useRouter();
  const [teams, setTeams] = useState<TeamSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TeamKind>('team');
  const [code, setCode] = useState('');
  const making = useAsk();
  useEffect(() => { getTeams().then(setTeams, (err: Error) => setError(err.message)); }, []);

  return (
    <div className="flex flex-1 flex-col gap-6">
      <h1 className="text-4xl font-bold">Teams and classes</h1>
      {error && <Message kind="error">{error}</Message>}
      <div className="grid flex-1 grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)]">
        <section aria-label="Yours" className="flex h-full min-w-0 flex-col gap-6">
          {!teams && !error && <Loading>Loading your teams…</Loading>}
          {teams?.length === 0 && (
            <div className="panel flex flex-1"><Empty wide art="team" title="You are not in a team yet">Start one here, or open the invitation somebody sent you.</Empty></div>
          )}
          <ul className="grid gap-6 empty:hidden sm:grid-cols-2 min-[1700px]:grid-cols-3">{teams?.map((t) => <li key={t.id} className="min-w-0"><TeamCard t={t} me={me.id} /></li>)}</ul>
          {teams && teams.length > 0 && teams.length < 7 && <Ahead art="team" title="Better together" wide steps={['Send people the invitation link on the page of the team', 'Choose the team when you check code, so everybody sees the review', 'Comment on findings, or open a live room and fix them together']} />}
        </section>
        <div className="flex flex-col gap-6">
          <form className="panel flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void making.run(async () => router.push(`/teams/${await createTeam(name, kind)}`)); }}>
            <h2 className="font-semibold">Start a new one</h2>
            <fieldset className="flex flex-col gap-1">
              <legend className="sr-only">Kind</legend>
              {(Object.keys(KINDS) as TeamKind[]).map((k) => (
                <label key={k} className="flex min-h-11 items-start gap-3 py-1.5 text-sm">
                  <input type="radio" name="kind" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={kind === k} onChange={() => setKind(k)} />
                  <span><span className="font-medium">{KINDS[k][0]}</span><span className="block text-muted">{KINDS[k][1]}</span></span>
                </label>
              ))}
            </fieldset>
            <Field label="Name" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            {making.error && <Message kind="error">{making.error}</Message>}
            <div><Submit busy={making.busy}>Create</Submit></div>
          </form>
          <form className="panel flex flex-1 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); router.push(`/join/${encodeURIComponent(code.trim().split('/').pop()!)}`); }}>
            <h2 className="font-semibold">Join one</h2>
            <Field label="Invitation link or code" required value={code} onChange={(e) => setCode(e.target.value)} />
            <div><button type="submit" className="btn-quiet">Look at the invitation</button></div>
          </form>
        </div>
      </div>
    </div>
  );
}
