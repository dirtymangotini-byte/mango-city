# Mango City

A small multiplayer landlord tycoon that runs in the browser. One shared city of 30 properties, real landlords buying and setting rent against each other in near real time, and a daily world tick that moves the city forward even when nobody is online.

**Live demo:** https://dirtymangotini-byte.github.io/mango-city/

The live site runs in **demo mode** until a Supabase project is connected (see [SETUP.md](SETUP.md)). In demo mode the whole game works in your browser with seeded data, including a button to run the daily tick by hand.

## What it looks like

- **Sign in:** a deep pine-green screen with a large soft serif headline, "Own a piece of the city.", a short pitch, and one card to enter a landlord name (demo) or email and password (live).
- **The city:** 30 tiles in a 3-column grid on a phone (390px) and a 6-column grid on desktop. Each tile has a district-coloured top edge, the property name, and either its price in mango orange (for sale) or the owner's name and daily rent (owned). A small orange dot marks your properties with rent waiting.
- **Your move:** tapping a tile opens a bottom sheet on the phone (a centred card on desktop) with the price, rent and allowed rent range. For an open property it shows a Buy button. For your own property it shows the rent waiting pot, a Collect rent button and − / + rent buttons.
- **Around the board:** the header shows the current day and your cash. The rail on the right (below the board on a phone) holds the net worth leaderboard and a short log of recent ticks.

## How to play

- Sign in and start with **$12,000** in cash.
- Tap any tile that shows a price to **buy** it. The price leaves your cash, and the property starts at its base rent.
- Owned properties show the owner's name on the board. Tap your own tile to **collect rent** and to **raise or lower the rent**.
- Each **daily tick** moves the day forward by one, adds one day of rent to every owned property's "rent waiting" pot, and drifts every price by up to 3% (kept inside 60%–160% of the base price).
- Rent can be set between 50% and 180% of a property's base rent. Higher rent pays more per tick, and you can collect the pot whenever you like.
- **Net worth** = cash + rent waiting + today's market value of your properties. The leaderboard ranks every landlord by net worth, so higher rent and good buys move you up.

The city has five districts: Mango Heights, Palm Row, Old Town, Harbour and Garden Hills.

## How it works

```
Browser (GitHub Pages, static React build)
   │  reads:  Supabase Postgres tables (row level security: signed-in players, select only)
   │  writes: supabase.rpc('buy_property' | 'collect_rent' | 'set_rent')
   │  live:   Supabase Realtime (postgres_changes) -> refetch city snapshot
   ▼
Supabase
   ├─ Auth (email + password)          trigger creates a player row with $12,000
   ├─ Postgres                         tables: world, players, properties, ticks
   │    └─ SECURITY DEFINER functions  all game rules (cash, ownership, rent limits, tick)
   └─ Realtime                         publishes changes to world, players, properties, ticks
   ▲
GitHub Actions
   └─ "Daily city tick" (cron 06:00 UTC, plus manual run)
        └─ scripts/tick.mjs -> POST /rest/v1/rpc/run_daily_tick (service role key)
```

- **Shared state lives in Postgres only.** The frontend holds no game state of its own beyond the last snapshot it fetched.
- **Rules live on the server.** The browser cannot insert or update rows directly. Every action is a database function that locks rows, checks who is asking, and raises a clear error code (`not_enough_cash`, `property_already_owned`, `rent_out_of_range`, `not_owner`, …) when the move is not allowed.
- **Near real time.** Any change to `world`, `players`, `properties` or `ticks` fires a Realtime event. Open screens refetch the snapshot within about 120 ms, so a rival's purchase or a new day appears without a refresh.
- **One tick script.** `scripts/tick.mjs` calls `run_daily_tick()` and is the same code path for the scheduled job and a manual run (`npm run tick`).
- **Demo mode.** With no `VITE_SUPABASE_*` values set, the app uses `DemoBackend`, which applies the same rules in the browser with seeded rivals and stores the city in `localStorage`. This is what makes the GitHub Pages site playable before Supabase is connected. `src/game/__tests__/sqlMigration.test.ts` checks that the SQL seed and the frontend city data stay identical.

## Run it locally

Needs Node 20 or newer.

```bash
npm install
npm run dev        # http://localhost:5173 — demo mode, no backend needed
npm test           # rules, demo backend and SQL contract tests (Vitest)
npm run build      # type check + static build into dist/
npm run preview    # serve the production build
```

To run against a Supabase backend:

```bash
cp .env.example .env               # fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
supabase start                     # optional: local Supabase stack (Docker required)
supabase db reset                  # applies supabase/migrations/*.sql to the local stack
npm run dev
```

`supabase status` prints the local API URL and anon key to put in `.env`.

## The daily tick

```bash
# one tick, by hand
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run tick

# or inside the Supabase SQL editor
select public.run_daily_tick();
```

On GitHub it runs from `.github/workflows/tick.yml` every day at 06:00 UTC, and can be started any time from the Actions tab ("Daily city tick" → Run workflow). It exits with a notice and no change while Supabase is not configured.

## Project layout

```
src/
  App.tsx                  auth gate, switches between sign-in and the game
  components/              AuthScreen, GameScreen, Board, PropertySheet, Leaderboard, CityLog
  game/
    city.ts                30 properties, 5 districts
    rules.ts               rent bounds, price drift, net worth, formatting
    gameApi.ts             interface both backends implement
    supabaseBackend.ts     live backend: Postgres reads, RPC writes, Realtime
    demoBackend.ts         browser demo backend with seeded rivals
    backend.ts             picks live or demo from the VITE_SUPABASE_* env values
    errors.ts              error codes -> plain-English messages
supabase/
  config.toml              local stack config
  migrations/              0001_init.sql: tables, seed, rules, RLS, Realtime
scripts/tick.mjs           daily tick runner
.github/workflows/         deploy.yml (Pages) and tick.yml (daily cron)
```

## Security notes

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public by design. Postgres row level security and revoked table privileges mean the anon key can only read the city as a signed-in player and call the three game functions.
- `SUPABASE_SERVICE_ROLE_KEY` is a secret. It is used only by the tick job (GitHub Actions secret) and never by the frontend.
- `run_daily_tick()` is executable by `service_role` only.

## Scope

This is a prototype. There is no selling, no loans, no property upgrades and no admin screen. Rivals in the browser demo are not real players; connect Supabase to play with other people.

## Licence

MIT — see [LICENSE](LICENSE).
