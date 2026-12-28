// What somebody learned, as opposed to how good their code is: the understanding score, the skill
// tree, streaks, badges and revision cards. All of it is counted from things they really did.
import { habits } from './habits.ts';
import type { ReviewDigest } from './reviews.ts';
import { orElse, type Row, type Tables } from './tables.ts';

export const KINDS = ['viva', 'teach', 'interview', 'predict', 'spot', 'rebuild', 'revise', 'practice', 'challenge', 'reading', 'voice', 'round', 'hunt', 'peer'] as const;
export type Kind = (typeof KINDS)[number];
export type Activity = { id: string; kind: Kind; review_id: string | null; topic: string; points: number; data: Record<string, unknown>; created_at: string };

export async function record(tables: Tables | null, userId: string, a: { kind: Kind; reviewId?: string | null; topic?: string; points: number; data?: Row }): Promise<void> {
  if (!tables) return;
  // Practising must never fail only because it could not be counted.
  await tables.add('activity', { user_id: userId, kind: a.kind, review_id: a.reviewId ?? null, topic: (a.topic ?? '').slice(0, 80), points: Math.max(0, Math.min(1, a.points)), data: a.data ?? {} }).catch((err) => console.warn(`[progress] ${(err as Error).message}`));
}
export const activityOf = (tables: Tables | null, userId: string, limit = 1000) => (tables ? orElse(tables.rows<Activity>('activity', { user_id: userId }, { limit }), []) : Promise.resolve([]));

// Explaining and rebuilding your own code says more about understanding than a guess does.
const WEIGHT: Record<Kind, number> = { viva: 5, interview: 5, teach: 5, rebuild: 4, predict: 2, spot: 3, revise: 1, practice: 2, challenge: 1, reading: 2, voice: 5, round: 4, hunt: 3, peer: 3 };
const ENOUGH = 3;
export type Understanding = { value: number | null; from: number; needed: number; parts: { kind: Kind; times: number; value: number }[] };

// The newest results count most. Null until there is enough to say anything.
export function understanding(list: Activity[], reviewId?: string): Understanding {
  const mine = (reviewId ? list.filter((a) => a.review_id === reviewId && a.kind !== 'challenge' && a.kind !== 'reading') : list).slice(0, 60);
  const enough = reviewId ? 1 : ENOUGH;
  let [sum, weight] = [0, 0];
  mine.forEach((a, i) => { const w = WEIGHT[a.kind] * 0.96 ** i; sum += w * a.points; weight += w; });
  return {
    value: mine.length >= enough && weight ? Math.round((sum / weight) * 100) : null, from: mine.length, needed: Math.max(0, enough - mine.length),
    parts: KINDS.flatMap((kind) => { const of = mine.filter((a) => a.kind === kind); return of.length ? [{ kind, times: of.length, value: Math.round((of.reduce((n, a) => n + a.points, 0) / of.length) * 100) }] : []; }),
  };
}

const dayOf = (iso: string, offset: number) => new Date(Date.parse(iso) - offset * 60_000).toISOString().slice(0, 10);
// offset: minutes, as the browser gives it, so a day ends at midnight where the person is.
export function streak(times: string[], offset = 0, now = new Date().toISOString()) {
  const days = new Set(times.map((t) => dayOf(t, offset)));
  const before = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
  const today = dayOf(now, offset);
  let day = days.has(today) ? today : before(today); // today can still be saved
  let current = 0;
  while (days.has(day)) { current += 1; day = before(day); }
  let [longest, run, last] = [0, 0, ''];
  for (const d of [...days].sort()) { run = last && before(d) === last ? run + 1 : 1; longest = Math.max(longest, run); last = d; }
  return { current, longest, today: days.has(today), days: [...days].sort().slice(-120) };
}

export function badges(digests: ReviewDigest[], list: Activity[], longest: number) {
  const count = (kind: Kind, good = 0) => list.filter((a) => a.kind === kind && a.points >= good).length;
  const fixed = digests.filter((d) => { const old = d.previousId && digests.find((x) => x.id === d.previousId); return old && d.score > old.score; }).length;
  const all: [id: string, title: string, how: string, have: number, need: number][] = [
    ['first-review', 'First look', 'Have some code checked', digests.length, 1],
    ['ten-reviews', 'Regular', 'Have code checked 10 times', digests.length, 10],
    ['improver', 'Improver', 'Raise the score of a project with a new version', fixed, 1],
    ['five-better', 'Never finished', 'Raise a score 5 times', fixed, 5],
    ['clean', 'Clean sheet', 'Get 95 points or more', digests.filter((d) => d.score >= 95).length, 1],
    ['bug-hunter', 'Bug hunter', 'Find at least half of the bugs yourself, 3 times', count('spot', 0.5), 3],
    ['fortune', 'Fortune teller', 'Predict 10 results correctly', count('predict', 1), 10],
    ['explainer', 'Explainer', 'Do well in a viva', count('viva', 0.8) + count('voice', 0.8), 1],
    ['teacher', 'Teacher', 'Teach the AI and score 80 or more', count('teach', 0.8), 1],
    ['hired', 'Ready for the job', 'Get 80% in an interview', count('interview', 0.8), 1],
    ['memory', 'From memory', 'Rebuild a function that passes its tests', count('rebuild', 1), 1],
    ['learner', 'Learner', 'Solve 5 exercises made from your own mistakes', count('practice', 1), 5],
    ['reviser', 'It sticks', 'Revise 20 cards', count('revise'), 20],
    ['challenger', 'Challenger', 'Solve 7 daily challenges', count('challenge', 1), 7],
    ['hunter', 'Sharp eyes', 'Find the bug of the week 3 times', count('hunt', 0.01), 3],
    ['helper', 'Good neighbour', 'Review the code of 3 other people', count('peer'), 3],
    ['round', 'Under pressure', 'Get 80% in a coding round', count('round', 0.8), 1],
    ['week', 'A whole week', 'Do something 7 days in a row', longest, 7],
    ['month', 'A whole month', 'Do something 30 days in a row', longest, 30],
    ['languages', 'Many tongues', 'Have code in 3 languages checked', new Set(digests.flatMap((d) => d.files.map((f) => f.language))).size, 3],
  ];
  return all.map(([id, title, how, have, need]) => ({ id, title, how, have: Math.min(have, need), need, earned: have >= need }));
}

