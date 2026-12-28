'use client';

import { useState } from 'react';
import { Cases, passed, RunNotes } from '@/components/learn/Cases';
import { writeTests, type Review, type TestSet } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import { canRun, runCases, type RunResult } from '@/lib/run';
import { FRAMEWORK, testFile } from '@/lib/testFile';
import { Behaviour, Strength } from './Run';
import { AskButton, CopyButton, download, modelName, useAsk } from './shared';

export function Tests({ review, onSaved }: { review: Review; onSaved: (fileName: string, tests: TestSet) => void }) {
  const functionsIn = (name: string) => review.report!.functions.filter((f) => f.fileName === name);
  const [fileName, setFileName] = useState((review.files.find((f) => functionsIn(f.fileName).length) ?? review.files[0]).fileName);
  const [runs, setRuns] = useState<Record<string, RunResult>>({});
  const asking = useAsk();
  const running = useAsk();
  const file = review.files.find((f) => f.fileName === fileName)!;
  const tests = review.ai!.learn?.tests?.[fileName];
  const run = runs[fileName] ?? null;
  const runnable = canRun(file.language);

  const start = (set: TestSet) => running.run(async () => {
    const result = await runCases(review.files, fileName, set.cases);
    setRuns((r) => ({ ...r, [fileName]: result }));
  });
  const write = () => asking.run(async () => {
    const set = await writeTests(review.id, fileName);
    setRuns(({ [fileName]: _, ...rest }) => rest);
    onSaved(fileName, set);
    if (runnable && set.cases.length) void start(set);
  });
  const out = tests && FRAMEWORK[file.language] && testFile(file.language, fileName, tests.cases, [...new Set(functionsIn(fileName).map((f) => f.name.split(/\.|::/)[0]))]);

  return (
    <div className="flex flex-1 flex-col gap-5">
      <section className="panel flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-80">
          <label htmlFor="tests-file" className="mb-1.5 block text-sm font-medium">File</label>
          <select id="tests-file" className="input font-mono" value={fileName} disabled={asking.busy || running.busy} onChange={(e) => setFileName(e.target.value)}>
            {review.files.map((f) => <option key={f.fileName}>{f.fileName}</option>)}
          </select>
        </div>
        {tests && runnable && tests.cases.length > 0 && <button type="button" className="btn-primary" disabled={running.busy} onClick={() => start(tests)}>{running.busy ? 'Running…' : run ? 'Run again' : 'Run the tests'}</button>}
        {functionsIn(fileName).length > 0
          ? <AskButton quiet={Boolean(tests)} busy={asking.busy} error={asking.error} onClick={write}>{tests ? 'Write new tests' : 'Write tests for this file'}</AskButton>
          : <p className="min-h-11 content-center text-muted">This file has no functions, so there is nothing a test could call.</p>}
        <p className="w-full max-w-[90ch] text-sm text-muted">
          {runnable ? 'The tests run in your browser, sealed off from your account and the internet. Code that needs files, a network or installed packages cannot run there.'
            : `${LANGUAGES[file.language].label} cannot run in a browser, so these tests are for you to copy and run yourself.`}
        </p>
      </section>
      {running.busy && <p role="status" className="text-muted">{file.language === 'python' ? 'Running the tests. The first time, Python itself has to be downloaded (about 13 MB).' : 'Running the tests…'}</p>}
      {running.error && <p role="alert" className="text-danger">{running.error}</p>}

      {tests && (
        <div className="grid flex-1 items-start gap-5 xl:grid-cols-2">
          <section className="panel flex min-w-0 flex-col gap-3">
            <h2 className="font-semibold" role="status">{run ? `${passed(run)} of ${tests.cases.length} passed` : `${tests.cases.length} ${tests.cases.length === 1 ? 'test' : 'tests'}`}</h2>
            {run && passed(run) < tests.cases.length && <p className="text-sm text-muted">A failed test means that the code is wrong or that the AI expected the wrong thing. Work out by hand which one it is.</p>}
            {run && <RunNotes run={run} />}
            {tests.cases.length ? <Cases cases={tests.cases} run={run} className="border-t border-line" /> : <p className="text-muted">The AI wrote no test that calls this code.</p>}
            <p className="text-sm text-muted">Written by {modelName(tests.model)}.{tests.dropped > 0 && ` ${tests.dropped} ${tests.dropped === 1 ? 'test was' : 'tests were'} left out for not calling your code.`}</p>
          </section>
          {tests.cases.length > 0 && out && (
            <section className="panel flex min-w-0 flex-col gap-3">
              <h2 className="font-semibold">The same tests for {FRAMEWORK[file.language]}</h2>
              <p className="text-sm text-muted">Save this next to your code as <span className="break-all font-mono">{out.name}</span>.{(file.language === 'javascript' || file.language === 'typescript') && ' The functions it uses have to be exported.'}</p>
              <div className="flex flex-wrap gap-2"><CopyButton key={out.content} text={out.content} /><button type="button" className="btn-quiet" onClick={() => download(out.name, out.content)}>Download</button></div>
              <pre className="overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-sm">{out.content}</pre>
            </section>
          )}
        </div>
      )}
      {tests && runnable && tests.cases.length > 0 && <><Strength key={fileName} review={review} fileName={fileName} cases={tests.cases} /><Behaviour key={`b ${fileName}`} review={review} fileName={fileName} cases={tests.cases} /></>}
    </div>
  );
}
