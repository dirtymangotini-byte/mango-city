import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { UPGRADE_DEFS } from '../upgrades';
import { VENUE_SEED } from '../seedVenues';
import { STARTING_CASH } from '../rules';

// Guards the contract between the static frontend and the Supabase SQL migrations.
// The SQL cannot be executed in CI without a database, so these tests read the
// migration text (all files in order) and check the seed rows, grants and guards.
const MIGRATION_DIR = 'supabase/migrations';
const migrationFiles = readdirSync(MIGRATION_DIR).filter((file) => file.endsWith('.sql')).sort();
const sql = migrationFiles.map((file) => readFileSync(`${MIGRATION_DIR}/${file}`, 'utf8')).join('\n');
const lines = sql.split('\n');

it('ships the migration in ordered parts (schema, venues, functions, trading, tick/security)', () => {
  expect(migrationFiles).toEqual([
    '20261221000001_schema.sql',
    '20261221000002_venues.sql',
    '20261221000003_functions.sql',
    '20261221000004_trading.sql',
    '20261221000005_tick_security.sql',
  ]);
});

const TABLES = ['world', 'players', 'venues', 'holdings', 'upgrade_defs', 'venue_upgrades', 'listings', 'offers', 'sales', 'ticks'];
const CLIENT_FUNCTIONS: [string, string][] = [
  ['buy_shares', 'text, int'],
  ['sell_shares', 'text, int'],
  ['buy_upgrade', 'text, text'],
  ['make_offer', 'text, uuid, int, bigint'],
  ['respond_offer', 'bigint, boolean'],
  ['cancel_offer', 'bigint'],
  ['create_listing', 'text, int, bigint'],
  ['cancel_listing', 'bigint'],
  ['buy_listing', 'bigint'],
];

interface VenueRow {
  name: string;
  category: string;
  area: string;
  lat: number;
  lon: number;
  basePrice: number;
  baseVisitors: number;
  baseRentPerVisitor: number;
  dailyCost: number;
}

