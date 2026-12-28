// The fourth round of AI tools for a finished review: praise, design patterns, and reviewers who
// know one field well. They follow the same rules as ai/tools.ts.
import { z } from 'zod';
import type { SourceFile } from '../analysis/types.ts';
import { HttpError } from '../errors.ts';
import { isProgram } from '../languages.ts';
import { show, system } from './prompts.ts';
import { cut, define, listing, nothing, place, quoteOf, type Tool } from './toolkit.ts';

const has = (test: RegExp) => (f: SourceFile) => isProgram(f.language) && test.test(f.content);
export const FIELDS: Record<'ml' | 'react' | 'android' | 'arduino' | 'shellCheck', (f: SourceFile) => boolean> = {
  ml: has(/^\s*(?:import|from)\s+(?:sklearn|torch|tensorflow|keras|xgboost|lightgbm|catboost|statsmodels|transformers)\b|train_test_split|\.fit\s*\(/m),
  react: has(/from\s+["']react(?:-native|-dom)?["']|require\(["']react["']\)|\buse(?:State|Effect|Memo|Callback|Ref|Reducer)\s*\(/),
  android: (f) => /(?:^|\/)AndroidManifest\.xml$/.test(f.fileName) || (['java', 'kotlin'].includes(f.language) && /^\s*import\s+(?:android|androidx)\./m.test(f.content)),
  arduino: (f) => /\.ino$/i.test(f.fileName) || (['cpp', 'python'].includes(f.language) && /#include\s*<(?:Arduino|avr\/|SPI|Wire|WiFi|ESP|esp_|freertos|stm32)|\b(?:digitalWrite|analogRead|pinMode)\s*\(|^\s*(?:import|from)\s+machine\b/m.test(f.content)),
  shellCheck: (f) => f.language === 'shell',
};
export const fieldsOf = (files: SourceFile[]) => Object.entries(FIELDS).filter(([, fits]) => files.some(fits)).map(([name]) => name);

export const STUDIO_TOOLS = {
  praise: define({
    input: nothing, key: () => '', shared: true,
    async run({ files, wording, ai }) {
      const { data, model } = await ai.ask({
        system: system('Say what the author of this code did well, so that they keep doing it. Be honest: praise only what is really there. Write to them as "you".', wording),
        schema: z.object({
          summary: z.string().describe('Two or three sentences: what is the strongest side of this code'),
          items: z.array(z.object({ fileName: z.string(), line: z.int(), quote: quoteOf, title: z.string().describe('What was done well, in a few words'), why: z.string().describe('What it prevents or makes easier, in this program'), skill: z.string().describe('The skill it shows, in one to three words, such as "error handling"') })),
          next: z.string().describe('One thing they are close to doing well, and the smallest step to get there'),
        }),
        prompt: ['Find up to 6 places where the author made a good choice that they could have made badly: a check that prevents a crash, a clear name, a function with one job, the right data structure, a useful test.', 'Point to the lines. Do not praise what every program has, what a framework does by itself, or code that is wrong. Do not flatter: if only one thing is good, name one. If nothing stands out, leave the list empty and say so kindly in the summary.', '', show(files)].join('\n'),
      });
      const items = data.items.flatMap((i) => { const at = place(files, i); return at && i.title.trim() ? [{ ...at, title: cut(i.title, 160), why: cut(i.why, 900), skill: cut(i.skill, 40) }] : []; }).slice(0, 6);
      return { model, summary: cut(data.summary, 1200), items, dropped: data.items.length - items.length, next: cut(data.next, 700) };
    },
  }),
  patterns: define({
    input: nothing, key: () => '', shared: true,
    async run({ files, wording, ai }) {
      const code = files.filter((f) => isProgram(f.language));
      if (!code.length) throw new HttpError(409, 'nothing_here', 'There is no program in this review.');
      const { data, model } = await ai.ask({
        system: system('Find the design patterns in this code, and judge whether each one earns its place.', wording),
        schema: z.object({
          summary: z.string().describe('Two or three sentences on how the code is designed'),
          used: z.array(z.object({ pattern: z.string().describe('The usual name, such as "Factory" or "Observer"'), fileName: z.string(), line: z.int(), quote: quoteOf, does: z.string().describe('What it does here, in one or two sentences'), verdict: z.enum(['fits', 'overkill', 'misused']), why: z.string(), simpler: z.string().describe('For overkill or misused: the simpler or right code. Otherwise empty') })),
          tempting: z.array(z.object({ pattern: z.string(), where: z.string(), why: z.string().describe('Why the plain code there is better') })).describe('Patterns somebody might want to add here that would be overkill. At most 3'),
          missing: z.array(z.object({ pattern: z.string(), fileName: z.string(), line: z.int(), quote: quoteOf, why: z.string().describe('The trouble in this code that it would end') })).describe('Only where the code already suffers without it. At most 2, often none'),
        }),
        prompt: ['Name a pattern only if its parts are really in the code. A class with one method is not a Strategy, and one shared variable is not always a Singleton.', 'A pattern is overkill when there is only one case it could ever choose from, or when it takes more lines than what it organises.', 'Give at most 10 in "used".', '', show(code)].join('\n'),
      });
      const used = data.used.flatMap((u) => { const at = place(code, u); return at ? [{ ...at, pattern: cut(u.pattern, 60), does: cut(u.does, 600), verdict: u.verdict, why: cut(u.why, 900), simpler: u.verdict === 'fits' ? '' : cut(u.simpler, 2000) }] : []; }).slice(0, 10);
      const missing = data.missing.flatMap((m) => { const at = place(code, m); return at ? [{ ...at, pattern: cut(m.pattern, 60), why: cut(m.why, 800) }] : []; }).slice(0, 2);
      return { model, summary: cut(data.summary, 1200), used, missing, dropped: data.used.length - used.length, tempting: data.tempting.slice(0, 3).map((x) => ({ pattern: cut(x.pattern, 60), where: cut(x.where, 200), why: cut(x.why, 600) })) };
    },
  }),
  ml: listing('Review machine learning code. Look for mistakes that make the results look better than they are, or impossible to repeat.', [
    'Look for: data leakage (scaling, filling gaps, choosing features or oversampling before the split; the same person or a later date on both sides of the split; the target hidden in a feature), a test set used to choose the model, a metric that does not fit (accuracy on rare classes, a regression metric on classes), no comparison with a simple baseline, missing random seeds, a model left in training mode while it is tested, gradients that are never cleared, and preprocessing that differs between training and use.',
    'For each, say in which direction the result is wrong and roughly how much that can matter.',
  ], FIELDS.ml, 'No machine learning code was found. This looks for scikit-learn, PyTorch, TensorFlow, Keras, XGBoost and the like.'),
  react: listing('Review React code for needless re-rendering and for mistakes with hooks.', [
    'Look for: hooks called in a condition or loop, missing or wrong dependencies, effects that never clean up, state that could be worked out from other state, an effect that sets state it depends on, stale values in callbacks and timers, list keys made from the index where the list changes, state changed in place, components defined inside components, and new objects or functions passed to memoised children.',
    'Report a re-render only if it is wrong or costs something people can notice. Do not ask for useMemo or useCallback everywhere, and say so where they are used without need.',
  ], FIELDS.react, 'No React code was found in this review.'),
  android: listing('Review Android code for problems with the battery, permissions and the life cycle of screens.', [
    'Look for: listeners, receivers, location updates or wake locks that are never given back, work that goes on in the background without WorkManager, polling, network or database work on the main thread, a Context or View kept in a static field or a long-living object, state lost when the phone is turned, coroutines or threads that outlive their screen, permissions asked for but not needed, asked too early, or used without checking, exported components without protection, and cleartext traffic.',
    'Say what the person with the phone would notice.',
  ], FIELDS.android, 'No Android code was found in this review.'),
  arduino: listing('Review code for a microcontroller such as Arduino, ESP32 or STM32. Think about little memory and exact timing.', [
    'Look for: text that is not kept in flash with F() or PROGMEM, the String class in a loop, large arrays on the stack, memory asked for again and again, delay() that blocks buttons or sensors, comparisons of millis() that break when it starts again at zero, variables shared with an interrupt without volatile or without protection, long work or Serial inside an interrupt, whole numbers that overflow (int has 16 bits on an Uno), buttons without debouncing, floating input pins, waiting for something without a time limit, and pins or voltages that do not fit the board named in the code.',
    'Say for which boards it matters. If the board is not clear, say what you assumed.',
  ], FIELDS.arduino, 'No microcontroller code was found. This looks for .ino files, Arduino, ESP32 and STM32 code, and MicroPython.'),
  shellCheck: listing('Review shell scripts. The most important question: what is the worst this can do on a computer where something is not as the author expected?', [
    'Look for: commands that delete or overwrite, and what happens to them when a variable is empty, a folder is missing or a name has a space; commands that go on after an error; scripts run straight from the internet; more rights than needed; secrets on the command line; and leftovers when the script stops halfway.',
    'Give the safer command in full, and where it helps the option that only shows what would happen, such as --dry-run or -WhatIf.',
  ], FIELDS.shellCheck, 'No shell script was found. This reads .sh, .bash, .ps1, .bat and .cmd files.'),
} satisfies Record<string, Tool>;
