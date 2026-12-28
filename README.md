# CodeVerity

**Every bug comes with proof.** CodeVerity is an AI code reviewer that quotes the line it talks about, tries its fixes
before it shows them, and teaches you to stop repeating the same mistakes.

**Live:** https://codeverity.vercel.app · **API:** https://codeverity-api.onrender.com/api/health ·
**Every feature:** [PLAN.md](PLAN.md) · **Architecture:** [docs/architecture.md](docs/architecture.md) ·
**API reference:** [docs/API.md](docs/API.md) · **Database:** [docs/DATABASE.md](docs/DATABASE.md) ·
**Test cases:** [docs/TEST-CASES.md](docs/TEST-CASES.md) · **Deployment notes:** [docs/DEPLOY.md](docs/DEPLOY.md)

![CodeVerity start page](docs/media/start-light.webp)

---

## 1. Introduction

AI code reviewers sound sure even when they are wrong, and a list of corrections rarely teaches anybody anything.
CodeVerity takes both problems seriously. Paste code, upload files or give the link of a pull request: real tools check
it first, then an AI adds what those cannot see. Every AI finding has to quote a line that is really in the file, or it
is thrown away. Afterwards the app helps you understand the mistake, not only remove it.

It started from an internship brief: an AI code review assistant with bug, security, performance and style checks,
scores, reports and a dashboard. It then grew, one tested step at a time ([PLAN.md](PLAN.md)), into 175 features for
students, teachers and small teams. Nothing in it is simulated: a feature that needs a key says so until it has one.

**Highlights**

- Reviews 18 kinds of files, each finding with its line, the reason and a fix, and a score out of 100.
- Fixes are applied to a copy and checked again first; one that adds a problem is not shown.
- Serious findings get a second opinion from a different model when one is free.
- Bugs can be reproduced in the browser: the test is written, run and seen to fail.
- Habits, exercises, viva questions and revision cards made from your own code, in English and five Indian languages.
- Classes with assignments and marking, teams with shared projects, and live rooms for editing together.
- Pull requests on GitHub, GitLab and Bitbucket, a command line, a VS Code extension and a public API.

---

## 2. Tech stack and why

| Layer | Choice | Why this one |
|---|---|---|
| Web app | **Next.js 16 + React 19**, TypeScript | Public pages are rendered on the server and load fast; protected pages are checked before they load. |
| Styling | **Tailwind CSS v3** + own design tokens | One set of colours and type for the light and dark theme. v3 rather than v4, because v4's native engine is blocked by Windows Smart App Control on the dev machine. |
| Editor | **Monaco** | The editor behind VS Code. Served by the app, not a CDN. |
| API | **Node.js 24 + Express 5**, TypeScript | One language on both sides. Node runs the TypeScript directly, with no build step. |
| Database and sign-in | **Supabase** (Postgres, Auth) | Accounts, GitHub sign-in, two-step login and relational data in one free project. The browser never reads the tables itself. |
| Checks | **ESLint**, **Ruff**, **Tree-sitter** | Tools that developers trust for JavaScript and Python, and syntax trees for our own rules on the other languages. Ruff and Tree-sitter run as WebAssembly, so nothing has to be installed on the server. |
| AI | **Google Gemini**, free tier | Several models under one free key; when one is busy, the next is asked. |
| Running code | **Web Workers + Pyodide** | Tests and exercises run in the visitor's browser without network access. The server only ever reads submitted code. |
| Live rooms | **Socket.IO + Yjs** | Two people can type in the same line and both edits survive. |
| Email and notifications | **Brevo** + **Web Push** | 300 free emails a day, and free browser notifications. |
| Hosting | **Vercel** (web) + **Render** (API) | Free tiers that deploy from `main`. **Docker** files are included too. |
| Tests | **node:test** + **GitHub Actions** | 205 API tests, both builds and both Docker images on every push. |

---

## 3. Use cases

| Who | What they do with CodeVerity |
|---|---|
| **A student handing in homework** | Checks the code against the assignment text, takes a hint before seeing the answer, and fixes the three things that matter most when time is short. |
| **Someone learning from mistakes** | Sees which kinds of problem keep coming back, gets exercises made from them, and explains the code in a practice viva. |
| **A teacher with a class** | Sets assignments with criteria, sees what the class finds hard and who may need help, and gets draft marks to decide on. |
| **A small team** | Shares projects, writes its own rules in plain words, comments on findings and fixes them together in a live room. |
| **A developer with a pull request** | Gives its link, reads the review, and sends the findings to GitHub, Slack or Jira. |
| **Someone preparing for a job** | Practises coding rounds and interview questions about their own project. |

---

## 4. Research

The main question was how far an AI reviewer can be trusted, so it was measured.

- **Accuracy.** 40 small programs with one known mistake each, and the same 40 written correctly. The automatic checks
  found 11 mistakes with no false alarm. With the AI, CodeVerity found 36, but raised 9 false alarms. That is why AI
  findings are marked as such and never change the score. The numbers are public on the page `/accuracy`.
- **Made-up findings.** Models sometimes describe code that is not there. A finding whose quote is not in the file is
  dropped, and the report says how many were.
- **Where to run strangers' code.** On a server it needs isolated, paid hosting. In the browser it runs in a sandboxed
  frame without network, and an endless loop is stopped after five seconds. Java and C++ are read but not run.
