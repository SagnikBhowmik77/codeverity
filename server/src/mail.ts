import type { Severity } from './analysis/types.ts';
import type { ReviewStore } from './reviews.ts';

// Tells people that a review has finished, if they asked for that in their settings. The email has
// the project's name and some counts, never code or findings.

export type Email = { to: string; subject: string; text: string; html: string };
export type SendEmail = (email: Email) => Promise<void>;
export type FinishedReview = { id: string; userId: string; project: string; failed: boolean; score: number | null; severities: Partial<Record<Severity, number>>; ai: 'none' | 'done' | 'failed' };

// Brevo's web address for sending, because free servers on Render may not use the ports for email.
export function brevoSender({ apiKey, from, fetch: post = fetch }: { apiKey: string; from: string; fetch?: typeof fetch }): SendEmail {
  return async ({ to, subject, text, html }) => {
    const res = await post('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { email: from, name: 'CodeVerity' }, to: [{ email: to }], subject, textContent: text, htmlContent: html }),
      signal: AbortSignal.timeout(15_000),
    });
    // Only the code: Brevo's sentence can contain the address.
    if (!res.ok) throw new Error(`Brevo answered ${res.status} ${((await res.json().catch(() => null)) as { code?: string } | null)?.code ?? ''}`.trim());
  };
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function finishedEmail(review: FinishedReview, appUrl: string): Omit<Email, 'to'> {
  const { critical = 0, high = 0, medium = 0, low = 0 } = review.severities;
  const serious = critical + high;
  const lines = review.failed
    ? ['The checks could not finish. Your code is saved, and you can start them again on the review page.']
    : [
      `Score: ${review.score} out of 100, from the automatic checks.`,
      serious + medium + low === 0 ? 'No problems were found.' : `Problems found: ${serious} serious, ${medium} medium, ${low} low.`,
      ...(review.ai === 'failed' ? ['The AI review did not finish. You can start it again on the review page.'] : []),
    ];
  const link = `${appUrl}/reviews/${review.id}`;
  const why = 'You get this because you turned on emails in your CodeVerity settings. You can turn them off there:';
  return {
    // One line, whatever the project is called.
    subject: `${review.failed ? 'Your review could not be finished' : 'Your review is ready'}: ${review.project.replace(/\s+/g, ' ')}`,
    text: [review.project, '', ...lines, '', link, '', why, `${appUrl}/settings`].join('\n'),
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;line-height:1.5"><h1 style="font-size:20px">${escape(review.project)}</h1>${lines.map((l) => `<p>${escape(l)}</p>`).join('')}<p><a href="${escape(link)}">Open the review</a></p><p style="color:#666;font-size:13px">${why} <a href="${escape(appUrl)}/settings">Settings</a></p></div>`,
  };
}

export interface Notifier { add(id: string): void; idle(): Promise<void> }

// Call add() whenever a part of a review has ended. claimEmail() says whether all of it has, and
// answers only once for each review.
export function createNotifier(store: ReviewStore, { addressOf, send, appUrl }: { addressOf: (userId: string) => Promise<string | null>; send: SendEmail; appUrl: string }): Notifier {
  let last: Promise<void> = Promise.resolve();
  return {
    add(id) {
      last = last.then(async () => {
        try {
          const review = await store.claimEmail(id);
          const to = review && (await addressOf(review.userId));
          if (to) await send({ to, ...finishedEmail(review, appUrl) });
        } catch (err) {
          console.error(`[mail] review ${id}: ${(err as Error).message}`);
        }
      });
    },
    idle: () => last,
  };
}
