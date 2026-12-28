'use client';

import { useEffect, useState } from 'react';
import { useMe } from '@/components/AppShell';
import { Message } from '@/components/ui';
import { askTool, type Tools } from '@/lib/tools';
import { addComment, formatDate, getComments, getTeam, removeComment, type Comment, type Review } from '@/lib/api';
import { pause } from '@/lib/lowdata';
import { BankPick } from '@/components/team/Bank';
import { CodeLines } from './parts';
import { Prose, useAsk, withCode } from './shared';

// What teammates, or a teacher and a student, say about one version of the code.
export function Comments({ review, teamId, onOpen }: { review: Review; teamId: string | null; onOpen: (fileName: string, line: number) => void }) {
  const { me } = useMe();
  const [comments, setComments] = useState<Comment[] | null>(null);
  const [body, setBody] = useState('');
  const [fileName, setFileName] = useState('');
  const [line, setLine] = useState('');
  const { busy, error, run } = useAsk();
  const coaching = useAsk();
  const [advice, setAdvice] = useState<Tools['coach'] | null>(null);
  const [shown, setShown] = useState(review.files[0].fileName);
  const [people, setPeople] = useState<string[]>([]);
  // The name being typed after an @.
  const typing = /(?:^|\s)@([^@\n]{0,30})$/.exec(body)?.[1].toLowerCase();
  const names = typing === undefined ? [] : people.filter((p) => p.toLowerCase().startsWith(typing) && p.toLowerCase() !== typing.trim()).slice(0, 6);
  // Looks for new ones now and then while the page is in front.
  useEffect(() => {
    let current = true;
    const load = () => getComments(review.id).then((c) => { if (current) setComments(c); }, () => {});
    void run(async () => setComments(await getComments(review.id)));
    const timer = setInterval(() => { if (!document.hidden) void load(); }, pause(15_000));
    return () => { current = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review.id]);
  // In a class only the teacher and the student read along, so there is nobody to choose.
  useEffect(() => { if (teamId) getTeam(teamId).then((t) => setPeople(t.members.filter((m) => m.id !== me.id && m.name).map((m) => m.name)), () => {}); }, [teamId, me.id]);
  const last = review.files.find((f) => f.fileName === fileName)?.content.split('\n').length;

  function send(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      setComments(await addComment(review.id, { body, fileName: fileName || null, line: fileName && line ? Number(line) : null }));
      setBody('');
      setAdvice(null);
    });
  }
  const file = review.files.find((f) => f.fileName === shown)!;
  const at = (n: number) => comments?.filter((c) => c.fileName === shown && c.line === n) ?? [];
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2 min-[1700px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_26rem]">
      <section className="panel flex min-w-0 flex-col gap-3 xl:max-[1699px]:col-span-2">
        <h2 className="font-semibold">Choose a line to talk about it</h2>
        <select aria-label="File" className="input font-mono" value={shown} onChange={(e) => setShown(e.target.value)}>{review.files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}</select>
        <CodeLines code={file.content} label={`Code of ${shown}`} className="max-h-[36rem] flex-1" onLine={(n) => { setFileName(shown); setLine(String(n)); document.getElementById('comment-text')?.focus(); }}
          tone={(n) => (fileName === shown && Number(line) === n ? 'bg-sunken font-semibold text-good' : '')} note={(n) => at(n).length > 0 && <span className="ml-4 max-w-[24rem] truncate rounded bg-sunken px-2 font-sans text-xs text-muted">{at(n)[0].author.name || 'Someone'}: {at(n)[0].body}{at(n).length > 1 && ` (+${at(n).length - 1})`}</span>} />
      </section>
      <section className="panel h-full min-w-0">
        <h2 className="font-semibold">Comments</h2>
        <p className="mt-1 text-sm text-muted">{review.project.assignmentId ? 'Only the student and the teacher see these.' : 'Everybody in the team sees these.'}</p>
        {comments?.length === 0 && <p className="mt-4 text-muted">Nobody has written anything yet.</p>}
        <ul className="mt-4 divide-y divide-line border-t border-line empty:hidden">
          {comments?.map((c) => (
            <li key={c.id} className="flex min-w-0 flex-col items-start gap-1.5 py-4">
              <p className="text-sm text-muted"><b className="font-semibold text-ink">{c.author.name || 'Someone'}</b> · {formatDate(c.createdAt)}</p>
              {c.fileName && (c.line ? <button type="button" className="link min-h-11 break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(c.fileName!, c.line!)}>{c.fileName}:{c.line}</button> : <p className="break-all font-mono text-sm">{c.fileName}</p>)}
              <Prose text={c.body} className="min-w-0 max-w-[90ch]" />
              {c.author.id === me.id && <button type="button" className="link min-h-11 text-sm sm:min-h-0" disabled={busy} onClick={() => run(async () => { await removeComment(review.id, c.id); setComments(comments.filter((x) => x.id !== c.id)); })}>Delete</button>}
            </li>
          ))}
        </ul>
      </section>
      <form className="panel flex flex-col gap-4" onSubmit={send}>
        <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">Your comment
          <textarea id="comment-text" className="input min-h-32 flex-1 font-normal" required maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          <span className="font-normal text-muted">Write @ and a name to tell somebody.</span>
        </label>
        {names.length > 0 && <div role="group" aria-label="People" className="flex flex-wrap gap-2">{names.map((n) => <button key={n} type="button" className="btn-quiet" onClick={() => { setBody(`${body.slice(0, body.lastIndexOf('@'))}@${n} `); document.getElementById('comment-text')?.focus(); }}>{n}</button>)}</div>}
        {advice && (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-line p-3 text-sm">
            <p className="font-semibold">{advice.fine ? 'It is already clear and kind.' : 'Perhaps like this'}</p>
            {!advice.fine && <><Prose text={advice.better} /><ul className="list-disc pl-5 text-muted">{advice.tips.map((t, i) => <li key={i}>{withCode(t)}</li>)}</ul><button type="button" className="btn-quiet" onClick={() => { setBody(advice.better.slice(0, 2000)); setAdvice(null); }}>Use this text</button></>}
          </div>
        )}
        {review.access !== 'own' && <BankPick text={body} onPick={(t) => setBody((b) => `${b.trimEnd()}${b.trim() ? '\n' : ''}${t}`.slice(0, 2000))} />}
        {coaching.error && <Message kind="error">{coaching.error}</Message>}
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">About
            <select className="input font-normal" value={fileName} onChange={(e) => { setFileName(e.target.value); setLine(''); }}><option value="">The whole submission</option>{review.files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}</select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">Line<input type="number" className="input font-normal" min={1} max={last} disabled={!fileName} value={line} onChange={(e) => setLine(e.target.value)} /></label>
        </div>
        {error && <Message kind="error">{error}</Message>}
        <div className="flex flex-wrap gap-2"><button type="submit" className="btn-primary" disabled={busy}>Add the comment</button>{review.ai?.status === 'done' && <button type="button" className="btn-quiet" disabled={coaching.busy || !body.trim()} onClick={() => coaching.run(async () => setAdvice(await askTool(review.id, 'coach', { text: body })))}>{coaching.busy ? 'Reading…' : 'Help me say it better'}</button>}</div>
      </form>
    </div>
  );
}
