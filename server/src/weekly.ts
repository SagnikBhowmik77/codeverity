// The email of the week: what somebody did, what got better, and one thing to look at next.
import { habits } from './habits.ts';
import type { Email, SendEmail } from './mail.ts';
import { activityOf, streak, understanding, type Activity } from './progress.ts';
import type { ReviewDigest, ReviewStore } from './reviews.ts';
import { orElse, type Tables } from './tables.ts';

const WEEK = 7 * 86_400_000;
export type Week = { reviews: number; projects: string[]; before: number | null; now: number | null; fixed: number; practised: number; streak: number; understanding: number | null; habit: { issue: string; seen: number; of: number } | null; due: number };

export function weekOf(digests: ReviewDigest[], list: Activity[], due: number, now = Date.now()): Week {
  const since = now - WEEK;
  const recent = digests.filter((d) => Date.parse(d.createdAt) > since);
  const mean = (of: ReviewDigest[]) => (of.length ? Math.round(of.reduce((n, d) => n + d.score, 0) / of.length) : null);
  const habit = habits(digests).habits.find((h) => h.trend !== 'gone');
  return {
    reviews: recent.length, projects: [...new Set(recent.map((d) => d.project.name))].slice(0, 5),
    now: mean(recent), before: mean(digests.filter((d) => Date.parse(d.createdAt) <= since && Date.parse(d.createdAt) > since - WEEK)),
    fixed: recent.filter((d) => { const old = digests.find((x) => x.id === d.previousId); return old && d.score > old.score; }).length,
    practised: list.filter((a) => Date.parse(a.created_at) > since).length,
    streak: streak([...digests.map((d) => d.createdAt), ...list.map((a) => a.created_at)], 0, new Date(now).toISOString()).current,
    understanding: understanding(list).value, habit: habit ? { issue: habit.example.issue, seen: habit.seen, of: habit.of } : null, due,
  };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Null when there is nothing to tell: an empty week needs no email.
export function weeklyEmail(w: Week, appUrl: string): Omit<Email, 'to'> | null {
  if (!w.reviews && !w.practised && !w.due) return null;
  const lines = [
    w.reviews ? `You had ${w.reviews} ${w.reviews === 1 ? 'version' : 'versions'} checked: ${w.projects.join(', ')}.` : 'You had no code checked this week.',
    ...(w.now !== null ? [w.before === null ? `Your average score was ${w.now}.` : `Your average score was ${w.now}. The week before it was ${w.before}.`] : []),
    ...(w.fixed ? [`${w.fixed} of them ${w.fixed === 1 ? 'was' : 'were'} better than the version before.`] : []),
    ...(w.practised ? [`You practised ${w.practised} ${w.practised === 1 ? 'time' : 'times'}.${w.understanding === null ? '' : ` Your understanding score is ${w.understanding}.`}`] : []),
    ...(w.streak > 1 ? [`Your streak is ${w.streak} days.`] : []),
    ...(w.habit ? [`Look out for this one. It came back in ${w.habit.seen} of ${w.habit.of} reviews: ${w.habit.issue}`] : []),
    ...(w.due ? [`${w.due} revision ${w.due === 1 ? 'card is' : 'cards are'} waiting for you.`] : []),
  ];
  const why = 'You get this once a week because you turned it on in your CodeVerity settings. You can turn it off there:';
  return {
    subject: 'Your week in CodeVerity',
    text: [...lines, '', `${appUrl}/learn`, '', why, `${appUrl}/settings`].join('\n'),
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;line-height:1.5"><h1 style="font-size:20px">Your week</h1>${lines.map((l) => `<p>${escape(l)}</p>`).join('')}<p><a href="${escape(appUrl)}/learn">Go on learning</a></p><p style="color:#666;font-size:13px">${why} <a href="${escape(appUrl)}/settings">Settings</a></p></div>`,
  };
}

// Sends what is due. Each person is marked first, so nobody gets the same week twice.
export async function sendWeekly({ tables, store, addressOf, send, appUrl, now = Date.now() }: { tables: Tables; store: ReviewStore; addressOf: (id: string) => Promise<string | null>; send: SendEmail; appUrl: string; now?: number }): Promise<number> {
  const due = await orElse(tables.rows<{ user_id: string }>('user_settings', { weekly_email: true, weekly_sent_at: { before: new Date(now - WEEK).toISOString() } }, { order: 'weekly_sent_at', newest: false, limit: 40 }), []);
  let sent = 0;
  for (const { user_id } of due) {
    try {
      const mine = await tables.change('user_settings', { user_id, weekly_sent_at: { before: new Date(now - WEEK).toISOString() } }, { weekly_sent_at: new Date(now).toISOString() });
      if (!mine.length) continue;
      const [digests, list, cards] = await Promise.all([store.digests({ userId: user_id }), activityOf(tables, user_id), tables.count('revision_cards', { user_id, due_at: { before: new Date(now).toISOString() } })]);
      const email = weeklyEmail(weekOf(digests, list, cards, now), appUrl);
      const to = email && await addressOf(user_id);
      if (to) { await send({ to, ...email }); sent += 1; }
    } catch (err) { console.error(`[weekly] ${user_id}: ${(err as Error).message}`); }
  }
  return sent;
}
