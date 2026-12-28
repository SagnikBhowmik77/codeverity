import type { Metadata } from 'next';
import Link from '@/components/Link';
import { PublicShell } from '@/components/PublicShell';
import { API_URL } from '@/lib/shared';
import { PLANS, type Plan } from '@/lib/tools';

export const metadata: Metadata = { title: 'Plans' };
const FOR: Record<Plan, string> = { free: 'For trying it out and for smaller projects.', student: 'For a course or a thesis.', pro: 'For people who check code all day.' };
type Limits = Record<Plan, { ai: number; reviews: number }>;

async function load(): Promise<Limits | null> {
  try {
    const res = await fetch(`${API_URL}/api/public/plans`, { next: { revalidate: 300 } });
    return res.ok ? (await res.json()).plans : null;
  } catch { return null; }
}

export default async function PlansPage() {
  const limits = await load();
  return (
    <PublicShell>
      <div><h1 className="text-5xl font-bold">Plans</h1><p className="mt-3 max-w-[75ch] text-lg text-muted">Every plan has every feature. They differ in how much you can do in a day.</p></div>
      <ul className="grid flex-1 gap-5 md:grid-cols-3">
        {(Object.keys(PLANS) as Plan[]).map((p) => (
          <li key={p} className="panel flex flex-col gap-3">
            <h2 className="text-xl font-semibold">{PLANS[p]}</h2>
            <p className="text-muted">{FOR[p]}</p>
            {limits && <ul className="divide-y divide-line border-y border-line"><li className="flex justify-between gap-3 py-3"><span>Requests to the AI</span><b className="font-semibold tabular-nums">{limits[p].ai} a day</b></li><li className="flex justify-between gap-3 py-3"><span>Reviews</span><b className="font-semibold tabular-nums">{limits[p].reviews} a day</b></li></ul>}
            <div className="mt-auto pt-2">{p === 'free' ? <Link href="/signup" className="btn-primary">Create an account</Link> : <p className="text-sm text-muted">Cannot be bought yet. The people who run this server can give it to your account.</p>}</div>
          </li>
        ))}
      </ul>
      <p className="max-w-[90ch] text-sm text-muted">{limits ? 'The automatic checks, running tests in your browser and all exercises without AI count against nothing.' : 'The limits could not be loaded right now.'} The AI itself has a daily limit that everybody on this server shares, so on a busy day it can run out before you reach yours. CodeVerity takes no payments.</p>
    </PublicShell>
  );
}