describe('SQL migration: seed data matches the frontend', () => {
  it('seeds the same venues with the same game numbers as seedVenues.ts', () => {
    const rows = new Map<string, VenueRow>();
    const pattern = /^\s*\('(osm-[^']+)',\s*'((?:[^']|'')*)',\s*'(\w+)',\s*'([\w-]+)',\s*([\d.]+),\s*(-?[\d.]+),\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)[,;]\s*$/;
    for (const line of lines) {
      const match = pattern.exec(line);
      if (!match) continue;
      rows.set(match[1], {
        name: match[2].replace(/''/g, "'"),
        category: match[3],
        area: match[4],
        lat: Number(match[5]),
        lon: Number(match[6]),
        basePrice: Number(match[7]),
        baseVisitors: Number(match[8]),
        baseRentPerVisitor: Number(match[9]),
        dailyCost: Number(match[10]),
      });
    }
    expect(rows.size).toBe(VENUE_SEED.length);
    for (const venue of VENUE_SEED) {
      const row = rows.get(venue.id);
      expect(row, `venue ${venue.id} is missing from the SQL seed`).toEqual({
        name: venue.name,
        category: venue.category,
        area: venue.area,
        lat: venue.lat,
        lon: venue.lon,
        basePrice: venue.basePrice,
        baseVisitors: venue.baseVisitors,
        baseRentPerVisitor: venue.baseRentPerVisitor,
        dailyCost: venue.dailyCost,
      });
    }
  });

  it('seeds the same upgrade definitions as upgrades.ts', () => {
    const rows = new Map<string, { name: string; blurb: string; costPct: number; visitorsPct: number; rentPct: number; sort: number }>();
    const pattern = /^\s*\('(\w+)',\s*'(\w+)',\s*'([^']+)',\s*'([^']+)',\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)[,;]\s*$/;
    for (const line of lines) {
      const match = pattern.exec(line);
      if (!match) continue;
      rows.set(`${match[1]}:${match[2]}`, {
        name: match[3],
        blurb: match[4],
        costPct: Number(match[5]),
        visitorsPct: Number(match[6]),
        rentPct: Number(match[7]),
        sort: Number(match[8]),
      });
    }
    expect(rows.size).toBe(UPGRADE_DEFS.length);
    for (const def of UPGRADE_DEFS) {
      expect(rows.get(`${def.category}:${def.id}`), `upgrade ${def.category}:${def.id} is missing`).toEqual({
        name: def.name,
        blurb: def.blurb,
        costPct: def.costPct,
        visitorsPct: def.visitorsPct,
        rentPct: def.rentPct,
        sort: def.order,
      });
    }
  });

  it('starts the world on day 1 with the same starting cash as the frontend', () => {
    expect(sql).toMatch(/insert into public\.world \(id, day, last_tick_at\)\s+values \(1, 1, null\)/);
    expect(sql).toMatch(new RegExp(`cash bigint not null default ${STARTING_CASH}`));
    expect(sql).toMatch(/level int not null default 1/);
    expect(sql).toMatch(/city text not null default 'london'/);
  });
});

describe('SQL migration: schema guards', () => {
  it('has every table and turns on row level security for all of them', () => {
    for (const table of TABLES) {
      expect(sql).toContain(`create table if not exists public.${table} (`);
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
      expect(sql).toContain(`create policy`);
    }
    // Select-only policies; no write policies for clients.
    expect(sql).not.toMatch(/for (insert|update|delete)[^;]*to (authenticated|anon)/i);
    expect(sql.match(/for select to authenticated using \(true\)/g)?.length).toBe(TABLES.length);
  });

  it('stops any client from writing tables or sequences directly', () => {
    expect(sql).toMatch(/revoke insert, update, delete, truncate on public\.world, public\.players, public\.venues, public\.holdings,/);
    expect(sql).toMatch(/from anon, authenticated;/);
    expect(sql).toMatch(/revoke all on sequence public\.listings_id_seq, public\.offers_id_seq, public\.sales_id_seq from anon, authenticated;/);
    expect(sql).toMatch(/grant select on public\.world, public\.players, public\.venues, public\.holdings, public\.upgrade_defs,/);
  });

  it('guards the 100% total with a trigger on holdings', () => {
    expect(sql).toMatch(/create trigger holdings_total_guard\s+before insert or update on public\.holdings/);
    expect(sql).toMatch(/if v_others \+ new\.tenths > 1000 then\s+raise exception 'not_enough_shares_available';/);
    expect(sql).toMatch(/tenths int not null check \(tenths between 1 and 1000\)/);
  });

  it('keeps internal helpers away from clients and grants only the game actions', () => {
    for (const helper of ['check_holdings_total()', 'handle_new_user()', 'level_for(int)', 'cash_cap(int)', 'share_cost(bigint, int)', 'require_player()', 'lock_players(uuid, uuid)', 'refresh_level(uuid)', 'credit_player(uuid, bigint)', 'run_daily_tick()']) {
      expect(sql).toContain(`revoke all on function public.${helper} from public, anon, authenticated;`);
    }
    for (const [name, args] of CLIENT_FUNCTIONS) {
      expect(sql).toContain(`create or replace function public.${name}(`);
      expect(sql).toContain(`revoke all on function public.${name}(${args}) from public, anon;`);
      expect(sql).toContain(`grant execute on function public.${name}(${args}) to authenticated;`);
    }
    expect(sql).toMatch(/grant execute on function public\.run_daily_tick\(\) to service_role;/);
    expect(sql).not.toMatch(/grant execute on function public\.run_daily_tick\(\) to authenticated/);
    // Sign-in repair RPC: creates a missing players row, nothing else.
    expect(sql).toMatch(/revoke all on function public\.ensure_player\(text\) from public, anon;/);
    expect(sql).toMatch(/grant execute on function public\.ensure_player\(text\) to authenticated;/);
    expect(sql).not.toMatch(/grant (insert|update|delete)[^;]* on public\.(players|world|venues|holdings)[^;]* to (anon|authenticated)/i);
  });
});

describe('SQL migration: game rules enforced in Postgres', () => {
  it('requires sign-in and a player row in every action', () => {
    expect(sql).toMatch(/v_uid uuid := public\.require_player\(\);/);
    expect(sql).toMatch(/if v_uid is null then\s+raise exception 'not_authenticated';/);
    expect(sql.match(/public\.require_player\(\)/g)?.length).toBeGreaterThanOrEqual(CLIENT_FUNCTIONS.length);
  });

  it('checks share amounts, full ownership, cash and the overdraft limit in buy_shares', () => {
    expect(sql).toMatch(/if p_tenths is null or p_tenths < 1 or p_tenths > 1000 then\s+raise exception 'invalid_tenths';/);
    expect(sql).toMatch(/if v_available <= 0 then\s+raise exception 'venue_fully_owned';/);
    expect(sql).toMatch(/if p_tenths > v_available then\s+raise exception 'not_enough_shares_available';/);
    expect(sql).toMatch(/if v_cash < 0 then\s+raise exception 'in_debt';/);
    expect(sql).toMatch(/if v_cash - v_cost < -5000 then\s+raise exception 'not_enough_cash';/);
    expect(sql).toMatch(/from public\.venues where id = p_venue_id for update;/);
  });

  it('charges 20% tax on bank sales and pays players tax free on offers and listings', () => {
    expect(sql).toMatch(/v_tax := round\(v_gross \* 0\.2\)::bigint;\s+v_net := v_gross - v_tax;/);
    expect(sql).toMatch(/values \(p_venue_id, v_uid, null, p_tenths, v_net, v_tax, 'bank_sell'\)/);
    expect(sql).toMatch(/values \(v_offer\.venue_id, v_uid, v_offer\.buyer_id, v_offer\.tenths, v_offer\.price, 0, 'offer'\)/);
    expect(sql).toMatch(/values \(v_listing\.venue_id, v_listing\.seller_id, v_uid, v_listing\.tenths, v_listing\.ask_price, 0, 'listing'\)/);
    expect(sql).toMatch(/v_tax := round\(v_gross \* 0\.2\)::bigint;\s+v_net := v_gross - v_tax;\s+v_proceeds := v_proceeds \+ v_net;/);
  });

  it('caps positive inflows at the cash cap for the level', () => {
    expect(sql).toMatch(/select 10000::bigint \+ \(greatest\(p_level, 1\) - 1\) \* 10000::bigint;/);
    expect(sql).toMatch(/set cash = cash \+ least\(p_amount, greatest\(0, public\.cash_cap\(v_level\) - v_cash\)\)/);
  });

  it('needs a 25% stake and a real upgrade for buy_upgrade, and recomputes visitors and rent', () => {
    expect(sql).toMatch(/if v_held < 250 then\s+raise exception 'need_quarter_share';/);
    expect(sql).toMatch(/raise exception 'upgrade_not_found';/);
    expect(sql).toMatch(/raise exception 'upgrade_already_bought';/);
    expect(sql).toMatch(/set visitors = greatest\(1, round\(base_visitors \* \(1 \+ v_visitors_pct \/ 100\.0\)\)\)/);
    expect(sql).toMatch(/rent_per_visitor = greatest\(1, round\(base_rent_per_visitor \* \(1 \+ v_rent_pct \/ 100\.0\)\)\)/);
  });

  it('guards offers and listings: own offer, pending only, seller only, shares and buyer cash', () => {
    expect(sql).toMatch(/if p_seller_id = v_uid then\s+raise exception 'own_offer';/);
    expect(sql).toMatch(/if v_offer\.status <> 'pending' then\s+raise exception 'offer_not_pending';/);
    expect(sql).toMatch(/if v_offer\.seller_id <> v_uid then\s+raise exception 'not_your_offer';/);
    expect(sql).toMatch(/if v_held < v_offer\.tenths then\s+raise exception 'seller_not_enough_shares';/);
    expect(sql).toMatch(/if v_cash < 0 or v_cash - v_offer\.price < -5000 then\s+raise exception 'buyer_cannot_pay';/);
    expect(sql).toMatch(/if v_listing\.seller_id = v_uid then\s+raise exception 'own_listing';/);
    expect(sql).toMatch(/if v_listing\.status <> 'open' then\s+raise exception 'listing_closed';/);
    expect(sql).toMatch(/check \(buyer_id <> seller_id\)/);
    expect(sql).toMatch(/perform public\.lock_players\(/);
  });

  it('raises the level when holdings cross 5% and the next threshold', () => {
    expect(sql).toMatch(/select count\(\*\) into v_count from public\.holdings where player_id = p_player and tenths >= 50;/);
    expect(sql).toMatch(/select greatest\(1, floor\(\(1 \+ sqrt\(1 \+ 8 \* greatest\(p_venues, 0\)\)\) \/ 2\)::int\);/);
    expect(sql).toMatch(/perform public\.refresh_level\(v_uid\);/);
  });
});

describe('SQL migration: daily tick', () => {
  it('pays rent, charges running costs, adds 2% debt interest and logs the tick', () => {
    expect(sql).toMatch(/v_day := v_day \+ 1;/);
    expect(sql).toMatch(/v_rent := round\(v_gross \* v_rec\.tenths \/ 1000\.0\);/);
    expect(sql).toMatch(/v_cost := round\(v_venue\.daily_cost \* v_rec\.tenths \/ 1000\.0\);/);
    expect(sql).toMatch(/perform public\.credit_player\(v_rec\.player_id, v_rent\);/);
    expect(sql).toMatch(/update public\.players set cash = cash - v_cost where id = v_rec\.player_id;/);
    expect(sql).toMatch(/v_interest := ceil\(\(-v_rec\.cash\) \* 0\.02\)::bigint;/);
    expect(sql).toMatch(/insert into public\.ticks \(day, ticked_at, rent_paid, costs_paid, properties_repriced, bankruptcies\)/);
    expect(sql).toMatch(/delete from public\.ticks where day <= v_day - 14;/);
  });

  it('bankrupts players below -GBP 5,000: sells holdings at 80%, clears debt, cancels listings and offers, resets level', () => {
    expect(sql).toMatch(/for v_rec in select id from public\.players where cash < -5000 order by id for update loop/);
    expect(sql).toMatch(/values \(v_venue\.id, v_rec\.id, null, v_hold, v_net, v_tax, 'bankruptcy'\)/);
    expect(sql).toMatch(/update public\.players set cash = greatest\(0, cash \+ v_proceeds\) where id = v_rec\.id;/);
    expect(sql).toMatch(/update public\.listings set status = 'cancelled', resolved_at = v_now\s+where seller_id = v_rec\.id and status = 'open';/);
    expect(sql).toMatch(/update public\.offers set status = 'refused', resolved_at = v_now\s+where status = 'pending' and \(seller_id = v_rec\.id or buyer_id = v_rec\.id\);/);
    expect(sql).toMatch(/perform public\.refresh_level\(v_rec\.id\);/);
  });

  it('drifts prices by inflation plus a random swing, clamped to 50%..200% of base price', () => {
    expect(sql).toMatch(/v_price := round\(v_venue\.price \* \(1\.001 \+ \(random\(\) \* 0\.06 - 0\.03\)\)\)::bigint;/);
    expect(sql).toMatch(/v_floor := round\(v_venue\.base_price \* 0\.5\)::bigint;/);
    expect(sql).toMatch(/v_ceiling := round\(v_venue\.base_price \* 2\.0\)::bigint;/);
    expect(sql).toMatch(/v_price := least\(v_ceiling, greatest\(v_floor, v_price\)\);/);
    expect(sql).toMatch(/update public\.venues set price = v_price where id = v_venue\.id;/);
  });
});

describe('SQL migration: Realtime', () => {
  it('publishes every changing table to Realtime so signed-in clients update live', () => {
    // upgrade_defs is a fixed rulebook and never changes, so it is not streamed.
    const streamed = TABLES.filter((table) => table !== 'upgrade_defs');
    for (const table of streamed) {
      expect(sql).toContain(`'${table}'`);
    }
    expect(sql).toMatch(/alter publication supabase_realtime add table public\.%I/);
    expect(sql).toMatch(/'world', 'players', 'venues', 'holdings', 'venue_upgrades',\s+'listings', 'offers', 'sales', 'ticks'/);
  });
});
