# Putting CodeVerity online

Everything here has a free plan.

| Part | Host | Settings |
|---|---|---|
| Web app | Vercel | Root directory `client` |
| API and live rooms | Render, free web service | [render.yaml](../render.yaml) |
| Database and sign-in | Supabase | [db](../db), six scripts |
| Checks on every push | GitHub Actions | [ci.yml](../.github/workflows/ci.yml) |

## 1. The keys

The keys are read from `server/.env`. To replace one later, change it there and in Render:

- Supabase → Project Settings → API Keys: a new secret key. Delete the old one after the API works with the new one.
- Google AI Studio → API keys: a new Gemini key. Delete the old one.
- Brevo → SMTP & API → API Keys: a new key. Delete the old one. If another app uses the same key, change it there too.

Keep `SECRETS_KEY` and the two `VAPID` keys as they are: they protect data that is already in the database.

## 2. The API on Render

1. **New → Blueprint**, and choose the repository. Render reads `render.yaml`.
2. For `CLIENT_ORIGIN` and `APP_URL` enter `https://example.com` for now, leave the keys empty, and deploy.
   Then open **Environment → Edit → Add variable ▾ → Import from .env** and paste the keys from `server/.env` at once,
   without `PORT` and `CLIENT_ORIGIN`.
3. Open `https://<service>.onrender.com/api/health`. It has to say `"ok":true` and `"supabase":true`.

## 3. The web app on Vercel

1. **Add New → Project**, choose the repository, and set **Root Directory** to `client`.
2. Add three environment variables: `NEXT_PUBLIC_API_URL` (the Render address), `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` (both as in `client/.env.local`).
3. Deploy. These values are built into the pages, so a change needs a new deployment.

## 4. Connect them

1. Render → Environment: set `CLIENT_ORIGIN` and `APP_URL` to the Vercel address, without a slash at the end.
2. Supabase → Authentication → URL Configuration: set the Site URL to the Vercel address, and add
   `https://<vercel-address>/**` to the redirect URLs. Keep `http://localhost:5270/**` for your own computer.
3. GitHub → Settings → Developer settings → OAuth Apps: change the homepage. The callback stays the Supabase one.
4. Supabase → Authentication → Emails: add Brevo's SMTP details, then turn **Confirm email** on. Until then anybody
   can register somebody else's address, and password emails only reach members of the Supabase project.

## 5. Look at it

`cd server`, then `node scripts/live-site.ts`, checks the pages, the sign-in and one review on the live site with a
throwaway account that it deletes again. `--ai` adds the AI.

Go through the table "By hand" in [TEST-CASES.md](TEST-CASES.md) on the live address.

## Limits of the free plans

- **Render sleeps** after 15 quiet minutes and needs about a minute to wake up. Weekly emails and scheduled checks wait
  until it is awake.
- **Render's free server has 512 MB of memory and a small share of a processor.** The largest submission (2 MB) needs about
  450 MB on Linux, but only with the options in `npm start` and `MALLOC_ARENA_MAX=1`, so do not start the API without them. It takes 15 seconds on a normal
  computer and took just under three minutes there. Ordinary submissions are much quicker.
- **Render gives 750 hours a month** for all free services of an account together.
- **Live rooms need one API process**, so do not run two.
- **Supabase pauses** a free project after about a week without use.
- **Brevo sends 300 emails a day**, and **Gemini's free limits** are shared by everybody who uses this server.

## With Docker instead

`docker compose --env-file client/.env.local up --build` starts both parts on one computer, at
`http://localhost:5270`. GitHub Actions builds the same images and checks that both answer.
