# Mango City

A browser take on the landlord tycoon formula (the kind of game Reality Games makes with *Landlord Real Estate Tycoon*): real places on a map, bought and sold in slices, paying rent from daily footfall, with rivals, upgrades, offers and a daily tick. Our own code, look, name and data — no art, logos or text from the original.

**Live demo:** https://dirtymangotini-byte.github.io/mango-city/

The live site runs in **demo mode** until a Supabase project is connected (see [SETUP.md](SETUP.md)). In demo mode the whole game works in your browser: 90 real London venues, five computer rivals and a button to run the daily tick by hand.

## How to play

- You start with **£10,000** cash. Your **cash cap** is £10,000 at level 1 and rises by £10,000 for every level. Rent and sale proceeds are capped at it; purchases are not.
- **Map tab.** London is drawn as a schematic map of 90 real venues from OpenStreetMap: cafes, shops, offices, landmarks and stations across ten areas. Pick an area chip or drag the pin (or tap the map) to see the venues around it within 0.5, 1, 2 or 4 km.
- **Shares.** Every venue is 100% split into 0.1% lots (the game stores tenths: 1000 = 100%). Buy any affordable slice from the bank at the current price. When a venue reaches 100% owned, the bank has none left and the only way in is an offer to an owner.
- **Rent and costs.** Every venue has a daily visitor count and a rent per visitor from its type and size. Each day the tick pays every holder their slice of the day's gross rent (`visitors × rent per visitor`) and charges their slice of running costs (about 22% of gross for full ownership). The venue sheet shows visitors per day, rent per day, running cost, price per 1%, full price and your own daily net.
- **Selling.** Sell back to the bank for market value minus **20% tax**. Sell to another player through an offer or a marketplace listing and **no tax** is charged.
- **Debt and bankruptcy.** Spending can use an overdraft down to **-£5,000**. Once your cash is negative you cannot spend until rent brings it back above £0. Negative cash is charged **2% interest a day** by the tick. If the tick leaves you below -£5,000 you go **bankrupt**: every holding is sold to the bank at 80%, the debt is written off, your listings and offers are cancelled and your level resets.
- **Price drift.** Each tick moves every price by **+0.1% inflation plus or minus 3% at random**, kept between 50% and 200% of the base price. Visitors and rent per visitor only change through upgrades.
- **Upgrades.** Each venue type has four upgrades (Wi-Fi and pavement seating for cafes, self-checkout tills for shops, meeting rooms for offices, a gift shop for landmarks, departure-board ads for stations, and so on). Any owner holding at least **25%** can buy one; it costs a percentage of the venue's base price and lifts visitors and/or rent per visitor for every owner. The sheet shows the cost, the extra rent per day, and the payback in days for the whole venue and for your share.
- **Offers and the market.** The Market tab lists offers waiting for you (accept or refuse), your open offers (withdraw), shares listed for sale by other landlords (buy at the ask price), recent sales and the biggest owners. Offers do not lock your cash; payment is checked again when the seller accepts.
- **Level and leaderboards.** Every venue where you hold at least **5%** counts once. Level = the largest n with n(n-1)/2 ≤ counted venues (1 venue → level 2, 3 → level 3, 6 → level 4, 10 → level 5, 15 → level 6, 21 → level 7). Each level adds £10,000 to your cash cap. The Leaders tab ranks net worth (cash + market value of stakes) for the chosen **area**, the whole **city** (London landlords) and the **world** (all landlords, including demo rivals in other cities). The Profile tab shows net worth, cash and cap, daily net income, properties, level progress and every holding.
- **Demo rivals.** Rita Ricci, Dev Patel and Nora Kim own slices (and some whole venues) in London; Aiko Tanaka (Tokyo) and Marco Silva (Lisbon) appear on the world board. Rivals answer offers when the demo tick runs: they accept at 112% of market value or more. They occasionally make you an offer and buy small stakes from the bank. All of this lives in your browser's `localStorage`.

## Screens at a glance

Phone first (390px): a dark pine background, cream text, mango accents and a soft serif display face (Fraunces + Instrument Sans). The top bar shows the day, your cash with the cap and your level. A bottom nav switches between Map, Market, Leaders and Profile; tapping a venue opens a bottom sheet (a centred card on desktop) with its numbers, ownership bar, buy/sell/list/offer controls and upgrades. On desktop (1280px) the nav becomes a pill tab bar and lists lay out in two or three columns.

## How it works

```
Browser (GitHub Pages, static React build)
   │  reads:  Supabase Postgres tables (RLS: signed-in players, select only)
   │  writes: supabase.rpc(...) for every action
   │  live:   Supabase Realtime (postgres_changes) -> refetch city snapshot
   ▼
Supabase
   ├─ Auth (email + password)        trigger creates a players row with £10,000
   ├─ Postgres                       world, players, venues, holdings, upgrade_defs,
   │                                 venue_upgrades, listings, offers, sales, ticks
   │    └─ SECURITY DEFINER functions  all money and ownership rules
   └─ Realtime                       publishes world, players, venues, holdings,
                                     venue_upgrades, listings, offers, sales, ticks
   ▲
GitHub Actions
   └─ "Daily city tick" (cron 06:00 UTC, plus manual run)
        └─ scripts/tick.mjs -> POST /rest/v1/rpc/run_daily_tick (service role key)
```

Game functions (all execute as the database owner and take the caller from `auth.uid()`):

