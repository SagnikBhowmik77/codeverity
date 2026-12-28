'use client';

import { useEffect, useState } from 'react';
import type { Review } from '@/lib/api';
import { askTool, getSheet, judgeCharge, type Tools } from '@/lib/tools';
import { box, type SaveTool, type ViewProps } from './parts';
import { Talk } from './Practise';
import { AskButton, modelName, useAsk, withCode } from './shared';

type Props = { review: Review; saveTool: SaveTool };

// Questions about the code, or about one finding of it.
export function Chat({ review, saveTool, findingId = null }: Props & { findingId?: string | null }) {
  const key = findingId ?? 'code';
  const saved = review.ai!.learn?.tools?.chat?.[key] as Tools['chat'] | undefined;
  const [socratic, setSocratic] = useState(saved?.socratic ?? false);
  const { busy, error, run } = useAsk();
  const send = async (message: string) => {
    let ok = false;
    await run(async () => { saveTool('chat', key, await askTool(review.id, 'chat', { findingId, message, socratic })); ok = true; });
    return ok;
  };
  const inside = (
    <>
      <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={socratic} onChange={(e) => setSocratic(e.target.checked)} /><span><span className="font-medium">Only ask me questions</span><span className="block text-muted">It never gives the answer, but leads you there.</span></span></label>
      <Talk turns={saved?.turns ?? []} busy={busy} error={error} placeholder={findingId ? 'Why is this a problem?' : 'What does this code do when the list is empty?'} onSend={send} />
      <p className="text-sm text-muted">{saved ? `Answered by ${modelName(saved.model)}, which can be wrong. ` : ''}Your messages and the code go to the AI, like your code before.</p>
    </>
  );
  if (findingId) return <div className="flex flex-col gap-3 rounded-lg border border-line p-3">{inside}</div>;
  return <section className="panel flex min-h-[32rem] flex-1 flex-col gap-4"><h2 className="font-semibold">Ask about this code</h2>{inside}</section>;
}

export function Debate({ review, saveTool, onOpen }: Props & ViewProps) {
  const saved = review.ai!.learn?.tools?.debate?.[''] as Tools['debate'] | undefined;
  const { busy, error, run } = useAsk();
  const judging = useAsk();
  const judge = (i: number, side: 'attack' | 'defence') => judging.run(async () => {
    await judgeCharge(review.id, i, side);
    saveTool('debate', '', { ...saved!, charges: saved!.charges.map((c, n) => (n === i ? { ...c, verdict: side } : c)) });
  });
  const won = (side: string) => saved?.charges.filter((c) => c.verdict === side).length ?? 0;
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-col items-start gap-3">
        <h2 className="font-semibold">Your code on trial</h2>
        <p className="max-w-[90ch] text-muted">One AI attacks the code, another defends it, and you are the judge. Deciding who is right makes you look closer than reading a list does.</p>
        <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool('debate', '', await askTool(review.id, 'debate')))}>{saved ? 'Start a new trial' : 'Start the trial'}</AskButton>
        {saved && <p role="status" className="text-sm text-muted">{modelName(saved.attacker)} attacks and {modelName(saved.defender)} defends. So far you agreed with the attack {won('attack')} times and with the defence {won('defence')} times.</p>}
        {judging.error && <p role="alert" className="text-sm text-danger">{judging.error}</p>}
      </section>
      {saved && !saved.charges.length && <p className="panel font-medium">The attacker found nothing it could prove.</p>}
      <ol className="flex flex-1 flex-col gap-5 empty:hidden">
        {saved?.charges.map((c, i) => (
          <li key={i} className="panel flex min-w-0 flex-col gap-4">
            <div><h3 className="break-words text-lg font-semibold">{withCode(c.claim)}</h3><button type="button" className="link min-h-11 break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(c.fileName, c.line)}>{c.fileName}:{c.line}</button></div>
            <pre className={box}>{c.evidence}</pre>
            <div className="grid gap-4 lg:grid-cols-2">
              <div><p className="font-semibold">Attack</p><p className="mt-1">{withCode(c.argument)}</p></div>
              <div><p className="font-semibold">Defence{c.admits && <span className="font-normal text-warn"> admits it</span>}</p><p className="mt-1">{withCode(c.reply)}</p></div>
            </div>
            {review.access === 'own' && <div role="group" aria-label="Your verdict" className="flex flex-wrap gap-2">{(['attack', 'defence'] as const).map((s) => <button key={s} type="button" aria-pressed={c.verdict === s} disabled={judging.busy} className="chip" onClick={() => judge(i, s)}>{s === 'attack' ? 'The attack is right' : 'The defence is right'}</button>)}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

// What a teacher can ask one student, so the talk shows who understands the code.
export function Sheet({ review, onOpen }: ViewProps) {
  const [sheet, setSheet] = useState<Tools['sheet'] | null>(null);
  const [known, setKnown] = useState(false);
  const { busy, error, run } = useAsk();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void run(async () => { setSheet(await getSheet(review.id)); setKnown(true); }); }, [review.id]);
  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-col items-start gap-3">
        <h2 className="font-semibold">Questions for a talk with {review.author.name || 'this student'}</h2>
        <p className="max-w-[90ch] text-muted">Written for exactly this code. Someone who wrote and understood it can answer them; the student does not see this page.</p>
        {!known && error && <p role="alert" className="text-danger">{error}</p>}
        {known && <AskButton quiet={Boolean(sheet)} busy={busy} error={error} onClick={() => run(async () => setSheet(await askTool(review.id, 'sheet')))}>{sheet ? 'Write other questions' : 'Write the questions'}</AskButton>}
        {sheet && <button type="button" className="btn-quiet print:hidden" onClick={() => window.print()}>Print them</button>}
      </section>
      <ol className="grid gap-5 empty:hidden xl:grid-cols-2">
        {sheet?.questions.map((q, i) => (
          <li key={i} className="panel flex min-w-0 flex-col gap-2 text-sm">
            <p className="text-base font-medium"><span className="text-muted">{i + 1}.</span> {withCode(q.question)}</p>
            <button type="button" className="link min-h-11 self-start break-all text-left font-mono sm:min-h-0" onClick={() => onOpen(q.fileName, q.line)}>{q.fileName}:{q.line}</button>
            <pre className={box}>{q.evidence}</pre>
            <p><b className="font-semibold text-good">A good answer.</b> {withCode(q.good)}</p>
            <p><b className="font-semibold text-warn">Look closer if.</b> {withCode(q.worry)}</p>
          </li>
        ))}
      </ol>
      {sheet && <p className="text-sm text-muted">Written by {modelName(sheet.model)}. A weak answer can also be nerves, so talk before you judge.</p>}
    </div>
  );
}
