'use client';

import { Trash2 } from 'lucide-react';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CopyButton, useAsk } from '@/components/review/shared';
import { Ahead, Empty, Initials, Message } from '@/components/ui';
import { addRule, deleteTeam, formatDate, newJoinCode, openRoom, removeMember, removeRoom, removeRule, renameTeam, setOnBoard, STATUS_TEXT, type Team, type TeamWork } from '@/lib/api';
import { scoreColour } from '@/lib/report';

export type PanelProps = { team: Team; me: string; reload: () => Promise<void> };
export const named = (name: string) => name || 'Someone without a name';

// A small button that asks once more before it does something that cannot be undone.
export function Sure({ label, question, yes, icon, onYes }: { label: string; question: string; yes: string; icon?: boolean; onYes: () => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAsk();
  if (!asking) {
    return icon
      ? <button type="button" aria-label={label} className="grid size-11 shrink-0 place-items-center rounded-lg text-muted hover:text-danger" onClick={() => setAsking(true)}><Trash2 className="size-4" aria-hidden="true" /></button>
      : <button type="button" className="btn-quiet" onClick={() => setAsking(true)}>{label}</button>;
  }
  return (
    <span role="group" aria-label={label} className="flex flex-wrap items-center gap-2 text-sm">
      <span>{error ?? question}</span>
      <button type="button" className="btn-quiet !text-danger" disabled={busy} onClick={() => run(async () => { await onYes(); setAsking(false); })}>{yes}</button>
      <button type="button" autoFocus className="btn-quiet" disabled={busy} onClick={() => setAsking(false)}>Keep</button>
    </span>
  );
}

export function TeamReviews({ work }: { work: TeamWork }) {
  const [limit, setLimit] = useState(12);
  const reviews = work.reviews!;
  const few = reviews.length > 0 && reviews.length < 4;
  return (
    <>
    <section aria-labelledby="work" className={`panel flex min-w-0 flex-col ${few ? '' : 'flex-1'}`}>
      <h2 id="work" className="font-semibold">Shared reviews</h2>
      {!reviews.length && <Empty wide art="review" title="No shared reviews yet">Start a review and choose this team under “Who can see it”.</Empty>}
      <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">
        {reviews.slice(0, limit).map((r) => (
          <li key={r.id}>
            <Link href={`/reviews/${r.id}`} className="-mx-2 grid gap-1 rounded-lg px-2 py-3 hover:bg-sunken md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_6rem] md:items-center md:gap-4">
              <span className="min-w-0"><span className="block break-words font-medium">{r.project.name}</span><span className="block text-sm text-muted">{named(r.author.name)} · {formatDate(r.createdAt)}</span></span>
              <span className="line-clamp-2 min-w-0 break-all font-mono text-sm text-muted">{r.files.map((f) => f.fileName).join(', ')}</span>
              {r.score === null ? <span className="text-sm text-muted">{STATUS_TEXT[r.status]}</span> : <span className="text-sm"><b className={`text-lg font-semibold tabular-nums ${scoreColour(r.score)}`}>{r.score}</b><span className="text-muted"> / 100</span></span>}
            </Link>
          </li>
        ))}
      </ul>
      {reviews.length > limit && <button type="button" className="btn-quiet mt-3" onClick={() => setLimit(limit + 20)}>Show more</button>}
    </section>
    {few && <Ahead wide art="review" title="Get more out of a shared review" steps={['Open one and comment on a line, so the author is told', 'Write a rule, and the next AI review looks for it', 'Open a live room and fix a finding together']} />}
    </>
  );
}

export function Rooms({ team, reload }: PanelProps) {
  const router = useRouter();
  const [name, setName] = useState('');
  const { busy, error, run } = useAsk();
  const manages = team.role === 'owner' || team.role === 'admin' || (team.kind === 'team' && team.role !== 'viewer');
  return (
    <section aria-labelledby="rooms" className="panel min-w-0">
      <h2 id="rooms" className="font-semibold">Live rooms</h2>
      <p className="mt-1 text-sm text-muted">Edit the same code at the same time and see each other&apos;s cursors.{team.kind === 'class' && ' The whole class can see and change what is in a room.'}</p>
      <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">
        {team.rooms.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-x-3">
            <Link href={`/teams/${team.id}/live/${r.id}`} className="-ml-2 min-w-0 flex-1 basis-48 rounded-lg px-2 py-3 hover:bg-sunken"><span className="block break-words font-medium">{r.name}</span><span className={`block text-sm ${r.people ? 'font-medium text-good' : 'text-muted'}`}>{r.people ? `${r.people} in it now` : `Last changed ${formatDate(r.updatedAt)}`}</span></Link>
            {manages && <Sure icon label={`Delete the room ${r.name}`} question="Delete its code for good?" yes="Delete" onYes={async () => { await removeRoom(team.id, r.id); await reload(); }} />}
          </li>
        ))}
      </ul>
      {manages ? (
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => router.push(`/teams/${team.id}/live/${await openRoom(team.id, name, null)}`)); }}>
          <input aria-label="Name of the new room" placeholder="Name of the new room" className="input min-w-0 flex-1 basis-48" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn-quiet" disabled={busy}>Open a room</button>
        </form>
      ) : !team.rooms.length && <p className="mt-3 text-muted">Your teacher has not opened a room.</p>}
      {error && <div className="mt-3"><Message kind="error">{error}</Message></div>}
    </section>
  );
}

