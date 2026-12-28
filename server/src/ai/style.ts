import { z } from 'zod';
import { maskSecrets } from '../secrets.ts';
import { plain } from './toolkit.ts';
import { FOCUS, STRICTNESS, TONES } from './types.ts';

export const styleSchema = z.strictObject({
  name: plain(60).default(''),
  focus: z.array(z.enum(FOCUS)).max(FOCUS.length).transform((f) => [...new Set(f)]).default([]),
  strictness: z.enum(STRICTNESS).default('normal'),
  tone: z.enum(TONES).default('plain'),
  note: plain(600).transform((s) => maskSecrets(s).code).default(''),
});
