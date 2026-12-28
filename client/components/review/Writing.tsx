'use client';

import { useState } from 'react';
import type { Review } from '@/lib/api';
import { askTool, type Tools } from '@/lib/tools';
import { box, By, List, type SaveTool, type ViewProps } from './parts';
import { AskButton, CopyButton, download, useAsk } from './shared';

type Props = { review: Review; saveTool: SaveTool };
const bullets = (title: string, list: string[]) => (list.length ? `## ${title}\n${list.map((l) => `- ${l}`).join('\n')}\n\n` : '');

// One piece of text the AI writes: a commit message, a pull request or a README.
function Piece<N extends 'commit' | 'pr' | 'readme'>({ review, saveTool, name, title, about, text, file }: Props & { name: N; title: string; about: string; text: (t: Tools[N]) => string; file?: string }) {
  const { busy, error, run } = useAsk();
  const saved = review.ai!.learn?.tools?.[name]?.[''] as Tools[N] | undefined;
  return (
    <section className={`panel flex min-w-0 flex-col items-start gap-3 ${name === 'readme' ? 'xl:row-span-2' : ''}`}>
      <h2 className="font-semibold">{title}</h2>
      <p className="max-w-[80ch] text-sm text-muted">{about}</p>
      <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool(name, '', await askTool(review.id, name)))}>{saved ? 'Write it again' : 'Write it'}</AskButton>
      {saved && (
        <>
          <Editable key={saved.createdAt} initial={text(saved)} label={title} tall={name === 'readme'} file={file} />
          {'first' in saved && saved.first && <p className="text-sm text-muted">There is no earlier version here, so this describes all of the code.</p>}
          <By model={saved.model}> Check it before you use it.</By>
        </>
      )}
    </section>
  );
}
function Editable({ initial, label, tall, file }: { initial: string; label: string; tall: boolean; file?: string }) {
  const [text, setText] = useState(initial);
  return (
    <>
      <textarea aria-label={label} spellCheck={false} className={`${box} w-full flex-1 text-ink ${tall ? 'min-h-[32rem]' : 'min-h-56'}`} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap gap-2"><CopyButton key={text} text={text} />{file && <button type="button" className="btn-quiet" onClick={() => download(file, text)}>Download {file}</button>}</div>
    </>
  );
}

export const Messages = (p: Props) => (
  <div className="grid flex-1 gap-5 xl:grid-cols-2">
    <Piece {...p} name="commit" title="Commit message" about="What changed since the version before this one, in the form Git expects." text={(t) => [t.subject, t.body].filter(Boolean).join('\n\n')} />
    <Piece {...p} name="readme" title="README" about="Written from the code itself: what it does, how to start it and what is in it. It says where it is not sure." text={(t) => t.markdown} file="README.md" />
    <Piece {...p} name="pr" title="Pull request" about="What changed and why, how to test it, and what could go wrong." text={(t) => `# ${t.title}\n\n${t.summary}\n\n${bullets('Changes', t.changes)}${bullets('How to test', t.testing)}${bullets('Risks', t.risks)}`.trimEnd()} />
  </div>
);

const LISTS = {
  comments: { title: 'Do the comments still tell the truth?', about: 'Looks for comments that no longer match the code beside them. A wrong comment misleads more than no comment.', none: 'Every comment it checked matches the code.' },
  api: { title: 'API design', about: 'Reads the addresses, methods, status codes and names of your API as somebody who has to use it.', none: 'It found nothing to improve in the API.' },
  over: { title: 'More complicated than it needs to be?', about: 'Code written by an AI often has layers, settings and special cases that nobody needs. This finds them and shows the simple version.', none: 'Nothing here is more complicated than its job.' },
  inject: { title: 'Can a stranger trick your AI?', about: 'For programs that send text from people to an AI model: checks whether a message could take over the instructions, reach data or make your code run something.', none: 'It found no way in. That is not a promise: new tricks turn up all the time.' },
  region: { title: 'Read by the AI: people, places and time', about: 'Looks further than the automatic checks: time zones, names with one word or in another script, PIN codes, ₹ and lakh.', none: 'It found nothing that would go wrong for people in India or elsewhere.' },
  logging: { title: 'Could you find out what went wrong last night?', about: 'Imagine the program failed for one customer and you only have its logs. This shows where you would be left in the dark, and where the logs say too much.', none: 'The logs say what you would need.' },
  queries: { title: 'Database queries', about: 'Reads the queries for injection, missing limits, queries in loops and missing indexes.', none: 'It found nothing to improve in the queries.' },
};
export function Checked({ review, saveTool, onOpen, name }: Props & ViewProps & { name: keyof typeof LISTS }) {
  const { busy, error, run } = useAsk();
  const saved = review.ai!.learn?.tools?.[name]?.[''] as Tools['comments'] | undefined;
  const { title, about, none } = LISTS[name];
  return (
    <section className="panel flex min-w-0 flex-col gap-4">
      <h2 className="font-semibold">{title}</h2>
      <p className="max-w-[90ch] text-sm text-muted">{about}</p>
      <AskButton quiet={Boolean(saved)} busy={busy} error={error} onClick={() => run(async () => saveTool(name, '', await askTool(review.id, name)))}>{saved ? 'Check again' : 'Check them'}</AskButton>
      {saved && <List found={saved} none={none} onOpen={onOpen} />}
    </section>
  );
}
