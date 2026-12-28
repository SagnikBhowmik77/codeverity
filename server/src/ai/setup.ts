import type { Config } from '../config.ts';
import type { Tables } from '../tables.ts';
import { createBackup, withBackup } from './backup.ts';
import { createGemini, type Ai } from './gemini.ts';
import { createRecorder, withMemory } from './meter.ts';

// The AI as the whole server uses it: counted, with a backup if there is one, and with a memory.
export function createAi(c: Config, tables: Tables | null, send: typeof fetch = fetch): Ai | null {
  if (!c.geminiApiKey) return null;
  const onCall = createRecorder(tables);
  const main = createGemini({ apiKey: c.geminiApiKey, models: c.aiModels, onCall, fetch: send });
  const backup = c.backupAiUrl && c.backupAiModel ? createBackup({ url: c.backupAiUrl, apiKey: c.backupAiKey, model: c.backupAiModel, maxChars: c.backupAiMaxChars, onCall, fetch: send }) : null;
  return withMemory(backup ? withBackup(main, backup) : main, tables, onCall);
}
