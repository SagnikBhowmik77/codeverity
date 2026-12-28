'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/components/Link';
import { Ahead, Empty, Message } from '@/components/ui';
import { findAll, flagNames, readRegex, type Match, type Piece, type Regex } from '@/lib/regex';
import { checkResume, explainError, explainMerge, handOver, readPhoto, type ErrorAnswer, type Merge, type PhotoCode, type SkillCheck } from '@/lib/third';
import { TextBox, Tool } from './review/AiCode';
import { box, By, mono } from './review/parts';
import { AskButton, CopyButton, useAsk, withCode } from './review/shared';
import { Explained } from './review/Understand';

// ── error translator ────────────────────────────────────────────────────────
export function ErrorTranslator() {
  const [text, setText] = useState('');
  const [answer, setAnswer] = useState<ErrorAnswer | null>(null);
  const { busy, error, run } = useAsk();
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <Tool title="What does this error mean?" about="From any language, compiler, database or tool. Paste all of it: the lines above the message often hold the answer. If the code is in one of your reviews, open Understand there instead, and you also get the line it comes from.">
        <TextBox code label="Error message" value={text} max={8000} rows={12} placeholder="TypeError: Cannot read properties of undefined (reading 'map')" onChange={setText} />
        <AskButton busy={busy} disabled={text.trim().length < 5} error={error} onClick={() => run(async () => setAnswer(await explainError(text)))}>Explain it</AskButton>
      </Tool>
      {!answer && <Ahead art="broken" title="What you get" steps={['What the message says, in plain words', 'Why it happened', 'What to do, step by step', 'How to avoid it next time']} />}
      {answer && <Tool title="In plain language" about={answer.text.trim().split('\n').at(-1)!.slice(0, 200)}><Explained answer={answer} /><By model={answer.model}> It has not seen your code.</By></Tool>}
    </div>
  );
}

// ── merge conflicts ─────────────────────────────────────────────────────────
// The pasted text with every conflict replaced by its answer.
function solved(text: string, m: Merge): string | null {
  if (m.blocks.some((b) => b.code === null)) return null;
  let n = 0;
  return text.replaceAll('\r\n', '\n').replace(/^<{7}(?: .*)?\n[\s\S]*?^={7}\n[\s\S]*?^>{7}(?: .*)?$(\n?)/gm, (whole, end: string) => { const code = m.blocks[n]?.code; n += 1; return code === undefined || code === null ? whole : code === '' ? '' : code.replace(/\n$/, '') + end; });
}
export function MergeExplainer() {
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ of: string; m: Merge } | null>(null);
  const { busy, error, run } = useAsk();
  const m = found?.m;
  const whole = found && solved(found.of, found.m);
  return (
    <div className={m ? 'flex flex-1 flex-col gap-5' : 'grid flex-1 gap-5 xl:grid-cols-2'}>
      {!m && <Ahead art="people" title="For every conflict" className="xl:order-last" steps={['What each side was trying to do', 'Why Git could not decide', 'The two joined, ready to copy, or the question to ask first']} />}
      <Tool title="Merge conflicts, explained" about="Paste a file with the marks Git put into it. You see what each side was trying to do, why Git could not decide, and one way to keep both. Where only the people know the answer, it says so.">
        <TextBox code label="File with conflicts" value={text} max={60_000} rows={12} placeholder={'<<<<<<< HEAD\ntotal = price * quantity\n=======\ntotal = price * quantity - discount\n>>>>>>> add-discount'} onChange={setText} />
        <AskButton busy={busy} disabled={!text.trim()} error={error} onClick={() => run(async () => setFound({ of: text, m: await explainMerge(text) }))}>Explain it</AskButton>
      </Tool>
      {m && (
        <>
          {m.blocks.map((b, i) => (
            <section key={i} className="panel flex min-w-0 flex-col gap-4">
              <h2 className="font-semibold">Conflict {i + 1} of {m.blocks.length}</h2>
              <div className="grid gap-4 lg:grid-cols-2">
                {([[m.names[0], b.ours, b.wanted.ours], [m.names[1], b.theirs, b.wanted.theirs]] as const).map(([name, code, wanted], n) => <div key={n} className="flex min-w-0 flex-col gap-2"><h3 className="break-all font-mono text-sm font-medium">{name}</h3><p className="text-sm">{withCode(wanted)}</p><pre className={`${box} flex-1`}>{code || '(removed these lines)'}</pre></div>)}
              </div>
              <p className="max-w-[90ch] text-sm"><b className="font-medium">Why Git stopped.</b> {withCode(b.clash)}</p>
              {b.code !== null ? <div className="flex flex-col gap-2"><h3 className="font-medium">{b.sure ? 'Both together' : 'One way, if it is what you want'}</h3><pre className={box}>{b.code || '(nothing)'}</pre><div><CopyButton key={b.code} text={b.code} /></div></div> : <Message kind="warning">The AI gave no usable answer for this one.</Message>}
              {!b.sure && b.ask && <Message kind="warning"><b className="font-medium">Ask first:</b> {withCode(b.ask)}</Message>}
            </section>
          ))}
          <div className="flex flex-wrap items-center gap-3">{whole && <CopyButton key={found.of} text={whole} label="Copy the whole file without conflicts" />}<By model={m.model}> Run your tests after you merge.</By></div>
        </>
      )}
    </div>
  );
}

