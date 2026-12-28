'use client';

import { ChevronDown, ScanLine } from 'lucide-react';
import Link from '@/components/Link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { CodeEditor } from '@/components/CodeEditor';
import { AiHabits, CompareFixes, PromptCheck, UseStatement } from '@/components/review/AiCode';
import { AiStatus } from '@/components/review/AiStatus';
import { Assignment } from '@/components/review/Assignment';
import { CompanyReview, DemoScript, ReportDraft, ResumeLines } from '@/components/review/Career';
import { Convert, History, Rename, SafeToDelete, Samples, Upgrade } from '@/components/review/Change';
import { Changes } from '@/components/review/Changes';
import { CodeMap } from '@/components/review/CodeMap';
import { Comments } from '@/components/review/Comments';
import { Chat, Debate, Sheet } from '@/components/review/Discuss';
import { Docs } from '@/components/review/Docs';
import { Explain } from '@/components/review/Explain';
import { Findings } from '@/components/review/Findings';
import { FindingTools, Record as TrackRecord } from '@/components/review/FindingTools';
import { Health, Plan } from '@/components/review/Health';
import { Metrics } from '@/components/review/Metrics';
import type { SaveTool } from '@/components/review/parts';
import { Guide, Interview, Rebuild, Spot, Teach, Ways } from '@/components/review/Practise';
import { BadNetwork, Launch, LogReview, ManyUsers, PrivacyCheck, Readiness, RegionCheck } from '@/components/review/Ready';
import { Refactor } from '@/components/review/Refactor';
import { Room } from '@/components/review/Room';
import { Reproduce } from '@/components/review/Reproduce';
import { BreakIt, Predict, Replay, Speed, type Preset } from '@/components/review/Run';
import { CanAsk } from '@/components/review/shared';
import { Score } from '@/components/review/Score';
import { GiveMarks, MyMarks } from '@/components/review/Marks';
import { Layers, Patterns, Praise, Special, TwoMinutes, VoiceAsk } from '@/components/review/Studio';
import { SharePanel } from '@/components/review/SharePanel';
import { Tests } from '@/components/review/Tests';
import { ErrorHere, Flowchart, Listen, Loops, Simply, Tables, WhereIs } from '@/components/review/Understand';
import { Again, Versions } from '@/components/review/Versions';
import { Viva } from '@/components/review/Viva';
import { Checked, Messages } from '@/components/review/Writing';
import { DeleteReview } from '@/components/DeleteReview';
import { LeftOut } from '@/components/PullPicker';
import { ScoreScale } from '@/components/ScoreScale';
import { useThread } from '@/components/review/Thread';
import { Empty, Loading, Message } from '@/components/ui';
import { ApiError, formatDate, getReview, openRoom, retryReview, STATUS_TEXT, type AiState, type ClassWork, type Comparison, type Learn, type Review } from '@/lib/api';
import { LANGUAGES } from '@/lib/files';
import type { Field, MarkData } from '@/lib/fourth';
import { useHintFirst } from '@/lib/hints';
import { useCurrentTab } from '@/lib/current';
import { pause } from '@/lib/lowdata';
import { useWords } from '@/lib/words';
import { applyInOneClick, getUnderstanding, type Understanding } from '@/lib/tools';

