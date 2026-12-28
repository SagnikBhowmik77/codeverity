# Demo video: about 4 minutes 30 seconds

The brief asks for 3 to 5 minutes. Speaking the words below takes about three and a half; the rest is for clicking.
Practise once with a clock. If it gets too long, leave out the rows marked with *.

**Before recording**
- Open the live site ten minutes earlier, so that the API is awake.
- Use an account with a few real reviews and a class. Close other tabs and turn notifications off.
- Record at 1920 × 1080. Have `server/test/samples/bad.py.txt` open, ready to copy.
- Run the AI review of that file once before. If the free limit is used up while recording, show that report.

| Time | Part | On screen | Say |
|---|---|---|---|
| 0:00 | You | Start page | "Hi, I am Sagnik. This is my project, CodeVerity." |
| 0:08 | The project | Start page, slowly down to "See it fixed" | "CodeVerity is an AI code reviewer that proves what it says. AI reviewers often sound sure and are wrong. Here every AI finding has to quote a line that is really in your file. If it cannot, it is thrown away." |
| 0:30 | Tech stack, and why | The diagram in `docs/DATABASE.md` | "The web app is Next.js, because the public pages load fast and the rest is React. The API is Node and Express in TypeScript, so both sides use one language. Supabase gives me Postgres and sign-in, and a browser never reads the database directly. The AI is Gemini, because its free tier is enough for this. ESLint and Ruff check JavaScript and Python, and my own rules check the other languages." |
| 1:05 | Use cases | Start page, "Who it is for" | "It is for students who want to understand their mistakes, teachers who mark code, and small teams that review each other's work." |
| 1:20 | Research | `/accuracy` | "I wanted to know how far it can be trusted. I gave it 40 small programs with one known mistake each. The automatic checks found 11 of them without a single false alarm. With the AI it found 36, but raised 9 false alarms. That is why the AI never changes the score, and why the site shows these numbers openly." |
| 1:50 | Frontend: new review | Paste `bad.py`, choose the AI review, submit | "I paste a Python file with mistakes. I could also upload files or give a pull request. Keys and passwords that it recognises are masked before anything is saved." |
| 2:10 | Report | Score, then one finding | "The automatic checks come first, with a score out of 100. Then the AI adds what those tools cannot see. Each finding says what is wrong, why it matters and how to fix it. Fixes are tried on a copy first, and serious findings are checked by a second model when one is free." |
| 2:40 | Proof | Reproduce a problem, the test fails | "It can also prove a bug. It writes a test and runs it here in my browser." |
| 2:55 | Changes | Fix and review again, then Changes | "I fix two problems and review again. The comparison shows what is really gone." |
| 3:15 | Learning * | Habits and one exercise | "It notices mistakes that I repeat and makes exercises from them. Explanations come in English and five Indian languages." |
| 3:35 | Classes and teams | Assignment, marks, live room | "Teachers set assignments, see what the class finds hard, and get draft marks that they decide on. Teams can edit code together, live." |
| 4:00 | Dashboard * | Dashboard, then the dark theme | "The dashboard shows my progress and what to fix first." |
| 4:10 | Delivery | GitHub: a green run | "More than 200 tests run on every push, and only then does the API go online." |
| 4:20 | End | Start page | "That is CodeVerity. Thank you for watching." |
