import { Check } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicShell } from '@/components/PublicShell';
import { Empty } from '@/components/ui';
import { LANGUAGES } from '@/lib/files';
import { scoreColour } from '@/lib/report';
import { API_URL } from '@/lib/shared';
import type { PublicPerson } from '@/lib/tools';

type Props = { params: Promise<{ handle: string }> };
async function load(handle: string): Promise<{ person: PublicPerson } | { problem: string }> {
  try {
    const res = await fetch(`${API_URL}/api/public/people/${encodeURIComponent(handle.toLowerCase())}`, { cache: 'no-store' });
    const body = await res.json();
    return res.ok ? body : { problem: body?.error?.message ?? 'This page could not be loaded.' };
  } catch { return { problem: 'The CodeVerity server could not be reached. Please try again in a minute.' }; }
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await load(decodeURIComponent((await params).handle));
  return 'person' in r ? { title: r.person.name || 'A developer', description: r.person.headline || undefined } : { title: 'No such page', robots: { index: false } };
}
const month = (iso: string) => new Date(iso).toLocaleDateString('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const LEVELS = ['', 'Started', 'Good', 'Solid'];

export default async function PersonPage({ params }: Props) {
  const r = await load(decodeURIComponent((await params).handle));
  if (!('person' in r)) return <PublicShell><Empty wide art="lost" title="Nobody is here" action={<Link href="/" className="btn-primary">What is CodeVerity?</Link>}>{r.problem}</Empty></PublicShell>;
  const p = r.person;
  return (
    <PublicShell>
      <div className="flex flex-col gap-2">
        <h1 className="break-words text-5xl font-bold sm:text-5xl">{p.name || 'A developer'}</h1>
        {p.headline && <p className="max-w-[60ch] text-xl">{p.headline}</p>}
        {p.bio && <p className="max-w-[80ch] whitespace-pre-wrap break-words text-muted">{p.bio}</p>}
        <p className="text-sm text-muted">On CodeVerity since {month(p.since)}{p.longestStreak > 1 && `. Longest streak: ${p.longestStreak} days`}{p.link && <>. <a href={p.link} target="_blank" rel="noreferrer nofollow" className="link break-all">{p.link.replace(/^https:\/\//, '')}</a></>}</p>
      </div>
      <section aria-labelledby="projects">
        <h2 id="projects" className="text-xl font-semibold">Projects</h2>
        {!p.projects.length && <p className="mt-2 text-muted">None shown.</p>}
        <ul className="mt-4 grid gap-5 empty:hidden md:grid-cols-2 min-[1500px]:grid-cols-3">
          {p.projects.map((x, i) => <li key={i} className="panel flex min-w-0 flex-col gap-2"><p className="flex items-start justify-between gap-3"><span className="break-words text-lg font-medium">{x.name}</span><span className="shrink-0"><b className={`text-2xl font-semibold tabular-nums ${scoreColour(x.score)}`}>{x.score}</b><span className="text-sm text-muted"> / 100</span></span></p><p className="text-sm text-muted">{x.languages.map((l) => LANGUAGES[l].label).join(', ')}. {x.lines} lines of code</p><p className="text-sm">{x.versions > 1 ? <>From {x.first} to {x.score} in {x.versions} versions</> : 'One version so far'}</p></li>)}
        </ul>
      </section>
      <div className="grid flex-1 gap-5 lg:grid-cols-2">
        <section className="panel"><h2 className="font-semibold">Skills</h2>{!p.skills.length && <p className="mt-2 text-muted">None shown yet.</p>}<ul className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">{p.skills.map((s) => <li key={s.id} className="text-sm"><p className="flex justify-between gap-3"><span className="font-medium">{s.title}</span><span className="text-muted">{LEVELS[s.level]}</span></p><div className="mt-1.5 flex gap-1" aria-hidden="true">{[1, 2, 3].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full ${s.level >= n ? 'bg-good' : 'bg-sunken'}`} />)}</div></li>)}</ul></section>
        <section className="panel"><h2 className="font-semibold">Badges</h2>{!p.badges.length && <p className="mt-2 text-muted">None earned yet.</p>}<ul className="mt-3 grid gap-x-8 text-sm sm:grid-cols-2">{p.badges.map((b) => <li key={b.id} className="flex gap-2 border-t border-line py-2.5"><Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" /><span><span className="block font-medium">{b.title}</span><span className="text-muted">{b.how}</span></span></li>)}</ul></section>
      </div>
      <p className="max-w-[90ch] text-sm text-muted">The scores come from automatic checks of code this person sent in. They say how clean the code is. They do not prove who wrote it.</p>
    </PublicShell>
  );
}
