// What people do for each other: anonymous reviews in exchange, mentors, first steps in open source,
// and one hidden bug a week for everybody.
import { Router, type RequestHandler, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { bugOf, nextMonday, weekOf } from '../hunt.ts';
import { isProgram, LANGUAGES, LANGUAGE_NAMES, type Language } from '../languages.ts';
import type { Limiter } from '../limits.ts';
import { currentUser } from '../middleware.ts';
import type { Notices } from '../notices.ts';
import type { ProfileStore } from '../profiles.ts';
import { activityOf, record } from '../progress.ts';
import type { Review, ReviewStore } from '../reviews.ts';
import { maskSecrets } from '../secrets.ts';
import type { Starter } from '../starter.ts';
import type { Tables } from '../tables.ts';
import { plain } from './reviews.ts';

type Deps = { guard: RequestHandler; tables: Tables | null; reviews: ReviewStore | null; profiles: ProfileStore | null; notices: Notices | null; limiter: Limiter; starter: Starter | null; now?: () => number };
type Note = { fileName: string; line: number; text: string };
type Post = { id: string; user_id: string; review_id: string; ask: string; status: 'open' | 'taken' | 'done'; reviewer_id: string | null; taken_at: string | null; answer: { good: string; better: string; notes: Note[] } | null; done_at: string | null; useful: boolean | null; created_at: string };
type Mentor = { user_id: string; active: boolean; about: string; languages: Language[]; created_at: string };
type Ask = { id: string; user_id: string; mentor_id: string; review_id: string | null; finding: object; message: string; times: string[]; status: 'asked' | 'accepted' | 'declined' | 'cancelled'; meet_at: string | null; link: string; reply: string; created_at: string };
type Hunt = { user_id: string; week: string; tries: number; lines: number[]; solved: boolean };

const DAY = 86_400_000;
const KEEP_DAYS = 3; // to write a review one has taken
const MOST_ASKS = 3; // open questions to mentors
const TRIES = 3;
const AROUND = 10; // lines a mentor sees on each side
const LINES = 1500; // more is too much to ask of a stranger

export function communityRouter(d: Deps) {
  const router = Router();
  const now = d.now ?? Date.now;
  router.use(d.guard);
  const t = () => { if (!d.tables) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return d.tables; };
  const store = () => { if (!d.reviews) throw new HttpError(503, 'db_not_configured', 'The database is not set up on this server yet'); return d.reviews; };
  const me = (res: Response) => currentUser(res).id;
  const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
    const parsed = schema.safeParse(body ?? {});
    if (!parsed.success) throw new HttpError(400, 'invalid', parsed.error.issues[0].message, z.treeifyError(parsed.error));
    return parsed.data;
  };
  const idOf = (value: unknown, what: string) => { if (!z.uuid().safeParse(value).success) throw new HttpError(404, 'not_found', `${what} does not exist`); return value as string; };
  const text = (min: number, max: number, what: string) => plain(max).refine((s) => s.length >= min, what);
  const mine = async (res: Response, id: string): Promise<Review> => {
    const review = await store().get(me(res), id);
    if (!review || review.access !== 'own') throw new HttpError(404, 'no_review', 'That review does not exist');
    if (review.private) throw new HttpError(409, 'private', 'The code of a private review was not kept, so nobody can look at it');
    return review;
  };

  // ── reviews in exchange ──
  // One to start with, one for each review that was not a waste of time, minus the ones asked for.
  const creditsOf = async (id: string) => {
    const [asked, gave] = await Promise.all([t().count('exchange_posts', { user_id: id }), t().rows<Post>('exchange_posts', { reviewer_id: id, status: 'done' }, { limit: 500 })]);
    return 1 + gave.filter((p) => p.useful !== false).length - asked;
  };
  const size = (r: Pick<Review, 'files'>) => ({ languages: [...new Set(r.files.filter((f) => isProgram(f.language)).map((f) => f.language))], files: r.files.length, lines: r.files.reduce((n, f) => n + f.content.split('\n').length, 0) });
  // Whoever took one and forgot it does not block it for ever.
  const release = () => t().change<Post>('exchange_posts', { status: 'taken', taken_at: { before: new Date(now() - KEEP_DAYS * DAY).toISOString() } }, { status: 'open', reviewer_id: null, taken_at: null });
  const seen = (p: Post) => ({ id: p.id, reviewId: p.review_id, ask: p.ask, status: p.status, answer: p.answer, useful: p.useful, createdAt: p.created_at, doneAt: p.done_at });

  router.get('/exchange', async (_req, res) => {
    await release();
    const [own, open, hand, gave, credits] = await Promise.all([
      t().rows<Post>('exchange_posts', { user_id: me(res) }, { limit: 20 }), t().rows<Post>('exchange_posts', { status: 'open' }, { newest: false, limit: 30 }),
      t().rows<Post>('exchange_posts', { reviewer_id: me(res), status: 'taken' }), t().rows<Post>('exchange_posts', { reviewer_id: me(res), status: 'done' }, { limit: 20 }), creditsOf(me(res)),
    ]);
    const list = await Promise.all(open.filter((p) => p.user_id !== me(res)).slice(0, 20).map(async (p) => { const r = await store().any(p.review_id); return r ? [{ id: p.id, ask: p.ask, createdAt: p.created_at, ...size(r) }] : []; }));
    res.json({ credits, mine: own.map(seen), open: list.flat(), inHand: hand[0] ? { id: hand[0].id, until: new Date(Date.parse(hand[0].taken_at!) + KEEP_DAYS * DAY).toISOString() } : null, gave: gave.map((p) => ({ id: p.id, useful: p.useful, doneAt: p.done_at })) });
  });
  router.post('/exchange', async (req, res) => {
    const { reviewId, ask } = parse(z.strictObject({ reviewId: z.uuid(), ask: plain(300) }), req.body);
    const review = await mine(res, reviewId);
    if (review.project.teamId) throw new HttpError(409, 'team_code', 'Code that belongs to a team or a class cannot be shown to strangers');
    const { languages, lines } = size(review);
    if (!languages.length) throw new HttpError(409, 'no_code', 'There is no program in this review');
    if (lines > LINES) throw new HttpError(409, 'too_large', `This has ${lines} lines. Nobody reads that much for a stranger: send a part with at most ${LINES}.`);
    if (await creditsOf(me(res)) < 1) throw new HttpError(409, 'no_credit', 'Review the code of somebody else first. Each review you write earns you one.');
    // The database allows one open question for each person, so two clicks cannot spend one credit.
    const post = await t().add<Post>('exchange_posts', { user_id: me(res), review_id: reviewId, ask: maskSecrets(ask).code }).catch((err) => { throw err instanceof HttpError && err.code === 'taken' ? new HttpError(409, 'one_at_a_time', 'You are still waiting for a review. You can ask for the next one after that.') : err; });
    res.status(201).json({ id: post!.id });
  });
  router.delete('/exchange/:id', async (req, res) => {
    if (!(await t().remove('exchange_posts', { id: idOf(req.params.id, 'That'), user_id: me(res), status: 'open' }))) throw new HttpError(409, 'in_work', 'Somebody is writing a review already');
    res.status(204).end();
  });
  router.post('/exchange/:id/take', async (req, res) => {
    const id = idOf(req.params.id, 'That');
    const [post] = await t().rows<Post>('exchange_posts', { id });
    if (!post || post.status !== 'open') throw new HttpError(409, 'gone', 'Somebody else was faster');
    if (post.user_id === me(res)) throw new HttpError(409, 'own', 'This is your own code');
    const took = await t().change<Post>('exchange_posts', { id, status: 'open' }, { status: 'taken', reviewer_id: me(res), taken_at: new Date(now()).toISOString() }).catch((err) => { throw err instanceof HttpError && err.code === 'taken' ? new HttpError(409, 'one_at_a_time', 'Finish the review you have started first') : err; });
    if (!took.length) throw new HttpError(409, 'gone', 'Somebody else was faster');
    res.status(204).end();
  });
  router.post('/exchange/:id/release', async (req, res) => {
    await t().change('exchange_posts', { id: idOf(req.params.id, 'That'), reviewer_id: me(res), status: 'taken' }, { status: 'open', reviewer_id: null, taken_at: null });
    res.status(204).end();
  });
  // Only the one who is reviewing it sees the code, and only until the review is written.
  const inHand = async (res: Response, id: unknown) => {
    const [post] = await t().rows<Post>('exchange_posts', { id: idOf(id, 'That'), reviewer_id: me(res), status: 'taken' });
    const review = post && await store().any(post.review_id);
    if (!post || !review) throw new HttpError(404, 'not_found', 'You are not reviewing that');
    return { post, review };
  };
  router.get('/exchange/:id', async (req, res) => {
    const { post, review } = await inHand(res, req.params.id);
    res.json({ id: post.id, ask: post.ask, until: new Date(Date.parse(post.taken_at!) + KEEP_DAYS * DAY).toISOString(), files: review.files.map(({ fileName, language, content }) => ({ fileName, language, content })) });
  });
  router.post('/exchange/:id/answer', async (req, res) => {
    const answer = parse(z.strictObject({
      good: text(20, 1500, 'Say what is good about it, in at least 20 letters'), better: text(40, 3000, 'Say what could be better and how, in at least 40 letters'),
      notes: z.array(z.strictObject({ fileName: z.string().max(260), line: z.int().min(1), text: text(10, 1000, 'Each note needs at least 10 letters') })).min(1, 'Add a note to at least one line').max(30),
    }), req.body);
    const { post, review } = await inHand(res, req.params.id);
    for (const n of answer.notes) if (n.line > (review.files.find((f) => f.fileName === n.fileName)?.content.split('\n').length ?? 0)) throw new HttpError(400, 'invalid', `${n.fileName} has no line ${n.line}`);
    const clean = { good: maskSecrets(answer.good).code, better: maskSecrets(answer.better).code, notes: answer.notes.map((n) => ({ ...n, text: maskSecrets(n.text).code })) };
    const done = await t().change('exchange_posts', { id: post.id, reviewer_id: me(res), status: 'taken' }, { status: 'done', answer: clean, done_at: new Date(now()).toISOString() });
    if (!done.length) throw new HttpError(409, 'gone', 'This review was sent already');
    await record(d.tables, me(res), { kind: 'peer', points: 1 });
    await d.notices?.tell([post.user_id], { kind: 'review', body: `Somebody reviewed your code (${review.project.name})`, link: '/community?tab=exchange' });
    res.status(201).json({ credits: await creditsOf(me(res)) });
  });
  // Once, so nobody can take a credit away later.
  router.post('/exchange/:id/useful', async (req, res) => {
    const { useful } = parse(z.strictObject({ useful: z.boolean() }), req.body);
    if (!(await t().change('exchange_posts', { id: idOf(req.params.id, 'That'), user_id: me(res), status: 'done', useful: null }, { useful })).length) throw new HttpError(409, 'answered', 'You have said that already');
    res.status(204).end();
  });

  // ── mentors ──
  const nameOf = async (id: string) => (await d.profiles?.get(id))?.fullName || 'Somebody';
  const names = async (ids: string[]) => new Map(await Promise.all([...new Set(ids)].map(async (id) => [id, await nameOf(id)] as const)));
  router.get('/mentors', async (_req, res) => {
    const [list, asked, got] = await Promise.all([t().rows<Mentor>('mentors', {}, { limit: 100 }), t().rows<Ask>('mentor_requests', { user_id: me(res) }, { limit: 50 }), t().rows<Ask>('mentor_requests', { mentor_id: me(res) }, { limit: 50 })]);
    const who = await names([...list.map((m) => m.user_id), ...asked.map((a) => a.mentor_id), ...got.map((a) => a.user_id)]);
    const one = (a: Ask, other: string) => ({ id: a.id, with: who.get(other)!, reviewId: a.review_id, finding: a.finding, message: a.message, times: a.times, status: a.status, meetAt: a.meet_at, link: a.link, reply: a.reply, createdAt: a.created_at });
    const own = list.find((m) => m.user_id === me(res));
    res.json({
      mentors: list.filter((m) => m.active && m.user_id !== me(res)).map((m) => ({ id: m.user_id, name: who.get(m.user_id)!, about: m.about, languages: m.languages })), me: own ? { active: own.active, about: own.about, languages: own.languages } : null,
      asked: asked.map((a) => one(a, a.mentor_id)), got: got.filter((a) => a.status !== 'cancelled').map((a) => one(a, a.user_id)),
    });
  });
  router.put('/mentors/me', async (req, res) => {
    const m = parse(z.strictObject({ active: z.boolean(), about: text(30, 500, 'Say in at least 30 letters what you know and how you can help'), languages: z.array(z.enum(LANGUAGES)).min(1, 'Choose at least one language').max(10) }), req.body);
    await t().add('mentors', { user_id: me(res), active: m.active, about: maskSecrets(m.about).code, languages: [...new Set(m.languages)] }, { on: 'user_id' });
    res.status(204).end();
  });
  router.delete('/mentors/me', async (_req, res) => { await t().remove('mentors', { user_id: me(res) }); res.status(204).end(); });
  router.post('/mentors/:id/ask', async (req, res) => {
    const mentorId = idOf(req.params.id, 'That mentor');
    const a = parse(z.strictObject({ reviewId: z.uuid(), findingId: z.uuid(), message: text(20, 1000, 'Say in at least 20 letters what you do not understand'), times: z.array(z.iso.datetime()).min(1, 'Suggest at least one time').max(3) }), req.body);
    if (mentorId === me(res)) throw new HttpError(409, 'own', 'You cannot ask yourself');
    if (a.times.some((x) => Date.parse(x) < now() || Date.parse(x) > now() + 60 * DAY)) throw new HttpError(400, 'invalid', 'Suggest times within the next 60 days');
    const [mentor] = await t().rows<Mentor>('mentors', { user_id: mentorId, active: true });
    if (!mentor) throw new HttpError(404, 'no_mentor', 'That mentor does not take questions at the moment');
    const review = await mine(res, a.reviewId);
    const f = review.findings.find((x) => x.id === a.findingId);
    if (!f) throw new HttpError(404, 'no_finding', 'That finding is not in this review');
    if (await t().count('mentor_requests', { user_id: me(res), status: 'asked' }) >= MOST_ASKS) throw new HttpError(409, 'too_many', `You have ${MOST_ASKS} questions waiting. Wait for an answer, or take one back.`);
    const file = review.files.find((x) => x.fileName === f.fileName);
    const from = Math.max(1, (f.line ?? 1) - AROUND);
    const finding = { issue: f.issue, why: f.explanation, severity: f.severity, fileName: f.fileName, language: file?.language ?? 'config', line: f.line, firstLine: from, code: file?.content.split('\n').slice(from - 1, (f.line ?? 1) + AROUND).join('\n') ?? '' };
    const saved = await t().add<Ask>('mentor_requests', { user_id: me(res), mentor_id: mentorId, review_id: review.id, finding, message: maskSecrets(a.message).code, times: a.times });
    await d.notices?.tell([mentorId], { kind: 'task', body: `${currentUser(res).profile.fullName} asks for your help: ${f.issue}`, link: '/community?tab=mentors' });
    res.status(201).json({ id: saved!.id });
  });
  router.post('/mentors/requests/:id', async (req, res) => {
    const id = idOf(req.params.id, 'That question');
    const a = parse(z.discriminatedUnion('do', [
      z.strictObject({ do: z.literal('accept'), meetAt: z.iso.datetime().nullable(), link: z.union([z.literal(''), z.url({ protocol: /^https$/, message: 'The link has to start with https://' }).max(300)]), reply: plain(2000) }),
      z.strictObject({ do: z.literal('decline'), reply: plain(2000) }), z.strictObject({ do: z.literal('cancel') }),
    ]), req.body);
    const [ask] = await t().rows<Ask>('mentor_requests', a.do === 'cancel' ? { id, user_id: me(res) } : { id, mentor_id: me(res) });
    if (!ask) throw new HttpError(404, 'not_found', 'That question does not exist');
    if (a.do === 'accept' && a.meetAt && !ask.times.some((x) => Date.parse(x) === Date.parse(a.meetAt!))) throw new HttpError(400, 'invalid', 'Choose one of the suggested times');
    if (a.do === 'accept' && !a.meetAt && a.reply.length < 20) throw new HttpError(400, 'invalid', 'Choose a time, or answer in writing');
    const change = a.do === 'cancel' ? { status: 'cancelled' } : a.do === 'decline' ? { status: 'declined', reply: maskSecrets(a.reply).code } : { status: 'accepted', meet_at: a.meetAt, link: a.link, reply: maskSecrets(a.reply).code };
    // A meeting can still be called off; an answer cannot be changed.
    if (!(await t().change('mentor_requests', { id, status: a.do === 'cancel' ? ['asked', 'accepted'] : 'asked' }, change)).length) throw new HttpError(409, 'answered', 'This was answered already');
    const name = currentUser(res).profile.fullName;
    const other = a.do === 'cancel' ? ask.mentor_id : ask.user_id;
    await d.notices?.tell([other], { kind: 'task', body: a.do === 'cancel' ? `${name} took the question back` : a.do === 'decline' ? `${name} cannot help this time` : a.meetAt ? `${name} will meet you to talk about your code` : `${name} answered your question`, link: '/community?tab=mentors' });
    res.status(204).end();
  });

  // ── first steps in open source ──
  router.get('/starter', async (req, res) => {
    const digests = await store().digests({ userId: me(res) });
    // The languages the person really writes, most used first.
    const lines = new Map<Language, number>();
    for (const r of digests.slice(0, 30)) for (const f of r.files) if (isProgram(f.language)) lines.set(f.language, (lines.get(f.language) ?? 0) + 1);
    const mineToo = [...lines].sort((a, b) => b[1] - a[1]).map(([l]) => l);
    const wanted = parse(z.object({ language: z.enum(LANGUAGES).optional() }), req.query).language ?? mineToo[0] ?? 'python';
    if (!d.starter) throw new HttpError(503, 'not_configured', 'Reading GitHub is not set up on this server yet');
    res.json({ language: wanted, name: LANGUAGE_NAMES[wanted], mine: mineToo, scores: digests.length ? Math.round(digests.slice(0, 5).reduce((n, x) => n + x.score, 0) / Math.min(5, digests.length)) : null, ...await d.starter(wanted) });
  });

  // ── bug of the week ──
  const huntState = async (res: Response) => {
    const at = new Date(now());
    const [bug, week] = [bugOf(at), weekOf(at)];
    const [[row], solved, tried] = await Promise.all([t().rows<Hunt>('bug_hunts', { user_id: me(res), week }), t().count('bug_hunts', { week, solved: true }), t().count('bug_hunts', { week })]);
    const over = Boolean(row && (row.solved || row.tries >= TRIES));
    return { bug, week, row, view: { week, until: nextMonday(at), bug: { id: bug.id, title: bug.title, story: bug.story, language: bug.language, code: bug.code }, tries: row?.tries ?? 0, most: TRIES, lines: row?.lines ?? [], solved: row?.solved ?? false, people: { solved, tried }, answer: over ? { line: bug.line, right: bug.right, why: bug.why } : null } };
  };
  router.get('/hunt', async (_req, res) => { res.json((await huntState(res)).view); });
  router.post('/hunt', async (req, res) => {
    const { line } = parse(z.strictObject({ line: z.int().min(1) }), req.body);
    const { bug, week, row } = await huntState(res);
    if (line > bug.code.split('\n').length) throw new HttpError(400, 'invalid', 'There is no such line');
    if (row?.solved || (row?.tries ?? 0) >= TRIES) throw new HttpError(409, 'over', 'You have finished this one. The next bug comes on Monday.');
    if (row?.lines.includes(line)) throw new HttpError(409, 'same_line', 'You have tried that line');
    if (!row) await t().add('bug_hunts', { user_id: me(res), week }, { on: 'user_id,week', keep: true });
    const tries = (row?.tries ?? 0) + 1;
    const solved = line === bug.line;
    // Only if nothing happened in between, so two clicks at once are not two tries for one.
    if (!(await t().change('bug_hunts', { user_id: me(res), week, tries: tries - 1, solved: false }, { tries, solved, lines: [...row?.lines ?? [], line] })).length) throw new HttpError(409, 'again', 'Please try again');
    if (solved || tries >= TRIES) {
      const counted = (await activityOf(d.tables, me(res), 200)).some((a) => a.kind === 'hunt' && a.data.week === week);
      if (!counted) await record(d.tables, me(res), { kind: 'hunt', points: solved ? [1, 0.7, 0.4][tries - 1] : 0, data: { week, id: bug.id } });
    }
    res.json((await huntState(res)).view);
  });
  return router;
}
