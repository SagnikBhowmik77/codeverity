import { z } from 'zod';
import type { OnCall } from './meter.ts';
import type { AiProblem } from './types.ts';

export class AiError extends Error {
  problem: AiProblem;
  constructor(problem: AiProblem, detail = '') {
    super(detail ? `${problem}: ${detail}` : problem);
    this.problem = problem;
  }
}

export type Question<T> = {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  // A model that must not answer, so a second opinion never comes from the first model.
  avoid?: string;
  // The only model that may answer, for comparing them.
  only?: string;
  // A photo to look at, as base64.
  image?: { mimeType: string; data: string };
  // The answer may be used again when exactly the same is asked (see meter.ts).
  keep?: boolean;
};
// used: tokens. savedAt: when this answer was first given, if it was not asked for now.
export type Answer<T> = { data: T; model: string; used?: { input: number; output: number }; savedAt?: string };
export interface Ai {
  // Which models can be asked now, and until when the others rest.
  state?(): { model: string; restsUntil: string | null; problem: AiProblem | null; backup?: boolean }[];
  ask<T>(question: Question<T>): Promise<Answer<T>>;
  models?: string[]; // that can be asked
}

type Options = { apiKey: string; models: string[]; fetch?: typeof fetch; now?: () => number; attemptMs?: number; totalMs?: number; onCall?: OnCall };
type Reply = {
  error?: { message?: string; details?: { violations?: { quotaId?: string }[] }[] };
  candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
};

const MINUTE = 60_000;
// Postgres cannot store these, and nothing real needs them.
const clean = (_key: string, value: unknown) => (typeof value === 'string' ? value.toWellFormed().replaceAll('\0', '') : value);

export const readAnswer = <T>(schema: z.ZodType<T>, text: string): T => schema.parse(JSON.parse(text, clean));

// Free limits are counted per model, so when one is busy or used up the next one is asked.
export function createGemini({ apiKey, models, fetch: send = fetch, now = Date.now, attemptMs = 75_000, totalMs = 170_000, onCall = () => {} }: Options): Ai {
  const restUntil = new Map<string, { time: number; problem: AiProblem }>();

  async function askOne<T>(model: string, { system, prompt, schema, image }: Question<T>, timeout: number): Promise<{ data: T; used: { input: number; output: number } }> {
    const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
    const rest = (problem: AiProblem, ms: number, detail: string) => {
      restUntil.set(model, { time: now() + ms, problem });
      return new AiError(problem, detail);
    };
    let res: Response;
    let body: Reply;
    try {
      res = await send(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(timeout),
        headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [...(image ? [{ inlineData: image }] : []), { text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseJsonSchema: jsonSchema },
        }),
      });
      body = (await res.json()) as Reply;
    } catch (err) {
      const slow = (err as Error).name === 'TimeoutError';
      throw slow ? rest('busy', MINUTE, 'no answer in time') : new AiError('offline', (err as Error).name);
    }
    if (!res.ok) {
      const detail = `${res.status} ${body.error?.message?.slice(0, 160) ?? ''}`;
      if (res.status === 429) {
        const daily = body.error?.details?.some((d) => d.violations?.some((v) => v.quotaId?.includes('PerDay')));
        throw rest('quota', daily ? 60 * MINUTE : MINUTE, detail);
      }
      if (res.status >= 500) throw rest('busy', MINUTE / 2, detail);
      if (res.status === 404) throw rest('setup', 60 * MINUTE, detail);
      throw new AiError('setup', detail);
    }
    const answer = body.candidates?.[0];
    const text = answer?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new AiError('refused', answer?.finishReason ?? 'no answer');
    try {
      // Thinking is paid for like the answer itself.
      const u = body.usageMetadata;
      return { data: readAnswer(schema, text), used: { input: u?.promptTokenCount ?? 0, output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0) } };
    } catch {
      throw new AiError('unreadable', answer?.finishReason);
    }
  }

  return {
    models,
    state: () => models.map((model) => { const r = restUntil.get(model); return r && r.time > now() ? { model, restsUntil: new Date(r.time).toISOString(), problem: r.problem } : { model, restsUntil: null, problem: null }; }),
    async ask(question) {
      const deadline = now() + totalMs;
      const problems: AiProblem[] = [];
      for (const model of models) {
        if (model === question.avoid || (question.only && model !== question.only)) continue;
        const resting = restUntil.get(model);
        if (resting && resting.time > now()) {
          problems.push(resting.problem);
          continue;
        }
        const left = deadline - now();
        if (left < 5_000) break;
        try {
          const { data, used } = await askOne(model, question, Math.min(attemptMs, left));
          onCall({ model, outcome: 'ok', ...used });
          return { data, model, used };
        } catch (err) {
          const problem = err instanceof AiError ? err.problem : 'internal';
          console.warn(`[ai] ${model}: ${(err as Error).message}`);
          problems.push(problem);
          onCall({ model, outcome: 'failed', input: 0, output: 0, problem });
        }
      }
      // "Try again soon" is the more useful answer when only some models are used up for the day.
      const order: AiProblem[] = ['busy', 'unreadable', 'refused', 'quota', 'offline', 'setup', 'internal'];
      throw new AiError(order.find((p) => problems.includes(p)) ?? 'busy');
    },
  };
}
