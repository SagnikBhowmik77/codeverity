# Database

Postgres on Supabase: 46 tables in `public`, made by six scripts. `server/test/docs.test.ts` fails when a table is
missing here. Every column, limit and index is in the scripts.

| Script | Adds |
|---|---|
| [001_init.sql](../db/001_init.sql) | Accounts, projects, reviews |
| [002_teams.sql](../db/002_teams.sql) | Teams, classes, comments, live rooms |
| [003_connections.sql](../db/003_connections.sql) | Emails, suspending accounts, admin figures |
| [004_everything.sql](../db/004_everything.sql) | Keys, connections, practice, tasks, notifications |
| [005_community.sql](../db/005_community.sql) | Exchange, mentors, bug of the week, changes that can be undone |
| [006_studio.sql](../db/006_studio.sql) | Marking, plans, reviewers, AI costs |

Run them in this order in Supabase → SQL Editor. Running one again is safe.

## Who may read what

Row level security is on for all tables, and there are no rules that let a browser in. A browser therefore reads
nothing directly, even with the publishable key. Only the API can, with the secret key, after it has checked who is
asking. The browser uses Supabase for signing in and nothing else.

## The core

```mermaid
erDiagram
  profiles ||--o{ projects : owns
  projects ||--o{ reviews : "has versions"
  profiles ||--o{ reviews : wrote
  reviews ||--o{ review_files : holds
  reviews ||--o{ review_findings : found
  reviews ||--o{ review_comments : has
  projects ||--o{ dismissals : ignores
  profiles ||--o{ teams : owns
  teams ||--o{ team_members : has
  profiles ||--o{ team_members : joins
  teams ||--o{ team_assignments : sets
  teams |o--o{ projects : shares
  team_assignments |o--o{ projects : "is answered by"
  teams ||--o{ live_rooms : opens
```

The brief's `users` table is split in two: Supabase's own `auth.users` keeps the email address and the password hash,
and `profiles` keeps what the app adds. A trigger makes the profile when somebody signs up.

## Tables

### Accounts

| Table | Holds | Belongs to |
|---|---|---|
| `profiles` | Name, bio, role, level and language of explanations, email choice, suspended | `auth.users` |
| `user_settings` | Plan, weekly email, public page | `profiles` |
| `usage_days` | AI requests and reviews of each day | `profiles` |
| `api_keys` | Name, first letters and hash. The key itself is never stored | `profiles` |
| `ended_sessions` | Devices that were signed out | `profiles` |
| `push_devices` | Browsers that get notifications | `profiles` |
| `notifications` | What to tell somebody | `profiles` |

### Reviews

| Table | Holds | Belongs to |
|---|---|---|
| `projects` | Name, GitHub address, team, assignment | `profiles` |
| `reviews` | Kind, status, score, summary. `metrics` holds the report, the AI's results and the share link | `projects`, `profiles` |
| `review_files` | Name, language and content, with secrets masked | `reviews` |
| `review_findings` | Source, category, severity, issue, explanation, fix, file, line and the quoted code | `reviews` |
| `review_comments` | Comments, on a line or on the whole review | `reviews`, `profiles` |
| `dismissals` | Findings that do not count for this project, and why | `projects` |
| `applied_fixes` | Changes made by CodeVerity, with what is needed to undo them | `projects`, `profiles` |
| `structures` | The layers chosen for a project | `projects` |
| `finding_tasks` | Who fixes a finding, until when | `reviews`, `profiles` |
| `finding_outcomes` | Whether a finding was right. Without the person | `reviews` |
| `fix_examples` | Fixes shared without a name | `profiles` |
| `schedules` | Projects that are checked again on their own | `reviews`, `profiles` |

### Learning and tools

| Table | Holds | Belongs to |
|---|---|---|
| `activity` | What somebody practised, and how it went | `profiles` |
| `revision_cards` | Cards made from mistakes, and when each is due | `profiles`, `reviews` |
| `snippets` | Saved code | `profiles`, `teams` |
| `plans` | Plans, task lists and tricky inputs | `profiles` |
| `reviewers` | Somebody's own reviewers | `profiles` |
| `feedback_bank` | Saved comments | `profiles` |
| `bug_hunts` | Tries at the bug of the week | `profiles` |

### Teams and classes

| Table | Holds | Belongs to |
|---|---|---|
| `teams` | Name, kind (team or class), invitation code | `profiles` |
| `team_members` | Who is in it, role, leaderboard choice | `teams`, `profiles` |
| `team_rules` | Rules in plain words for the AI review | `teams` |
| `team_log` | What happened | `teams` |
| `team_notes` | What the AI wrote about the team | `teams` |
| `decisions` | What was decided, and why | `teams` |
| `live_rooms` | Rooms and their files | `teams` |
| `team_assignments` | Title, text, last day | `teams` |
| `assignment_variants` | Different versions of an assignment | `team_assignments` |
| `variant_students` | Which student has which version | `team_assignments`, `profiles` |
| `rubrics` | Criteria and points | `team_assignments` |
| `marks` | Marks and comments, and whether they were sent | `reviews`, `team_assignments` |

### Community

| Table | Holds | Belongs to |
|---|---|---|
| `exchange_posts` | Code that waits for an anonymous review, and the review | `profiles`, `reviews` |
| `mentors` | Who helps, with which languages | `profiles` |
| `mentor_requests` | Questions to mentors, and the answers | `profiles` |

### Other services and the AI

| Table | Holds | Belongs to |
|---|---|---|
| `connections` | Slack, Jira, GitHub and others. The key is encrypted with `SECRETS_KEY` | `profiles`, `teams` |
| `ai_calls` | Model, tool and tokens of each request, never the code | `profiles`, `reviews` |
| `ai_cache` | Answers about code that has not changed | `profiles`, `reviews` |

## Deleting

Deleting an account deletes its rows in all tables, through `on delete cascade`. Things that a team still needs stay
without the name: decisions, the log and dismissals. Deleting a review deletes its files, findings and comments.

## Functions

| Function | Does |
|---|---|
| `handle_new_user` | Makes the profile of a new account. The role is never taken from the sign-up form |
| `use_one` | Counts a request and checks the daily limit in one step, so two at once cannot both get the last one |
| `admin_stats`, `admin_people` | Figures and accounts for admins |
| `ai_spending`, `outcome_counts` | Sums of `ai_calls` and `finding_outcomes` |
| `list_sessions`, `session_state`, `end_session` | Where somebody is signed in |
| `touch_updated_at` | Keeps `updated_at` right |
