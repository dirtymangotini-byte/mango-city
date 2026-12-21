-- Mango City 5/5: daily tick, access rules (RLS and grants) and Realtime publication.

-- Daily tick (service role only: scripts/tick.mjs -> rpc/run_daily_tick)
-- 1. day + 1
-- 2. every holder is paid their share of the day's rent and charged their share of running costs
-- 3. negative cash is charged 2% daily interest
-- 4. anyone below -GBP 5,000 goes bankrupt: all holdings sold to the bank at 80%, debt written off, level reset
-- 5. prices drift by +0.1% plus or minus 3% at random, clamped to 50%..200% of base price
-- 6. tick is logged; old ticks and resolved history are trimmed
-- ---------------------------------------------------------------------------

create or replace function public.run_daily_tick()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_day int;
  v_rent_total bigint := 0;
  v_cost_total bigint := 0;
  v_repriced int := 0;
  v_bankrupt int := 0;
  v_venue public.venues%rowtype;
  v_rec record;
  v_gross bigint;
  v_rent bigint;
  v_cost bigint;
  v_interest bigint;
  v_tax bigint;
  v_net bigint;
  v_proceeds bigint;
  v_floor bigint;
  v_ceiling bigint;
  v_price bigint;
begin
  -- Lock the world row so two ticks can never overlap.
  select day into v_day from public.world where id = 1 for update;
  if not found then
    insert into public.world (id, day, last_tick_at) values (1, 2, v_now);
    v_day := 2;
  else
    v_day := v_day + 1;
    update public.world set day = v_day, last_tick_at = v_now where id = 1;
  end if;

  -- 1. Rent and running costs.
  for v_venue in select * from public.venues order by id loop
    v_gross := round(v_venue.visitors * v_venue.rent_per_visitor / 100.0);
    for v_rec in
      select player_id, tenths from public.holdings where venue_id = v_venue.id order by player_id
    loop
      v_rent := round(v_gross * v_rec.tenths / 1000.0);
      v_cost := round(v_venue.daily_cost * v_rec.tenths / 1000.0);
      perform public.credit_player(v_rec.player_id, v_rent);
      update public.players set cash = cash - v_cost where id = v_rec.player_id;
      v_rent_total := v_rent_total + v_rent;
      v_cost_total := v_cost_total + v_cost;
    end loop;
  end loop;

  -- 1b. Interest on negative balances: 2% per day, rounded up.
  for v_rec in select id, cash from public.players where cash < 0 order by id for update loop
    v_interest := ceil((-v_rec.cash) * 0.02)::bigint;
    update public.players set cash = cash - v_interest where id = v_rec.id;
    v_cost_total := v_cost_total + v_interest;
  end loop;

  -- 2. Bankruptcy.
  for v_rec in select id from public.players where cash < -5000 order by id for update loop
    v_bankrupt := v_bankrupt + 1;
    v_proceeds := 0;
    for v_venue in
      select v.* from public.holdings h join public.venues v on v.id = h.venue_id
      where h.player_id = v_rec.id order by v.id
    loop
      declare
        v_hold int;
      begin
        select tenths into v_hold from public.holdings where venue_id = v_venue.id and player_id = v_rec.id;
        v_gross := public.share_cost(v_venue.price, v_hold);
        v_tax := round(v_gross * 0.2)::bigint;
        v_net := v_gross - v_tax;
        v_proceeds := v_proceeds + v_net;
        insert into public.sales (venue_id, seller_id, buyer_id, tenths, price, tax, kind)
        values (v_venue.id, v_rec.id, null, v_hold, v_net, v_tax, 'bankruptcy');
        delete from public.holdings where venue_id = v_venue.id and player_id = v_rec.id;
      end;
    end loop;
    update public.listings set status = 'cancelled', resolved_at = v_now
      where seller_id = v_rec.id and status = 'open';
    update public.offers set status = 'refused', resolved_at = v_now
      where status = 'pending' and (seller_id = v_rec.id or buyer_id = v_rec.id);
    update public.players set cash = greatest(0, cash + v_proceeds) where id = v_rec.id;
    perform public.refresh_level(v_rec.id);
  end loop;

  -- 3. Price drift.
  for v_venue in select * from public.venues order by id for update loop
    v_floor := round(v_venue.base_price * 0.5)::bigint;
    v_ceiling := round(v_venue.base_price * 2.0)::bigint;
    v_price := round(v_venue.price * (1.001 + (random() * 0.06 - 0.03)))::bigint;
    v_price := least(v_ceiling, greatest(v_floor, v_price));
    update public.venues set price = v_price where id = v_venue.id;
    v_repriced := v_repriced + 1;
  end loop;

  -- 4. Log the tick and trim history.
  insert into public.ticks (day, ticked_at, rent_paid, costs_paid, properties_repriced, bankruptcies)
  values (v_day, v_now, v_rent_total, v_cost_total, v_repriced, v_bankrupt);

  delete from public.ticks where day <= v_day - 14;
  delete from public.sales where id in (
    select id from public.sales order by created_at desc, id desc offset 400
  );
  delete from public.offers where status <> 'pending' and id in (
    select id from public.offers where status <> 'pending' order by created_at desc, id desc offset 200
  );
  delete from public.listings where status <> 'open' and id in (
    select id from public.listings where status <> 'open' order by created_at desc, id desc offset 200
  );

  return jsonb_build_object(
    'day', v_day,
    'rent_paid', v_rent_total,
    'costs_paid', v_cost_total,
    'properties_repriced', v_repriced,
    'bankruptcies', v_bankrupt
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Access rules: read-only for signed-in players; writes only through the functions above
-- ---------------------------------------------------------------------------

alter table public.world enable row level security;
alter table public.players enable row level security;
alter table public.venues enable row level security;
alter table public.holdings enable row level security;
alter table public.upgrade_defs enable row level security;
alter table public.venue_upgrades enable row level security;
alter table public.listings enable row level security;
alter table public.offers enable row level security;
alter table public.sales enable row level security;
alter table public.ticks enable row level security;

drop policy if exists "world is readable" on public.world;
create policy "world is readable" on public.world for select to authenticated using (true);

drop policy if exists "players are readable" on public.players;
create policy "players are readable" on public.players for select to authenticated using (true);

drop policy if exists "venues are readable" on public.venues;
create policy "venues are readable" on public.venues for select to authenticated using (true);

drop policy if exists "holdings are readable" on public.holdings;
create policy "holdings are readable" on public.holdings for select to authenticated using (true);

drop policy if exists "upgrade_defs are readable" on public.upgrade_defs;
create policy "upgrade_defs are readable" on public.upgrade_defs for select to authenticated using (true);

drop policy if exists "venue_upgrades are readable" on public.venue_upgrades;
create policy "venue_upgrades are readable" on public.venue_upgrades for select to authenticated using (true);

drop policy if exists "listings are readable" on public.listings;
create policy "listings are readable" on public.listings for select to authenticated using (true);

drop policy if exists "offers are readable" on public.offers;
create policy "offers are readable" on public.offers for select to authenticated using (true);

drop policy if exists "sales are readable" on public.sales;
create policy "sales are readable" on public.sales for select to authenticated using (true);

drop policy if exists "ticks are readable" on public.ticks;
create policy "ticks are readable" on public.ticks for select to authenticated using (true);

-- No insert/update/delete policies exist, so signed-in players cannot write tables directly.
revoke insert, update, delete, truncate on public.world, public.players, public.venues, public.holdings,
  public.upgrade_defs, public.venue_upgrades, public.listings, public.offers, public.sales, public.ticks
  from anon, authenticated;
revoke all on sequence public.listings_id_seq, public.offers_id_seq, public.sales_id_seq from anon, authenticated;
grant select on public.world, public.players, public.venues, public.holdings, public.upgrade_defs,
  public.venue_upgrades, public.listings, public.offers, public.sales, public.ticks to authenticated;

-- Functions: take away the default PUBLIC execute grant, then grant only what clients need.
revoke all on function public.check_holdings_total() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.level_for(int) from public, anon, authenticated;
revoke all on function public.cash_cap(int) from public, anon, authenticated;
revoke all on function public.share_cost(bigint, int) from public, anon, authenticated;
revoke all on function public.require_player() from public, anon, authenticated;
revoke all on function public.lock_players(uuid, uuid) from public, anon, authenticated;
revoke all on function public.refresh_level(uuid) from public, anon, authenticated;
revoke all on function public.credit_player(uuid, bigint) from public, anon, authenticated;
revoke all on function public.run_daily_tick() from public, anon, authenticated;

revoke all on function public.ensure_player(text) from public, anon;
revoke all on function public.buy_shares(text, int) from public, anon;
revoke all on function public.sell_shares(text, int) from public, anon;
revoke all on function public.buy_upgrade(text, text) from public, anon;
revoke all on function public.make_offer(text, uuid, int, bigint) from public, anon;
revoke all on function public.respond_offer(bigint, boolean) from public, anon;
revoke all on function public.cancel_offer(bigint) from public, anon;
revoke all on function public.create_listing(text, int, bigint) from public, anon;
revoke all on function public.cancel_listing(bigint) from public, anon;
revoke all on function public.buy_listing(bigint) from public, anon;

grant execute on function public.ensure_player(text) to authenticated;
grant execute on function public.buy_shares(text, int) to authenticated;
grant execute on function public.sell_shares(text, int) to authenticated;
grant execute on function public.buy_upgrade(text, text) to authenticated;
grant execute on function public.make_offer(text, uuid, int, bigint) to authenticated;
grant execute on function public.respond_offer(bigint, boolean) to authenticated;
grant execute on function public.cancel_offer(bigint) to authenticated;
grant execute on function public.create_listing(text, int, bigint) to authenticated;
grant execute on function public.cancel_listing(bigint) to authenticated;
grant execute on function public.buy_listing(bigint) to authenticated;
grant execute on function public.run_daily_tick() to service_role;

-- ---------------------------------------------------------------------------
-- Realtime: every shared table is streamed to signed-in players
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;

do $$
declare
  v_table text;
  v_tables text[] := array[
    'world', 'players', 'venues', 'holdings', 'venue_upgrades',
    'listings', 'offers', 'sales', 'ticks'
  ];
begin
  foreach v_table in array v_tables loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
