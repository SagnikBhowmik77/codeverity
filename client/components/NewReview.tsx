'use client';

import { FilePlus, LoaderCircle, Upload, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { StylePick } from '@/components/StylePick';
import { PullPicker } from '@/components/PullPicker';
import { Field, Message } from '@/components/ui';
import { aiIsSetUp, createReview, formatDate, getProjects, getReview, getRoom, getTeam, getTeams, type ClassWork, type Project, type Review, type TeamSummary } from '@/lib/api';
import { ACCEPT, freeName, LANGUAGE_IDS, LANGUAGES, languageOf, MAX_FILES, MAX_TOTAL_BYTES, readSourceFiles, withLanguage, type Language } from '@/lib/files';
import { applyFixes } from '@/lib/fixes';
import { backupName, isPlain, NO_STYLE, type ReviewStyle } from '@/lib/fourth';
import { forgetHandOver, takeHandOver } from '@/lib/third';

// key stays the same when a file is renamed, so the editor keeps its undo history.
type Draft = { key: string; name: string; content: string };
let nextKey = 0;
const draft = (name: string, content = ''): Draft => ({ key: `draft-${(nextKey += 1)}`, name, content });
const NEW = 'new';

// from: the review whose code to load, to fix it and check it again.
// A small program with mistakes of different kinds, for people who want to look around first.
const SAMPLE = `# Keeps the marks of a class and works out the results.
import os


def average(marks):
    total = 0
    for mark in marks:
        total += mark
    return total / len(marks)


def add_mark(name, mark, book={}):
    book.setdefault(name, []).append(mark)
    return book


def passed(marks):
    """Every mark of 40 or more."""
    result = []
    for i in range(1, len(marks)):
        if marks[i] > 40:
            result.append(marks[i])
    return result


def save(name, marks):
    os.system("echo " + name + " >> marks.txt")
`;

// team: the team to share a new project with, or together with the next two, where to find them.
// assignment: the class work this is for. room: the live room whose code to load.
export function NewReview({ from, team, assignment, room, sample, hand }: { from?: string; team?: string; assignment?: string; room?: string; sample?: string; hand?: string }) {
  const router = useRouter();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Draft[]>(() => [sample ? draft('marks.py', SAMPLE) : draft('snippet.js')]);
  const [activeKey, setActiveKey] = useState(files[0].key);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState(NEW);
  const [projectName, setProjectName] = useState(sample ? 'My first review' : '');
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [teamId, setTeamId] = useState(assignment ? '' : team ?? '');
  const [work, setWork] = useState<ClassWork | null>(null);
  const [roomName, setRoomName] = useState<string | null>(null);
  const [useAi, setUseAi] = useState(true);
  const [style, setStyle] = useState<ReviewStyle>(NO_STYLE);
  const [backup, setBackup] = useState<string | null>(null);
  const [isPrivate, setPrivate] = useState(false);
  const [spotFirst, setSpotFirst] = useState(Boolean(sample));
  const [aiReady, setAiReady] = useState<boolean | null>(null); // null: not known yet
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [previous, setPrevious] = useState<Review | null>(null);
  const [applied, setApplied] = useState<{ done: number; all: number } | null>(null);
  const [pullUrl, setPullUrl] = useState<string | null>(null); // null: the code comes from the editor
  const ready = previous?.findings.filter((f) => f.fix?.status === 'checked') ?? [];

  const active = files.find((f) => f.key === activeKey) ?? files[0];
  const language = languageOf(active.name);
  const hasCode = files.some((f) => f.content.trim());

  useEffect(() => {
    getProjects().then(setProjects, (err: Error) => setProblems([err.message]));
    getTeams().then((all) => setTeams(all.filter((t) => t.kind === 'team')), () => {});
  }, []);

  useEffect(() => {
    if (!team || !assignment) return;
    getTeam(team).then((t) => {
      const found = t.assignments.find((a) => a.id === assignment);
      if (found) setWork(found); else setProblems(['That assignment does not exist any more.']);
    }, (err: Error) => setProblems([err.message]));
  }, [team, assignment]);

  // Code from a photo or a translation, left by the page before this one.
  useEffect(() => {
    const given = hand ? takeHandOver() : [];
    if (!given.length) return;
    const all = given.map((g) => draft(g.fileName, g.content));
    setFiles(all);
    setActiveKey(all[0].key);
  }, [hand]);

  useEffect(() => { aiIsSetUp().then(setAiReady, () => {}); backupName().then(setBackup, () => {}); }, []);

  useEffect(() => {
    if (!from && !(team && room)) return;
    let current = true;
    async function load() {
      const live = team && room ? await getRoom(team, room) : null;
      const { review } = live && !live.reviewId ? { review: null } : await getReview(live?.reviewId ?? from!);
      if (!current) return;
      const drafts = (live?.files ?? review!.files).map((f) => draft(f.fileName, f.content));
      if (live) setRoomName(live.name);
      setPrevious(review);
      if (drafts.length) {
        setFiles(drafts);
        setActiveKey(drafts[0].key);
      }
      if (!review) return;
      setProjectId(review.project.id);
      setUseAi(review.ai !== null);
      if (review.ai?.style) setStyle(review.ai.style); // asked for once, so it stays
    }
    load().catch((err: Error) => { if (current) setProblems([err.message]); });
    return () => { current = false; };
  }, [from, team, room]);

  function useFixes() {
    let done = 0;
    setFiles(files.map((f) => {
      const result = applyFixes(f.content, ready.filter((r) => r.fileName === f.name));
      done += result.done;
      return { ...f, content: result.content };
    }));
    setApplied({ done, all: ready.length });
  }

  // Closing the tab would lose code that has not been submitted.
  useEffect(() => {
    if (!hasCode || busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasCode, busy]);

  const change = (key: string, patch: Partial<Draft>) => setFiles((all) => all.map((f) => (f.key === key ? { ...f, ...patch } : f)));

  function addSnippet() {
    const added = draft(freeName(language ?? 'javascript', files.map((f) => f.name)));
    setFiles([...files, added]);
    setActiveKey(added.key);
  }

  function remove(key: string) {
    const left = files.filter((f) => f.key !== key);
    const next = left.length ? left : [draft('snippet.js')];
    setFiles(next);
    if (key === active.key) setActiveKey(next[0].key);
  }

  async function addFiles(chosen: File[]) {
    if (!chosen.length) return;
    const results = (await Promise.all(chosen.map(readSourceFiles))).flat();
    // Drop the empty snippet the page starts with once real files arrive.
    const kept = files.filter((f) => f.content.trim());
    const issues: string[] = [];
    let [over, size] = [0, kept.reduce((n, f) => n + f.content.length, 0)];
    for (const r of results) {
      if (!r.ok) issues.push(r.problem);
      else if (kept.some((f) => f.name === r.name)) issues.push(`${r.name} is already in the list.`);
      else if (kept.length >= MAX_FILES || size + r.content.length > MAX_TOTAL_BYTES) over += 1;
      else { kept.push(draft(r.name, r.content)); size += r.content.length; }
    }
    if (over) issues.push(`${over} ${over === 1 ? 'file was' : 'files were'} left out: a review can have at most ${MAX_FILES} files and ${MAX_TOTAL_BYTES / 1_000_000} MB.`);
    setProblems(issues);
    if (kept.length) {
      setFiles(kept);
      setActiveKey(kept[kept.length - 1].key);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const toSend = files.filter((f) => f.content.trim());
    if (pullUrl === null && !toSend.length) {
      setProblems(['Paste some code or upload a file first.']);
      return;
    }
    setBusy(true);
    setProblems([]);
    try {
      const reviewId = await createReview({
        ...(assignment ? { assignmentId: assignment } : projectId === NEW ? { projectName, ...(teamId && { teamId }) } : { projectId }),
        ...(previous && projectId === previous.project.id && { previousId: previous.id }),
        ai: useAi && !isPrivate && aiReady !== false,
        ...(useAi && !isPrivate && aiReady !== false && !isPlain(style) && { style }),
        ...(isPrivate && !assignment && { private: true }),
        ...(pullUrl === null ? { files: toSend.map((f) => ({ fileName: f.name, content: f.content })) } : { pullUrl: pullUrl.trim() }),
      });
      forgetHandOver();
      router.push(`/reviews/${reviewId}${spotFirst && !isPrivate ? `?view=spot${sample ? '&guide=1' : ''}` : ''}`);
    } catch (err) {
      setProblems([err instanceof Error ? err.message : 'Your code could not be saved.']);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-1 flex-col gap-5"
      onDragOver={(e) => { if (pullUrl === null && e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(e) => { if (pullUrl === null && e.dataTransfer.files.length) { e.preventDefault(); setDragging(false); void addFiles([...e.dataTransfer.files]); } }}
    >
      <h1 className="font-bold">{assignment ? work?.title ?? 'Assignment' : from ? 'Fix and review again' : roomName ? `Check “${roomName}”` : 'New review'}</h1>
      {sample && <Message kind="success">This is a small Python program with a few mistakes in it. Press “Check code” to start. You then look for the mistakes yourself first, and are shown around step by step.</Message>}
      {work && (
        <section className="panel">
          {work.dueAt && <p className={`text-sm font-medium ${Date.parse(work.dueAt) < Date.now() ? 'text-warn' : ''}`}>{Date.parse(work.dueAt) < Date.now() ? 'Was due' : 'Due'} {formatDate(work.dueAt)}</p>}
          <p className="mt-1 max-h-72 max-w-[90ch] overflow-y-auto whitespace-pre-wrap break-words">{work.brief || 'Your teacher wrote no description.'}</p>
          <p className="mt-3 text-sm text-muted">Your teacher can see your code, every version you hand in and its report. Your classmates cannot. You can hand in again as often as you like.</p>
        </section>
      )}
      {previous && !roomName && (
        <section className="panel flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-[90ch] text-sm">
            This is the code of <b className="font-semibold">{previous.project.name}</b> from {formatDate(previous.createdAt)}. Change it, then check it again to see what is fixed, still open and new.
            {previous.maskedSecrets.length > 0 && ' Masked passwords and keys stay masked here.'}
          </p>
          {ready.length > 0 && !applied && <button type="button" className="btn-quiet" onClick={useFixes}>Apply {ready.length === 1 ? 'the tested fix' : `the ${ready.length} tested fixes`}</button>}
          {applied && <p role="status" className="text-sm font-medium">{applied.done} of {applied.all} {applied.all === 1 ? 'fix' : 'fixes'} applied.{applied.done < applied.all && ' The rest no longer fit the code, so make those by hand.'} Read the changes before you check again.</p>}
        </section>
      )}

      {!assignment && !room && (
        <div role="group" aria-label="Where the code comes from" className="flex flex-wrap gap-2">
          {[{ label: 'My code', url: null }, { label: 'Pull request', url: previous?.pull?.url ?? '' }].map(({ label, url }) => {
            const chosen = (pullUrl === null) === (url === null);
            return <button key={label} type="button" aria-pressed={chosen} onClick={() => { if (!chosen) setPullUrl(url); }} className="chip !px-4">{label}</button>;
          })}
        </div>
      )}

      {problems.length > 0 && (
        <Message kind="error">{problems.map((p) => <p key={p}>{p}</p>)}</Message>
      )}

      <div className="grid flex-1 gap-5 xl:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_27rem]">
      <div className="flex min-w-0 flex-col gap-5">
      {pullUrl !== null && <PullPicker url={pullUrl} onUrl={setPullUrl} onFound={({ pull }) => setProjectName((name) => name || `${pull.repo} #${pull.number}`.slice(-120))} />}
      {pullUrl === null && <section aria-label="Code" className={`flex flex-1 flex-col overflow-hidden rounded-lg border-2 bg-panel transition-colors ${dragging ? 'border-mark' : 'border-ink'}`}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-2">
          <ul className="flex w-full min-w-0 flex-wrap gap-1 sm:w-auto sm:flex-1">
            {files.map((f) => (
              <li key={f.key} className={`flex max-w-full items-center rounded ${f.key === active.key ? 'bg-sunken' : ''}`}>
                <button type="button" onClick={() => setActiveKey(f.key)} aria-current={f.key === active.key || undefined} className={`min-h-11 truncate pl-3 font-mono text-sm ${f.key === active.key ? 'text-ink' : 'text-muted hover:text-ink'}`}>
                  {f.name || 'untitled'}
                </button>
                <button type="button" onClick={() => remove(f.key)} aria-label={`Remove ${f.name}`} className="grid size-11 shrink-0 place-items-center text-muted hover:text-danger">
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-quiet" onClick={addSnippet} disabled={files.length >= MAX_FILES}><FilePlus className="size-4" aria-hidden="true" />Add snippet</button>
          <button type="button" className="btn-quiet" onClick={() => picker.current?.click()}><Upload className="size-4" aria-hidden="true" />Upload files</button>
          <input
            ref={picker}
            type="file"
            multiple
            accept={ACCEPT}
            hidden
            onChange={(e) => {
              const chosen = [...(e.target.files ?? [])];
              e.target.value = ''; // so the same file can be chosen again
              void addFiles(chosen);
            }}
          />
        </div>

        <div className="grid gap-3 border-b border-line p-3 sm:grid-cols-[1fr_12rem]">
          <input aria-label="File name" className="input font-mono" required maxLength={260} value={active.name} onChange={(e) => change(active.key, { name: e.target.value })} />
          <select aria-label="Language" className="input" value={language ?? ''} onChange={(e) => change(active.key, { name: withLanguage(active.name, e.target.value as Language) })}>
            {!language && <option value="" disabled>Choose a language</option>}
            {LANGUAGE_IDS.map((l) => <option key={l} value={l}>{LANGUAGES[l].label}</option>)}
          </select>
        </div>

        <div className="relative min-h-[26rem] flex-1">
          <CodeEditor path={active.key} label={`Code of ${active.name}`} language={language} value={active.content} onChange={(content) => change(active.key, { content })} />
          {!active.content && (
            <p className="pointer-events-none absolute left-14 top-3 text-sm text-muted">Paste your code here, or drop files, a ZIP or a notebook anywhere on this page.</p>
          )}
        </div>
      </section>}
      </div>
      <aside aria-label="About this review" className="panel flex flex-col gap-5 self-start xl:sticky xl:top-7 xl:max-h-[calc(100dvh-3.5rem)] xl:overflow-y-auto">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
        {!assignment && <div>
          <label htmlFor={`${id}-project`} className="mb-1.5 block text-sm font-medium">Project</label>
          <select id={`${id}-project`} className="input" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value={NEW}>New project</option>
            {projects.filter((p) => !p.teamId || !teams.some((t) => t.id === p.teamId)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            {teams.filter((t) => projects.some((p) => p.teamId === t.id)).map((t) => <optgroup key={t.id} label={t.name}>{projects.filter((p) => p.teamId === t.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>)}
          </select>
        </div>}
        {!assignment && projectId === NEW && <Field label="Project name" required maxLength={120} value={projectName} onChange={(e) => setProjectName(e.target.value)} />}
        {!assignment && projectId === NEW && teams.length > 0 && (
          <div>
            <label htmlFor={`${id}-team`} className="mb-1.5 block text-sm font-medium">Who can see it</label>
            <select id={`${id}-team`} className="input" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              <option value="">Only me</option>
              {teams.map((t) => <option key={t.id} value={t.id}>Everybody in {t.name}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="grid gap-4 border-t border-line pt-5 sm:grid-cols-3 xl:grid-cols-1">
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={useAi && !isPrivate && aiReady !== false} disabled={aiReady === false || isPrivate} onChange={(e) => setUseAi(e.target.checked)} />
        <span className="max-w-[90ch]">
          <span className="font-medium">Include the AI review</span>
          <span className="block text-muted">{aiReady === false ? 'AI reviews are not set up on this server yet.' : `Your code is sent to Google Gemini${backup ? `, or to ${backup} when Gemini has no room` : ''}. Its free tier may use submitted text to improve Google products. Without this, your code stays with CodeVerity.`}</span>
        </span>
      </label>
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={spotFirst && !isPrivate} disabled={isPrivate} onChange={(e) => setSpotFirst(e.target.checked)} />
        <span><span className="font-medium">Let me find the bugs first</span><span className="block text-muted">You mark the lines you suspect before you see any answer.</span></span>
      </label>
      {!assignment && <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--accent))]" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} />
        <span><span className="font-medium">Private: delete my code after the checks</span><span className="block text-muted">Only the automatic checks run. No AI, no running it, no comparing with later versions.</span></span>
      </label>}
      </div>

      {aiReady !== false && useAi && !isPrivate && <div className="border-t border-line pt-5"><StylePick value={style} onChange={setStyle} disabled={busy} /></div>}
        <button type="submit" className="btn-primary min-h-14 text-lg max-xl:sticky max-xl:bottom-[4.75rem] max-xl:z-10 max-xl:shadow-up lg:max-xl:bottom-4 xl:order-first" disabled={busy || Boolean(assignment && !work)}>
          {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}
          {assignment ? 'Hand in' : 'Check code'}
        </button>
      <p className="max-w-[90ch] text-sm text-muted">
        Passwords and keys that CodeVerity recognises are masked before your code is saved. It cannot catch every one, so only
        submit code you are allowed to share. Our server reads your code and never runs it. Tests run only in your own browser, when you ask for them.
      </p>
      </aside>
      </div>
    </form>
  );
}