- **Memory.** A free server has 512 MB. The largest submission first needed 3.5 GB, because the engine kept optimising
  the big language parsers. Turning that off and loading one syntax tree at a time brought it below the limit, with the
  same findings on 331 real files. Every push checks it again.
- **Where the server lives.** Gemini refuses requests from some hosting regions, so the API runs in the US.
- **Fair marking.** The expected viva answers stay on the server until the answer is marked, and an AI mark is only a
  draft for the teacher.

---

## 5. How it works

> The pictures come from the real app with a test account. The people, the class and the code in them are made up.

### Architecture

```mermaid
flowchart LR
  U[Browser] -->|HTTPS| V[Vercel: Next.js app]
  U -->|sign in| A
  U <-->|REST + Socket.IO, token| R[Render: Express API]
  U -->|tests and exercises| W[Sandboxed worker in the browser]
  R --> T[Background thread: ESLint, Ruff, Tree-sitter]
  R --> A[(Supabase: Auth, Postgres)]
  R -->|HTTPS| G[Google Gemini]
  R -->|HTTPS| B[Brevo: email]
  R <-->|pull requests| H[GitHub, GitLab, Bitbucket]
```

A submission is saved with recognised keys and passwords masked, then a background thread checks it. The AI part follows
in steps, and each of its findings is compared with the file before it is stored. The details are in
[docs/architecture.md](docs/architecture.md).

### 5.1 The report

The code with its marked lines on one side, the findings on the other. Each finding says what is wrong, why it matters and
how to fix it. Tested fixes can be applied together, and a new version shows what is really gone.

![A report](docs/media/report-light.webp)

### 5.2 Only two minutes?

The three findings with the most harm for the least work, next to each other.

![Two minutes](docs/media/two-minutes-light.webp)

### 5.3 Learning

Hints before answers, a practice viva about your own code, bug hunts, revision cards and explanations at your level.

![Viva](docs/media/viva-light.webp)

### 5.4 Dashboard

What to fix first across all projects, the newest score, and how things are going over time.

![Dashboard](docs/media/dashboard-light.webp)

### 5.5 Teams and classes

Assignments, marking, criteria, roles, live rooms and a comparison of work that looks alike. It shows both pieces side by
side and leaves the judgement to the teacher.

![A class](docs/media/class-dark.webp)

### 5.6 Tools

Help that needs no review: error messages, regular expressions, merge conflicts, tricky inputs, coding rounds and more.

![Tools](docs/media/tools-light.webp)

### 5.7 Phone and themes

Every page works on a phone, in the light and the dark theme.

<p>
  <img src="docs/media/phone-dashboard-light.webp" alt="The dashboard on a phone, light" width="300" />
  <img src="docs/media/phone-class-dark.webp" alt="A class on a phone, dark" width="300" />
</p>

---

## 6. Running it yourself

Requires Node.js 23.6 or newer and a free Supabase project.

1. In the Supabase SQL Editor, run `db/001_init.sql` to `db/006_studio.sql` once, in order.
2. In Supabase, under **Authentication → URL Configuration**, set the Site URL to `http://localhost:5270` and add the
   redirect URL `http://localhost:5270/**`.
3. Start the API and the web app:

```bash
# API on http://localhost:8810
cd server
cp .env.example .env            # fill in the Supabase values
npm install
npm start

# Web app on http://localhost:5270, in a second terminal
cd client
cp .env.example .env.local      # fill in the Supabase values
npm install
npm run dev
```

Only the Supabase values are needed to start. AI, email, notifications and connections each switch on when their free key is
added; [docs/architecture.md](docs/architecture.md#optional-parts) explains each one.

With Docker: `docker compose --env-file client/.env.local up --build`.

Tests: `npm test` in `server/` (205 tests, no keys and no real database needed; run `npm install` in `client/` first,
because the Python exercises use its Pyodide).

```
codeverity/
├── client/               Next.js app
├── server/               Express + Socket.IO API, the checks, the AI part, and the tests
├── db/                   SQL to run in Supabase, in order
├── tools/                command line, VS Code extension, source of a JetBrains plugin
├── docs/architecture.md  how code is checked, how the AI review works, optional parts
├── docs/API.md           every route
├── docs/DATABASE.md      tables and who may read what
├── docs/TEST-CASES.md    sample code with its results, and what to try by hand
├── docs/DEPLOY.md        how the live site is set up (Vercel, Render, Supabase)
├── docs/VIDEO.md         script of the demo video
├── PLAN.md               the step-by-step build plan
├── docker-compose.yml    both parts in Docker
└── render.yaml           Render blueprint for the API
```

---

## 7. Conclusion

CodeVerity shows that an AI reviewer becomes more useful when it has to prove what it says: quoted lines, tested fixes,
reproduced bugs, and openly published numbers about how often it is right. Running code in the browser and checking it with
WebAssembly is what lets the whole product work on free services.

**Known limits.** The free API server sleeps after 15 idle minutes, so the first visit after that can take about a minute.
Very large submissions come close to its memory limit and can take minutes. The AI's free limits are shared by everybody
who uses the site. Java, C++ and the newer languages get fewer automatic checks than JavaScript and Python. The JetBrains
plugin is source code only and has not been built yet. The sample sentences in Indian languages still need a check by
native speakers.

**What's next.** Building the JetBrains plugin, more automatic rules for Java and C++, and a larger accuracy test.