// ── regular expressions ─────────────────────────────────────────────────────
const Pieces = ({ list }: { list: Piece[] }) => <ul className="flex flex-col gap-1.5">{list.map((p, i) => <li key={i} className="text-sm"><span className="flex flex-wrap items-baseline gap-x-3"><code className="break-all rounded bg-sunken px-1.5 py-0.5 font-mono font-medium text-good">{p.text}</code><span>{p.says}</span></span>{p.parts.length > 0 && <div className="mt-1.5 border-l border-line pl-4"><Pieces list={p.parts} /></div>}</li>)}</ul>;
function marked(text: string, matches: Match[]): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let at = 0;
  matches.forEach((m, i) => {
    out.push(text.slice(at, m.at), m.text ? <mark key={i} className={`rounded-sm bg-data/20 text-ink outline outline-1 outline-accent ${i % 2 ? 'outline-dashed' : ''}`}>{m.text}</mark> : <span key={i} title="An empty match" className="border-l-2 border-accent" />);
    at = m.at + m.text.length;
  });
  out.push(text.slice(at));
  return out;
}
const EXAMPLES: [string, string, string][] = [['Indian mobile number', String.raw`^(?:\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}$`, 'gm'], ['Date', String.raw`(?<year>\d{4})-(?<month>0[1-9]|1[0-2])-(?<day>[0-2]\d|3[01])`, 'g'], ['Email, roughly', String.raw`[\w.+-]+@[\w-]+(?:\.[\w-]+)+`, 'g']];
const COMMON: [string, string][] = [[String.raw`\d`, 'one digit'], [String.raw`\w`, 'a letter, digit or _'], [String.raw`\s`, 'a space, tab or new line'], ['.', 'any character but a new line'], ['[abc]', 'one of these'], ['[^abc]', 'anything but these'], ['a+', 'one or more'], ['a*', 'none or more'], ['a?', 'one or none'], ['a{2,4}', 'two to four'], ['(ab)', 'a group you can read out'], ['a|b', 'either of the two'], ['^', 'the start'], ['$', 'the end']];
export function RegexLab() {
  const [source, setSource] = useState('');
  const [flags, setFlags] = useState('g');
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ of: string; list: Match[] | 'slow' } | null>(null);
  const read = useMemo((): Regex | string | null => { if (!source) return null; try { return readRegex(source, flags); } catch (err) { return (err as Error).message.replace(/^Invalid regular expression: /, ''); } }, [source, flags]);
  const good = read && typeof read !== 'string' ? read : null;
  const key = good && text ? JSON.stringify([good.source, good.flags, text]) : '';
  useEffect(() => {
    if (!key) return;
    let current = true;
    const [s, f, t] = JSON.parse(key) as [string, string, string];
    const timer = setTimeout(() => { findAll(s, f, t).then((list) => { if (current) setFound({ of: key, list }); }, () => {}); }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [key]);
  const matches = found?.of === key ? found.list : null;
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <Tool title="Take a regex apart" about="Every piece in words. This happens in your browser, without the AI. JavaScript’s way of writing is used; what Python writes differently is changed first.">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 basis-60 flex-col gap-1.5 text-sm font-medium">Regular expression<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" autoComplete="off" maxLength={2000} value={source} placeholder={String.raw`(\d{4})-(\d\d)`} onChange={(e) => setSource(e.target.value)} /></label>
          <label className="flex w-24 flex-col gap-1.5 text-sm font-medium">Flags<input className="input font-mono font-normal" spellCheck={false} autoCapitalize="off" maxLength={8} value={flags} onChange={(e) => setFlags(e.target.value.toLowerCase())} /></label>
        </div>
        {!source && <div className="flex flex-wrap gap-2">{EXAMPLES.map(([name, s, f]) => <button key={name} type="button" className="btn-quiet" onClick={() => { setSource(s); setFlags(f); }}>{name}</button>)}</div>}
        {!source && <div className="border-t border-line pt-4"><h3 className="font-semibold">The pieces you need most</h3><dl className="mt-2 grid gap-x-8 text-sm sm:grid-cols-2">{COMMON.map(([piece, says]) => <div key={piece} className="flex items-baseline gap-4 border-b border-line py-2"><dt className="w-20 shrink-0 font-mono font-semibold">{piece}</dt><dd>{says}</dd></div>)}</dl></div>}
        {typeof read === 'string' && <Message kind="error">{read}</Message>}
        {good && (
          <>
            {good.notes.map((n) => <Message key={n} kind="warning">{n}</Message>)}
            <Pieces list={good.pieces} />
            {good.flags && <div className="border-t border-line pt-3"><h3 className="text-sm font-medium">Flags</h3><ul className="mt-1.5 text-sm">{flagNames(good.flags).map((f) => <li key={f.flag}><code className="font-mono text-good">{f.flag}</code> {f.says}</li>)}</ul></div>}
          </>
        )}
      </Tool>
      <Tool title="Try it" about="Type some text and see what it finds. An expression that takes longer than a second is stopped.">
        <TextBox code label="Text" value={text} max={20_000} rows={7} placeholder="Meet me on 2027-01-15 or 2027-13-40" onChange={setText} />
        {text && good && (matches === 'slow' ? <Message kind="error">This expression takes too long on this text. On a server, somebody could use that to stop your program.</Message> : matches && (
          <>
            <p role="status" className="font-medium">{matches.length ? `${matches.length === 500 ? '500 or more' : matches.length} ${matches.length === 1 ? 'match' : 'matches'}` : 'No match'}</p>
            <pre className={`${box} max-h-72 whitespace-pre-wrap break-words`}>{marked(text, matches)}</pre>
            {matches.some((m) => m.groups.length > 0) && <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Groups"><table className="w-full text-left text-sm"><thead><tr className="border-b border-line"><th scope="col" className="py-2 pr-3 font-medium">Match</th>{matches[0].groups.map((g) => <th key={g[0]} scope="col" className="px-3 py-2 font-medium">{/^\d/.test(g[0]) ? `Group ${g[0]}` : g[0]}</th>)}</tr></thead><tbody>{matches.slice(0, 50).map((m, i) => <tr key={i} className="border-b border-line"><td className={`${mono} py-1.5 pr-3`}>{m.text}</td>{m.groups.map((g) => <td key={g[0]} className={`${mono} px-3 py-1.5`}>{g[1] ?? <span className="text-muted">nothing</span>}</td>)}</tr>)}</tbody></table></div>}
          </>
        ))}
        {!text && <Empty art="snippet" title="Your matches are marked here">Each group is listed in a table under them.</Empty>}
        {text && !good && <p className="text-sm text-muted">Write an expression first.</p>}
      </Tool>
    </div>
  );
}

// ── photo to code ───────────────────────────────────────────────────────────
// Phones take photos of 5 MB and more. The AI needs far less to read handwriting.
async function shrink(file: File): Promise<{ data: string; url: string }> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This picture cannot be opened here. Save it as JPG or PNG and try again.'); });
  const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const paper = canvas.getContext('2d')!;
  paper.fillStyle = '#fff'; // where a PNG is transparent
  paper.fillRect(0, 0, canvas.width, canvas.height);
  paper.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.85, 0.65, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', quality);
    if (url.length < 2_900_000) return { url, data: url.slice(url.indexOf(',') + 1) };
  }
  throw new Error('The photo is too large. Take it from a little further away.');
}
export function PhotoToCode() {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<{ url: string; data: string } | null>(null);
  const [code, setCode] = useState<PhotoCode | null>(null);
  const [text, setText] = useState('');
  const { busy, error, run } = useAsk();
  const read = () => run(async () => { const c = await readPhoto('image/jpeg', photo!.data); setCode(c); setText(c.code); });
  return (
    <div className="grid flex-1 gap-5 xl:grid-cols-2">
      <Tool title="From paper to code" about="Take a photo of code in a notebook, on an answer sheet or on a whiteboard. It is copied exactly, mistakes included, so that the review finds them. The photo goes to Google’s AI to be read and is not kept by CodeVerity.">
        <input ref={picker} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Photo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { setPhoto(await shrink(f)); setCode(null); }); }} />
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" className={photo ? 'btn-quiet' : 'btn-primary'} disabled={busy} onClick={() => picker.current?.click()}>{photo ? 'Another photo' : 'Choose or take a photo'}</button>
          {photo && <AskButton quiet={Boolean(code)} busy={busy} error={null} onClick={read}>{code ? 'Read it again' : 'Read the code'}</AskButton>}
        </div>
        {error && <Message kind="error">{error}</Message>}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {photo && <img src={photo.url} alt="The photo you chose" className="max-h-[36rem] w-full rounded-lg border border-line object-contain" />}
        {!photo && <p className="text-sm text-muted">Best from straight above, in good light, with nothing but the code in the picture.</p>}
      </Tool>
      {!photo && <Ahead art="review" title="What happens with the photo" steps={['The code is copied exactly, with its mistakes', 'Lines that were hard to read are listed, so you can compare', 'You correct it and send it to a review']} />}
      {photo && (
        <Tool title="The code" about={code ? 'Compare it with the photo and correct what was read wrongly before you go on.' : 'Appears here after it was read.'}>
          {code && (
            <>
              {code.unsure.length > 0 && <Message kind="warning"><p className="font-medium">Hard to read:</p><ul>{code.unsure.map((u, i) => <li key={i}>Line {u.line}: {withCode(u.note)}</li>)}</ul></Message>}
              <textarea aria-label={`Code, ${code.fileName}`} spellCheck={false} autoCapitalize="off" className={`${box} min-h-96 w-full flex-1 text-ink`} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex flex-wrap gap-2"><button type="button" className="btn-primary" disabled={!text.trim()} onClick={() => { handOver(code.fileName, text); router.push('/new?hand=1'); }}>Review this code</button><CopyButton key={text} text={text} /></div>
              <By model={code.model} />
            </>
          )}
        </Tool>
      )}
    </div>
  );
}

