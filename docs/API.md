# API

`server/test/docs.test.ts` fails when a route is missing here or no longer exists.

- **Signing in:** send the Supabase access token as `Authorization: Bearer <token>`. Every route needs it, unless its
  section says otherwise. `/api/v1` takes an API key from Settings → Connections instead.
- **Errors** always look like `{ "error": { "code", "message", "details"? } }`. 400 means that something in the request
  is wrong, 401 not signed in, 403 not allowed, 404 not there or not yours, 429 too many, 503 a part that is not set up.
- **Unknown fields** are refused in most routes, not ignored.
- **Limits:** 120 requests a minute for each sign-in, 10 submissions a minute, and a number of AI requests a day that
  depends on the plan. Routes marked **AI** use one of those.
- **Private answers:** somebody else's review answers 404, so nobody can find out that it exists.

## Try it

```
curl https://YOUR-API/api/v1/reviews \
  -H "Authorization: Bearer YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"projectName":"demo","files":[{"fileName":"a.py","content":"print(eval(input()))"}]}'
```

Then ask for `/api/v1/reviews/<id>` every few seconds until `review.status` is `done`.

## Without signing in

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Is the API up, and which parts are set up |
| GET | `/api/shared/:key` | A shared report |
| GET | `/api/shared/:key/badge.svg` | Its score as a README badge |
| GET | `/api/public/accuracy` | How often CodeVerity was right: measured programs and what people said |
| GET | `/api/public/plans` | What each plan allows |
| GET | `/api/public/people/:handle` | Somebody's public page, if they turned it on |
| POST | `/api/hooks/:kind/:id` | What GitHub, GitLab and Bitbucket call when a pull request changes. Signed with the connection's own secret |

## With an API key

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/reviews` | Your newest reviews |
| POST | `/api/v1/reviews` | Submit code, as in `POST /api/reviews` |
| GET | `/api/v1/reviews/:id` | One review |

## You

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | Your profile |
| PATCH | `/api/me` | Change `fullName`, `bio`, `explainLevel`, `explainLanguage`, `emailWhenDone` |
| GET | `/api/me/settings` | Settings, today's use, and what this server can do |
| PATCH | `/api/me/settings` | Change `weeklyEmail`, `handle`, `portfolio`, `tourDone` |
| GET | `/api/me/progress` | Skills, streak and scores over time |
| GET | `/api/me/replay/:project` | How the versions of a project followed each other |
| GET | `/api/me/ai-use` | Your AI requests in 30 days |
| GET | `/api/me/tasks` | Findings that others asked you to fix |
| GET | `/api/me/notifications` | Your notifications |
| POST | `/api/me/notifications/read` | Mark them as read |
| PUT | `/api/me/devices` | Turn notifications on for this browser: `endpoint`, `keys` |
| DELETE | `/api/me/devices` | Turn them off: `endpoint` |
| GET | `/api/me/keys` | Your API keys, without the keys themselves |
| POST | `/api/me/keys` | Make one: `name`. The key is shown once |
| DELETE | `/api/me/keys/:id` | Remove one |
| GET | `/api/me/sessions` | Where you are signed in |
| DELETE | `/api/me/sessions/:id` | Sign that device out |
| GET | `/api/me/schedules` | Projects that are checked again on their own |
| POST | `/api/me/schedules` | Add one: `reviewId`, `everyDays` (1 to 90) |
| DELETE | `/api/me/schedules/:id` | Remove one |
| GET | `/api/me/export` | Everything about you as JSON |
| POST | `/api/me/delete` | Delete the account: `confirm` holds your email address |

## Practice, snippets and plans

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me/challenges` | Today's challenges |
| GET | `/api/me/challenges/:id/solution` | The solution of one |
| POST | `/api/me/activity` | How a challenge or reading went: `kind`, `points` |
| POST | `/api/me/reading` | Code to read, with questions: `language`, `level` (**AI**) |
| GET | `/api/me/cards` | Revision cards that are due |
| POST | `/api/me/cards/:id` | How well you knew one: `grade` |
| DELETE | `/api/me/cards/:id` | Remove one |
| GET | `/api/me/snippets` | Your snippets and those of your teams |
| POST | `/api/me/snippets` | Save one: `title`, `language`, `code`, `note`, `teamId` |
| PUT | `/api/me/snippets/:id` | Change one |
| DELETE | `/api/me/snippets/:id` | Delete one |
| GET | `/api/me/plans` | Your saved plans, task lists and lists of tricky inputs |
| POST | `/api/me/plans` | Make one: `kind` (`plan`, `tasks`, `edges`), `text` (**AI**) |
| PATCH | `/api/me/plans/:id` | Tick items: `ticked` |
| DELETE | `/api/me/plans/:id` | Delete one |
| GET | `/api/me/reviewers` | Your own reviewers |
| POST | `/api/me/reviewers` | Save one: `name`, `style` |
| PUT | `/api/me/reviewers/:id` | Change one |
| DELETE | `/api/me/reviewers/:id` | Delete one |
| GET | `/api/me/feedback` | Your saved comments, most used first |
| POST | `/api/me/feedback` | Save one: `body`, `category` |
| POST | `/api/me/feedback/:id/used` | Count that you used it |
| DELETE | `/api/me/feedback/:id` | Delete one |

