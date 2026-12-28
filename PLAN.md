# CodeVerity: plan

An AI code reviewer that proves its findings and teaches you to stop repeating them.
Brief: "AI Code Review Assistant, Internship Project Documentation" (12 screenshots, 22 Dec 2026).

## Rules

- Everything below is in scope: all basic features, all 14 advanced features, all 20 novel ones.
- Real data only. A feature without its key says "not set up"; it never pretends.
- One step at a time, backend first. A box is ticked only after the feature was seen working.
- Free tiers only.
- Out of scope, because the brief marks it "Not working on": importing a whole GitHub repository.

## Stack

| Part | Choice |
|---|---|
| Web app | Next.js 16.4.5 (pinned), React 19, Tailwind v3, Monaco, hand-drawn SVG charts; port 5270 |
| API | Node + Express 5, TypeScript run directly by Node; port 8810 |
| Database and login | Supabase (Postgres, Supabase Auth) |
| AI | Gemini free tier |
| Static analysis | ESLint (JS/TS), Ruff WebAssembly (Python), Tree-sitter metrics (all five languages) |
| Hosting | Vercel (web), Render (API) |

Java and C++ get metrics and AI review, but lighter static checks than JS/TS and Python.

## Steps

### Step 1: setup and accounts
- [x] Database: profiles, projects, reviews, review files, review findings
- [x] Sign up, login, logout
- [x] Forgot password: a real reset email followed on the live site, 2026-12-29
- [x] Email confirmation: on since 2026-12-29, through Brevo; a real sign-up on the live site followed its link
- [x] Profile management
- [x] Dark and light themes (advanced)

### Step 2: submitting code
- [x] Paste source code
- [x] Upload source files
- [x] Multi-language support: JavaScript, TypeScript, Python, Java, C++ (advanced; Java and C++ get lighter checks)
- [x] Secret guard: mask keys and passwords before the code is even stored (novel)
- [x] Notice that Gemini's free tier may use submitted text to improve Google's products

### Step 3: static analysis
- [x] Syntax errors, unused variables, missing imports, duplicate code, formatting, style
- [x] Possible runtime errors, security warnings
- [x] Cyclomatic, function and file complexity; functions, classes, lines of code
- [x] Quality score 0-100 (advanced), every lost point explained
- [x] Code map: which function calls which (novel)

### Step 4: AI review
- [x] Bugs, code smells, naming, performance, security, best practices, optimisation
- [x] Code explanation
- [x] Generated documentation for functions, classes and APIs
- [x] AI-powered refactoring with before/after (advanced)
- [x] Evidence check: a finding must quote real code or it is dropped (novel)
- [x] Tested fixes: each fix is re-analysed before it is called "checked" (novel)
- [x] Second opinion on serious findings (novel)
- [x] Explanation levels: beginner, intermediate, expert (novel)
- [x] Explanations in English, Hindi, Bengali (novel)

### Step 5: dashboard
- [x] Previous reviews, search, filter, delete, detailed report
- [x] Interactive charts and analytics (advanced)
- [x] Fix first: ranked by impact and effort (novel)
- [x] Fix and re-review: fixed, still open, new (novel)
- [x] Share link, PDF, README badge (novel)

### Step 6: learning tools
- [x] Viva mode (novel)
- [x] Hint first (novel)
- [x] Habit tracker (novel)
- [x] Practice from mistakes (novel)
- [x] Assignment match (novel)
- [x] Test generator (novel)
- [x] Reproduce the bug in the browser, JS and Python (novel)

### Step 7: working together
- [x] Team workspaces (advanced)
- [x] Real-time collaboration (advanced)
- [x] Leaderboard for improvement, opt-in (advanced)
- [x] Team rules in plain English (novel)
- [x] Teach the reviewer: dismissed findings stay dismissed (novel)
- [x] Classroom mode (novel)

### Step 8: connections
- [x] GitHub OAuth login (advanced)
- [x] Pull request review from a public link (advanced)
- [x] Email when a review finishes (advanced)
- [x] Admin dashboard (advanced)

