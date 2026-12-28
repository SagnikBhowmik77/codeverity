'use client';

import Link from '@/components/Link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { useAsk } from '@/components/review/shared';
import { Art } from '@/components/art';
import { Empty, Loading, Message } from '@/components/ui';
import { getInvitation, joinTeam } from '@/lib/api';
import { peopleCount } from '@/lib/report';

export default function JoinPage() {
  const { code } = useParams<{ code: string }>();
  const { me } = useMe();
  const router = useRouter();
  const [invitation, setInvitation] = useState<Awaited<ReturnType<typeof getInvitation>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const joining = useAsk();
  useEffect(() => { getInvitation(code).then(setInvitation, (err: Error) => setError(err.message)); }, [code]);

  if (error) return <section role="alert" className="panel flex flex-1"><Empty wide art="offline" title="This invitation does not open" action={<Link href="/teams" className="btn-primary">Your teams</Link>}>{error}</Empty></section>;
  if (!invitation) return <Loading>Opening the invitation…</Loading>;
  const { team, joined } = invitation;
  const isClass = team.kind === 'class';
  return (
    <section className="panel grid flex-1 items-center gap-10 !p-6 lg:grid-cols-2 lg:!p-12">
      <Art name="team" className="mx-auto max-w-[28rem]" />
      <div className="flex max-w-xl flex-col gap-4">
      <div>
        <h1 className="break-words text-4xl font-bold">{team.name}</h1>
        <p className="mt-1 text-muted">{isClass ? 'A class taught by' : 'A team started by'} {team.ownerName || 'someone without a name'} · {peopleCount(team.members)}</p>
      </div>
      {joined ? <><p>You are already in it.</p><div><Link href={`/teams/${joined}`} className="btn-primary">Open it</Link></div></> : (
        <>
          <p>{isClass
            ? 'The teacher will see the code you hand in for this class, with its reports. Other students will not.'
            : 'Everybody in the team will see the projects you share with it. Your other projects stay private.'} The others will see your name{me.fullName && `, ${me.fullName}`}, but not your email address.</p>
          {joining.error && <Message kind="error">{joining.error}</Message>}
          <div><button type="button" className="btn-primary" disabled={joining.busy} onClick={() => joining.run(async () => router.replace(`/teams/${await joinTeam(code)}`))}>Join {team.name}</button></div>
        </>
      )}
      </div>
    </section>
  );
}
