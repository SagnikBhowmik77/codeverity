'use client';

import { Plus } from 'lucide-react';
import Link from '@/components/Link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { Classroom } from '@/components/team/Classroom';
import { Alike, Lessons, Shares, Tour } from '@/components/team/Insight';
import { Decisions, FromGoogle, leads, Log, Roles, RuleFinder } from '@/components/team/Manage';
import { MarkingPage, MayNeedHelp, SentMarks } from '@/components/team/Marking';
import { Board, People, Rooms, Rules, TeamReviews } from '@/components/team/Panels';
import { Ahead, Empty, Figures, Initials, Loading, Message } from '@/components/ui';
import { getTeam, getTeamWork, type Team, type TeamWork } from '@/lib/api';
import { peopleCount } from '@/lib/report';

const TEAM_TABS = { work: 'Work', shares: 'Who wrote what', decisions: 'Decisions', tour: 'Tour', manage: 'Roles and history' };
const TEACHER_TABS = { work: 'Work', marking: 'Marking', help: 'Who may need help', lessons: 'What to teach', alike: 'Alike work', manage: 'Roles and history' };

// Where the group stands, counted from what is on this page.
function Standing({ team, work, me }: { team: Team; work: TeamWork; me: string }) {
  if (team.kind === 'team') {
    const scores = (work.reviews ?? []).filter((r) => r.score !== null).map((r) => r.score!);
    return <Figures items={[['Shared reviews', work.reviews?.length ?? 0], ['Average score', scores.length ? Math.round(scores.reduce((n, x) => n + x, 0) / scores.length) : '–', scores.length ? 'out of 100, of the shared reviews' : 'nothing checked yet'], ['Rules', team.rules.length, 'the AI review looks for'], ['Live rooms', team.rooms.length, `${team.rooms.reduce((n, r) => n + (r.people ?? 0), 0)} in them now`]]} className="lg:grid-cols-4" />;
  }
  const all = work.submissions ?? [];
  const next = team.assignments.filter((a) => a.dueAt && Date.parse(a.dueAt) > Date.now()).sort((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!))[0];
  const due: [string, string, string] = ['Next due', next ? new Date(next.dueAt!).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '–', next ? next.title : 'nothing is due'];
  if (!leads(team)) return <Figures items={[['Assignments', team.assignments.length], ['You handed in', team.assignments.filter((a) => all.some((s) => s.assignmentId === a.id && s.userId === me)).length, `of ${team.assignments.length}`], due]} />;
  const students = team.members.filter((m) => m.id !== team.ownerId).length;
  const late = team.assignments.filter((a) => a.dueAt && Date.parse(a.dueAt) < Date.now()).reduce((n, a) => n + Math.max(0, students - all.filter((s) => s.assignmentId === a.id).length), 0);
  return <Figures items={[['Students', students], ['Handed in', all.length, `of ${students * team.assignments.length} for all assignments`], ['Missing', late, 'after the last day'], due]} className="lg:grid-cols-4" />;
}

export default function TeamPage() {
  const [tab, setTab] = useState('work');
  useEffect(() => { const t = new URLSearchParams(window.location.search).get('tab'); if (t) setTab(t); }, []);
  const { id } = useParams<{ id: string }>();
  const { me } = useMe();
  const [data, setData] = useState<{ team: Team; work: TeamWork } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const [team, work] = await Promise.all([getTeam(id), getTeamWork(id)]);
      setData({ team, work });
      setError(null);
    } catch (err) { setError((err as Error).message); }
  }, [id]);
  useEffect(() => { void reload(); }, [reload]);

  if (!data) return error ? <section role="alert" className="panel flex flex-1"><Empty wide art="team" title="This team does not open" action={<Link href="/teams" className="btn-primary">Your teams</Link>}>{error}</Empty></section> : <Loading>Loading…</Loading>;
  const { team, work } = data;
  const props = { team, me: me.id, reload };
  const tabs: Record<string, string> = team.kind === 'team' ? TEAM_TABS : leads(team) ? TEACHER_TABS : {};
  const shown = tab in tabs ? tab : 'work';
  return (
    <div className="flex flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="break-words text-4xl font-bold">{team.name}</h1><p className="mt-1 text-muted">{team.kind === 'class' ? 'Class' : 'Team'} · {peopleCount(team.members.length)}</p></div>
        {team.kind === 'class' && leads(team) && <div className="flex -space-x-2">{team.members.slice(0, 8).map((m) => <Initials key={m.id} name={m.name} me={m.id === me.id} className="size-10 border-2 border-page text-base" />)}</div>}
        {team.kind === 'team' && team.role !== 'viewer' && <Link href={`/new?team=${team.id}`} className="btn-primary"><Plus className="size-4" aria-hidden="true" />New review for the team</Link>}
      </div>
      {Object.keys(tabs).length > 0 && (
        <nav aria-label={team.name} className="tabs">
          {Object.entries(tabs).map(([t, label]) => <button key={t} type="button" aria-current={shown === t ? 'page' : undefined} onClick={() => { setTab(t); window.history.replaceState(null, '', t === 'work' ? `/teams/${id}` : `/teams/${id}?tab=${t}`); }} className="tab">{label}</button>)}
        </nav>
      )}
      {error && <Message kind="error">{error}</Message>}
      {shown === 'shares' && <Shares team={team} />}
      {shown === 'decisions' && <Decisions {...props} />}
      {shown === 'tour' && <Tour team={team} />}
      {shown === 'marking' && <MarkingPage team={team} work={work} />}
      {shown === 'help' && <MayNeedHelp team={team} />}
      {shown === 'lessons' && <Lessons team={team} />}
      {shown === 'alike' && <Alike team={team} />}
      {shown === 'manage' && <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-2"><Roles {...props} /><Log team={team} /></div>}
      {shown === 'manage' && team.members.length < 8 && <Ahead wide art="people" title={team.kind === 'class' ? 'Teaching together' : 'Sharing the work'} steps={team.kind === 'class' ? ['Send a colleague the invitation link on the first tab', 'Make them second teacher here, so they can set and mark assignments', 'Everything that changes is written down above'] : ['Invite people with the link on the first tab', 'Give each person only the role they need', 'Everything that changes is written down above']} />}
      {shown === 'work' && <Standing team={team} work={work} me={me.id} />}
      {shown === 'work' && <div className="grid flex-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] min-[1800px]:grid-cols-[minmax(0,1fr)_minmax(0,34rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          {team.kind === 'class' ? <><Classroom {...props} work={work} />{!leads(team) && <SentMarks team={team} />}</> : <TeamReviews work={work} />}
          <div className="grid gap-6 lg:grid-cols-2 [&>:last-child:nth-child(odd)]:lg:col-span-2"><Rooms {...props} /><Rules {...props} />{team.kind === 'team' && leads(team) && <RuleFinder {...props} />}{team.kind === 'class' && leads(team) && <FromGoogle {...props} />}</div>
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <People {...props} />
          <Board {...props} work={work} />
        </div>
      </div>}
    </div>
  );
}