## Tools that need no review

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/me/tools/quick` | The look before a deadline: `files`, `wanted`. Nothing is saved |
| POST | `/api/me/tools/live` | Check one file while typing: `fileName`, `content`. Nothing is saved |
| POST | `/api/me/tools/sheet` | Check a spreadsheet: its `cells`; with `ai: true` also the AI (**AI**) |
| POST | `/api/me/tools/photo` | Code out of a photo: `mimeType`, `data` (**AI**) |
| POST | `/api/me/tools/error` | Explain an error message: `text` (**AI**) |
| POST | `/api/me/tools/merge` | Solve a merge conflict: `text` (**AI**) |
| POST | `/api/me/tools/resume` | Compare a resume with your code: `text` (**AI**) |
| POST | `/api/me/tools/round` | A coding round: `language`, `level` (**AI**) |
| POST | `/api/me/tools/round/marks` | Mark it (**AI**) |

## Reviews

A submission holds up to 60 files, 200 KB each and 2 MB together. The language comes from the file name. Recognised
keys and passwords are replaced with `MASKED_SECRET` before anything is stored.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/reviews` | Your 500 newest reviews |
| POST | `/api/reviews` | Submit code: `projectId` or `projectName`, and `files` (`fileName`, `content`) or `pullUrl`. Optional: `ai: false` keeps the code away from the AI, `previousId` compares with an earlier review, `teamId` shares it, `assignmentId` hands it in |
| POST | `/api/reviews/pull` | What a pull request holds: `url` |
| GET | `/api/reviews/projects` | Your projects |
| GET | `/api/reviews/stats` | Figures for the charts, and what to fix first |
| GET | `/api/reviews/:id` | One review with its code, findings and comparison |
| DELETE | `/api/reviews/:id` | Delete it with its code and findings |
| POST | `/api/reviews/:id/retry` | Check a failed review again |
| PUT | `/api/reviews/:id/share` | Make the public link, or change whether it shows `code` |
| DELETE | `/api/reviews/:id/share` | Turn the link off for good |
| POST | `/api/reviews/:id/dismissals` | Dismiss a finding: `findingId`, `everywhere`, `reason` (`wrong`, `intended`, `minor`), `note` |
| DELETE | `/api/reviews/:id/dismissals/:dismissal` | Bring it back |
| GET | `/api/reviews/:id/comments` | Read the comments |
| POST | `/api/reviews/:id/comments` | Add one: `body`, `fileName`, `line` |
| DELETE | `/api/reviews/:id/comments/:comment` | Delete your own |
| GET | `/api/reviews/:id/tasks` | Who fixes what |
| PUT | `/api/reviews/:id/tasks/:finding` | Set `assigneeId`, `dueOn`, `status` (`todo`, `doing`, `done`) |

### What a review can tell without the AI

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/reviews/:id/history` | Its versions |
| GET | `/api/reviews/:id/health` | Health, technical debt, forecast and roadmap |
| GET | `/api/reviews/:id/packages` | Known problems of its packages |
| GET | `/api/reviews/:id/ripple` | What a change to a function reaches |
| GET | `/api/reviews/:id/flow` | A flowchart of `?function=0` |
| GET | `/api/reviews/:id/tables` | A diagram of its database tables |
| GET | `/api/reviews/:id/ready` | Is it ready for real people |
| GET | `/api/reviews/:id/structure` | Its layers, and whether the code keeps to them |
| POST | `/api/reviews/:id/structure` | Try other layers, or save them for the project |
| GET | `/api/reviews/:id/removal` | Evidence before deleting a function |
| GET | `/api/reviews/:id/mutants` | Small planted mistakes, to see whether tests notice them |

### Changes that make a new version

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/reviews/:id/apply` | Apply tested fixes: `findingIds` |
| POST | `/api/reviews/:id/rename` | Better names: `wishes`, `save` |
| POST | `/api/reviews/:id/removal` | Delete a function: `function` |
| GET | `/api/reviews/:id/changes` | What CodeVerity changed |
| POST | `/api/reviews/:id/changes/:change/undo` | Take one change back |