// ── resume check ────────────────────────────────────────────────────────────
const SHOWN = { shown: ['Your code shows it', 'text-good'], little: ['Only a trace', 'text-warn'], none: ['Not in your code', 'text-danger'] } as const;
export function ResumeCheck() {
  const [text, setText] = useState('');
  const [result, setResult] = useState<SkillCheck | null>(null);
  const { busy, error, run } = useAsk();
  const n = (s: keyof typeof SHOWN) => result?.skills.filter((x) => x.status === s).length ?? 0;
  return (
    <div className={result ? 'flex flex-1 flex-col gap-5' : 'grid flex-1 gap-5 xl:grid-cols-2'}>
      {!result && <Ahead art="done" title="For every skill" className="xl:order-last" steps={['Whether your code shows it, shows a trace, or not at all', 'The file and line that prove it', 'What you could build to show it']} />}
      <Tool title="Does your code back up your resume?" about="Compares the skills on your resume with the newest version of each of your projects here. Paste only the parts about skills and projects: your address, phone number and marks are not needed. The text goes to Google’s AI and is not kept by CodeVerity.">
        <TextBox label="Skills and projects from your resume" value={text} max={12_000} rows={9} placeholder="Skills: Python, Django, PostgreSQL, Docker, React…" onChange={setText} />
        <AskButton busy={busy} disabled={text.trim().length < 10} error={error} onClick={() => run(async () => setResult(await checkResume(text)))}>Check it</AskButton>
      </Tool>
      {result && (
        <>
          <p role="status" className="font-medium">{result.skills.length ? `${n('shown')} of ${result.skills.length} skills are backed up by your code.` : 'No technical skill was found in this text.'} <span className="font-normal text-muted">Read: {result.projects.join(', ')}</span></p>
          <ul className="grid gap-4 lg:grid-cols-2 min-[1700px]:grid-cols-3">
            {[...result.skills].sort((a, b) => ['none', 'little', 'shown'].indexOf(a.status) - ['none', 'little', 'shown'].indexOf(b.status)).map((s) => (
              <li key={s.skill} className="panel flex min-w-0 flex-col gap-2 text-sm">
                <p className="flex flex-wrap justify-between gap-2 text-base"><b className="break-words font-semibold">{s.skill}</b><span className={`font-medium ${SHOWN[s.status][1]}`}>{SHOWN[s.status][0]}</span></p>
                <p>{withCode(s.note)}</p>
                {s.proof && <p><Link className="link break-all" href={`/reviews/${s.proof.reviewId}`}>{s.proof.project}, {s.proof.fileName}:{s.proof.line}</Link><code className={`${mono} mt-1 block text-muted`}>{s.proof.evidence}</code></p>}
                {s.status !== 'shown' && s.todo && <p><b className="font-medium">To show it.</b> {withCode(s.todo)}</p>}
              </li>
            ))}
          </ul>
          <By model={result.model}> A skill can be real without being in these projects. Be ready to talk about it.</By>
        </>
      )}
    </div>
  );
}