const GROUPS = {
  Review: { findings: 'Findings', short: 'Two minutes', assignment: 'Assignment', marks: 'Marks', changes: 'Changes', versions: 'Compare versions', health: 'Health', plan: 'Plan', score: 'Score', metrics: 'Metrics', map: 'Code map', layers: 'Structure', patterns: 'Design patterns', special: 'Special review' },
  Run: { tests: 'Tests', break: 'Break it', replay: 'Time machine', speed: 'Speed', predict: 'Predict' },
  Learn: { explain: 'Explanation', praise: 'What went well', spot: 'Find the bugs', teach: 'Teach it', viva: 'Viva', interview: 'Interview', ways: 'Three ways', rebuild: 'Rebuild it' },
  Write: { refactor: 'Refactor', docs: 'Documentation', messages: 'Commit, PR and README', truth: 'Comments in the code' },
  Understand: { where: 'Where is it?', error: 'Error message', flow: 'Flowchart', tables: 'Database', loops: 'Loops and recursion', listen: 'Listen', simple: 'In plain words' },
  Change: { rename: 'Better names', remove: 'Safe to delete?', undo: 'Undo', convert: 'Another language', upgrade: 'Newer version', samples: 'Test data' },
  Ready: { launch: 'Launch checklist', ready: 'Project check', privacy: 'Personal data', network: 'Bad network', users: 'Many users', region: 'Time, names, money', logging: 'Logs' },
  'AI code': { prompt: 'Your prompt', habits: 'Typical of AI', fixes: 'Compare fixes', statement: 'AI use statement' },
  Career: { resume: 'Resume lines', style: 'Company review', report: 'Project report', demo: 'Demo script' },
  Discuss: { chat: 'Ask the AI', voice: 'Ask by voice', debate: 'Trial', comments: 'Comments', sheet: 'Viva questions' },
} as const;
type Group = keyof typeof GROUPS;
type View = { [G in Group]: keyof (typeof GROUPS)[G] }[Group];
const NAMES = Object.assign({}, ...Object.values(GROUPS)) as Record<View, string>;
const groupOf = (v: View) => (Object.keys(GROUPS) as Group[]).find((g) => v in GROUPS[g])!;
// Without the code, only what was found can be shown.
const PRIVATE: View[] = ['findings', 'short', 'score', 'metrics', 'map'];
const NEEDS_AI: View[] = ['praise', 'patterns', 'special', 'voice', 'explain', 'refactor', 'docs', 'tests', 'viva', 'assignment', 'break', 'speed', 'teach', 'interview', 'ways', 'messages', 'truth', 'chat', 'debate', 'sheet', 'where', 'error', 'simple', 'convert', 'upgrade', 'samples', 'network', 'users', 'logging', 'prompt', 'habits', 'fixes', 'statement', 'resume', 'style', 'report', 'demo'];

const Around = ({ view, children }: { view: View; children: React.ReactNode }) => (view === 'findings' ? children : <Room key={view} view={view}>{children}</Room>);

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  return <ReviewView key={id} id={id} />;
}

