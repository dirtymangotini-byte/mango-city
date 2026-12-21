# Switching on the real shared backend

The live site works right now in demo mode: every visitor gets London, 90 real venues and computer rivals in their own browser. This guide turns on the real shared city with Supabase. It takes about 10 minutes and uses only free tiers.

You need: a Supabase account (free), and admin access to the `dirtymangotini-byte/mango-city` repository.

## 1. Create the Supabase project

1. Go to https://supabase.com/dashboard and sign in (or sign up).
2. **New project**. Pick a name (e.g. `mango-city`), a strong database password, and a region near you. Keep the free plan.
3. Wait until the project is ready (about 2 minutes).

## 2. Run the SQL migration

The whole backend — tables, the 90 London venues, 20 upgrade definitions, game functions, security and Realtime — is in `supabase/migrations/`. Run the five files **in order** (each must succeed before the next):

1. `20261221000001_schema.sql` — tables, indexes, upgrade definitions
2. `20261221000002_venues.sql` — the 90 London venues
3. `20261221000003_functions.sql` — guards, helpers and buy / sell / upgrade
4. `20261221000004_trading.sql` — offers and marketplace listings
5. `20261221000005_tick_security.sql` — daily tick, row level security, grants, Realtime

**In the Supabase dashboard (easiest):**

1. Open your project → **SQL Editor** → **New query**.
2. Paste the entire contents of the first file, click **Run**, and wait for "Success".
3. Repeat with the other four files, in order.

**Or with the Supabase CLI:**

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Check it worked: **Table Editor** should list `world` (1 row, day 1), `venues` (90 rows), `upgrade_defs` (20 rows), `players` (0 rows) and `ticks` (0 rows).

## 3. Make sign-up instant (recommended for the prototype)

The app signs up with email and password. By default Supabase asks new users to confirm their email first.

1. **Authentication** → **Sign In / Providers** (or **Providers**) → **Email**.
2. Turn **Confirm email** off and save.

If you keep it on, the app handles it: it tells the player to open the confirmation link, then sign in. The database trigger creates the player row with £10,000 cash as soon as the account exists.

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

The site at https://dirtymangotini-byte.github.io/mango-city/ now shows **"Live city: shared with every landlord online, in real time"** on the sign-in screen, and the demo tick button disappears because the server runs the tick. To go back to demo mode, delete the two variables and re-run the deploy.

## 5. Add the secret for the daily tick

1. In Supabase: **Project Settings** → **API** → copy the **service_role** key (under "Project API keys", reveal it). This key bypasses the game rules. Never put it in a `VITE_` variable, a file, or a chat.
2. In GitHub: **Settings** → **Secrets and variables** → **Actions** → **Secrets** tab → **New repository secret**:

   | Secret | Value |
   | --- | --- |
   | `SUPABASE_SERVICE_ROLE_KEY` | your service_role key |

## 6. Where the tick job runs

- **Automatically:** `.github/workflows/tick.yml` runs every day at **06:00 UTC**. It calls `scripts/tick.mjs`, which asks Supabase to run `run_daily_tick()`. One tick:
  1. moves the day forward by one;
  2. pays every holder their share of each venue's rent and charges their share of running costs — online or not;
  3. charges 2% daily interest on any negative cash balance;
  4. bankrupts anyone below -£5,000: holdings are sold to the bank at 80%, debt is written off, listings and offers are cancelled, level resets;
  5. drifts every venue's price by +0.1% plus or minus 3% at random, kept between 50% and 200% of the base price;
  6. logs the tick in `ticks` (last 14 days kept) and trims old sales, offers and listings.
- **By hand, from GitHub:** **Actions** → **Daily city tick** → **Run workflow**. Useful for testing: open two browsers, buy something, run the tick, then watch rent land and offers get answered.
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
3. In window A buy 25% of a venue. Window B sees the new owner and the ownership bar within a moment, with no refresh.
4. In window B open the same venue and make an offer to window A's landlord for part of their shares.
5. In window A open **Market** → **Offers to you** and press **Accept**. Window B now holds the shares, tax free.
6. Run the tick (Actions → Daily city tick → Run workflow). Both windows show the new day, prices and cash.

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
- **Nothing updates for the second player:** make sure the whole migration ran (the last block adds the changing tables to the `supabase_realtime` publication). In Supabase, **Database** → **Publications** → `supabase_realtime` should list `world`, `players`, `venues`, `holdings`, `venue_upgrades`, `listings`, `offers`, `sales` and `ticks`.
- **Tick says "skipped":** the `VITE_SUPABASE_URL` variable or the `SUPABASE_SERVICE_ROLE_KEY` secret is missing (see steps 4 and 5).
- **Tick fails with 401/403:** the secret is not the service_role key, or it belongs to a different project.
- **A player sees "Setting up your landlord account…" forever:** the new-user trigger did not run. Re-run the migration; the trigger `on_auth_user_created` on `auth.users` must exist. Signing in again also creates the missing player row from the app.
- **An action fails with a short code like `not_enough_cash`:** that is the database function refusing the move; the app shows a plain message for it.
