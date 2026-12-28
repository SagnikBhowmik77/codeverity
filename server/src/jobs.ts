// Work that nobody waits for: reviews that repeat on a schedule, and the weekly email. A free
// server sleeps when nobody visits, so this catches up on whatever became due in the meantime.
import type { Checker } from './analysis/checker.ts';
import type { Notices } from './notices.ts';
import type { PackageCheck } from './packages.ts';
import type { PullInfo } from './github.ts';
import type { CodeFile, MaskedSecret, ReviewStore } from './reviews.ts';
import { forgetOld } from './ai/meter.ts';
import { orElse, type Tables } from './tables.ts';

export type Schedule = { id: string; user_id: string; review_id: string; every_days: number; next_at: string };
type Deps = { tables: Tables; store: ReviewStore; checker: Checker; packages: PackageCheck | null; notices: Notices | null; readAgain: ((url: string, userId: string) => Promise<{ files: CodeFile[]; maskedSecrets: MaskedSecret[]; pull: PullInfo } | null>) | null; weekly: (() => Promise<unknown>) | null };

// Checks the newest version again: with the checks of today, and against today's list of known
// vulnerabilities. A pull request is read again, so new commits are included.
export async function runSchedules({ tables, store, checker, packages, notices, readAgain }: Deps, now = Date.now()): Promise<string[]> {
  const due = await orElse(tables.rows<Schedule>('schedules', { next_at: { before: new Date(now).toISOString() } }, { order: 'next_at', newest: false, limit: 20 }), []);
  const made: string[] = [];
  for (const s of due) {
    try {
      const mine = await tables.change('schedules', { id: s.id, next_at: { before: new Date(now).toISOString() } }, { next_at: new Date(now + s.every_days * 86_400_000).toISOString() });
      if (!mine.length) continue;
      const first = await store.get(s.user_id, s.review_id);
      const newest = first && (await store.list(s.user_id)).find((r) => r.project.id === first.project.id && r.status === 'done');
      const review = newest && await store.get(s.user_id, newest.id);
      if (!review || review.private) { await tables.remove('schedules', { id: s.id }); continue; }
      const again = review.pull && readAgain ? await readAgain(review.pull.url, s.user_id).catch(() => null) : null;
      const { files, maskedSecrets, pull } = again?.files.length ? again : { ...review, pull: review.pull ?? undefined };
      // Without the AI: the free limit is for people who are waiting.
      const id = await store.create(s.user_id, { project: { id: review.project.id }, files, maskedSecrets, previousId: review.id, pull });
      checker.add(id);
      made.push(id);
      const found = await packages?.(files).catch(() => null);
      const unsafe = found?.packages.filter((p) => p.vulnerabilities?.length) ?? [];
      await notices?.tell([s.user_id], { kind: 'schedule', link: `/reviews/${id}`, body: `${review.project.name} was checked again.${unsafe.length ? ` ${unsafe.length} of its packages ${unsafe.length === 1 ? 'has' : 'have'} known security problems: ${unsafe.slice(0, 3).map((p) => p.name).join(', ')}.` : ''}` });
    } catch (err) { console.error(`[jobs] schedule ${s.id}: ${(err as Error).message}`); }
  }
  return made;
}

export function startJobs(deps: Deps, every = 5 * 60_000): () => void {
  let busy = false;
  let cleaned = 0;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await runSchedules(deps);
      await deps.weekly?.();
      if (Date.now() - cleaned > 86_400_000) { await forgetOld(deps.tables); cleaned = Date.now(); }
    } catch (err) { console.error(`[jobs] ${(err as Error).message}`); } finally { busy = false; }
  };
  const first = setTimeout(tick, 20_000);
  const timer = setInterval(tick, every);
  first.unref();
  timer.unref();
  return () => { clearTimeout(first); clearInterval(timer); };
}
