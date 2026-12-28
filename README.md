# CodeVerity

An AI code reviewer that proves its findings and teaches you to stop repeating them.
Paste code, upload files or give the link of a pull request. CodeVerity checks it with real tools (ESLint, Ruff and its own
rules), then an AI adds what those cannot see. Every AI finding has to quote a line that is really in the file, or it is
thrown away. Suggested fixes are tried on a copy first.

| Document | About |
|---|---|
| [docs/API.md](docs/API.md) | Every route |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables, links between them, who may read what |
| [docs/TEST-CASES.md](docs/TEST-CASES.md) | Sample code with its results, and what to try by hand |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Putting it online for free |
| [PLAN.md](PLAN.md) | All 175 features and when each was seen working |

## What it does

- **Reviews** 18 kinds of files with a score, a reason and a fix for each finding, and compares versions
- **Proves it:** quoted lines, tested fixes, a second model for serious findings, bugs reproduced in the browser
- **Teaches:** habits, exercises, viva questions, revision cards, explanations in six languages
- **Teams and classes:** shared reviews, live rooms, assignments, criteria and marks, roles
- **Connects:** pull requests on GitHub, GitLab and Bitbucket, Slack, Discord, Teams, Jira, Linear, a command line, VS Code

## Built with

| Part | Choice |
|---|---|
| Web app | Next.js 16, React 19, Tailwind, Monaco |
| API | Node 24, Express 5, TypeScript without a build step, Socket.IO and Yjs for live rooms |
| Database and sign-in | Supabase (Postgres) |
| Checks | ESLint, Ruff and Tree-sitter, the last two as WebAssembly |
| AI | Gemini, free tier, with an optional backup |
| Hosting | Vercel, Render, GitHub Actions, Docker |

## Run it locally

Needs Node 23.6 or newer and a free Supabase project.

1. In Supabase, open **SQL Editor** and run [db/001_init.sql](db/001_init.sql), then
   [db/002_teams.sql](db/002_teams.sql), [db/003_connections.sql](db/003_connections.sql),
   [db/004_everything.sql](db/004_everything.sql), [db/005_community.sql](db/005_community.sql) and
   [db/006_studio.sql](db/006_studio.sql).
2. In Supabase, under **Authentication → URL Configuration**, set the Site URL to
   `http://localhost:5270` and add the redirect URL `http://localhost:5270/**`.
3. Copy `server/.env.example` to `server/.env` and `client/.env.example` to `client/.env.local`,
   then fill in the keys.
4. Start the API: `cd server`, `npm install`, `npm start` (port 8810).
5. Start the web app: `cd client`, `npm install`, `npm run dev` (port 5270).

Optional:

- **GitHub sign-in**: create an OAuth app on GitHub (Settings → Developer settings → OAuth Apps) with
  the callback `https://<project>.supabase.co/auth/v1/callback`, then turn on GitHub in Supabase under
  **Authentication → Sign In / Providers** with its client ID and secret. The button appears by itself.
- **Emails**: put a free Brevo API key and your confirmed sender into `BREVO_API_KEY` and `MAIL_FROM`
  in `server/.env`. Each person turns emails on in their settings.
- **Google sign-in**: the same, with an OAuth client from Google Cloud and the Google provider in Supabase.
- **Connections** (Slack, Discord, Teams, GitHub, GitLab, Bitbucket, Jira, Linear, web hooks): set `SECRETS_KEY`.
  Each person or team then connects their own accounts in the settings.
- **Notifications**: `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. **Google Classroom**: `GOOGLE_CLIENT_ID` and
  `GOOGLE_CLIENT_SECRET`. See `server/.env.example`.
- **Backup AI**: another company's AI answers when every Gemini model is down or its free limit is used up.
  Groq is free: make a key on console.groq.com (API Keys), then set `BACKUP_AI_URL`, `BACKUP_AI_KEY`,
  `BACKUP_AI_MODEL` and `BACKUP_AI_NAME` as shown in `server/.env.example`. Code then also goes to that company,
  and the app says so. Its free plan takes only short questions, so large reviews still wait for Gemini.
- **Admin**: sign up, then run the last line of `db/003_connections.sql` with your address.
- **More pull requests**: `GITHUB_TOKEN` raises GitHub's limit from 60 to 5,000 requests an hour.

## With Docker

With `server/.env` and `client/.env.local` filled in: `docker compose --env-file client/.env.local up --build`, then open
`http://localhost:5270`.

## Tools

- [tools/cli](tools/cli): the command line and the pre-commit hook
- [tools/vscode](tools/vscode): the VS Code extension
- [tools/jetbrains](tools/jetbrains): source of a JetBrains plugin, not built yet
- The public API: `/api/v1/reviews`, described on the page `/developers`

## Tests

`cd server`, then `npm test`. The tests use no keys: sign-in is checked with a throwaway key pair,
and the database script runs on an in-process Postgres.

With the API running, `node scripts/live-auth.ts` (accounts) and `node scripts/live-reviews.ts`
(submitting code) and `node scripts/live-teams.ts` (teams, classes, live rooms) and
`node scripts/live-connections.ts` (pull requests, admin pages) and `node scripts/live-second.ts` (roles, keys,
revision, two-step login and the rest of `db/004_everything.sql`; `--ai` adds the AI) and `node scripts/live-third.ts` (`db/005_community.sql`) and `node scripts/live-fourth.ts` (`db/006_studio.sql`; `--ai` adds the AI) check the real Supabase
project, using throwaway accounts that they delete again.
`node --env-file=.env scripts/local.ts` starts the API with an empty database in memory, for trying things out (`--ai` turns the AI on, `--admin` makes everybody an admin).
`node --env-file=.env scripts/measure-accuracy.ts --ai` measures how often CodeVerity is right (shown on `/accuracy`).
`node scripts/live-ai.ts` asks the real Gemini about code with planted mistakes; it uses free daily requests.