## Second round: 110 more features (asked for on 23 Dec 2026)

All of these come before step 9. The numbers are those of his list. The same rules apply.

### Step 8A: the first eight
- [x] 1. Bug time machine: step backwards from a crash to the line that caused it
- [x] 2. Break my code: AI hunts for inputs that make a function fail
- [x] 16. Spot the bug before the AI
- [x] 17. Understanding score, separate from code quality
- [x] 96. Private code mode: delete the code right after the review
- [x] 31. Class misconception map
- [x] 9. Reviewer report card: public accuracy measured on code with known bugs
- [x] 59. Public API with keys
- [x] 46. VS Code extension

### Step 8B: running code and trusting the AI
- [x] 3. Test strength check: plants small bugs to see if your tests catch them
- [x] 4. Speed growth graph: runs code on growing inputs and plots the slowdown
- [x] 5. Behaviour diff: how outputs changed between versions
- [x] 19. Predict the output before running
- [x] 10. Confidence history: how often findings at this confidence level proved right
- [x] 11. AI debate: one model attacks the code, another defends it, you judge
- [x] 12. "What I didn't check" list on every report
- [x] 13. Dispute a finding: it defends or withdraws
- [x] 14. Comment truth check: comments that no longer match the code
- [x] 15. Fake package detector
- [x] 83. Ask questions about any finding in a chat

### Step 8C: deeper learning
- [x] 18. Teach the AI: explain your code to a confused student
- [x] 20. Spaced revision of old mistakes
- [x] 24. Socratic mode: the reviewer only asks questions
- [x] 25. Three ways to solve it: simple, fast, readable
- [x] 26. Rebuild from memory
- [x] 27. Concept prerequisites for a finding
- [x] 28. Interview mode, timed
- [x] 29. Voice viva
- [x] 30. Reading trainer for unfamiliar code

### Step 8D: progress and motivation
- [x] 21. Skill tree
- [x] 22. Mistake twin: anonymous, opted-in example of the same mistake fixed
- [x] 23. Thinking replay: how the solution developed
- [x] 103. Streaks and badges
- [x] 105. Daily coding challenge
- [x] 109. Guided first review with sample code

### Step 8E: accounts and security
- [x] 97. Two-factor login
- [x] 98. Google login (tested against stand-ins, not yet with the real service)
- [x] 99. Active sessions list with remote log out
- [x] 100. Export my data and delete my account
- [x] 101. Roles and permissions
- [x] 102. Activity log for teams

### Step 8F: classrooms and teams
- [x] 32. Lesson suggester
- [x] 33. Fair group work view
- [x] 34. Similarity check with context; the teacher judges
- [x] 35. Personalised viva sheet for each submission
- [x] 36. Bus factor warning
- [x] 37. Decision memory
- [x] 38. Review coach: kinder, clearer comments
- [x] 39. Rule discovery from past reviews
- [x] 40. New member tour

### Step 8G: reviewing together
- [x] 84. Comments on individual lines
- [x] 85. Mention teammates
- [x] 86. Assign findings to people
- [x] 87. Due dates and status
- [x] 88. Side-by-side version comparison
- [x] 89. One-click apply for fixes
- [x] 93. Saved code snippets
- [x] 94. Keyboard shortcuts and command menu
- [x] 95. Scheduled re-reviews

### Step 8H: deeper checks
- [x] 6. Ripple view: what else could break if a function changes
- [x] 7. Data journey: follows one value through the program
- [x] 8. Attack story: how a security flaw could be abused, on your own code only
- [x] 72. Known vulnerabilities in dependencies
- [x] 73. Outdated package alerts
- [x] 74. Licence conflict check
- [x] 75. Dead code finder
- [x] 76. Circular dependency finder
- [x] 77. Test coverage display
- [x] 78. Type safety suggestions
- [x] 79. API design review
- [x] 80. Database query review
- [x] 81. Memory leak warnings
- [x] 82. Error handling check