export function Board({ team, me, work, reload }: PanelProps & { work: TeamWork }) {
  const { busy, error, run } = useAsk();
  const { people, others, days } = work.board;
  return (
    <section aria-labelledby="board" className="panel min-w-0 flex-1">
      <h2 id="board" className="font-semibold">Most improved</h2>
      <p className="mt-1 text-sm text-muted">The last {days} days. You get points when a new version of your code has fewer problems than the one before, however good it was to begin with.</p>
      <ol className="mt-3 divide-y divide-line border-t border-line empty:hidden">
        {people.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2.5">
            <span className="w-6 shrink-0 text-right tabular-nums text-muted">{1 + people.filter((x) => x.points > p.points).length}</span>
            <span className="min-w-0 flex-1"><span className="block break-words font-medium">{named(p.name)}{p.id === me && ' (you)'}</span><span className="block text-sm text-muted">{p.versions ? `${p.fixed} fixed in ${p.versions} new ${p.versions === 1 ? 'version' : 'versions'}` : 'No new versions yet'}</span></span>
            <b className="tabular-nums font-semibold">{p.points}</b>
          </li>
        ))}
      </ol>
      {others > 0 && (people.length ? <p className="mt-3 text-sm text-muted">{others} {others === 1 ? 'person does' : 'people do'} not take part.</p> : <Empty art="people" title="Nobody takes part yet">Tick the box to be the first on this list.</Empty>)}
      <label className="mt-3 flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 shrink-0 accent-[rgb(var(--accent))]" checked={team.onBoard} disabled={busy} onChange={(e) => { const on = e.target.checked; void run(async () => { await setOnBoard(team.id, on); await reload(); }); }} />
        Show me on this list
      </label>
      <details className="text-sm text-muted">
        <summary className="min-h-11 cursor-pointer py-2.5 font-medium">How points work</summary>
        <p>A fixed problem gives 10 points if it was critical, 6 if high, 3 if medium and 1 if low. A new problem takes the same away, so putting a mistake back and fixing it again earns nothing. Only the automatic checks count, and only work in {team.kind === 'class' ? 'this class' : 'this team'}. Somebody determined can still trick it, so use it for fun and not for marks.</p>
      </details>
      {error && <Message kind="error">{error}</Message>}
    </section>
  );
}