## API

Every error has the shape `{ "error": { "code", "message", "details"? } }`.

All routes are in [docs/API.md](docs/API.md).

A submission can hold 60 files, 200 KB each and 2 MB together. The language comes from the file
extension. Recognised keys and passwords are replaced with `MASKED_SECRET` before anything is stored;
the response lists where, never the values.

## How code is checked

Submitted code is read, never run. A background thread (`server/src/analysis`) checks one review at a
time; reviews left over from a restart are picked up again.

| Language | Checked with |
|---|---|
| JavaScript, TypeScript | ESLint |
| Python | Ruff, as WebAssembly |
| Java, C++, Go, Rust, C#, PHP, Kotlin, Swift | CodeVerity's own rules on the Tree-sitter syntax tree (no types, so fewer checks) |
| SQL, HTML, CSS, Dockerfiles, settings files | CodeVerity's own rules |
| All | Tree-sitter for metrics, copied code and the code map |

The score starts at 100. The first problem of a kind costs 25 (critical), 12 (high), 4 (medium), 1 (low)
or 0 (tip) points; two to four of them cost 1.5 times that, five or more double. All medium problems
together cost at most 35 and all low ones at most 15. Code that does not parse loses 50.

The code map matches calls by name. A dashed line means only the name matched, and calls that could
mean several functions are counted but not drawn.

## Fix first, and reviewing again

- **Fix first** ranks findings by harm divided by work (`server/src/priority.ts`). A tested fix or a tidy-up counts
  as a quick fix, copied or complex code as a bigger job. A finding the second model doubts drops down.
- **Changes** compares a review with the version it came from (`server/src/compare.ts`). An AI finding only counts
  as fixed if its code changed or its tested fix is in the file. If neither can be shown, it is listed as unclear.
- **Sharing** is off until you create a link. The link never shows your name or email, and shows code only if you
  allow it. A new link after turning one off has a new address. The badge shows that one review's score.
- **PDF** uses the browser's print window, so Hindi and Bengali use the same fonts as the page.

## How the AI review works

Needs `GEMINI_API_KEY` (free tier) in `server/.env`; without it only the automatic checks run. The code is
in `server/src/ai`.

- **Evidence:** every finding must quote code. If the quote is not in the file, the finding is dropped and counted.
- **Tested fixes:** a fix is applied to a copy and analysed again. If it adds a problem, it is not shown.
- **Second opinion:** critical and high findings are checked by a different model.
- **Refactoring:** changes are applied and analysed one at a time; those that add a problem are left out.
- **Not in the score:** an AI can be wrong and can answer differently each time.

## Learning tools

All of them except hints and habits need the AI part of a review. Results are stored in `reviews.metrics.ai.learn`.

- **Hint first** hides what a finding says until you have had a hint and tried it yourself.
- **Habits** are kinds of problem found in two or more reviews of new code (`server/src/habits.ts`). Trends need four reviews.
- **Exercises** repeat a mistake in new code. The browser first makes sure that the solution passes and the start fails.
  Java and C++ cannot run in a browser, so there you point out the faulty line.
- **Viva** keeps the expected points on the server until your answers are marked.
- **Assignment** only lists requirements that are quoted from your text, and "Done" needs code to point at.
- **Tests and Reproduce it** run in the browser; the tests can be copied for node:test, pytest, JUnit and GoogleTest.

**How code runs in the browser** (`client/lib/run.ts`, `client/public/run`): in a sandboxed frame without an origin, so
without your session, storage or any network, and in a worker that is stopped after 5 seconds per test. Python is
Pyodide, about 13 MB on first use, copied from npm by `client/scripts/copy-pyodide.mjs`. Installed packages are not available.

## Working together

- **Teams** share projects: members read each other's reviews, comment and add versions. Only the author can delete, publish
  or spend AI requests on a review. **Classes** are private: a submission is seen by its student and the teacher.
- **Live rooms** (`server/src/live.ts`, `client/lib/live.ts`) keep one Yjs document per room over Socket.IO. The server checks
  membership, stores the files a moment after each change with recognised secrets masked, and needs to run as one process.
- **Rules** are sent with the AI review. Like every AI finding, a broken rule must quote the code.
- **Dismissed findings** stay dismissed in later versions until the quoted code changes, or for that kind of problem in the
  whole project. The score does not change, and reports say how many were dismissed.
- **Leaderboard** (`server/src/improvement.ts`): opt-in, last 30 days, automatic checks only, points for problems fixed since
  the version before, minus new ones. It can be tricked, so it is not for marks.

## AI limits

Free limits are per model, so `AI_MODELS` is a list: when one is busy or used up, the next is asked. Each
person gets `AI_REQUESTS_PER_DAY` requests (30; student plan twice, pro plan five times as many), counted in the database. One request reads at most 240,000
characters of code; files that do not fit are named in the report. AI results are stored in
`review_findings` (`source = 'ai'`) and `reviews.metrics.ai`.
