'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/Link';
import { Message } from '@/components/ui';
import type { Language } from '@/lib/files';
import { askMentor, getMentors, type Mentors } from '@/lib/third';
import { AskButton, useAsk } from './review/shared';

const pad = (n: number) => String(n).padStart(2, '0');
// The next evenings at six, which suit most people, in the form a date field wants.
const evening = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T18:00`; };

// Asks a senior about one finding, with a few times to meet.
export function MentorAsk({ reviewId, findingId, language }: { reviewId: string; findingId: string; language?: Language }) {
  const [list, setList] = useState<Mentors['mentors'] | null>(null);
  const [id, setId] = useState('');
  const [message, setMessage] = useState('');
  const [times, setTimes] = useState(() => [evening(1), evening(2), '']);
  const [sent, setSent] = useState(false);
  const loading = useAsk();
  const { busy, error, run } = useAsk();
  useEffect(() => {
    void loading.run(async () => {
      const { mentors } = await getMentors();
      // Those who know the language come first.
      const knows = (m: (typeof mentors)[number]) => Number(Boolean(language && m.languages.includes(language)));
      setList([...mentors].sort((a, b) => knows(b) - knows(a)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);
  const box = 'flex flex-col items-start gap-3 rounded-lg border border-line p-3';
  if (loading.error) return <Message kind="error">{loading.error}</Message>;
  if (!list) return <p role="status" className="text-muted">Looking for mentors…</p>;
  if (sent) return <div className={box}><p role="status" className="font-medium text-good">Sent. The answer comes to your notifications.</p><Link href="/community?tab=mentors" className="link">See your questions</Link></div>;
  if (!list.length) return <div className={box}><p>Nobody has offered to help yet.</p><Link href="/community?tab=mentors" className="link">Offer help yourself</Link></div>;
  const chosen = list.find((m) => m.id === id);
  return (
    <form className={box} onSubmit={(e) => { e.preventDefault(); void run(async () => { await askMentor(id, { reviewId, findingId, message: message.trim(), times: times.filter(Boolean).map((t) => new Date(t).toISOString()) }); setSent(true); }); }}>
      <label className="flex w-full flex-col gap-1.5 font-medium">Mentor<select required className="input font-normal" value={id} onChange={(e) => setId(e.target.value)}><option value="">Choose somebody</option>{list.map((m) => <option key={m.id} value={m.id}>{m.name}{language && m.languages.includes(language) ? ', knows this language' : ''}</option>)}</select></label>
      {chosen && <p className="break-words text-muted">{chosen.about}</p>}
      <label className="flex w-full flex-col gap-1.5 font-medium">What do you not understand?<textarea required minLength={20} maxLength={1000} className="input min-h-24 font-normal" value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <fieldset className="w-full"><legend className="font-medium">Times that suit you</legend><div className="mt-1.5 flex flex-col gap-2">{times.map((t, i) => <input key={i} type="datetime-local" aria-label={`Time ${i + 1}`} className="input" value={t} required={i === 0} onChange={(e) => setTimes(times.map((x, n) => (n === i ? e.target.value : x)))} />)}</div></fieldset>
      <p className="text-muted">They see this finding, ten lines above and below it, your name and your message.</p>
      <AskButton submit quiet busy={false} disabled={busy || !id || message.trim().length < 20} error={error}>{busy ? 'Sending…' : 'Ask'}</AskButton>
    </form>
  );
}
