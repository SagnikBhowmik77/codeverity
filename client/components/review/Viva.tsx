'use client';

import { Mic, Square, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDate, markViva, startViva, type Review, type Viva as Result } from '@/lib/api';
import { practised } from '@/lib/tools';
import { AskButton, modelName, Prose, useAsk, withCode } from './shared';

const VERDICTS = { good: { label: 'Good', colour: 'text-good' }, partly: { label: 'Partly right', colour: 'text-warn' }, missed: { label: 'Missed', colour: 'text-danger' } };

type Props = { review: Review; onSaved: (viva: Result) => void; onOpen: (fileName: string, line: number) => void };

// Speaking and listening are done by the browser. Chrome and Edge send the sound to their maker.
export type Listener = { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
export const listenerOf = () => { const w = window as unknown as Record<string, (new () => Listener) | undefined>; return w.SpeechRecognition ?? w.webkitSpeechRecognition; };
export const VOICES: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN' };

function Voice({ question, language, onText }: { question: string; language: string; onText: (text: string) => void }) {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState('');
  const [can] = useState(() => ({ speak: 'speechSynthesis' in window, listen: Boolean(listenerOf()) }));
  const listener = useRef<Listener | null>(null);
  useEffect(() => () => { listener.current?.abort(); if ('speechSynthesis' in window) speechSynthesis.cancel(); }, []);
  const lang = VOICES[language] ?? 'en-IN';
  function read() {
    speechSynthesis.cancel();
    speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(question.replaceAll('`', '')), { lang }));
  }
  function listen() {
    if (on) { listener.current?.stop(); return; }
    const l = new (listenerOf()!)();
    Object.assign(l, { lang, continuous: true, interimResults: false });
    l.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i += 1) if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim()); };
    l.onerror = (e) => setProblem(e.error === 'not-allowed' ? 'The browser may not use the microphone here. Allow it in the address bar.' : e.error === 'no-speech' ? 'Nothing was heard.' : 'Listening did not work. You can type instead.');
    l.onend = () => setOn(false);
    listener.current = l;
    setProblem('');
    setOn(true);
    l.start();
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {can.speak && <button type="button" className="btn-quiet" onClick={read}><Volume2 className="size-4" aria-hidden="true" />Read it aloud</button>}
      {can.listen && <button type="button" aria-pressed={on} className={`btn-quiet ${on ? '!border-danger !text-danger' : ''}`} onClick={listen}>{on ? <Square className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}{on ? 'Stop' : 'Say the answer'}</button>}
      {problem && <p role="alert" className="text-sm text-danger">{problem}</p>}
    </div>
  );
}

function Questions({ review, viva, onSaved, onOpen }: Props & { viva: Result }) {
  // Kept while this browser tab is open, so looking at the code does not lose an answer.
  const key = `codeverity-viva-${review.id}-${viva.createdAt}`;
  const [answers, setAnswers] = useState<string[]>(() => { try { return JSON.parse(sessionStorage.getItem(key) ?? '') as string[]; } catch { return viva.questions.map(() => ''); } });
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(answers)); } catch { /* not kept */ } }, [key, answers]);
  const [spoke, setSpoke] = useState(false);
  const { busy, error, run } = useAsk();
  const hand = async () => {
    const marked = await markViva(review.id, answers);
    if (spoke) await practised(review.id, 'voice', marked.questions.filter((q) => q.verdict === 'good').length / marked.questions.length).catch(() => {});
    onSaved(marked);
  };
  const empty = answers.filter((a) => !a.trim()).length;
  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => { e.preventDefault(); void run(hand); }}>
      <p className="max-w-[90ch] text-sm text-muted">You can type or speak. When you speak, Chrome and Edge turn it into text on the servers of Google or Microsoft. CodeVerity only gets the text. Not every browser can listen.</p>
      <ol className="grid gap-5 xl:grid-cols-2">
        {viva.questions.map((q, i) => (
          <li key={i} className="panel flex min-w-0 flex-col gap-3 xl:last:odd:col-span-2">
            <label htmlFor={`answer-${i}`} className="font-medium"><span className="text-muted">{i + 1}.</span> {withCode(q.question)}</label>
            <button type="button" className="link min-h-11 self-start break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(q.fileName, q.line)}>{q.fileName}:{q.line}</button>
            <Voice question={q.question} language={viva.language} onText={(t) => { setSpoke(true); setAnswers((all) => all.map((a, n) => (n === i ? `${a}${a && !/\s$/.test(a) ? ' ' : ''}${t}`.slice(0, 3000) : a))); }} />
            <textarea id={`answer-${i}`} className="input min-h-28 flex-1" maxLength={3000} disabled={busy} value={answers[i]} onChange={(e) => setAnswers(answers.map((a, n) => (n === i ? e.target.value : a)))} />
          </li>
        ))}
      </ol>
      <AskButton submit busy={busy} error={error} disabled={empty === answers.length}>Hand in the answers</AskButton>
      {empty > 0 && empty < answers.length && <p className="text-sm text-muted">{empty === 1 ? '1 answer is' : `${empty} answers are`} still empty and will count as missed.</p>}
    </form>
  );
}