### AI on a review

Only for the author, if the AI may read the code.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/reviews/:id/ai` | Run the AI review, or run it again (**AI**) |
| POST | `/api/reviews/:id/explanation` | Explain the code: `level`, `language` (**AI**) |
| POST | `/api/reviews/:id/docs` | Write documentation (**AI**) |
| POST | `/api/reviews/:id/refactor` | Refactor one file: `fileName` (**AI**) |
| POST | `/api/reviews/:id/tools/:tool` | One of the 46 AI tools of the review page, listed in `server/src/ai/tools.ts`, `moreTools.ts` and `studioTools.ts` (**AI**) |
| POST | `/api/reviews/:id/debate` | Decide a point of the debate: `charge`, `side` |
| GET | `/api/reviews/:id/sheet` | For the teacher: questions for a talk with the student |

### Learning from a review

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/reviews/learning` | Your habits and exercises |
| POST | `/api/reviews/prepare` | Turn JavaScript and TypeScript `files` into plain scripts for the browser. Nothing is stored or run |
| POST | `/api/reviews/:id/viva` | Five questions about the code (**AI**) |
| POST | `/api/reviews/:id/viva/answers` | Mark the `answers` (**AI**) |
| POST | `/api/reviews/:id/assignment` | Compare the code with an assignment: `brief` (**AI**) |
| POST | `/api/reviews/:id/tests` | Write tests for one file: `fileName` (**AI**) |
| POST | `/api/reviews/:id/repro` | Write a test that shows a problem: `findingId` (**AI**) |
| POST | `/api/reviews/:id/practice` | Make an exercise from a mistake: `findingId` (**AI**) |
| PUT | `/api/reviews/:id/practice/:exercise` | Set its `state`: `ready`, `broken`, `solved` |
| GET | `/api/reviews/:id/understanding` | How well you know this code |
| POST | `/api/reviews/:id/activity` | What you did with it: `kind`, `topic`, `points` |
| POST | `/api/reviews/:id/spot` | Mark where you think the mistakes are: `marks` |
| POST | `/api/reviews/:id/cards` | Make revision cards: `findingIds` |
| POST | `/api/reviews/:id/outcomes` | Was CodeVerity right: `findingId`, `held`, `how` |
| GET | `/api/reviews/:id/twins/:finding` | How others fixed the same mistake |
| POST | `/api/reviews/:id/twins/:finding` | Share your fix, without your name |
| DELETE | `/api/reviews/:id/twins/:finding` | Take it back |

## Teams and classes

