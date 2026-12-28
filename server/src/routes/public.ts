// Pages anybody can read without signing in: how often CodeVerity is right, and portfolios.
import { existsSync, readFileSync } from 'node:fs';
import { Router } from 'express';
import { HttpError } from '../errors.ts';
import { planLimits } from '../limits.ts';
import type { ProfileStore } from '../profiles.ts';
import { activityOf, badges, skills, streak } from '../progress.ts';
import type { ReviewStore } from '../reviews.ts';
import { orElse, type Tables } from '../tables.ts';
import type { Settings } from './people.ts';

const measured = new URL('../../data/accuracy.json', import.meta.url);
export function publicRouter({ tables, reviews, profiles, aiPerDay }: { aiPerDay: number; tables: Tables | null; reviews: ReviewStore | null; profiles: ProfileStore | null }) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'public, max-age=60'); next(); });

  // measured: programs with known mistakes, by scripts/measure-accuracy.ts. people: what users of
  // this server said or showed about findings in their own code.
  router.get('/accuracy', async (_req, res) => {
    const people = tables ? await orElse(tables.call<{ band: string; held: number | string; total: number | string }[]>('outcome_counts', {}), []) : [];
    res.json({ measured: existsSync(measured) ? JSON.parse(readFileSync(measured, 'utf8')) : null, people: people.map((p) => ({ band: p.band, held: Number(p.held), total: Number(p.total) })) });
  });

  router.get('/plans', (_req, res) => { res.json({ plans: planLimits(aiPerDay) }); });

  router.get('/people/:handle', async (req, res) => {
    const none = () => new HttpError(404, 'no_person', 'There is no page with this address');
    const { handle } = req.params;
    if (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(handle) || !tables || !reviews || !profiles) throw none();
    const [s] = await orElse(tables.rows<Settings>('user_settings', { handle }, { order: 'updated_at', limit: 1 }), []);
    const profile = s?.portfolio?.on ? await profiles.get(s.user_id) : null;
    if (!profile || profile.suspended) throw none();
    const [digests, list] = await Promise.all([reviews.digests({ userId: s.user_id }), activityOf(tables, s.user_id)]);
    const chosen = (s.portfolio.projects ?? []).flatMap((id) => {
      const versions = digests.filter((d) => d.project.id === id);
      return versions.length ? [{ name: versions[0].project.name, score: versions[0].score, first: versions.at(-1)!.score, versions: versions.length, lines: versions[0].codeLines, languages: [...new Set(versions[0].files.map((f) => f.language))], updatedAt: versions[0].createdAt }] : [];
    });
    const run = streak([...digests.map((d) => d.createdAt), ...list.map((a) => a.created_at)]);
    // Named one by one: no email address, no code, no findings, and only the projects they chose.
    res.json({ person: { name: profile.fullName, bio: profile.bio, headline: s.portfolio.headline ?? '', link: s.portfolio.link ?? '', since: profile.createdAt, projects: chosen, skills: skills(digests, list).filter((x) => x.level > 0).map(({ id, title, level }) => ({ id, title, level })), badges: badges(digests, list, run.longest).filter((b) => b.earned).map(({ id, title, how }) => ({ id, title, how })), longestStreak: run.longest } });
  });
  return router;
}
