import { Worker } from 'node:worker_threads';
import type { Changed } from '../github.ts';
import type { MaskedSecret, ReviewStore } from '../reviews.ts';
import type { DataModel } from './datamodel.ts';
import type { Flow } from './flow.ts';
import type { Health } from './health.ts';
import type { Renamed, Wish } from './rename.ts';
import type { readyOf } from './worker.ts';
import type { Runnable } from './runnable.ts';
import type { removal } from '../changes.ts';
import type { Analysis, Report, SourceFile } from './types.ts';
import type { Mutant } from './variants.ts';

export interface Checker {
  add(id: string): void;
  // Checks code without saving anything, after whatever is running now.
  analyse(files: SourceFile[], maskedSecrets: MaskedSecret[], changed?: Changed): Promise<Analysis>;
  // JavaScript and TypeScript as one kind of plain script, for running in the browser.
  // With trace, the scripts also tell which lines run and what the variables hold.
  prepare(files: SourceFile[], trace?: boolean): Promise<Runnable[]>;
  mutants(file: SourceFile): Promise<Mutant[]>;
  health(files: SourceFile[]): Promise<Health>;
  // The flowchart of one function. Null when it cannot be drawn.
  flow(file: SourceFile, name: string, line: number): Promise<Flow | null>;
  dataModel(files: SourceFile[]): Promise<DataModel>;
  ready(files: SourceFile[], secrets: MaskedSecret[]): Promise<ReturnType<typeof readyOf>>;
  rename(files: SourceFile[], wishes: Wish[]): Promise<Renamed>;
  // What speaks against deleting a function.
  removal(files: SourceFile[], report: Report, index: number): ReturnType<typeof removal>;
  // Queues every review that is still waiting.
  resume(): Promise<void>;
  // Resolves when nothing is waiting or running.
  idle(): Promise<void>;
  close(): Promise<void>;
}

const WORKER = new URL('./worker.ts', import.meta.url);
// A parser never gives memory back, so after a big job the thread is replaced.
const TOO_MUCH = 300 * 1_048_576;

// One review at a time: free hosting has little memory, and most reviews take under a second.
// The largest ones need 15 seconds on a normal computer, and much longer on a free server.
export function createChecker(store: ReviewStore, { timeoutMs = 240_000, workerUrl = WORKER, onDone = (_id: string) => {}, onFail = (_id: string) => {} } = {}): Checker {
  const queue: string[] = [];
  let worker: Worker | null = null;
  let running: Promise<void> | null = null;

  async function stop() {
    const old = worker;
    worker = null;
    await old?.terminate();
  }

  let turn: Promise<unknown> = Promise.resolve();
  function inThread<T>(job: object): Promise<T> {
    const mine = turn.then(() => now<T>(job));
    turn = mine.catch(() => {});
    return mine;
  }

  const analyse = (files: SourceFile[], maskedSecrets: MaskedSecret[], changed?: Changed) => inThread<Analysis>({ files, maskedSecrets, changed });

  function now<T>(job: object): Promise<T> {
    if (!worker) {
      // Submitted code is only read, never run. Even so, the thread gets none of the server's keys.
      worker = new Worker(workerUrl, { env: {}, resourceLimits: { maxOldGenerationSizeMb: 256 } });
      worker.unref();
    }
    const w = worker;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => done(new Error('took too long')), timeoutMs);
      const onMessage = (m: { result?: T; error?: string }) => (m.result ? done(null, m.result) : done(new Error(m.error)));
      const onError = (err: Error) => done(err);
      const onExit = () => done(new Error('the checking thread stopped'));
      function done(err: Error | null, result?: T) {
        clearTimeout(timer);
        w.off('message', onMessage).off('error', onError).off('exit', onExit);
        if (!err) return process.memoryUsage().rss > TOO_MUCH ? void stop().finally(() => resolve(result!)) : resolve(result!);
        // It may be stuck or broken, so the next review gets a new thread.
        w.on('error', () => {});
        void stop().finally(() => reject(err));
      }
      w.on('message', onMessage).on('error', onError).on('exit', onExit);
      w.postMessage(job);
    });
  }

  async function check(id: string) {
    try {
      const work = await store.start(id);
      if (!work) return;
      await store.finish(id, await analyse(work.files, work.maskedSecrets, work.changed));
    } catch (err) {
      console.error(`[checker] review ${id}: ${(err as Error).message}`);
      // If even this fails, the review is picked up again at the next start.
      await store.fail(id).then(() => onFail(id), () => {});
      return;
    }
    onDone(id);
  }

  async function run() {
    while (queue.length) {
      await check(queue[0]);
      queue.shift();
    }
    running = null;
  }

  const checker: Checker = {
    analyse,
    prepare: (files, trace) => inThread<Runnable[]>({ prepare: files, trace }),
    mutants: (file) => inThread<Mutant[]>({ mutants: file }),
    health: (files) => inThread<Health>({ health: files }),
    flow: async (file, name, line) => (await inThread<{ found: Flow | null }>({ flow: file, name, line })).found,
    dataModel: (files) => inThread<DataModel>({ tables: files }),
    ready: (files, secrets) => inThread({ ready: files, secrets }),
    rename: (files, wishes) => inThread<Renamed>({ rename: files, wishes }),
    removal: (files, report, index) => inThread({ removal: files, report, index }),
    add(id) {
      if (!queue.includes(id)) queue.push(id);
      running ??= run();
    },
    async resume() {
      try {
        for (const id of await store.waiting()) checker.add(id);
      } catch (err) {
        console.error(`[checker] could not load waiting reviews: ${(err as Error).message}`);
      }
    },
    idle: async () => { await running; },
    async close() {
      queue.length = 0;
      await stop();
      await running;
    },
  };
  return checker;
}
