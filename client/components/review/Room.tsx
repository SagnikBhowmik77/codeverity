'use client';

import { useEffect, useRef, useState } from 'react';
import type { ArtName } from '@/components/art';
import { Ahead } from '@/components/ui';

// What each view will show, for the time before anything was asked.
const COMING: Record<string, [ArtName, string, string[]]> = {
  patterns: ['review', 'What you will see', ['The patterns this code uses, with the lines', 'Whether each one earns its place', 'Where another one would be too much']],
  special: ['review', 'What a special review does', ['It reads your code with the eyes of one field', 'Each point quotes the line it is about', 'You see what to change, and why']],
  tests: ['done', 'How it goes', ['The AI writes tests for the file you choose', 'They really run in your browser', 'You see what passes, and what a failing test found']],
  break: ['broken', 'How it goes', ['The AI suggests inputs this function may not survive', 'Your browser runs each of them', 'What broke can be replayed step by step']],
  replay: ['cards', 'How the time machine works', ['Your code runs once and every step is kept', 'You walk forwards and backwards through it', 'You follow a value to the line that changed it']],
  speed: ['review', 'How it is measured', ['The AI writes an input that can grow', 'Your browser times larger and larger ones', 'The shape of the curve shows how it slows down']],
  explain: ['snippet', 'What you will read', ['What the whole program is for', 'What each part does, from the start to the end', 'In the language and at the level you choose']],
  praise: ['done', 'What you will see', ['The good choices in this code', 'The lines that prove each one', 'Why it is good, so that you do it again']],
  teach: ['people', 'How it goes', ['A beginner asks you about your code', 'You explain, and the beginner asks back', 'You see what you explained well and what you left out']],
  viva: ['people', 'How a viva goes', ['Five questions about exactly this code', 'You answer in your own words, in any language', 'Each answer is marked, with what was missing']],
  interview: ['people', 'How the interview goes', ['One question at a time, against the clock', 'You cannot go back', 'Afterwards every answer is marked, with advice']],
  ways: ['cards', 'What you will see', ['The simplest way', 'The fastest way', 'The most readable way, and what each one costs you']],
  refactor: ['review', 'How it goes', ['The AI suggests changes to the file', 'Each one is applied and checked by itself', 'You see both versions side by side']],
  docs: ['snippet', 'What you will get', ['Every function, class and API endpoint', 'What it takes and what it gives back', 'How it can fail']],
  messages: ['snippet', 'Ready to copy', ['A commit message in the usual form', 'A pull request that says why and how to test', 'A README written from the code itself']],
  truth: ['broken', 'What is compared', ['Each comment, with the code beside it', 'Where the two say different things', 'A comment that tells the truth again']],
  where: ['review', 'How it answers', ['You ask in your own words', 'You get the exact lines', 'One click opens them in the code']],
  loops: ['cards', 'What you will see', ['One row for each pass of a loop', 'What changed since the pass before is marked', 'Functions that call themselves become a tree']],
  simple: ['people', 'What you will get', ['One page without a technical word', 'For parents, managers or customers', 'In the language you chose in Settings']],
  rename: ['cards', 'How a new name is given', ['You choose a suggestion, or write your own', 'You see every place that changes', 'It becomes a new version, and can be taken back']],
  undo: ['cards', 'What is kept here', ['Tested fixes you applied', 'New names you chose', 'Functions you deleted. Each can be taken back by itself']],
  convert: ['cards', 'How it goes', ['The AI translates the file', 'Your browser runs both with the same inputs', 'You see where they give something different']],
  upgrade: ['review', 'What you will get', ['The lines that would stop working', 'The new code for each', 'The order to do it in']],
  samples: ['cards', 'What you will get', ['The fields your code needs', 'Rows with names, addresses and amounts from India', 'Nobody in them is real']],
  privacy: ['done', 'What is looked for', ['Names in the code such as email, phone or aadhaar', 'Where that data is stored, sent or logged', 'What to say about it to the people it belongs to']],
  network: ['offline', 'What is tried', ['Functions that ask another server for something', 'Six kinds of network, from slow to gone', 'What your code does in each']],
  users: ['people', 'What you will see', ['Places that only work when people take turns', 'Where possible, both orders really run', 'How to make it safe']],
  logging: ['review', 'What you will see', ['Where you would be left in the dark', 'What to write down at that place', 'Where the logs say too much']],
  prompt: ['cards', 'Two things you can find out', ['What you asked for that is not in the code', 'What the AI added that nobody asked for', 'How a better prompt would have avoided the problems']],
  habits: ['review', 'What is typical of AI code', ['Layers and settings that nobody needs', 'Special cases that cannot happen', 'Text from people that can give your AI orders']],
  fixes: ['cards', 'A fair comparison', ['Several models fix the same problem', 'None sees the answer of another', 'The same tests run on every version']],
  statement: ['snippet', 'What a good statement says', ['Which tool you used, and for what', 'What you changed or wrote yourself', 'What you checked, and what you are unsure about']],
  resume: ['done', 'How the lines are made', ['Only from what the code really does', 'Each line comes with the code that proves it', 'A line without proof is thrown away']],
  style: ['people', 'What differs', ['What a large company insists on', 'What a startup lets pass', 'What an open source project asks of a newcomer']],
  report: ['snippet', 'What the draft holds', ['Abstract and objectives', 'Each module, with diagrams from your code', 'Test cases, with results left for you to fill in']],
  demo: ['cards', 'How to use it', ['Minute by minute: what to show and what to say', 'Rehearse with the clock running', 'Show one thing that works, not every feature']],
  debate: ['people', 'How the trial goes', ['One AI attacks the code', 'Another one defends it', 'You are the judge of every point']],
};

// Gives a view the rest of the screen. While it has little to show, the space says what is
// coming. Measured, so a view does not have to tell when its answer has arrived.
export function Room({ view, children }: { view: string; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const coming = COMING[view];
  const [small, setSmall] = useState(Boolean(coming));
  useEffect(() => {
    const el = box.current;
    if (!el || !coming || !small) return;
    const look = () => { if (el.offsetHeight > 380 || el.querySelector('[data-empty]')) setSmall(false); };
    const watch = new ResizeObserver(look);
    watch.observe(el);
    look();
    return () => watch.disconnect();
  }, [coming, small]);
  return (
    <>
      <div ref={box} className={`flex flex-col gap-5 ${small ? '' : 'flex-1 [&>:last-child]:flex-1 [&>*>:only-child]:flex-1'}`}>{children}</div>
      {coming && small && <Ahead wide art={coming[0]} title={coming[1]} steps={coming[2]} />}
    </>
  );
}
