'use client';

import Editor, { type Monaco } from '@monaco-editor/react';
import { FilePlus, X } from 'lucide-react';
import type { editor as MonacoEditor } from 'monaco-editor';
import Link from '@/components/Link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useMe } from '@/components/AppShell';
import { afterFont, beforeMount, codeFont, isDark, watchTheme } from '@/components/CodeEditor';
import { named } from '@/components/team/Panels';
import { Message } from '@/components/ui';
import { getTeam, type Team } from '@/lib/api';
import { freeName, languageOf, MAX_FILES } from '@/lib/files';
import { LiveRoom } from '@/lib/live';
import { bindEditor } from '@/lib/liveMonaco';
import { askFirst } from '@/components/Popups';

// Dark enough for white letters. A person keeps the same one for everybody.
const COLOURS = ['#1d5fb4', '#a3217a', '#8a5400', '#0b664a', '#6b3fc4', '#b02626'];

export default function LivePage() {
  const { id, room: roomId } = useParams<{ id: string; room: string }>();
  const { me } = useMe();
  const router = useRouter();
  const [team, setTeam] = useState<Team | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState<LiveRoom | null>(null);
  const [, redraw] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [mounted, setMounted] = useState<{ editor: MonacoEditor.IStandaloneCodeEditor; monaco: Monaco; file: string } | null>(null);
  const dark = useSyncExternalStore(watchTheme, isDark, () => false);
  const who = useCallback((userId: string) => {
    const at = team?.members.findIndex((m) => m.id === userId) ?? -1;
    return { name: at < 0 ? 'Someone' : named(team!.members[at].name), colour: COLOURS[Math.max(at, 0) % COLOURS.length] };
  }, [team]);
  const names = useRef(who);
  useEffect(() => { names.current = who; }, [who]);

  const loadTeam = useCallback(() => getTeam(id).then(setTeam, (err: Error) => setError(err.message)), [id]);
  useEffect(() => { void loadTeam(); }, [loadTeam]);
  useEffect(() => {
    const r = new LiveRoom(roomId, me.id, () => redraw((n) => n + 1));
    setLive(r);
    return () => r.leave();
  }, [roomId, me.id]);

  const files = live?.epoch ? live.files() : [];
  const file = files.find((f) => f.id === chosen) ?? files[0];
  const people = live?.epoch ? live.people() : [];
  // Somebody who joined the team after this page was opened.
  const strangers = team ? people.filter((p) => !team.members.some((m) => m.id === p.userId)).map((p) => p.userId).join() : '';
  useEffect(() => { if (strangers) void loadTeam(); }, [strangers, loadTeam]);

  const key = `${live?.epoch}/${file?.id}`;
  useEffect(() => {
    if (!live || !file || mounted?.file !== key || !mounted.editor.getModel()) return;
    return bindEditor(mounted.monaco, mounted.editor, live, file.id, (u) => names.current(u));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, mounted, key]);

  if (error) return <Message kind="error"><p>{error}</p><Link href="/teams" className="link">Your teams</Link></Message>;
  const status = live?.status ?? { kind: 'connecting' as const };
  if (status.kind === 'closed') {
    return <Message kind="warning"><p>{status.reason === 'full' ? 'This room holds too much text to go on. Open a new one with the parts you need.' : 'This room was deleted, or you are no longer in the group.'}</p><Link href={`/teams/${id}`} className="link">Back to the group</Link></Message>;
  }
  const info = team?.rooms.find((r) => r.id === roomId);
  if (!team || !live?.epoch) return <p role="status" className="text-muted">Joining the room…</p>;

  const taken = files.map((f) => f.name);
  const problem = file && (!languageOf(file.name) ? 'Give this file an ending such as .py, .js, .ts, .java or .cpp. Without one it is not saved or checked.' : taken.filter((n) => n === file.name).length > 1 ? 'Two files have this name. Only the first is saved.' : null);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words text-4xl font-bold">{info?.name ?? 'Live room'}</h1>
          <p className="mt-1 text-muted"><Link href={`/teams/${id}`} className="link">{team.name}</Link> · <span role="status">{status.kind === 'live' ? 'Everything you type is shared' : status.kind === 'offline' ? 'No connection. Keep typing, it is sent when you are back.' : 'Connecting…'}</span></p>
        </div>
        {(team.kind === 'team' || team.ownerId === me.id) && <button type="button" className="btn-primary" disabled={!files.length} onClick={() => router.push(`/new?team=${id}&room=${roomId}`)}>Check this code</button>}
      </div>
      {status.kind === 'live' && status.restarted && <Message kind="warning">The server restarted. The room is back as it was last saved, so the last few seconds of typing may be missing.</Message>}
      <ul aria-label="In the room" className="flex flex-wrap gap-2">
        {people.map((p) => {
          const { name, colour } = who(p.userId);
          const at = files.find((f) => f.id === p.file);
          return (
            <li key={p.userId}>
              <button type="button" disabled={!at || p.userId === me.id} onClick={() => setChosen(at!.id)} className="flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm">
                <span className="size-3 shrink-0 rounded-full" style={{ background: colour }} aria-hidden="true" />
                <span className="font-medium">{name}{p.userId === me.id && ' (you)'}</span>{at && p.userId !== me.id && <span className="font-mono text-muted">{at.name}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <section aria-label="Code" className="flex flex-1 flex-col overflow-hidden rounded-lg border border-line bg-panel">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
          <ul className="flex w-full min-w-0 flex-wrap gap-1 sm:w-auto sm:flex-1">
            {files.map((f) => (
              <li key={f.id} className={`flex max-w-full items-center rounded-lg ${f === file ? 'bg-sunken' : ''}`}>
                <button type="button" onClick={() => setChosen(f.id)} aria-current={f === file || undefined} className={`min-h-11 truncate pl-3 font-mono text-sm ${files.length > 1 ? '' : 'pr-3'} ${f === file ? 'text-ink' : 'text-muted hover:text-ink'}`}>{f.name || 'untitled'}</button>
                {files.length > 1 && <button type="button" onClick={async () => { if (!live.text(f.id).length || await askFirst({ title: `Remove ${f.name}?`, text: 'It disappears for everybody in the room.', yes: 'Remove', danger: true })) live.removeFile(f.id); }} aria-label={`Remove ${f.name}`} className="grid size-11 shrink-0 place-items-center text-muted hover:text-danger"><X className="size-4" aria-hidden="true" /></button>}
              </li>
            ))}
          </ul>
          <button type="button" className="btn-quiet" disabled={files.length >= MAX_FILES} onClick={() => setChosen(live.addFile(freeName(languageOf(file?.name ?? '') ?? 'python', taken)))}><FilePlus className="size-4" aria-hidden="true" />Add a file</button>
        </div>
        {file && (
          <>
            <div className="border-b border-line p-3">
              <input aria-label="File name" className="input font-mono" maxLength={260} value={file.name} onChange={(e) => live.renameFile(file.id, e.target.value)} />
              {problem && <p className="mt-2 text-sm text-warn">{problem}</p>}
            </div>
            <div className="relative min-h-[24rem] flex-1">
              <div className="absolute inset-0">
                <Editor
                  key={key}
                  path={`live/${key}`}
                  language={languageOf(file.name) ?? 'plaintext'}
                  beforeMount={beforeMount}
                  onMount={(editor, monaco) => { afterFont(monaco); setMounted({ editor, monaco, file: key }); }}
                  theme={dark ? 'cv-dark' : 'cv-light'}
                  loading={<p className="text-muted">Loading the editor…</p>}
                  options={{ ariaLabel: `Shared code of ${file.name}. Press Control+M to let Tab leave the editor.`, automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false, fontFamily: codeFont(), fontSize: 14, lineNumbersMinChars: 3, padding: { top: 24, bottom: 12 }, fixedOverflowWidgets: true }}
                />
              </div>
            </div>
          </>
        )}
      </section>
      <p className="max-w-[90ch] text-sm text-muted">The code is saved a moment after each change. Passwords and keys that CodeVerity recognises are masked in the saved copy, but the people in the room see what you type.</p>
    </div>
  );
}
