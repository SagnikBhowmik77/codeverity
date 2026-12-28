import type { Metadata } from 'next';
import { PublicShell } from '@/components/PublicShell';
import { Message } from '@/components/ui';
import { API_URL } from '@/lib/shared';
import { BANDS, type Accuracy, type Row } from '@/lib/tools';

export const metadata: Metadata = { title: 'How often CodeVerity is right', description: 'Measured on programs with known mistakes, and by people who judged findings in their own code.' };
const TOPICS: Record<string, string> = { security: 'Security', runtime: 'Crashes', bug: 'Wrong results' };

async function load(): Promise<Accuracy | null> {
  try {
    const res = await fetch(`${API_URL}/api/public/accuracy`, { next: { revalidate: 60 } });
    return res.ok ? await res.json() : null;
  } catch { return null; }
}

const Bar = ({ share }: { share: number }) => <div className="h-2 rounded-full bg-sunken" aria-hidden="true"><div className="h-full rounded-full bg-data" style={{ width: `${share * 100}%` }} /></div>;

export default async function AccuracyPage() {
  const data = await load();
  const m = data?.measured;
  const rows: [string, Row | null][] = m ? [['Everything together', m.all], ['Automatic checks alone', m.automatic], ['The AI alone', m.ai]] : [];
  return (
    <PublicShell>
      <div><h1 className="text-5xl font-bold">How often is CodeVerity right?</h1><p className="mt-3 max-w-[80ch] text-lg text-muted">Any reviewer misses things and is sometimes wrong. These are the numbers for this one, good and bad.</p></div>
      {!data && <Message kind="error">The numbers could not be loaded. Please try again in a minute.</Message>}
      {data && !m && <p className="panel">It has not been measured on this server yet.</p>}
      {m && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <section className="panel flex flex-col gap-5">
            <h2 className="text-lg font-semibold">On {m.programs} small programs with one known mistake each</h2>
            <p><b className="text-6xl font-semibold tabular-nums">{m.all.found}</b><span className="text-xl text-muted"> of {m.programs} found</span></p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[30rem] text-left text-sm">
                <thead className="text-muted"><tr><th scope="col" className="py-2 pr-4 font-medium">Who</th><th scope="col" className="w-1/3 py-2 pr-4 font-medium">Found the mistake</th><th scope="col" className="py-2 font-medium">False alarms</th></tr></thead>
                <tbody className="divide-y divide-line border-t border-line">{rows.map(([who, r]) => <tr key={who}><th scope="row" className="py-3 pr-4 font-medium">{who}</th><td className="py-3 pr-4">{r ? <><span className="tabular-nums">{r.found} of {m.programs}</span><div className="mt-1.5"><Bar share={r.found / m.programs} /></div></> : 'Not measured'}</td><td className="py-3 tabular-nums">{r ? r.falseAlarms : ''}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="max-w-[80ch] text-sm text-muted">Each program exists twice: once with a mistake we put there, and once correct. “Found” means a finding on the right lines. A “false alarm” is a finding of medium weight or more in the correct version. Some of those are fair advice, but we count them all against us. Measured on {new Date(m.measuredAt).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}{m.model && ` with ${m.model.replace('gemini-', 'Gemini ').replaceAll('-', ' ')}`}.</p>
          </section>
          <section className="panel flex flex-col gap-4">
            <h2 className="text-lg font-semibold">By kind of mistake</h2>
            {m.topics.map((t) => <div key={t.topic}><p className="flex justify-between gap-3"><span className="font-medium">{TOPICS[t.topic] ?? t.topic}</span><span className="tabular-nums text-muted">{t.found} of {t.programs}</span></p><div className="mt-1.5"><Bar share={t.found / t.programs} /></div></div>)}
            <h3 className="mt-2 font-semibold">What this does not show</h3>
            <ul className="list-disc pl-5 text-sm text-muted">{['The programs are short, and only in Python and JavaScript. Real projects are harder.', 'We wrote the programs ourselves, so they are not a neutral test.', 'The same AI can answer differently on another day.'].map((t) => <li key={t} className="py-0.5">{t}</li>)}</ul>
          </section>
        </div>
      )}
      {data && (
        <section className="panel">
          <h2 className="text-lg font-semibold">In people&apos;s own code</h2>
          <p className="mt-1 max-w-[90ch] text-sm text-muted">Counted when somebody says a finding is right or wrong, or when a test in their browser shows that the bug is real.</p>
          {!data.people.length ? <p className="mt-3">Nobody has judged a finding yet.</p> : <ul className="mt-4 grid gap-x-10 gap-y-4 md:grid-cols-2">{data.people.map((p) => <li key={p.band}><p className="flex justify-between gap-3"><span className="font-medium">Findings from {BANDS[p.band] ?? p.band}</span><span className="tabular-nums text-muted">{p.held} of {p.total} held up</span></p><div className="mt-1.5"><Bar share={p.total ? p.held / p.total : 0} /></div>{p.total < 5 && <p className="mt-1 text-sm text-muted">Too few to say much.</p>}</li>)}</ul>}
        </section>
      )}
    </PublicShell>
  );
}