| Function | What it does |
| --- | --- |
| `buy_shares(venue, tenths)` | Buys 0.1%–100% from the bank at the current price; checks shares left, cash, debt limit; records a `bank_buy` sale; refreshes level |
| `sell_shares(venue, tenths)` | Sells back to the bank: 20% tax; sale proceeds stop at the cash cap; records `bank_sell` |
| `buy_upgrade(venue, upgrade)` | Needs a 25% stake and the cost; installed once per venue; recomputes visitors and rent per visitor for everyone |
| `make_offer(venue, seller, tenths, price)` | Buyer → one owner; cash is checked now and again on accept; no money moves yet |
| `respond_offer(offer, accept)` | Seller accepts (transfer shares, tax free, `offer` sale) or refuses; re-checks shares and buyer cash |
| `cancel_offer(offer)` | Buyer withdraws a pending offer |
| `create_listing(venue, tenths, ask)` / `cancel_listing(listing)` | Owner lists shares on the market at an ask price, or cancels |
| `buy_listing(listing)` | Any other player buys the listing at the ask price, tax free (`listing` sale) |
| `run_daily_tick()` | Service role only. Day + 1; pays rent and charges costs to every holder; charges 2% interest on negative cash; bankrupts anyone below -£5,000; drifts prices; logs the tick; trims old history |

- **Shared state lives in Postgres only.** The frontend keeps no game state beyond the last snapshot.
- **Rules live in the database.** The browser cannot insert, update or delete rows; a trigger refuses any holding change that would push a venue past 100%; and every function raises a short error code (`not_enough_cash`, `venue_fully_owned`, `need_quarter_share`, `buyer_cannot_pay`, …) that the UI turns into a plain message.
- **Realtime.** Any change to a shared table fires a Realtime event and open screens refetch the snapshot within a moment.
- **Demo mode.** With no `VITE_SUPABASE_*` values the app uses `DemoBackend`, which applies the same rules in the browser with seeded rivals and stores the city in `localStorage`. `src/game/__tests__/sqlMigration.test.ts` checks that the SQL seed, grants, guards and ticks stay in step with the frontend.

## Venue data

The 90 London venues in `src/game/seedVenues.ts` and in the SQL seed come from **OpenStreetMap** via the Overpass API (venue data © OpenStreetMap contributors, ODbL 1.0). `scripts/fetch-venues.mjs` regenerates the seed: it fetches cafes, shops, offices, landmarks and stations around ten London areas, drops chains and duplicates, and assigns visitors, rent per visitor, price and running cost from the venue type and size. The repo commits the cached seed, so it works offline. The map is a schematic we draw ourselves; it does not use map tiles.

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

## The daily tick

```bash
# one tick, by hand
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... npm run tick

# or in the Supabase SQL editor
select public.run_daily_tick();
```

On GitHub it runs from `.github/workflows/tick.yml` every day at 06:00 UTC and can be started any time from the Actions tab ("Daily city tick" → Run workflow). Without Supabase configured it prints a notice and exits cleanly.

## Project layout

```
src/
  App.tsx                  auth gate, switches between sign-in and the game
  components/              AuthScreen, GameScreen, MapView, VenueSheet, MarketView, LeadersView, ProfileView
  game/
    types.ts               shared data model
    seedVenues.ts          generated OpenStreetMap venue seed (90 venues, 10 areas)
    city.ts                areas, categories, map bounds, formatting helpers
    upgrades.ts            upgrade definitions (mirror of upgrade_defs in SQL)
    rules.ts               levels, cash cap, share cost, tax, rent split, upgrades, net worth, leaderboards, map projection
    gameApi.ts             interface both backends implement
    supabaseBackend.ts     live backend: Postgres reads, RPC writes, Realtime
    demoBackend.ts         browser demo backend with rivals, offers and tick
    backend.ts             picks live or demo from the VITE_SUPABASE_* env values
    errors.ts              error codes -> plain-English messages
supabase/
  config.toml              local stack config
  migrations/              five ordered SQL files: schema, venues, functions, trading, tick + security
scripts/
  tick.mjs                 daily tick runner
  fetch-venues.mjs         rebuilds seedVenues.ts and the SQL venue rows from OpenStreetMap
.github/workflows/         deploy.yml (Pages) and tick.yml (daily cron)
```

## Security notes

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public by design. Row level security, revoked write privileges and the function grants mean an anonymous or signed-in client can only read and call the nine player functions; `run_daily_tick()` is executable by `service_role` only.
- `SUPABASE_SERVICE_ROLE_KEY` is a secret and is used only by the tick job.

## Scope and differences from the original game

- **Real venues come from open data, not the phone's GPS.** The original lists businesses around your live location; here the board is 90 London venues fetched once from OpenStreetMap and drawn on our own schematic map.
- **Visits are simulated, not real check-ins.** Daily visitors come from a footfall model based on venue type and size; they do not change day to day. The original ties activity to real people visiting places. Rent per visitor also stays fixed, so only upgrades and price drift change your return over time.
- **One city (London) in the live game.** The world leaderboard differs from the city board only in demo mode, where two computer landlords "play" from other cities.
- **Rivals exist only in demo mode.** The live Supabase city is purely player-driven; there are no bots there.
- **Offers are cash offers for a chosen stake**, and listings are at the seller's ask price. There is no auction, no bidding war, and no in-game chat.
- **Bankruptcy is simple:** sell everything at 80%, write off the debt, reset to level 1.
- **No push notifications, no in-app purchases or premium currency, and no live map tiles.**
- **The SQL migration is split into five ordered files** (schema, venues, functions, trading, tick + security) so each one is small enough to paste into the Supabase SQL editor.
- Prices are in whole pounds, shares are in 0.1% tenths, and everything is a prototype rather than a balanced live-ops game.

## Licence

MIT — see [LICENSE](LICENSE). Venue data © OpenStreetMap contributors, ODbL 1.0.