"Lead" is the owner or an admin of a team, and the teacher or a second teacher of a class.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/teams` | Your teams and classes |
| POST | `/api/teams` | Create one: `name`, `kind` (`team`, `class`) |
| GET | `/api/teams/join/:code` | Look at an invitation |
| POST | `/api/teams/join/:code` | Accept it |
| GET | `/api/teams/:id` | One team |
| PATCH | `/api/teams/:id` | Owner: rename it |
| DELETE | `/api/teams/:id` | Owner: delete it |
| POST | `/api/teams/:id/code` | Lead: make a new invitation link |
| GET | `/api/teams/:id/work` | Shared reviews or submissions, common problems, leaderboard |
| PUT | `/api/teams/:id/board` | Join or leave the leaderboard: `on` |
| DELETE | `/api/teams/:id/members/:user` | Leave, or as a lead remove somebody |
| GET | `/api/teams/:id/roles` | Who has which role |
| PUT | `/api/teams/:id/members/:user/role` | Owner: change a `role` |
| GET | `/api/teams/:id/log` | What happened here |
| POST | `/api/teams/:id/rules` | Lead: add a rule for the AI review: `text` |
| DELETE | `/api/teams/:id/rules/:rule` | Lead: remove it |
| GET | `/api/teams/:id/decisions` | Why the code is the way it is |
| POST | `/api/teams/:id/decisions` | Write one down: `title`, `why`, `insteadOf`, `fileName`, `reviewId` |
| DELETE | `/api/teams/:id/decisions/:decision` | Delete it: its author or a lead |
| GET | `/api/teams/:id/ownership` | Who wrote which files |
| GET | `/api/teams/:id/notes/:kind` | What the AI last wrote: a tour, rules or what to teach |
| POST | `/api/teams/:id/notes/:kind` | Have it written again (**AI**) |
| POST | `/api/teams/:id/rooms` | Open a live room: `name`, `reviewId` |
| GET | `/api/teams/:id/rooms/:room` | One room with its files. Live editing goes over Socket.IO |
| DELETE | `/api/teams/:id/rooms/:room` | Delete it |

### For teachers

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/teams/:id/assignments` | Set an assignment: `title`, `brief`, `dueAt` |
| PUT | `/api/teams/:id/assignments/:assignment` | Change it |
| DELETE | `/api/teams/:id/assignments/:assignment` | Delete it |
| GET | `/api/teams/:id/marking` | Criteria and marks. A student sees only the marks that were sent to them |
| PUT | `/api/teams/:id/assignments/:assignment/rubric` | Save the `criteria` |
| POST | `/api/teams/:id/assignments/:assignment/rubric/suggest` | Suggest some (**AI**) |
| POST | `/api/teams/:id/marks/:review/draft` | Draft marks for one submission (**AI**) |
| PUT | `/api/teams/:id/marks/:review` | Save them: `marks`, `comment`, and `send` to show them to the student |
| DELETE | `/api/teams/:id/marks/:review` | Delete them |
| POST | `/api/teams/:id/assignments/:assignment/variants/suggest` | Suggest different versions: `count`, `wish` (**AI**) |
| PUT | `/api/teams/:id/assignments/:assignment/variants` | Save the `variants` |
| GET | `/api/teams/:id/struggling` | Who may need help, and why |
| GET | `/api/teams/:id/similar/:assignment` | Submissions that look alike |

## Community

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/community/exchange` | Your credits, and code that waits for a review |
| POST | `/api/community/exchange` | Ask for one: `reviewId`, `ask` |
| GET | `/api/community/exchange/:id` | The code that you took |
| DELETE | `/api/community/exchange/:id` | Take your question back |
| POST | `/api/community/exchange/:id/take` | Review this one |
| POST | `/api/community/exchange/:id/release` | Give it back |
| POST | `/api/community/exchange/:id/answer` | Send your review: `notes` and a summary |
| POST | `/api/community/exchange/:id/useful` | Was it useful: `useful` |
| GET | `/api/community/mentors` | Mentors, and your questions to them |
| PUT | `/api/community/mentors/me` | Become one: `active`, `about`, `languages` |
| DELETE | `/api/community/mentors/me` | Stop |
| POST | `/api/community/mentors/:id/ask` | Ask one: `reviewId`, `findingId`, `message`, `times` |
| POST | `/api/community/mentors/requests/:id` | Answer or cancel: `do` (`accept`, `decline`, `cancel`) |
| GET | `/api/community/starter` | Beginner issues on GitHub: `?language=` |
| GET | `/api/community/hunt` | The bug of the week |
| POST | `/api/community/hunt` | Your guess: `line` |

## Connections

The keys are stored encrypted and never sent back.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/connections` | Yours and those of your teams |
| POST | `/api/connections` | Add one: `kind` and the fields of that service |
| POST | `/api/connections/:id/test` | Try it |
| DELETE | `/api/connections/:id` | Remove it |
| POST | `/api/connections/:id/tickets` | Make a ticket in Jira or Linear: `reviewId`, `findingId` |
| POST | `/api/connections/classroom` | Where to sign in to Google Classroom |
| POST | `/api/connections/classroom/finish` | Finish it: `code`, `state` |
| GET | `/api/connections/:id/courses` | Your courses there |
| GET | `/api/connections/:id/courses/:course` | The assignments of one |

## Admins

Figures and accounts, never anybody's code.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/admin/stats` | Figures, and which services are on |
| GET | `/api/admin/ai` | What the AI would cost: `?days=` |
| GET | `/api/admin/people` | Accounts: `?search=`, `?page=` |
| PATCH | `/api/admin/people/:id` | Change `role` or `suspended` |
| GET | `/api/admin/plans` | Who has which plan |
| PUT | `/api/admin/people/:id/plan` | Give a `plan` |
