// Which students may need help, from what they handed in. Only their teacher sees this, and it says
// why, because a number alone would be unfair.
import type { ReviewDigest } from './reviews.ts';
import type { Team } from './teams.ts';

export type Sign = { kind: 'missing' | 'low' | 'falling' | 'stuck' | 'repeating' | 'late'; text: string; reviewId: string | null };
export type Struggling = { userId: string; name: string; weight: number; signs: Sign[]; start: string };

const WEIGHT: Record<Sign['kind'], number> = { missing: 2, low: 2, falling: 2, stuck: 1, repeating: 1, late: 1 };
const START: Record<Sign['kind'], string> = {
  missing: 'Ask what got in the way, before talking about the code.', low: 'Look at one small part together, and start with something that works.', falling: 'Ask what has changed in the last weeks.',
  stuck: 'Ask them to show you where they are stuck. They have been trying.', repeating: 'Explain this one kind of mistake once, with their own code.', late: 'Ask whether the time was enough, and which part took the longest.',
};
const serious = (d: ReviewDigest) => d.findings.filter((f) => (f.severity === 'critical' || f.severity === 'high') && f.opinion?.verdict !== 'disagree');

export function struggling(team: Team, digests: ReviewDigest[], teachers: Set<string>, now = Date.now()): { list: Struggling[]; students: number } {
  const students = team.members.filter((m) => !teachers.has(m.id));
  const list = students.map((m): Struggling => {
    // Oldest first.
    const all = digests.filter((d) => d.author.id === m.id && d.project.assignmentId).toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
    const work = team.assignments.map((a) => ({ a, versions: all.filter((d) => d.project.assignmentId === a.id) }));
    const signs: Sign[] = [];
    // Only what was due after they joined.
    const due = work.filter(({ a }) => a.dueAt && Date.parse(a.dueAt) > Date.parse(m.joinedAt));
    const missed = due.filter(({ a, versions }) => Date.parse(a.dueAt!) < now && !versions.length);
    if (missed.length) signs.push({ kind: 'missing', reviewId: null, text: `Handed in nothing for ${missed.map(({ a }) => `“${a.title}”`).slice(0, 3).join(', ')}${missed.length > 3 ? ` and ${missed.length - 3} more` : ''}` });
    const late = due.filter(({ a, versions }) => versions.length && Date.parse(versions[0].createdAt) > Date.parse(a.dueAt!));
    if (late.length) signs.push({ kind: 'late', reviewId: late[0].versions[0].id, text: `Handed in late: ${late.map(({ a }) => `“${a.title}”`).slice(0, 3).join(', ')}` });
    const finals = work.filter((w) => w.versions.length).map((w) => ({ title: w.a.title, d: w.versions.at(-1)! })).sort((a, b) => a.d.createdAt.localeCompare(b.d.createdAt));
    const last = finals.at(-1);
    if (last && last.d.score < 50) signs.push({ kind: 'low', reviewId: last.d.id, text: `${last.d.score} out of 100 for “${last.title}”, with ${serious(last.d).length} serious ${serious(last.d).length === 1 ? 'problem' : 'problems'}` });
    if (finals.length >= 3) {
      const [a, b, c] = finals.slice(-3).map((f) => f.d.score);
      if (a > b && b > c && a - c >= 15) signs.push({ kind: 'falling', reviewId: last!.d.id, text: `The score went down three times: ${a}, ${b}, ${c}` });
    }
    const stuck = work.find(({ versions }) => versions.length >= 5 && versions.at(-1)!.score <= versions[0].score + 3 && serious(versions.at(-1)!).length > 0);
    if (stuck) signs.push({ kind: 'stuck', reviewId: stuck.versions.at(-1)!.id, text: `${stuck.versions.length} tries at “${stuck.a.title}” without getting further` });
    const counts = new Map<string, number>();
    for (const { d } of finals) for (const c of new Set(serious(d).map((f) => f.category))) counts.set(c, (counts.get(c) ?? 0) + 1);
    const [again] = [...counts].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]);
    if (again) signs.push({ kind: 'repeating', reviewId: last!.d.id, text: `The same kind of serious problem (${again[0]}) in ${again[1]} assignments` });
    signs.sort((a, b) => WEIGHT[b.kind] - WEIGHT[a.kind]);
    return { userId: m.id, name: m.name, weight: signs.reduce((n, s) => n + WEIGHT[s.kind], 0), signs, start: signs[0] ? START[signs[0].kind] : '' };
  });
  // One small sign means nothing: everybody is late once.
  return { list: list.filter((s) => s.weight >= 2).sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name)), students: students.length };
}
