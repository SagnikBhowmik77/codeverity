// Runs in its own thread, so checking a large file never holds up other people's requests.
import { parentPort } from 'node:worker_threads';
import type { Changed } from '../github.ts';
import type { MaskedSecret } from '../reviews.ts';
import { removal } from '../changes.ts';
import { analyse } from './analyse.ts';
import { dataModel } from './datamodel.ts';
import { flow } from './flow.ts';
import { health } from './health.ts';
import { launch, privacy, readiness, region } from './ready.ts';
import { rename, type Wish } from './rename.ts';
import { prepare } from './runnable.ts';
import type { Report, SourceFile } from './types.ts';
import { mutants } from './variants.ts';

type Job = { files: SourceFile[]; maskedSecrets: MaskedSecret[]; changed?: Changed } | { prepare: SourceFile[]; trace?: boolean } | { mutants: SourceFile } | { health: SourceFile[] }
  | { flow: SourceFile; name: string; line: number } | { tables: SourceFile[] } | { ready: SourceFile[]; secrets: MaskedSecret[] } | { rename: SourceFile[]; wishes: Wish[] } | { removal: SourceFile[]; report: Report; index: number };
export const readyOf = (files: SourceFile[], secrets: MaskedSecret[]) => ({ launch: launch(files, secrets), readiness: readiness(files), privacy: privacy(files), region: region(files) });
// An empty answer would look like none at all, so the flowchart comes in a box.
const work = (job: Job) => ('flow' in job ? flow(job.flow, job.name, job.line).then((found) => ({ found })) : 'tables' in job ? dataModel(job.tables) : 'ready' in job ? readyOf(job.ready, job.secrets) : 'rename' in job ? rename(job.rename, job.wishes) : 'removal' in job ? removal(job.removal, job.report, job.index) : 'prepare' in job ? prepare(job.prepare, job.trace) : 'mutants' in job ? mutants(job.mutants) : 'health' in job ? health(job.health) : analyse(job.files, job.maskedSecrets, job.changed));
parentPort?.on('message', async (job: Job) => {
  try {
    parentPort!.postMessage({ result: await work(job) });
  } catch (err) {
    parentPort!.postMessage({ error: (err as Error).message });
  }
});