### Step 8I: code health and writing help
- [x] 41. Technical debt bill (an estimate, labelled so)
- [x] 42. Future bug forecast (an estimate, labelled so)
- [x] 43. Energy estimate (labelled so)
- [x] 44. Accessibility reviewer
- [x] 45. Refactoring roadmap
- [x] 90. Commit message writer
- [x] 91. Pull request summary writer
- [x] 92. README generator

### Step 8J: more languages and files
- [x] 61. Go
- [x] 62. Rust
- [x] 63. C#
- [x] 64. PHP
- [x] 65. Kotlin and Swift
- [x] 66. SQL review
- [x] 67. HTML and CSS review
- [x] 68. Jupyter notebooks
- [x] 69. Deeper checks for Java and C++
- [x] 70. ZIP or whole-repository upload
- [x] 71. Dockerfile and config file review

### Step 8K: developer tools
- [x] 48. Command-line tool
- [x] 49. Pre-commit hook
- [x] 60. Webhooks
- [ ] 47. JetBrains plugin: source written in tools/jetbrains, not built or tried (needs Java)

### Step 8L: connections to other services
- [x] 50. Automatic comments on GitHub pull requests (tested against stand-ins, not yet with the real service)
- [x] 51. Private GitHub repositories (tested against stand-ins, not yet with the real service)
- [x] 52. GitLab support (tested against stand-ins, not yet with the real service)
- [x] 53. Bitbucket support (tested against stand-ins, not yet with the real service)
- [x] 54. Slack alerts (tested against stand-ins, not yet with the real service)
- [x] 55. Discord bot (tested against stand-ins, not yet with the real service)
- [x] 56. Microsoft Teams alerts (tested against stand-ins, not yet with the real service)
- [x] 57. Jira or Linear tickets from findings (tested against stand-ins, not yet with the real service)
- [x] 58. Google Classroom sync (tested against stand-ins, not yet with the real service)

### Step 8M: reach
- [x] 104. Weekly progress email (tested against stand-ins, not yet with the real service)
- [x] 106. Public developer portfolio
- [x] 107. Installable mobile app with notifications
- [x] 108. More interface languages, such as Tamil, Telugu and Marathi
- [x] 110. Free and paid plans with usage limits

## Third round: 40 more features (asked for on 23 Dec 2026)

Built in one go, before step 9. The numbers are those of his list. A tick means that it was seen working in the
browser on the test copy. `db/005_community.sql` was run on 23 Dec 2026; `node scripts/live-third.ts`
checks the parts that use the database.

**AI-written code** (review page, AI code)
- [x] 111. Prompt against result
- [x] 112. Too complicated for its job
- [x] 113. Fixes of several AI models, run through the same tests
- [x] 114. Prompt coach
- [x] 115. Prompt injection check (tried through the live API, not in the browser)
- [x] 116. AI use statement

**Placements and careers** (review page, Career; Tools)
- [x] 117. Resume lines with proof
- [x] 118. Resume check against all projects
- [x] 119. Project check
- [x] 120. Review in the style of a large company, a startup or open source
- [x] 121. Coding round
- [x] 122. Project report, as Word or Markdown
- [x] 123. Demo script with a rehearsal clock

**Understanding code** (review page, Understand; Tools)
- [x] 124. Ask the codebase
- [x] 125. Error messages in plain language
- [x] 126. Flowcharts
- [x] 127. Database diagram
- [x] 128. Loops and recursion, pass by pass
- [x] 129. Listen to the review (the words were seen; the sound was not heard)
- [x] 130. One page without technical words
- [x] 131. Regex explainer and tester

**Changing code safely** (review page, Change; Tools)
- [x] 132. Another language, with a comparison of both versions
- [x] 133. Newer version
- [x] 134. Better names everywhere
- [x] 135. Undo for every change CodeVerity made
- [x] 136. Safe to delete?
- [x] 137. Merge conflicts explained
- [x] 138. Test data

**Ready for real people** (review page, Ready)
- [x] 139. Launch checklist
- [x] 140. Personal data
- [x] 141. Bad network, six kinds
- [x] 142. Two people at once
- [x] 143. Time, names and money
- [x] 144. Logs

