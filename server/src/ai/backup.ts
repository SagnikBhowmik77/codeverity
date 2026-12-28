// A second AI service for when the first one is down or used up. Any service that speaks the
// common "chat/completions" language works: Groq, OpenRouter, Mistral, or Ollama on a computer nearby.
import { z } from 'zod';
import { AiError, readAnswer, type Ai, type Question } from './gemini.ts';
import type { OnCall } from './meter.ts';
import type { AiProblem } from './types.ts';

type Options = { url: string; apiKey: string; model: string; maxChars: number; onCall?: OnCall; fetch?: typeof fetch; now?: () => number; timeoutMs?: number };
type Reply = { error?: { message?: string } | string; choices?: { finish_reason?: string; message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };

// These services want every object closed.
function closed(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(closed);
  if (!schema || typeof schema !== 'object') return schema;
  const out = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, closed(v)]));
  return out.type === 'object' && out.properties ? { ...out, additionalProperties: false } : out;
}

export function createBackup({ url, apiKey, model, maxChars, onCall = () => {}, fetch: send = fetch, now = Date.now, timeoutMs = 90_000 }: Options): Ai & { model: string; fits(q: Question<unknown>): boolean } {
  let restUntil = 0;
  return {
    model, models: [model],
    state: () => [{ model, restsUntil: restUntil > now() ? new Date(restUntil).toISOString() : null, problem: restUntil > now() ? 'busy' : null, backup: true }],
    // Free plans take only short questions, and none here can look at photos.
    fits: (q) => !q.image && !q.only && q.avoid !== model && q.system.length + q.prompt.length <= maxChars && restUntil <= now(),
    async ask(q) {
      const fail = (problem: AiProblem, detail: string, rest = 0) => {
        restUntil = Math.max(restUntil, now() + rest);
        onCall({ model, outcome: 'failed', input: 0, output: 0, problem });
        console.warn(`[ai] ${model}: ${problem}: ${detail}`);
        return new AiError(problem, detail);
      };
      const { $schema: _, ...schema } = z.toJSONSchema(q.schema);
      let res: Response;
      let body: Reply;
      try {
        res = await send(`${url.replace(/\/+$/, '')}/chat/completions`, {
          method: 'POST', signal: AbortSignal.timeout(timeoutMs),
          headers: { 'content-type': 'application/json', ...(apiKey && { authorization: `Bearer ${apiKey}` }) },
          body: JSON.stringify({ model, messages: [{ role: 'system', content: `${q.system}\nAnswer only with JSON that follows the given schema.` }, { role: 'user', content: q.prompt }], response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: closed(schema) } } }),
        });
        body = (await res.json()) as Reply;
      } catch (err) { throw fail((err as Error).name === 'TimeoutError' ? 'busy' : 'offline', (err as Error).name, 60_000); }
      if (!res.ok) {
        const detail = `${res.status} ${(typeof body.error === 'string' ? body.error : body.error?.message ?? '').slice(0, 160)}`;
        throw res.status === 429 || res.status === 413 ? fail('quota', detail, 60_000) : res.status >= 500 ? fail('busy', detail, 30_000) : fail('setup', detail);
      }
      const text = (body.choices?.[0]?.message?.content ?? '').replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
      const used = { input: body.usage?.prompt_tokens ?? 0, output: body.usage?.completion_tokens ?? 0 };
      if (!text) throw fail('refused', body.choices?.[0]?.finish_reason ?? 'no answer');
      let data;
      try { data = readAnswer(q.schema, text); } catch { throw fail('unreadable', body.choices?.[0]?.finish_reason ?? ''); }
      onCall({ model, outcome: 'ok', ...used });
      return { data, model, used };
    },
  };
}

// Only when no model of the first service can answer. A refused or unreadable answer is about the
// question, but another model may still do better, so those are tried again too.
export function withBackup(main: Ai, backup: ReturnType<typeof createBackup>): Ai {
  return {
    ...main,
    state: () => [...(main.state?.() ?? []), ...backup.state!()],
    async ask(q) {
      try { return await main.ask(q); } catch (err) {
        if (!(err instanceof AiError) || err.problem === 'internal' || !backup.fits(q)) throw err;
        console.warn(`[ai] switched to the backup model ${backup.model} (${err.problem})`);
        // What went wrong first is the more useful message.
        return backup.ask(q).catch(() => { throw err; });
      }
    },
  };
}