function ReviewView({ id }: { id: string }) {
  const router = useRouter();
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [team, setTeam] = useState<Awaited<ReturnType<typeof getReview>>['team']>(null);
  const [work, setWork] = useState<ClassWork | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [asked, setAsked] = useState<string | null>(null); // the finding the link points at
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { t: word } = useWords();
  const [view, show] = useState<View>('findings');
  const [preset, setPreset] = useState<Preset | null>(null); // the call the time machine opens with
  const [fields, setFields] = useState<Field[]>([]); // the special reviewers this code is for
  const [given, setGiven] = useState<{ data: MarkData; sentAt: string | null } | null>(null);
  const [unread, setUnread] = useState<string[]>([]); // what was not checked
  const [insight, setInsight] = useState<Understanding | null>(null);
  const [applying, setApplying] = useState(false);
  const [guide, setGuide] = useState(false);
  // The address keeps the view, so a link or a reload opens the same one.
  const setView = (v: View) => {
    show(v);
    const url = new URL(window.location.href);
    if (v === 'findings') url.searchParams.delete('view'); else url.searchParams.set('view', v);
    window.history.replaceState(null, '', url);
  };
  const [fileName, setFileName] = useState<string | null>(null);
  const [goTo, setGoTo] = useState<{ line: number } | null>(null);
  const [picked, setPicked] = useState<string | null>(null); // the finding that is open, in the list and in the code
  const { box, draw, thread } = useThread(picked);
  const [hintFirst] = useHintFirst();
  const [round, setRound] = useState(0); // starts loading again after "Check again"

  // Asks again until the checks have finished.
  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    async function load() {
      try {
        const { review: r, comparison: c, team: t, assignment, notChecked, fields: special, marks: points } = await getReview(id);
        if (!current) return;
        setComparison(c);
        setTeam(t);
        setWork(assignment);
        setUnread(notChecked);
        setFields(special ?? []);
        setGiven(points ?? null);
        failures = 0;
        setReview(r);
        setError(null);
        if (r.status === 'queued' || r.status === 'running') timer = setTimeout(load, pause(1500));
        else if (r.ai?.status === 'waiting' || r.ai?.status === 'running') timer = setTimeout(load, pause(3000));
      } catch (err) {
        if (!current) return;
        failures += 1;
        const missing = err instanceof ApiError && err.status === 404;
        // One lost connection while waiting is not worth an error.
        if (!missing && failures < 4) timer = setTimeout(load, 3000);
        else setError(missing ? 'This review does not exist, or you are not allowed to see it.' : (err as Error).message);
      }
    }
    void load();
    return () => { current = false; clearTimeout(timer); };
  }, [id, round]);

  // A link from "Fix first" opens its finding.
  const loaded = review !== null;
  useEffect(() => {
    if (!loaded) return;
    const query = new URLSearchParams(window.location.search);
    if (query.has('guide')) setGuide(true);
    const place = query.get('view');
    if (place && place in NAMES) show(place as View);
    const wanted = review?.findings.find((f) => f.id === new URLSearchParams(window.location.search).get('finding'));
    if (!wanted) return;
    setAsked(wanted.id);
    setPicked(wanted.id);
    setFileName(wanted.fileName);
    if (wanted.line) setGoTo({ line: wanted.line });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // Practising changes it, so it is asked again whenever another view opens.
  const mine = review?.access === 'own' && review.status === 'done';
  useEffect(() => {
    if (!mine) return;
    let current = true;
    getUnderstanding(id).then((u) => { if (current) setInsight(u); }, () => {});
    return () => { current = false; };
  }, [id, mine, view]);

  const file = review?.files.find((f) => f.fileName === fileName) ?? review?.files[0];
  // Number 1 is the finding to fix first. The number stays the same whatever the list is sorted by.
  const numbers = useMemo(() => new Map((review?.findings ?? []).filter((f) => !f.dismissed).toSorted((a, b) => b.priority - a.priority).map((f, i) => [f.id, i + 1])), [review]);
  const marks = useMemo(
    () => (review?.findings ?? []).filter((f) => f.fileName === file?.fileName && f.line && !f.dismissed).map((f) => ({ id: f.id, n: numbers.get(f.id), line: f.line!, serious: f.severity === 'critical' || f.severity === 'high', message: hintFirst ? 'Something is wrong here' : f.issue })),
    [review, file, hintFirst, numbers],
  );

  const shown = Boolean(review?.report);
  const groupRow = useCurrentTab<HTMLElement>(`${groupOf(view)} ${shown}`);
  const viewRow = useCurrentTab<HTMLElement>(`${view} ${shown}`);
  const fileRow = useCurrentTab<HTMLUListElement>(`${file?.fileName} ${shown}`);
  if (error) return <section role="alert" className="panel flex flex-1"><Empty wide art="broken" title="This review does not open" action={<Link href="/dashboard" className="btn-primary">Back to the dashboard</Link>}>{error}</Empty></section>;
  if (!review || !file) return <Loading shape="page">Loading the review…</Loading>;

  function open(name: string, line: number) {
    setView('findings');
    setFileName(name);
    setGoTo({ line });
  }
  const pick = (fid: string | null) => {
    setPicked(fid);
    const f = review.findings.find((x) => x.id === fid);
    if (f && f.fileName !== file.fileName) setFileName(f.fileName);
  };
  const saveAi = (change: (ai: AiState) => Partial<AiState>) => setReview((r) => r && { ...r, ai: r.ai && { ...r.ai, ...change(r.ai) } });
  const saveLearn = (change: (l: Learn) => Partial<Learn>) => saveAi((a) => ({ learn: { ...a.learn, ...change(a.learn ?? {}) } }));
  const saveTool: SaveTool = (tool, key, result) => saveLearn((l) => ({ tools: { ...l.tools, [tool]: { ...l.tools?.[tool], [key]: result } } }));
  const replay = (p: Preset) => { setPreset(p); setView('replay'); };
  // The tested changes become a new version, which is checked like any other.
  async function apply(ids: string[]) {
    setProblem(null);
    setApplying(true);
    try { router.push(`/reviews/${(await applyInOneClick(id, ids)).id}?view=changes`); } catch (err) { setProblem((err as Error).message); setApplying(false); }
  }
  async function retry() {
    try {
      await retryReview(id);
      setRound(round + 1);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Edits the same code together, starting from this version.
  async function fixTogether() {
    setProblem(null);
    try {
      router.push(`/teams/${team!.id}/live/${await openRoom(team!.id, review!.project.name.slice(0, 80), id)}`);
    } catch (err) {
      setProblem((err as Error).message);
    }
  }

  const { report, ai } = review;
  const own = review.access === 'own';
  const active = review.findings.filter((f) => !f.dismissed);
  const fixable = review.access === 'teacher' || review.private ? [] : active.filter((f) => f.fix?.status === 'checked');
  const has = (tool: string) => Object.keys(ai?.learn?.tools?.[tool] ?? {}).length > 0;
  // On somebody else's review only what has been made already, except that a teacher can
  // compare the code with the assignment.
  const made: Partial<Record<View, boolean>> = {
    explain: Object.keys(ai?.explanations ?? {}).length > 0, refactor: Object.keys(ai?.refactors ?? {}).length > 0, docs: Boolean(ai?.docs), tests: Object.keys(ai?.learn?.tests ?? {}).length > 0,
    viva: Boolean(ai?.learn?.viva?.marked), assignment: Boolean(ai?.learn?.assignment || (ai && review.access === 'teacher')),
    break: has('break'), speed: has('growth'), teach: has('teach'), interview: Boolean(ai?.learn?.tools?.interview?.['']?.marked), ways: has('ways'), messages: has('commit') || has('pr') || has('readme'), truth: has('comments'), debate: has('debate'),
    chat: false, voice: false, spot: false, praise: has('praise'), patterns: has('patterns'), special: fields.some(has),
    where: has('where'), simple: has('simple'), upgrade: has('upgrade'), samples: has('samples'), users: has('users'), logging: has('logging'), habits: has('over') || has('inject'), style: has('style'),
    error: false, convert: false, network: false, prompt: false, fixes: false, statement: false, resume: false, report: false, demo: false,
  };
  const visible = (v: View) => {
    if (review.private && !PRIVATE.includes(v)) return false;
    if (v === 'changes') return comparison !== null;
    if (v === 'versions') return review.previousId !== null;
    if (v === 'comments') return team !== null;
    if (v === 'special') return fields.length > 0 && (own || made.special === true);
    if (v === 'marks') return review.access === 'teacher' || given !== null;
    if (v === 'sheet') return review.access === 'teacher';
    return own || made[v] !== false;
  };
  const aiBusy = ai?.status === 'waiting' || ai?.status === 'running';
  // Not in the score, so they are named next to it. Disputed ones are left out.
  const seriousAi = active.filter((f) => f.source === 'ai' && (f.severity === 'critical' || f.severity === 'high') && f.opinion?.verdict !== 'disagree').length;
  const needsAi = NEEDS_AI.includes(view);
  const group = groupOf(view);
  const viewsOf = (g: Group) => (Object.keys(GROUPS[g]) as View[]).filter(visible);
  const people = { review, onOpen: open };
  const tools = { ...people, saveTool };
  const readOnly = review.access === 'teacher'; // the server also refuses viewers of a team
  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
        <div className="min-w-0 flex-1 basis-80">
          <h1 className="break-words text-4xl font-bold">{review.project.name}</h1>
          <p className="mt-1 text-muted">{!own && <>By <b className="font-medium text-ink">{review.author.name || 'someone without a name'}</b> · </>}{team && <><Link className="link" href={`/teams/${team.id}`}>{team.name}</Link> · </>}{formatDate(review.createdAt)}{!report && ` · ${STATUS_TEXT[review.status]}`}</p>
        </div>
        {report && (
          <div className="flex w-full flex-wrap items-start gap-x-8 gap-y-3 sm:min-h-[6.25rem] sm:w-auto">
          {insight && !review.private && (
            <button type="button" onClick={() => setView(insight.value === null ? 'explain' : 'predict')} className={`group min-h-11 text-left max-sm:order-last ${insight.value === null ? 'max-sm:hidden' : ''}`} title={insight.parts.map((p) => `${p.kind}: ${p.value}`).join(', ')}>
              <b className={`block font-bold tabular-nums ${insight.value === null ? 'text-xl leading-[3rem] text-muted' : 'text-4xl'}`}>{insight.value ?? 'Not measured'}</b>
              <span className="block max-w-[15rem] text-sm text-muted underline-offset-4 group-hover:underline">How well you understand it{insight.value === null && '. Practise under Learn to see it'}</span>
            </button>
          )}
          <button type="button" onClick={() => setView('score')} className="group w-full text-left sm:w-80">
            <span className="flex items-end gap-5"><b className="text-5xl font-bold tabular-nums">{report.score.value}</b><ScoreScale small value={report.score.value} className="mb-1.5 flex-1" /></span>
            <span className="mt-1 block text-sm text-muted underline-offset-4 group-hover:underline">Automatic checks only{seriousAi > 0 && <span className="font-medium text-danger"> · {seriousAi} serious AI {seriousAi === 1 ? 'finding' : 'findings'}</span>}</span>
          </button>
          </div>
        )}
      </div>

      {review.pull && (
        <section aria-label="Pull request" className="panel py-3">
          <p className="break-words"><a href={review.pull.url} target="_blank" rel="noreferrer" className="link">{review.pull.title}</a></p>
          <p className="text-sm text-muted">{review.pull.repo} #{review.pull.number}, read at commit <span className="font-mono">{review.pull.sha.slice(0, 7)}</span></p>
          <LeftOut pull={review.pull} />
        </section>
      )}

      {report && (
        <div className="relative flex flex-wrap items-center gap-2">
          {review.access !== 'teacher' && !review.private && <Link href={`/new?from=${id}`} className="btn-primary">Fix and review again</Link>}
          {fixable.length > 0 && <button type="button" className="btn-quiet" disabled={applying} onClick={() => apply(fixable.map((f) => f.id))}>{applying ? 'Applying…' : `Apply ${fixable.length === 1 ? 'the tested fix' : `all ${fixable.length} tested fixes`}`}</button>}
          {team?.kind === 'team' && !review.private && <button type="button" className="btn-quiet" onClick={fixTogether}>Fix it together, live</button>}
          {active.length > 3 && view !== 'short' && <button type="button" className="btn-quiet max-sm:hidden" onClick={() => setView('short')}>Only two minutes?</button>}
          {own && <button type="button" className="btn-quiet" aria-expanded={sharing} onClick={() => setSharing(!sharing)}>{review.share ? 'Shared' : 'Share'}</button>}
          <Link href={`/reviews/${id}/print`} className={`btn-quiet ${own ? 'max-sm:hidden' : ''}`}>PDF report</Link>
          {own && (
            <details className="sm:relative">
              <summary className="btn-quiet cursor-pointer list-none [&::-webkit-details-marker]:hidden">More<ChevronDown className="size-4" aria-hidden="true" /></summary>
              <div className="menu absolute right-0 top-full mt-1 flex w-[min(24rem,calc(100vw-2rem))] flex-col items-start gap-3 !p-4 max-sm:left-0 max-sm:right-auto">
                <Link href={`/reviews/${id}/print`} className="btn-quiet sm:hidden">PDF report</Link>
                {!review.private && <Again reviewId={id} />}
                <DeleteReview id={id} name={review.project.name} onDeleted={() => router.replace('/dashboard')} />
              </div>
            </details>
          )}
        </div>
      )}
      {problem && <Message kind="error">{problem}</Message>}
      {report && sharing && own && <SharePanel review={review} onChange={(share) => setReview({ ...review, share })} />}

      {report && (
        <div>
          <nav ref={groupRow} aria-label="Kind of work" className="flex gap-1 overflow-x-auto [scrollbar-width:none] sm:flex-wrap">
            {(Object.keys(GROUPS) as Group[]).filter((g) => viewsOf(g).length).map((g) => <button key={g} type="button" aria-current={g === group ? 'true' : undefined} onClick={() => { if (g !== group) setView(viewsOf(g)[0]); }} className="min-h-11 shrink-0 rounded-t px-3.5 font-head text-lg font-semibold text-muted hover:text-ink aria-[current]:bg-ink aria-[current]:text-page">{word(g)}</button>)}
          </nav>
          <nav ref={viewRow} aria-label={group} className="tabs !border-ink">
            {viewsOf(group).map((v) => (
              <button key={v} type="button" onClick={() => setView(v)} aria-current={view === v ? 'page' : undefined} className="tab">
                {word(NAMES[v])}{v === 'findings' && ` (${active.length})`}
              </button>
            ))}
          </nav>
        </div>
      )}
      {guide && report && <Guide review={review} view={view} onView={setView} onEnd={() => { setGuide(false); const url = new URL(window.location.href); url.searchParams.delete('guide'); window.history.replaceState(null, '', url); }} />}
      {review.private && <Message kind="success">Private: the code was deleted right after the checks, and no AI saw it. Only what was found is kept, without the lines themselves.</Message>}

      {report && view !== 'findings' && !visible(view) ? <section className="panel flex flex-1"><Empty wide art="cards" title="There is nothing here for this review" action={<button type="button" className="btn-primary" onClick={() => setView('findings')}>Show the findings</button>}>{view === 'changes' || view === 'versions' ? 'It opens when you check a second version of the same code.' : 'This part does not fit this review, or nobody has made it yet.'}</Empty></section> : <Around view={report ? view : 'findings'}>
      <CanAsk value={own || (review.access === 'teacher' && (view === 'assignment' || view === 'sheet'))}>
      {report && !review.private && (ai || own) && ((view === 'findings' && ai?.status !== 'done') || (needsAi && !ai)) && <AiStatus review={review} onStarted={() => setRound(round + 1)} />}
      {report && comparison && view === 'changes' && <Changes comparison={comparison} findings={active} score={report.score.value} aiBusy={aiBusy} onOpen={open} />}
      {report && ai && view === 'explain' && <Explain review={review} onOpen={open} onSaved={(key, e) => saveAi((a) => ({ explanations: { ...a.explanations, [key]: e } }))} />}
      {report && ai && view === 'refactor' && <Refactor review={review} onSaved={(name, r) => saveAi((a) => ({ refactors: { ...a.refactors, [name]: r } }))} />}
      {report && ai && view === 'docs' && <Docs review={review} onSaved={(docs) => saveAi(() => ({ docs }))} />}
      {report && ai && view === 'tests' && <Tests review={review} onSaved={(name, t) => saveLearn((l) => ({ tests: { ...l.tests, [name]: t } }))} />}
      {report && ai && view === 'viva' && <Viva review={review} onOpen={open} onSaved={(viva) => saveLearn(() => ({ viva }))} />}
      {report && ai && view === 'assignment' && <Assignment review={review} work={work} onOpen={open} onSaved={(assignment) => saveLearn(() => ({ assignment }))} />}
      {report && view === 'health' && <Health {...people}>{ai && (own || has('api') || has('queries')) && <div className="grid gap-5 xl:grid-cols-2"><Checked {...people} saveTool={saveTool} name="api" /><Checked {...people} saveTool={saveTool} name="queries" /></div>}</Health>}
      {report && ai && view === 'break' && <BreakIt review={review} saveTool={saveTool} onReplay={replay} />}
      {report && ai && view === 'speed' && <Speed review={review} saveTool={saveTool} />}
      {report && ai && view === 'teach' && <Teach review={review} saveTool={saveTool} />}
      {report && ai && view === 'interview' && <Interview review={review} saveTool={saveTool} />}
      {report && ai && view === 'ways' && <Ways review={review} saveTool={saveTool} />}
      {report && ai && view === 'messages' && <Messages review={review} saveTool={saveTool} />}
      {report && ai && view === 'truth' && <Checked {...people} saveTool={saveTool} name="comments" />}
      {report && ai && view === 'chat' && <Chat review={review} saveTool={saveTool} />}
      {report && ai && view === 'voice' && <VoiceAsk review={review} saveTool={saveTool} />}
      {report && ai && view === 'praise' && <Praise {...tools} />}
      {report && ai && view === 'patterns' && <Patterns {...tools} />}
      {report && ai && view === 'special' && <Special {...tools} fields={fields} canAsk={own} />}
      {report && ai && view === 'debate' && <Debate {...people} saveTool={saveTool} />}
      {report && ai && view === 'sheet' && <Sheet {...people} />}
      {report && ai && view === 'where' && <WhereIs {...tools} />}
      {report && ai && view === 'error' && <ErrorHere {...tools} />}
      {report && ai && view === 'simple' && <Simply {...tools} />}
      {report && ai && view === 'convert' && <Convert review={review} saveTool={saveTool} />}
      {report && ai && view === 'upgrade' && <Upgrade {...tools} />}
      {report && ai && view === 'samples' && <Samples review={review} saveTool={saveTool} />}
      {report && ai && view === 'network' && <BadNetwork {...tools} />}
      {report && ai && view === 'users' && <ManyUsers {...tools} />}
      {report && ai && view === 'logging' && <LogReview {...tools} />}
      {report && ai && view === 'prompt' && <PromptCheck {...tools} />}
      {report && ai && view === 'habits' && <AiHabits {...tools} />}
      {report && ai && view === 'fixes' && <CompareFixes {...tools} />}
      {report && ai && view === 'statement' && <UseStatement {...tools} />}
      {report && ai && view === 'resume' && <ResumeLines {...tools} />}
      {report && ai && view === 'style' && <CompanyReview {...tools} />}
      {report && ai && view === 'report' && <ReportDraft review={review} saveTool={saveTool} />}
      {report && ai && view === 'demo' && <DemoScript review={review} saveTool={saveTool} />}
      {report && view === 'region' && <RegionCheck {...tools} />}
      {report && view === 'rename' && <Rename {...tools} readOnly={readOnly} />}
      </CanAsk>
      {report && view === 'short' && <TwoMinutes {...people} onAll={() => setView('findings')} />}
      {report && view === 'layers' && <Layers {...people} canSave={own} />}
      {report && view === 'marks' && (review.access === 'teacher' && team ? <CanAsk value><GiveMarks review={review} teamId={team.id} given={given} onSaved={setGiven} onOpen={open} /></CanAsk> : given && <MyMarks given={given} onOpen={open} />)}
      {report && view === 'flow' && <Flowchart {...people} />}
      {report && view === 'tables' && <Tables {...people} />}
      {report && view === 'loops' && <Loops review={review} />}
      {report && view === 'listen' && <Listen review={review} />}
      {report && view === 'remove' && <SafeToDelete {...people} readOnly={readOnly} />}
      {report && view === 'undo' && <History review={review} readOnly={readOnly} />}
      {report && view === 'launch' && <Launch {...people} />}
      {report && view === 'ready' && <Readiness {...people} />}
      {report && view === 'privacy' && <PrivacyCheck {...people} />}
      {report && view === 'replay' && <Replay key={JSON.stringify(preset)} review={review} preset={preset} />}
      {report && view === 'predict' && <Predict review={review} />}
      {report && view === 'spot' && <Spot {...people} onDone={() => setView('findings')} />}
      {report && view === 'rebuild' && <Rebuild review={review} />}
      {report && view === 'versions' && <Versions review={review} />}
      {report && view === 'plan' && <Plan {...people} />}
      {report && team && view === 'comments' && <Comments review={review} teamId={team.kind === 'team' ? team.id : null} onOpen={open} />}
      {report && view === 'score' && <Score score={report.score} />}
      {report && view === 'metrics' && <Metrics report={report} onOpen={open} />}
      {report && view === 'map' && <CodeMap id={id} report={report} onOpen={open} />}
      </Around>}
      {(view === 'findings' || !report) && (
        <div ref={box} className="relative grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 lg:h-[calc(100dvh-4rem)] lg:min-h-[34rem] lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_28rem] 2xl:grid-cols-[minmax(0,1fr)_34rem]">
          {report && thread}
          {/* On a phone the code stays in sight while the findings scroll under it. */}
          <section data-code aria-label="Code" className="flex h-[42dvh] min-w-0 flex-col overflow-hidden rounded-lg border-2 border-ink bg-panel max-lg:sticky max-lg:top-[3.25rem] max-lg:z-20 lg:h-auto">
            <ul ref={fileRow} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-1.5 [scrollbar-width:none]">
              {review.files.map((f) => {
                const count = active.filter((x) => x.fileName === f.fileName).length;
                return (
                  <li key={f.fileName} className="shrink-0">
                    <button type="button" onClick={() => { setFileName(f.fileName); setGoTo(null); }} aria-current={f === file || undefined} className={`min-h-11 truncate rounded px-3 font-mono text-sm ${f === file ? 'bg-sunken text-ink' : 'text-muted hover:text-ink'}`}>
                      {f.fileName}{count > 0 && <span className="ml-2 rounded-sm bg-mark px-1.5 font-sans text-xs font-bold text-on-mark">{count}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {!report && review.status !== 'failed' && <i aria-hidden="true" className="scanner pointer-events-none absolute inset-x-0 top-0 z-10 block h-full border-t-[3px] border-danger" style={{ animationDuration: '2.4s', animationIterationCount: 'infinite' }} />}
              {review.private ? <p className="p-5 text-muted">The code is gone. The findings still say which file and line they are about.</p> : <CodeEditor path={`${review.id}/${file.fileName}`} label={`${file.fileName}, ${LANGUAGES[file.language].label}, read only`} language={file.language} value={file.content} goTo={goTo} marks={marks} picked={picked} onPick={pick} onMove={draw} />}
            </div>
          </section>
          {/* On wide screens the list scrolls beside the code instead of making the page longer. */}
          <section data-list aria-label="Findings" className="relative flex min-h-[20rem] flex-col">
            <div className="flex flex-1 flex-col overflow-hidden rounded-lg bg-panel shadow lg:absolute lg:inset-0">
              {report ? (
                <Findings key={asked} asked={asked} numbers={numbers} picked={picked} onPick={pick} reviewId={id} onDismissed={() => setRound((n) => n + 1)} findings={review.findings} waiting={aiBusy} hidden={report.hiddenFindings} onOpen={open} tools={(f) => (
                  <>
                    <TrackRecord finding={f} />
                    {fixable.includes(f) && <div><button type="button" className="btn-quiet" disabled={applying} onClick={() => apply([f.id])}>{applying ? 'Applying…' : 'Apply this fix'}</button></div>}
                    {own && ai && !review.private && <Reproduce key={f.id} review={review} finding={f} onReplay={replay} onSaved={(key, r) => saveLearn((l) => ({ repros: { ...l.repros, [key]: r } }))} />}
                    {!review.private && <FindingTools key={`t ${f.id}`} review={review} finding={f} team={team?.kind === 'team'} saveTool={saveTool} onDismissed={() => setRound((n) => n + 1)} />}
                  </>
                )} />
              ) : review.status === 'failed' ? (
                <div className="flex flex-col items-start gap-4 p-5">
                  <div>
                    <p className="font-medium">The checks could not finish.</p>
                    <p className="mt-1 text-sm text-muted">The code is saved. This can happen with very large or unusual files.</p>
                  </div>
                  {own && <button type="button" className="btn-primary" onClick={retry}>Check again</button>}
                </div>
              ) : (
                <div className="flex-1 p-5"><p className="mb-6 flex items-center gap-2.5 font-semibold"><ScanLine className="size-5 text-danger" aria-hidden="true" />Checking your code. This usually takes a few seconds.</p><Loading>Checking your code</Loading></div>
              )}
            </div>
          </section>
        </div>
      )}
      {report && view === 'findings' && !review.private && ai?.status === 'done' && <CanAsk value={own}><AiStatus review={review} onStarted={() => setRound(round + 1)} /></CanAsk>}
      {report && view === 'findings' && unread.length > 0 && (
        <details className="panel !py-2 text-sm">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">What CodeVerity did not check ({unread.length})</summary>
          <ul className="max-w-[100ch] list-disc pb-4 pl-5">{unread.map((n) => <li key={n} className="py-1">{n}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