// Each topic opens after the ones it builds on. The level comes from what the person's own code
// and practice show.
const TREE: { id: string; title: string; needs: string[]; from: string[] }[] = [
  { id: 'style', title: 'Tidy code', needs: [], from: ['formatting', 'style', 'naming', 'unused'] },
  { id: 'basics', title: 'Working code', needs: [], from: ['syntax', 'undefined'] },
  { id: 'bugs', title: 'Edge cases', needs: ['basics'], from: ['bug', 'runtime'] },
  { id: 'practice', title: 'Good habits', needs: ['style'], from: ['practice', 'smell'] },
  { id: 'structure', title: 'Structure', needs: ['practice', 'bugs'], from: ['complexity', 'duplicate'] },
  { id: 'security', title: 'Security', needs: ['bugs'], from: ['security'] },
  { id: 'performance', title: 'Speed', needs: ['structure'], from: ['performance'] },
];
export type Skill = { id: string; title: string; needs: string[]; level: 0 | 1 | 2 | 3; open: boolean; clean: number; of: number; practised: number; next: string };
export function skills(digests: ReviewDigest[], list: Activity[]): Skill[] {
  const recent = digests.slice(0, 10);
  const seen = habits(digests).habits;
  const out: Skill[] = [];
  for (const t of TREE) {
    // The last ten checked versions without a real problem of this kind.
    const looked = recent.filter((d) => d.hasAi || !['security', 'performance', 'bugs'].includes(t.id));
    const clean = looked.filter((d) => !d.findings.some((f) => t.from.includes(f.category) && f.severity !== 'info' && f.severity !== 'low')).length;
    const practised = list.filter((a) => t.from.includes(a.topic) && a.points >= 0.6).length;
    const share = looked.length ? clean / looked.length : 0;
    const level = looked.length < 2 ? 0 : share >= 0.9 && practised >= 3 ? 3 : share >= 0.7 && practised >= 1 ? 2 : share >= 0.4 || practised >= 1 ? 1 : 0;
    const open = t.needs.every((n) => out.find((x) => x.id === n)!.level >= 1);
    const habit = seen.find((h) => t.from.includes(h.category) && h.trend !== 'gone');
    const next = looked.length < 2 ? 'Have two versions of your code checked, with the AI review on.' : level === 3 ? 'Keep it up.' : habit ? `"${habit.example.issue}" came back in ${habit.seen} of ${habit.of} reviews. Practise it.` : practised < (level === 2 ? 3 : 1) ? 'Solve an exercise or a revision card about this.' : 'Submit new code without problems of this kind.';
    out.push({ id: t.id, title: t.title, needs: t.needs, level, open, clean, of: looked.length, practised, next });
  }
  return out;
}

// ── revision cards ──────────────────────────────────────────────────────────
const DAYS = [1, 3, 7, 14, 30, 60, 120];
export const GRADES = ['again', 'hard', 'good'] as const;
export function nextTime(step: number, grade: (typeof GRADES)[number], now = Date.now()): { step: number; due_at: string } {
  const to = grade === 'again' ? 0 : grade === 'hard' ? step : Math.min(step + 1, DAYS.length);
  const wait = grade === 'again' ? 10 * 60_000 : DAYS[Math.max(0, to - 1)] * 86_400_000;
  return { step: to, due_at: new Date(now + wait).toISOString() };
}

// ── how sure CodeVerity was, and whether it was right ───────────────────────
type Judged = { source: string; severity: string; opinion: { verdict: string } | null; fix: { status: string } | null };
export function bandOf(f: Judged): string {
  if (f.source === 'static') return 'automatic';
  if (f.opinion?.verdict === 'agree') return 'ai-agreed';
  if (f.opinion?.verdict === 'disagree') return 'ai-doubted';
  if (f.fix?.status === 'checked') return 'ai-fix-tested';
  return 'ai-alone';
}
export async function outcome(tables: Tables | null, reviewId: string, f: Judged & { id: string; category: string }, held: boolean, how: 'reproduced' | 'fixed' | 'dismissed' | 'judged' | 'withdrawn'): Promise<void> {
  if (!tables) return;
  await tables.add('finding_outcomes', { finding_id: f.id, review_id: reviewId, band: bandOf(f), category: f.category, held, how }, { on: 'finding_id' }).catch((err) => console.warn(`[outcomes] ${(err as Error).message}`));
}
