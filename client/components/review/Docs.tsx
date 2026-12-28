'use client';

import { Fragment } from 'react';
import { writeDocs, type DocItem, type Docs as DocsResult, type Review } from '@/lib/api';
import { AskButton, CopyButton, download, modelName, Prose, Skipped, useAsk, withCode } from './shared';

const KINDS: Record<DocItem['kind'], string> = { function: 'Function', method: 'Method', class: 'Class', endpoint: 'API endpoint' };
// A fence longer than any run of backticks inside it, so the code cannot close it early.
const fence = (code: string) => {
  const marks = '`'.repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map((m) => m.length + 1)));
  return `${marks}\n${code}\n${marks}`;
};
const toMarkdown = (title: string, { items }: DocsResult) => [
  `# ${title}`,
  ...[...new Set(items.map((i) => i.fileName))].flatMap((file) => [`## ${file}`, ...items.filter((i) => i.fileName === file).flatMap((i) => [
    `### ${i.name}`, ...(i.signature ? [fence(i.signature)] : []), i.description,
    ...(i.params.length ? [i.params.map((p) => `- \`${p.name}\`${p.type && ` (${p.type})`}: ${p.description}`).join('\n')] : []),
    ...(i.returns ? [`**Returns:** ${i.returns}`] : []), ...(i.errors ? [`**Errors:** ${i.errors}`] : []), ...(i.example ? [`**Example**\n\n${fence(i.example)}`] : []),
  ])]),
].join('\n\n') + '\n';

export function Docs({ review, onSaved }: { review: Review; onSaved: (docs: DocsResult) => void }) {
  const { busy, error, run } = useAsk();
  const { docs } = review.ai!;
  const write = () => run(async () => onSaved(await writeDocs(review.id)));
  if (!docs) {
    return (
      <section className="panel flex flex-col gap-4">
        <div><h2 className="font-semibold">Documentation</h2><p className="mt-1 max-w-[80ch] text-muted">Describes every function, class and API endpoint in this code: what it takes, what it gives back and how it can fail.</p></div>
        <AskButton busy={busy} error={error} onClick={write}>Write the documentation</AskButton>
      </section>
    );
  }
  const markdown = toMarkdown(review.project.name, docs);
  const files = [...new Set(docs.items.map((i) => i.fileName))];
  return (
    <div className="flex flex-col gap-5">
      <section className="panel flex flex-col gap-4">
        <div className="flex flex-wrap items-start gap-3">
          <CopyButton key={markdown} text={markdown} label="Copy as Markdown" />
          <button type="button" className="btn-quiet" onClick={() => download('DOCUMENTATION.md', markdown)}>Download</button>
          <AskButton quiet busy={busy} error={error} onClick={write}>Write it again</AskButton>
        </div>
        <p className="max-w-[100ch] text-sm text-muted">
          Written by {modelName(docs.model)}. The examples have not been run.
          {docs.dropped > 0 && ` ${docs.dropped} ${docs.dropped === 1 ? 'entry was' : 'entries were'} thrown away for describing something that is not in your code.`}
        </p>
        {docs.missing.length > 0 && <p className="text-sm text-muted">Not described: <span className="break-words font-mono">{docs.missing.join(', ')}</span></p>}
        <Skipped files={docs.skippedFiles} />
      </section>
      {!docs.items.length && <p className="panel text-muted">The AI found nothing to describe in this code.</p>}
      {files.map((file) => (
        <Fragment key={file}>
          <h2 className="mt-2 break-all font-mono text-lg font-semibold">{file}</h2>
          <div className="grid items-start gap-5 xl:grid-cols-2 min-[1900px]:grid-cols-3">
            {docs.items.filter((i) => i.fileName === file).map((i, n) => (
              <article key={n} className="panel flex min-w-0 flex-col gap-3">
                <div><h3 className="break-words font-mono font-semibold">{i.name}</h3><p className="text-sm text-muted">{KINDS[i.kind]}</p></div>
                {i.signature && <pre className="overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-sm">{i.signature}</pre>}
                <Prose text={i.description} />
                {i.params.length > 0 && (
                  <dl className="divide-y divide-line border-y border-line text-sm">
                    {i.params.map((p) => <div key={p.name} className="grid gap-x-4 py-2 sm:grid-cols-[10rem_minmax(0,1fr)]"><dt className="break-words font-mono">{p.name}{p.type && <span className="block text-muted">{p.type}</span>}</dt><dd>{withCode(p.description)}</dd></div>)}
                  </dl>
                )}
                {i.returns && <p><b className="font-semibold">Returns.</b> {withCode(i.returns)}</p>}
                {i.errors && <p><b className="font-semibold">Errors.</b> {withCode(i.errors)}</p>}
                {i.example && <div><p className="mb-1.5 font-semibold">Example</p><pre className="overflow-x-auto rounded-lg border border-line bg-page p-2.5 font-mono text-sm">{i.example}</pre></div>}
              </article>
            ))}
          </div>
        </Fragment>
      ))}
    </div>
  );
}