**Community and access** (Community; Tools; Settings)
- [x] 145. Review exchange
- [x] 146. Mentors
- [x] 147. Open-source starter
- [x] 148. Bug of the week
- [x] 149. Photo to code (tried with a drawn page, not yet with real handwriting)
- [x] 150. Low-data mode

## Fourth round: 25 more features (asked for on 23 Dec 2026)

Built in one go, before step 9. A tick means that it was seen working on the test copy.
`db/006_studio.sql` was run on 23 Dec 2026; `node scripts/live-fourth.ts --ai` checks the parts that use the database.

**Reviewing** (New review, review page, Tools)
- [x] 151. Two-minute review
- [x] 152. Review focus
- [x] 153. Praise report
- [x] 154. Live review as you type, with a quiet mode
- [x] 155. Review by voice (typed questions were tried; the microphone and the sound were not)
- [x] 156. Before-you-submit check
- [x] 157. Custom reviewer

**Design and planning** (review page; Tools)
- [x] 158. Plan review
- [x] 159. Architecture check
- [x] 160. Design pattern finder
- [x] 161. Requirements to tasks
- [x] 162. Edge case planner

**Specialised reviewers** (review page, Special review; Tools)
- [x] 163. Machine learning review
- [x] 164. React review
- [x] 165. Android review
- [x] 166. Arduino and embedded review
- [x] 167. Spreadsheet formula review
- [x] 168. Shell script review

**For teachers** (class page)
- [x] 169. Rubric builder and draft marks
- [x] 170. Assignment versions
- [x] 171. Who may need help
- [x] 172. Feedback bank

**Running the app** (Admin; Settings)
- [x] 173. AI cost dashboard
- [x] 174. Backup AI model (between Gemini models for real; the second company only against a stand-in)
- [x] 175. Result caching

### Redesign: "Evidence" (28 December 2026)

Look, layout and interaction only: no route, API call or table changed. Colours, type, corners, shadows and motion
are decided in `client/app/globals.css` and `client/tailwind.config.ts`. Illustrations are in `client/components/art.tsx`.
- [x] Design system, start page, sign-in pages, dashboard, new review, report, learn, tools, community, teams, settings, admin
- [x] Empty, loading, 404, error and offline pages
- [x] Checked at 375, 768, 1440 and 1920 px, light and dark; Lighthouse accessibility 100 on the pages measured
- [ ] The two optional films, see `MEDIA.md`

### Step 9: delivery (after the fourth round)
- [x] GitHub Actions CI/CD (advanced): all checks passed on GitHub, 2026-12-28
- [x] Docker (advanced): both images built and answered on GitHub, 2026-12-28
- [x] Full test pass, sample test cases: 205 tests in a clean copy, [docs/TEST-CASES.md](docs/TEST-CASES.md)
- [x] Memory: the largest submission needed 3.5 GB, which would have stopped the free server (512 MB). Now 456 MB
- [x] Deployed web app and API: https://codeverity.vercel.app and https://codeverity-api.onrender.com, checked with `server/scripts/live-site.ts`, 2026-12-29
- [x] API documentation, database schema document, README (a test fails when a route or table is missing)
- [ ] Demo video, 3-5 minutes (length set by the brief): the script is [docs/VIDEO.md](docs/VIDEO.md)

#### Polish of settings, teams and admin (28 December 2026)

- Settings: themes shown as small pages, a sample finding that follows the chosen level and language, a table of what reaches you and where, services in groups, a live preview of the public page, and what happens to your code.
- Teams: cards with the people and the newest thing, figures on top of each team and class, assignments as buttons with progress (a list again from seven on), and what each role may do for classes too.
- Admin: "Needs a look", database use as a bar, and counts only where there is something to count.
- Start page: the styles are sent inside the page (`experimental.inlineCss` in `next.config.ts`). On a simulated slow phone the main text went from 2.8 s to between 1.5 and 1.9 s.
- The state before this is in `design/before-polish.tgz`.
