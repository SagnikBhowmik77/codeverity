'use client';

import { useEffect, useState } from 'react';
import { BankPick } from '@/components/team/Bank';
import { Loading, Message } from '@/components/ui';
import { formatDate, type Review } from '@/lib/api';
import { draftMarks, getMarking, saveMarks, type Criterion, type MarkData } from '@/lib/fourth';
import { PlaceLink } from './AiCode';
import { AskButton, modelName, Prose, useAsk, withCode } from './shared';

type Given = { data: MarkData; sentAt: string | null };
const sum = (list: { points: number }[]) => list.reduce((n, m) => n + (m.points || 0), 0);

// The student's side: what the teacher sent.
export function MyMarks({ given, onOpen }: { given: Given; onOpen: (fileName: string, line: number) => void }) {
  const { marks, comment } = given.data;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel"><p className="text-sm text-muted">Your marks{given.sentAt && `, sent ${formatDate(given.sentAt)}`}</p><p className="mt-1 text-4xl font-semibold tabular-nums">{sum(marks)}<span className="text-lg font-normal text-muted"> of {marks.reduce((n, m) => n + m.of, 0)}</span></p>{comment && <Prose text={comment} className="mt-4 max-w-[90ch] border-t border-line pt-4" />}</section>
      <ul className="grid gap-5 lg:grid-cols-2">
        {marks.map((m, i) => <li key={i} className="panel flex min-w-0 flex-col items-start gap-2 lg:last:odd:col-span-2"><p className="flex w-full justify-between gap-3"><b className="break-words font-semibold">{m.name}</b><span className="shrink-0 tabular-nums">{m.points} of {m.of}</span></p><div aria-hidden="true" className="h-2 w-full rounded-full bg-sunken"><div className="h-full rounded-full bg-data" style={{ width: `${(m.points / m.of) * 100}%` }} /></div>{m.note && <Prose text={m.note} className="text-sm" />}{m.proof && <PlaceLink at={m.proof} onOpen={onOpen} />}</li>)}
      </ul>
      <p className="text-sm text-muted">Your teacher decided these marks. Ask them if something is not clear.</p>
    </div>
  );
}