export function Rules({ team, reload }: PanelProps) {
  const [text, setText] = useState('');
  const { busy, error, run } = useAsk();
  const owner = team.role === 'owner' || team.role === 'admin';
  return (
    <section aria-labelledby="rules" className="panel min-w-0">
      <h2 id="rules" className="font-semibold">Rules</h2>
      <p className="mt-1 text-sm text-muted">Written in plain words. The AI review looks for code that breaks them, and has to point at the line.{!owner && !team.rules.length && ' There are none yet.'}</p>
      <ul className="mt-3 divide-y divide-line border-t border-line empty:hidden">
        {team.rules.map((r) => (
          <li key={r.id} className="flex items-center gap-2 py-1.5">
            <span className="min-w-0 flex-1 break-words py-1.5">{r.text}</span>
            {owner && <Sure icon label={`Delete the rule ${r.text}`} question="Delete this rule?" yes="Delete" onYes={async () => { await removeRule(team.id, r.id); await reload(); }} />}
          </li>
        ))}
      </ul>
      {owner && (
        <form className="mt-4 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await addRule(team.id, text); setText(''); await reload(); }); }}>
          <input aria-label="New rule" placeholder={team.kind === 'class' ? 'For example: do not use recursion' : 'For example: every function has a comment'} className="input min-w-0 flex-1 basis-48" required minLength={5} maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn-quiet" disabled={busy}>Add the rule</button>
        </form>
      )}
      {error && <div className="mt-3"><Message kind="error">{error}</Message></div>}
    </section>
  );
}

export function People({ team, me, reload }: PanelProps) {
  const router = useRouter();
  const { busy, error, run } = useAsk();
  const [renaming, setRenaming] = useState<string | null>(null);
  const owner = team.role === 'owner';
  const leads = owner || team.role === 'admin';
  const isClass = team.kind === 'class';
  const link = `${window.location.origin}/join/${team.joinCode}`;
  return (
    <section aria-labelledby="people" className="panel flex min-w-0 flex-col gap-4">
      <h2 id="people" className="font-semibold">People <span className="tabular-nums text-muted">({team.members.length})</span></h2>
      {team.joinCode && (
        <div>
          <p className="mb-1.5 text-sm font-medium">Invitation link</p>
          <div className="flex flex-wrap gap-2"><input readOnly aria-label="Invitation link" className="input min-w-0 flex-1 basis-48 font-mono" value={link} onFocus={(e) => e.target.select()} /><CopyButton key={link} text={link} /></div>
          <p className="mt-1.5 text-sm text-muted">Anybody with this link can join. <button type="button" className="link min-h-11 sm:min-h-0" disabled={busy} onClick={() => run(async () => { await newJoinCode(team.id); await reload(); })}>Make a new link</button> to stop the old one from working.</p>
        </div>
      )}
      <ul className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
        {team.members.map((m) => (
          <li key={m.id} className="flex min-h-12 flex-wrap items-center gap-2 py-1">
            <Initials name={m.name} me={m.id === me} /><span className="min-w-0 flex-1 break-words">{named(m.name)}{m.id === me && ' (you)'}{m.id === team.ownerId && <span className="text-sm text-muted"> · {isClass ? 'teacher' : 'owner'}</span>}</span>
            {leads && m.id !== me && m.id !== team.ownerId && <Sure icon label={`Remove ${named(m.name)}`} question="Remove from the group?" yes="Remove" onYes={async () => { await removeMember(team.id, m.id); await reload(); }} />}
          </li>
        ))}
      </ul>
      {error && <Message kind="error">{error}</Message>}
      {renaming !== null && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { await renameTeam(team.id, renaming); setRenaming(null); await reload(); }); }}>
          <input aria-label="New name" autoFocus className="input min-w-0 flex-1 basis-48" required maxLength={80} value={renaming} onChange={(e) => setRenaming(e.target.value)} />
          <button type="submit" className="btn-primary" disabled={busy}>Save</button>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {leads && renaming === null && <button type="button" className="btn-quiet" onClick={() => setRenaming(team.name)}>Rename</button>}
        {owner
          ? <Sure label={isClass ? 'Delete the class' : 'Delete the team'} question={`Its rules, rooms${isClass ? ' and assignments' : ''} are lost. Everybody keeps their own reviews.`} yes="Delete" onYes={async () => { await deleteTeam(team.id); router.replace('/teams'); }} />
          : <Sure label={isClass ? 'Leave the class' : 'Leave the team'} question="What you shared stays visible here. You keep your own reviews." yes="Leave" onYes={async () => { await removeMember(team.id, me); router.replace('/teams'); }} />}
      </div>
    </section>
  );
}
