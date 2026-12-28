'use client';

import { GraduationCap, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import Link from '@/components/Link';
import { Initials } from '@/components/ui';
import { formatDate, getTeam, getTeamWork, type Team, type TeamSummary, type TeamWork } from '@/lib/api';
import { peopleCount, scoreColour } from '@/lib/report';

type Line = { what: string; more: string; score?: number | null };
// The one thing worth knowing before opening it.
function news(team: Team, work: TeamWork, me: string): Line {
  if (team.kind === 'team') {
    const r = work.reviews?.[0];
    return r ? { what: r.project.name, more: `Newest review, ${formatDate(r.createdAt)}`, score: r.score } : { what: 'No shared reviews yet', more: 'Choose this team when you check code' };
  }
  const now = Date.now();
  const open = team.assignments.filter((a) => a.dueAt && Date.parse(a.dueAt) > now).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!))[0];
  const a = open ?? team.assignments[0];
  if (!a) return { what: 'No assignments yet', more: team.ownerId === me ? 'Write the first one inside' : 'Your teacher has not set one' };
  const handed = work.submissions?.filter((s) => s.assignmentId === a.id) ?? [];
  const teaches = team.role === 'owner' || team.role === 'admin';
  const state = teaches ? `${handed.length} of ${team.members.filter((m) => m.id !== team.ownerId).length} handed in` : handed.some((s) => s.userId === me) ? 'You handed it in' : 'Not handed in yet';
  return { what: a.title, more: [state, a.dueAt && `${open ? 'due' : 'was due'} ${formatDate(a.dueAt)}`].filter(Boolean).join(', ') };
}

export function TeamCard({ t, me }: { t: TeamSummary; me: string }) {
  const [data, setData] = useState<{ team: Team; work: TeamWork } | null>(null);
  // Without it the card still opens the team.
  useEffect(() => { Promise.all([getTeam(t.id), getTeamWork(t.id)]).then(([team, work]) => setData({ team, work }), () => {}); }, [t.id]);
  const Icon = t.kind === 'class' ? GraduationCap : Users;
  const line = data && news(data.team, data.work, me);
  return (
    <Link href={`/teams/${t.id}`} className="panel group flex h-full min-w-0 flex-col gap-4 border-2 border-transparent hover:border-ink">
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0"><span className="block break-words font-head text-2xl font-bold leading-tight">{t.name}</span><span className="mt-1 block text-sm text-muted">{t.kind === 'class' ? 'Class' : 'Team'} · {peopleCount(t.members)}{t.ownerId === me && (t.kind === 'class' ? ' · you teach it' : ' · yours')}</span></span>
        <Icon className="size-6 shrink-0 text-muted group-hover:text-ink" aria-hidden="true" />
      </span>
      <span className="flex min-h-9 -space-x-2">{data?.team.members.slice(0, 6).map((m) => <Initials key={m.id} name={m.name} me={m.id === me} className="size-9 border-2 border-panel text-sm" />)}{data && data.team.members.length > 6 && <span className="self-center pl-4 text-sm text-muted">and {data.team.members.length - 6} more</span>}</span>
      <span className="mt-auto flex min-h-[4.25rem] items-center justify-between gap-3 border-t border-line pt-3 text-sm">
        {line && <><span className="min-w-0"><span className="block break-words font-medium">{line.what}</span><span className="block text-muted">{line.more}</span></span>{typeof line.score === 'number' && <b className={`font-head text-3xl font-bold tabular-nums ${scoreColour(line.score)}`}>{line.score}</b>}</>}
      </span>
    </Link>
  );
}