export function Viva({ review, onSaved, onOpen }: Props) {
  const { busy, error, run } = useAsk();
  const viva = review.ai!.learn?.viva;
  const start = () => run(async () => onSaved(await startViva(review.id)));
  const good = viva?.questions.filter((q) => q.verdict === 'good').length ?? 0;
  return (
    <div className="flex flex-col gap-5">
      <section className="panel flex flex-col gap-4">
        <div>
          <h2 className="font-semibold" role="status">{viva?.marked ? `${good} of ${viva.questions.length} answers were good` : 'Viva'}</h2>
          <p className="mt-1 max-w-[90ch] text-muted">{viva?.marked ? `Asked and marked by ${modelName(viva.model)}, which can be wrong. Read the feedback before you believe a mark.` : 'Five questions about your own code, like an examiner would ask. Answer in your own words, in any language, and then see how it went.'}</p>
        </div>
        {(!viva || viva.marked) && <AskButton quiet={viva?.marked} busy={busy} error={error} onClick={start}>{viva ? 'Ask new questions' : 'Start the viva'}</AskButton>}
        {viva && viva.earlier.length > 0 && <p className="text-sm text-muted">Earlier: {viva.earlier.map((e) => `${e.good} of ${e.total} good (${formatDate(e.date)})`).join(', ')}</p>}
      </section>
      {viva && !viva.marked && <Questions key={viva.createdAt} review={review} viva={viva} onSaved={onSaved} onOpen={onOpen} />}
      {viva?.marked && (
        <ol className="grid items-start gap-5 xl:grid-cols-2">
          {viva.questions.map((q, i) => (
            <li key={i} className="panel flex min-w-0 flex-col gap-3">
              <p className={`text-sm font-semibold ${VERDICTS[q.verdict!].colour}`}>{VERDICTS[q.verdict!].label}</p>
              <h3 className="font-medium"><span className="text-muted">{i + 1}.</span> {withCode(q.question)}</h3>
              <button type="button" className="link min-h-11 self-start break-all text-left font-mono text-sm sm:min-h-0" onClick={() => onOpen(q.fileName, q.line)}>{q.fileName}:{q.line}</button>
              <div className="text-sm"><b className="font-semibold">Your answer.</b> {q.answer.trim() ? <Prose text={q.answer} className="mt-1 text-muted" /> : <span className="text-muted">Left empty.</span>}</div>
              {q.feedback && <div className="text-sm"><b className="font-semibold">Feedback.</b><Prose text={q.feedback} className="mt-1" /></div>}
              <div className="text-sm"><b className="font-semibold">A good answer mentions</b><ul className="mt-1 list-disc pl-5">{q.points.map((p) => <li key={p}>{withCode(p)}</li>)}</ul></div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