// The teacher's side. The AI only writes a draft, and nothing reaches the student before "Send".
export function GiveMarks({ review, teamId, given, onSaved, onOpen }: { review: Review; teamId: string; given: Given | null; onSaved: (g: Given) => void; onOpen: (fileName: string, line: number) => void }) {
  const [criteria, setCriteria] = useState<Criterion[] | null>(null);
  const [form, setForm] = useState<{ points: number; note: string }[] | null>(null);
  const [comment, setComment] = useState(given?.data.comment ?? '');
  const [saidIt, setSaidIt] = useState('');
  const load = useAsk();
  const draft = useAsk();
  const save = useAsk();
  const assignment = review.project.assignmentId!;
  const fill = (d: MarkData) => { setForm(d.marks.map((m) => ({ points: m.points, note: m.note }))); setComment(d.comment); };
  useEffect(() => {
    let current = true;
    void load.run(async () => {
      const list = (await getMarking(teamId)).rubrics?.[assignment] ?? [];
      if (!current) return;
      setCriteria(list);
      if (given) fill(given.data); else setForm(list.map(() => ({ points: 0, note: '' })));
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, assignment]);
  if (!criteria || !form) return load.error ? <Message kind="error">{load.error}</Message> : <Loading>Loading the criteria…</Loading>;
  if (!criteria.length && !given) return <section className="panel flex flex-col items-start gap-3"><h2 className="font-semibold">No marking criteria yet</h2><p className="max-w-[80ch] text-muted">Write down once what the points are for. After that, every submission of this assignment can be marked with them, and the AI can write a draft.</p><a className="btn-primary" href={`/teams/${teamId}?tab=marking`}>Write the criteria</a></section>;
  const rows = given?.data.marks ?? criteria.map((c) => ({ name: c.name, of: c.points, points: 0, note: '', proof: null, sure: true }));
  const sent = Boolean(given?.sentAt);
  const set = (i: number, patch: Partial<{ points: number; note: string }>) => { setSaidIt(''); setForm(form.map((m, n) => (n === i ? { ...m, ...patch } : m))); };
  const keep = (send: boolean) => save.run(async () => { const m = await saveMarks(teamId, review.id, { marks: form.map((f) => ({ points: Math.max(0, f.points || 0), note: f.note })), comment, send }); onSaved({ data: { model: m.model, marks: m.marks, comment: m.comment }, sentAt: m.sentAt }); fill(m); setSaidIt(send ? 'Sent. The student has been told.' : sent ? 'Taken back. The student no longer sees the marks.' : 'Saved. The student does not see it yet.'); });
  const unsure = given?.data.marks.filter((m) => !m.sure).length ?? 0;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-sm text-muted">{sent ? `Sent to the student on ${formatDate(given!.sentAt!)}` : given ? 'Draft: only you see this' : 'Not marked yet'}</p><p className="mt-1 text-4xl font-semibold tabular-nums">{sum(form)}<span className="text-lg font-normal text-muted"> of {rows.reduce((n, m) => n + m.of, 0)}</span></p>
          {given?.data.model && <p className="mt-2 max-w-[80ch] text-sm text-muted">Draft by {modelName(given.data.model)}, which can be wrong or unfair. Read the code before you send anything.{unsure > 0 && <b className="font-medium text-warn"> {unsure} {unsure === 1 ? 'mark is' : 'marks are'} not proven by a line of code.</b>}</p>}
        </div>
        {!sent && <AskButton quiet={Boolean(given)} busy={draft.busy} error={draft.error} onClick={() => draft.run(async () => { const m = await draftMarks(teamId, review.id); onSaved({ data: { model: m.model, marks: m.marks, comment: m.comment }, sentAt: null }); fill(m); setSaidIt(''); })}>{given ? 'Write a new draft' : 'Let the AI write a draft'}</AskButton>}
      </section>
      <ul className="grid gap-5 xl:grid-cols-2">
        {rows.map((m, i) => (
          <li key={i} className="panel flex min-w-0 flex-col gap-3 xl:last:odd:col-span-2">
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-semibold">{m.name}</h3>{criteria.find((c) => c.name === m.name)?.how && <p className="text-sm text-muted">{criteria.find((c) => c.name === m.name)!.how}</p>}</div>
              <label className="flex shrink-0 items-center gap-2 text-sm"><input type="number" aria-label={`Points for ${m.name}`} className="input w-20 text-right" min={0} max={m.of} step={0.5} disabled={sent} value={Number.isNaN(form[i].points) ? '' : form[i].points} onChange={(e) => set(i, { points: e.target.valueAsNumber })} />of {m.of}</label></div>
            {!m.sure && <p className="text-sm font-medium text-warn">Check this one yourself: the AI could not show a line for it.</p>}
            {m.proof && <div className="text-sm"><PlaceLink at={m.proof} onOpen={onOpen} /> <span className="text-muted">{withCode(`\`${m.proof.evidence.split('\n')[0].trim().slice(0, 120)}\``)}</span></div>}
            <textarea aria-label={`Reason for ${m.name}`} className="input min-h-24 flex-1" maxLength={1000} disabled={sent} placeholder="Why this many points" value={form[i].note} onChange={(e) => set(i, { note: e.target.value })} />
          </li>
        ))}
      </ul>
      <section className="panel flex flex-col gap-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium">To the student<textarea className="input min-h-28 font-normal" maxLength={2000} disabled={sent} value={comment} onChange={(e) => { setComment(e.target.value); setSaidIt(''); }} /></label>
        {!sent && <BankPick text={comment} onPick={(t) => setComment((c) => `${c.trimEnd()}${c.trim() ? '\n' : ''}${t}`.slice(0, 2000))} />}
        {save.error && <Message kind="error">{save.error}</Message>}
        {saidIt && <Message kind="success">{saidIt}</Message>}
        <div className="flex flex-wrap gap-2">{sent ? <button type="button" className="btn-quiet" disabled={save.busy} onClick={() => keep(false)}>Take it back to change it</button> : <><button type="button" className="btn-primary" disabled={save.busy || draft.busy} onClick={() => keep(true)}>Send to the student</button><button type="button" className="btn-quiet" disabled={save.busy || draft.busy} onClick={() => keep(false)}>Save without sending</button></>}</div>
      </section>
    </div>
  );
}
