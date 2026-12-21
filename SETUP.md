# Switching on the real shared backend

The live site works right now in demo mode: every visitor gets a seeded city in their own browser. This guide turns on the real shared city with Supabase. It takes about 10 minutes and uses only free tiers.

You need: a Supabase account (free), and admin access to the `dirtymangotini-byte/mango-city` repository.

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard and sign in (or sign up).
2. **New project**. Pick a name (e.g. `mango-city`), a strong database password, and a region near you. Keep the free plan.
3. Wait until the project is ready (about 2 minutes).

## 2. Run the SQL migration

The whole backend (tables, 30 seeded properties, rules, security, Realtime) is one file: `supabase/migrations/20261221000001_init.sql`.

**In the Supabase dashboard (easiest):**

1. Open your project → **SQL Editor** → **New query**.
2. Paste the entire contents of `supabase/migrations/20261221000001_init.sql`.
3. Click **Run**. It should finish with "Success".

**Or with the Supabase CLI:**

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Check it worked: **Table Editor** should list `world` (1 row, day 1), `properties` (30 rows), `players` (0 rows) and `ticks` (0 rows).

## 3. Make sign-up instant (recommended for the prototype)

The app signs up with email and password. By default Supabase asks new users to confirm their email first.

1. **Authentication** → **Sign In / Providers** (or **Providers**) → **Email**.
2. Turn **Confirm email** off and save.

If you keep it on, the app handles it: it tells the player to open the confirmation link, then sign in.

## 4. Give the site the two public values

1. In Supabase: **Project Settings** → **API** (or the **Connect** button on the project home). Copy:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **anon / public** API key
2. In GitHub: open the repo → **Settings** → **Secrets and variables** → **Actions** → **Variables** tab → **New repository variable**. Add both:

   | Variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | your Project URL |
   | `VITE_SUPABASE_ANON_KEY` | your anon / public key |

   Use the **Variables** tab, not Secrets. These two values end up in the public web page by design; the database rules protect the data.

3. Re-run the deploy: **Actions** → **Deploy to GitHub Pages** → **Run workflow** (or push any commit to `main`).

The site at https://dirtymangotini-byte.github.io/mango-city/ now shows **"Live city: shared with every landlord online"** on the sign-in screen. To go back to demo mode, delete the two variables and re-run the deploy.

## 5. Add the secret for the daily tick

1. In Supabase: **Project Settings** → **API** → copy the **service_role** key (under "Project API keys", reveal it). This key bypasses the game rules. Never put it in a `VITE_` variable, a file, or a chat.
2. In GitHub: **Settings** → **Secrets and variables** → **Actions** → **Secrets** tab → **New repository secret**:

   | Secret | Value |
   | --- | --- |
   | `SUPABASE_SERVICE_ROLE_KEY` | your service_role key |

## 6. Where the tick job runs

- **Automatically:** `.github/workflows/tick.yml` runs every day at **06:00 UTC**. It calls `scripts/tick.mjs`, which asks Supabase to run `run_daily_tick()`: the day goes up by one, every owned property adds its rent to the owner's "rent waiting" pot, every price drifts by up to 3%, and the day is written to the `ticks` log.
- **By hand, from GitHub:** **Actions** → **Daily city tick** → **Run workflow**. Useful for testing: open two browsers, buy something, run the tick, then collect the rent.
- **By hand, from your computer:**

  ```bash
  SUPABASE_URL=https://<project-ref>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role key> \
  npm run tick
  ```

  (or put both values in `.env` — see `.env.example`).
- **By hand, in Supabase:** SQL Editor → `select public.run_daily_tick();`

While the variables and secret are missing, the workflow exits with a friendly "skipped" message instead of failing.

Notes: GitHub's scheduled jobs can start a few minutes late. GitHub pauses scheduled workflows in public repos after 60 days without repository activity; one push or a manual run re-enables it. To tick at a different hour, edit the `cron` line in `.github/workflows/tick.yml`.

## 7. Try it with two players

1. Open the live site in a normal window, create an account.
2. Open it in a private window (or a second browser), create a second account.
3. In window A buy a property. Window B shows the new owner within a moment, with no refresh.
4. Run the tick (Actions → Daily city tick → Run workflow). Both windows show the new day.
5. In window A open your property and press **Collect rent**.

## Local development against Supabase (optional)

```bash
supabase start            # local stack via Docker
supabase db reset         # applies the migration to the local database
supabase status           # prints API URL and anon key
cp .env.example .env      # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

Leave the `VITE_` values empty to get demo mode again.

## If something does not work

- **"Confirm your email first" on sign-in:** step 3 was skipped. Either confirm the email, or turn Confirm email off and sign up again.
- **Nothing updates for the second player:** make sure the whole migration ran (the last block adds the four tables to the `supabase_realtime` publication). In Supabase, **Database** → **Publications** → `supabase_realtime` should list `world`, `players`, `properties`, `ticks`.
- **Tick says "skipped":** the `VITE_SUPABASE_URL` variable or the `SUPABASE_SERVICE_ROLE_KEY` secret is missing (see steps 4 and 5).
- **Tick fails with 401/403:** the secret is not the service_role key, or it belongs to a different project.
- **A player sees "Setting up your landlord account…" forever:** the new-user trigger did not run. Re-run the migration; the trigger `on_auth_user_created` on `auth.users` must exist.
