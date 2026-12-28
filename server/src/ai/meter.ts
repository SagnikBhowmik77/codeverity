// Who asked the AI what, how much it was, and answers that are already there.
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { orElse, type Tables } from '../tables.ts';
import type { Ai, Question } from './gemini.ts';
import type { AiProblem } from './types.ts';

// Set where a request comes in or a review starts, and read when a model has answered.
export type Asker = { userId: string; reviewId: string | null; tool: string; fresh?: boolean };
export const asker = new AsyncLocalStorage<Asker>();

export type Call = { model: string; outcome: 'ok' | 'saved' | 'failed'; input: number; output: number; problem?: AiProblem };
export type OnCall = (call: Call) => void;

// Prices of the paid plan for a million tokens, in US dollars, from ai.google.dev/gemini-api/docs/pricing,
// read on 23 December 2026. The free plan costs nothing; this says what the same use would cost.
// A model that is not here is shown without a price.
type Price = { in: number; out: number; from?: string };
export const PRICES: Record<string, Price[]> = {
  'gemini-3.6-flash': [{ in: 0.75, out: 3.75 }, { in: 1.5, out: 7.5, from: '2027-01-01' }],
  'gemini-3-flash-preview': [{ in: 0.5, out: 3 }],
  'gemini-3.5-flash-lite': [{ in: 0.3, out: 2.5 }],
  'gemini-3.1-flash-lite': [{ in: 0.25, out: 1.5 }],
};
export const PRICES_READ = '2026-12-23';
export function costOf(model: string, input: number, output: number, day = new Date().toISOString().slice(0, 10)): number | null {
  const price = PRICES[model]?.findLast((p) => !p.from || p.from <= day);
  return price ? (input * price.in + output * price.out) / 1_000_000 : null;
}

const KEEP_DAYS = 30;
export const CALL_DAYS = 180;

export function createRecorder(tables: Tables | null): OnCall {
  return (c) => {
    const who = asker.getStore();
    // Counting must never stop an answer.
    if (tables) void orElse(tables.add('ai_calls', { user_id: who?.userId ?? null, review_id: who?.reviewId ?? null, tool: (who?.tool ?? '').slice(0, 60), model: c.model.slice(0, 100), tokens_in: c.input, tokens_out: c.output, outcome: c.outcome, problem: c.problem ?? '' }), null).catch((err) => console.warn(`[ai] could not count a request: ${err.message}`));
  };
}

const keyOf = (q: Question<unknown>) => createHash('sha256').update(JSON.stringify([q.system, q.prompt, q.avoid ?? '', q.only ?? '', z.toJSONSchema(q.schema)])).digest('hex');

// The same question about the same code gets the same answer, without asking again. The question
// holds the code, the rules and the wording, so a change to any of them is a new question.
export function withMemory(ai: Ai, tables: Tables | null, onCall: OnCall = () => {}): Ai {
  if (!tables) return ai;
  type Saved = { model: string; data: unknown; tokens_in: number; tokens_out: number; created_at: string };
  return {
    ...ai,
    async ask(q) {
      const who = asker.getStore();
      if (!q.keep || !who) return ai.ask(q);
      const key = keyOf(q);
      if (!who.fresh) {
        const [found] = await tables.rows<Saved>('ai_cache', { user_id: who.userId, key, created_at: { after: new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString() } }, { limit: 1 }).catch(() => []);
        const good = found && q.schema.safeParse(found.data);
        if (good?.success) {
          onCall({ model: found.model, outcome: 'saved', input: found.tokens_in, output: found.tokens_out });
          return { data: good.data, model: found.model, savedAt: found.created_at };
        }
      }
      const answer = await ai.ask(q);
      await tables.add('ai_cache', { user_id: who.userId, key, review_id: who.reviewId, model: answer.model, data: answer.data as object, tokens_in: answer.used?.input ?? 0, tokens_out: answer.used?.output ?? 0, created_at: new Date().toISOString() }, { on: 'user_id,key' }).catch(() => {});
      return answer;
    },
  };
}

// Old answers and old counts are of no use to anybody.
export async function forgetOld(tables: Tables, now = Date.now()) {
  const before = (days: number) => ({ created_at: { before: new Date(now - days * 86_400_000).toISOString() } });
  await orElse(tables.remove('ai_cache', before(KEEP_DAYS)), 0);
  await orElse(tables.remove('ai_calls', before(CALL_DAYS)), 0);
}
