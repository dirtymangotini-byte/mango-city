import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROPERTY_DEFS } from '../city';

// Guards the contract between the static frontend and the Supabase SQL migration.
const sql = readFileSync('supabase/migrations/20261221000001_init.sql', 'utf8');

describe('SQL migration', () => {
  it('seeds exactly the same 30 properties as the frontend city data', () => {
    const rows = new Map<number, { name: string; district: string; basePrice: number; price: number; baseRent: number; rent: number }>();
    const pattern = /^\s*\((\d+),\s*'((?:[^']|'')*)',\s*'(\w+)',\s*(\d+),\s*(\d+),\s*(\d+),\s*(\d+)\)[,;]\s*$/;
    for (const line of sql.split('\n')) {
      const match = pattern.exec(line);
      if (!match) continue;
      rows.set(Number(match[1]), {
        name: match[2].replace(/''/g, "'"),
        district: match[3],
        basePrice: Number(match[4]),
        price: Number(match[5]),
        baseRent: Number(match[6]),
        rent: Number(match[7]),
      });
    }

    expect(rows.size).toBe(30);
    for (const def of PROPERTY_DEFS) {
      const row = rows.get(def.id);
      expect(row, `property ${def.id} is missing from the SQL seed`).toBeDefined();
      expect(row).toEqual({
        name: def.name,
        district: def.district,
        basePrice: def.basePrice,
        price: def.basePrice,
        baseRent: def.baseRent,
        rent: def.baseRent,
      });
    }
  });

  it('starts every player with the same cash as the frontend', () => {
    expect(sql).toMatch(/cash integer not null default 12000 check \(cash >= 0\)/);
  });

  it('locks down direct writes and turns on row level security for every table', () => {
    for (const table of ['world', 'players', 'properties', 'ticks']) {
      expect(sql).toContain(`alter table public.${table} enable row level security;`);
      expect(sql).toContain(`create policy "signed-in players read`);
    }
    expect(sql).toMatch(/revoke all on public\.world, public\.players, public\.properties, public\.ticks from public, anon, authenticated;/);
    expect(sql).toMatch(/grant select on public\.world, public\.players, public\.properties, public\.ticks to authenticated;/);
    expect(sql).not.toMatch(/for update to authenticated/);
    expect(sql).not.toMatch(/for insert to authenticated/);
    expect(sql).not.toMatch(/for delete to authenticated/);
  });

  it('lets signed-in players call only the three game actions', () => {
    expect(sql).toMatch(/grant execute on function public\.buy_property\(smallint\) to authenticated;/);
    expect(sql).toMatch(/grant execute on function public\.collect_rent\(smallint\) to authenticated;/);
    expect(sql).toMatch(/grant execute on function public\.set_rent\(smallint, integer\) to authenticated;/);
    expect(sql).toMatch(/revoke all on function public\.run_daily_tick\(\) from public, anon, authenticated;/);
    expect(sql).toMatch(/grant execute on function public\.run_daily_tick\(\) to service_role;/);
  });

  it('checks money, ownership and rent limits inside the database functions', () => {
    expect(sql).toMatch(/if v_player\.cash < v_prop\.price then\s+raise exception 'not_enough_cash';/);
    expect(sql).toMatch(/if v_prop\.owner_id is not null then\s+raise exception 'property_already_owned';/);
    expect(sql).toMatch(/if v_prop\.owner_id is distinct from auth\.uid\(\) then\s+raise exception 'not_owner';/);
    expect(sql).toMatch(/v_min := ceil\(v_prop\.base_rent \* 0\.5\);/);
    expect(sql).toMatch(/v_max := floor\(v_prop\.base_rent \* 1\.8\);/);
    expect(sql).toMatch(/raise exception 'rent_out_of_range';/);
  });

  it('publishes the shared tables to Supabase Realtime', () => {
    expect(sql).toMatch(/alter publication supabase_realtime add table public\.world, public\.players, public\.properties, public\.ticks/);
  });
});
