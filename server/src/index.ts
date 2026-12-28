import { createClient } from '@supabase/supabase-js';
import { createAi } from './ai/setup.ts';
import { createReviewer } from './ai/reviewer.ts';
import { createChecker } from './analysis/checker.ts';
import { createApp, type AppDeps } from './app.ts';
import { createSessionGate, supabaseTokenVerifier } from './auth.ts';
import { createBox, createHub } from './connections.ts';
import { HttpError } from './errors.ts';
import { createForges, parseForgeUrl } from './forges.ts';
import { startJobs } from './jobs.ts';
import { createNotices } from './notices.ts';
import { createPackageCheck } from './packages.ts';
import { createPush } from './push.ts';
import { maskAll } from './routes/connections.ts';
import { supabaseTables } from './tables.ts';
import { sendWeekly } from './weekly.ts';
import { createStarter } from './starter.ts';
import { config } from './config.ts';
import { supabaseAdminStore } from './admin.ts';
import { createGithub } from './github.ts';
import { brevoSender, createNotifier } from './mail.ts';
import { MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES } from './routes/reviews.ts';
import { createLive } from './live.ts';
import { supabaseProfileStore } from './profiles.ts';
import { supabaseReviewStore } from './reviews.ts';
import { supabaseTeamStore } from './teams.ts';

function connect(): AppDeps {
  if (!config.supabaseUrl || !config.supabaseSecretKey) {
    console.warn('Supabase is not configured: set SUPABASE_URL and SUPABASE_SECRET_KEY in server/.env');
    return { auth: null };
  }
  const db = createClient(config.supabaseUrl, config.supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const teams = supabaseTeamStore(db);
  const reviews = supabaseReviewStore(db, teams);
  const mail = Boolean(config.brevoApiKey && config.mailFrom);
  const send = brevoSender({ apiKey: config.brevoApiKey, from: config.mailFrom });
  const addressOf = async (id: string) => {
    const { data, error } = await db.auth.admin.getUserById(id);
    if (error) throw error;
    return data.user.email ?? null;
  };
  const notifier = mail ? createNotifier(reviews, { send, appUrl: config.appUrl, addressOf }) : null;
  if (!mail) console.warn('Emails are off: set BREVO_API_KEY and MAIL_FROM in server/.env');
  const tables = supabaseTables(db);
  const push = config.vapidPublicKey && config.vapidPrivateKey ? createPush(tables, { publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey, contact: config.appUrl.startsWith('https://') ? config.appUrl : 'mailto:nobody@example.com' }) : null;
  const notices = createNotices(tables, push);
  const limits = { files: MAX_FILES, fileBytes: MAX_FILE_BYTES, totalBytes: MAX_TOTAL_BYTES };
  const forges = createForges({ limits });
  const github = createGithub({ token: config.githubToken, limits });
  const hub = config.secretsKey ? createHub({ tables, box: createBox(config.secretsKey), forges, appUrl: config.appUrl }) : null;
  if (!hub) console.warn('Connections are off: set SECRETS_KEY in server/.env');
  // Called when a part of a review has ended: the checks, or the AI after them.
  const ended = (id: string) => {
    notifier?.add(id);
    void (async () => {
      const review = await reviews.any(id);
      if (!review || review.ai?.status === 'waiting' || review.ai?.status === 'running') return;
      // Private checks come from commits and editors, where the result is on the screen already.
      if (!review.private) await notices.tell([review.author.id], { kind: 'review', link: `/reviews/${id}`, body: review.status === 'failed' ? `${review.project.name} could not be checked` : `${review.project.name}: ${review.score} out of 100` });
      await hub?.finished(review);
    })().catch((err) => console.error(`[ended] ${id}: ${err.message}`));
  };
  const checker = createChecker(reviews, { onDone: (id) => { reviewer?.add(id); ended(id); }, onFail: ended });
  const ai = createAi(config, tables);
  const reviewer = ai && createReviewer(reviews, checker, ai, { onDone: ended });
  if (!reviewer) console.warn('AI reviews are off: set GEMINI_API_KEY in server/.env');
  // Reviews left over from before a restart.
  void checker.resume();
  void reviewer?.resume();
  const gate = createSessionGate(tables);
  const auth = { verifyToken: supabaseTokenVerifier(config.supabaseUrl), profiles: supabaseProfileStore(db), gate };
  const packages = createPackageCheck();
  startJobs({
    tables, store: reviews, checker, packages, notices,
    async readAgain(url, userId) {
      const where = parseForgeUrl(url);
      const mine = where && await hub?.tokenFor(userId, where.kind, where.repo);
      const pull = !where ? null : mine || where.kind !== 'github' ? await forges.pull(where, mine?.token ?? null) : await github.pull(url);
      return pull && { ...maskAll(pull.files), pull: pull.info };
    },
    weekly: notifier && (() => sendWeekly({ tables, store: reviews, addressOf, send, appUrl: config.appUrl })),
  });
  return {
    auth,
    teams,
    live: createLive(auth, teams, { origins: config.clientOrigins }),
    reviews,
    checker,
    reviewer,
    starter: createStarter({ token: config.githubToken }),
    github, ai, tables, notices, push, packages, forges, hub,
    google: config.googleClientId && config.googleClientSecret ? { id: config.googleClientId, secret: config.googleClientSecret, redirect: `${config.appUrl}/settings/classroom` } : null,
    forgetSession: gate.forget,
    async removeAccount(id) {
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) { console.error(`[db] delete an account: ${error.message}`); throw new HttpError(502, 'db_error', 'The account could not be deleted. Please try again.'); }
    },
    admin: supabaseAdminStore(db),
    mail,
  };
}

const deps = connect();
const server = createApp(deps).listen(config.port, (err?: Error) => {
  if (err) throw err;
  console.log(`CodeVerity API on http://localhost:${config.port}`);
});
deps.live?.attach(server);
// Render sends this before it replaces the server: keep what was typed in the last seconds.
process.once('SIGTERM', () => { void deps.live?.stop().finally(() => process.exit(0)); });
