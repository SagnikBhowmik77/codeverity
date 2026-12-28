# Test cases

## Automatic tests

`cd server`, then `npm test`: more than 200 tests in about a minute. They need no keys and no internet. The database
scripts run on a Postgres inside the test, and the AI is a stand-in whose answers the test decides.

GitHub Actions runs them on every push ([ci.yml](../.github/workflows/ci.yml)), with both builds and both Docker images.

## Sample code and what CodeVerity finds in it

The files are in [server/test/samples](../server/test/samples). The results are those of the automatic checks, without the AI.
To try one, open **New review**, paste it, and turn the AI review off.

| File | Score | Findings | Among them |
|---|---|---|---|
| `bad.js` | 5 | 10 | Line 9 `eval`, line 5 SQL built by joining text, line 11 `missing` is not defined |
| `bad.ts` | 62 | 10 | Line 5 `undefinedName` is not defined, line 10 weak hash |
| `bad.py` | 29 | 14 | Line 18 `eval`, line 16 `shell=True`, line 5 a list as a default value |
| `bad.java` | 27 | 12 | Line 8 text compared with `==`, line 9 SQL built by joining text, line 14 division by zero |
| `bad.cpp` | 32 | 11 | Line 7 `strcpy()`, line 14 the wrong `delete`, line 9 memory never freed |
| `good.py`, `good.java`, `good.cpp`, `good.tsx` | 100 | 0 | Clean code must stay without findings |

## By hand

| # | Do this | Expect |
|---|---|---|
| 1 | Sign up with a new address, log out, log in | The dashboard with an empty state and a button |
| 2 | Log in with a wrong password | "That email and password do not match an account." |
| 3 | Open `/dashboard` while logged out | The login page, and after logging in the dashboard |
| 4 | Paste `bad.py`, AI off, check it | Score 29, 14 findings, each with its line marked |
| 5 | Upload two files, one of them a picture | The picture is refused with a reason, the other one is taken |
| 6 | Submit code with a key such as `AKIAIOSFODNN7EXAMPLE` in it | The report shows `MASKED_SECRET` and a security finding |
| 7 | Submit with the AI on | AI findings appear after the automatic ones. Each quotes a line that is in the file |
| 8 | Choose **Fix and review again**, correct a line, submit | The **Changes** view lists it as fixed |
| 9 | Choose **Share**, make a link, open it in a private window | The report without your name. Without its code, unless you allowed it |
| 10 | Turn the link off and open it again | "This review does not open" |
| 11 | Dashboard: search, filter by language, sort | Only the reviews that fit |
| 12 | Delete a review | It asks first. After that the review is gone |
| 13 | Make a class, join it with a second account, hand code in | The teacher sees it, other students do not |
| 14 | Open a live room in two browsers and type | Both see the text and the other cursor |
| 15 | Open the address of somebody else's review | Not found |
| 16 | Settings → Appearance → Dark, then reload | Still dark, without a white flash |
| 17 | Use the start page and login with the keyboard only | Every control can be reached, and the focus is visible |
| 18 | Stop the API and reload the dashboard | A message that the server cannot be reached, and a way to try again |

## Against the real services

With the API running and `server/.env` filled in, `node scripts/live-auth.ts` and the other `live-*.ts` scripts in
`server/scripts` check the real Supabase project with throwaway accounts, and delete them afterwards. With `--ai` some
of them also use free Gemini requests.

## Memory

The free server has 512 MB. `node --liftoff-only --max-semi-space-size=8 --optimize-for-size scripts/measure-memory.ts` checks the largest
submission that is allowed, 2 MB in twelve languages: 456 MB at most, on 28 December 2026. GitHub Actions repeats it in
a container that has only 512 MB.

## How often is it right?

`scripts/measure-accuracy.ts --ai` runs 40 small programs, each with one known mistake. On 23 December 2026 CodeVerity found 36 of
them, with 9 false alarms, all from the AI part. The page `/accuracy` shows the same numbers.
