-- Mango City: shared state, server-side rules and the daily world tick.
--
-- Security model
--   * Signed-in players may only READ the tables (row level security, select only).
--   * Direct inserts, updates and deletes are not granted to anon or authenticated.
--   * Every change goes through a SECURITY DEFINER function below, which checks
--     who is asking and what is allowed before it touches a row.
--   * run_daily_tick() is executable by service_role only (the scheduled job).
--
-- Game rules kept here must match src/game/rules.ts:
--   starting cash 12000, rent 50%..180% of base rent, price drift +-3% per tick
--   clamped to 60%..160% of base price.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.world (
  id boolean primary key default true check (id),
  day integer not null default 1 check (day >= 1),
  ticked_at timestamptz
);

create table public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 24),
  cash integer not null default 12000 check (cash >= 0),
  created_at timestamptz not null default now()
);

create table public.properties (
  id smallint primary key,
  name text not null,
  district text not null check (district in ('mango', 'palm', 'oldtown', 'harbour', 'garden')),
  base_price integer not null check (base_price > 0),
  price integer not null check (price > 0),
  base_rent integer not null check (base_rent > 0),
  rent integer not null check (rent > 0),
  owner_id uuid references public.players (id) on delete set null,
  pending_rent integer not null default 0 check (pending_rent >= 0),
  updated_at timestamptz not null default now()
);

create index properties_owner_idx on public.properties (owner_id);

create table public.ticks (
  day integer primary key,
  ticked_at timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb
);

-- ---------------------------------------------------------------------------
-- Seed: one city, 30 properties
-- ---------------------------------------------------------------------------

insert into public.world (id, day) values (true, 1);

insert into public.properties (id, name, district, base_price, price, base_rent, rent) values
  (1,  'Sunrise Flats',      'mango',   2600, 2600, 190, 190),
  (2,  'Palm Court',         'palm',    2200, 2200, 160, 160),
  (3,  'Brick & Bell',       'oldtown', 1900, 1900, 140, 140),
  (4,  'Dockyard Duplex',    'harbour', 2400, 2400, 175, 175),
  (5,  'Fernhill Cottage',   'garden',  1800, 1800, 135, 135),
  (6,  'Mango Lofts',        'mango',   3200, 3200, 235, 235),
  (7,  'Pier 9 Lofts',       'harbour', 3000, 3000, 220, 220),
  (8,  'Orchard Steps',      'garden',  2300, 2300, 165, 165),
  (9,  'Coconut Corner',     'palm',    2000, 2000, 150, 150),
  (10, 'Clocktower Mews',    'oldtown', 2800, 2800, 205, 205),
  (11, 'Rooftop Row',        'mango',   3800, 3800, 280, 280),
  (12, 'Breezy Bungalows',   'palm',    2500, 2500, 185, 185),
  (13, 'Cobble Cottages',    'oldtown', 2100, 2100, 155, 155),
  (14, 'Saltwind Storage',   'harbour', 1700, 1700, 130, 130),
  (15, 'Amber Court',        'mango',   3400, 3400, 250, 250),
  (16, 'Greenhouse Row',     'garden',  2900, 2900, 210, 210),
  (17, 'Frond Street 12',    'palm',    2700, 2700, 195, 195),
  (18, 'Lantern Lane',       'oldtown', 2200, 2200, 160, 160),
  (19, 'Mossy Bank',         'garden',  3300, 3300, 240, 240),
  (20, 'Peachy Place',       'mango',   2900, 2900, 210, 210),
  (21, 'Harbour Master',     'harbour', 3900, 3900, 285, 285),
  (22, 'Old Mill House',     'oldtown', 3100, 3100, 225, 225),
  (23, 'Shade House',        'palm',    3600, 3600, 265, 265),
  (24, 'Crane Wharf',        'harbour', 4200, 4200, 305, 305),
  (25, 'Lagoon Villas',      'palm',    4400, 4400, 320, 320),
  (26, 'Ivy Arcade',         'oldtown', 3700, 3700, 270, 270),
  (27, 'Trellis Townhouse',  'garden',  4000, 4000, 290, 290),
  (28, 'Golden Terrace',     'mango',   4800, 4800, 345, 345),
  (29, 'Tugboat Terrace',    'harbour', 2600, 2600, 190, 190),
  (30, 'Clover Crest',       'garden',  2300, 2300, 170, 170);

-- ---------------------------------------------------------------------------
-- New auth user -> new landlord with starting cash
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.players (id, display_name)
  values (
    new.id,
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'Landlord'
      ),
      24
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Game actions
-- ---------------------------------------------------------------------------

create or replace function public.buy_property(p_property_id smallint)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player public.players;
  v_prop public.properties;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  -- Lock order is always players first, then properties, so actions and ticks
  -- cannot deadlock each other.
  select * into v_player from public.players where id = auth.uid() for update;
  if not found then
    raise exception 'player_not_found';
  end if;

  select * into v_prop from public.properties where id = p_property_id for update;
  if not found then
    raise exception 'property_not_found';
  end if;
  if v_prop.owner_id is not null then
    raise exception 'property_already_owned';
  end if;
  if v_player.cash < v_prop.price then
    raise exception 'not_enough_cash';
  end if;

  update public.players
     set cash = cash - v_prop.price
   where id = v_player.id;

  update public.properties
     set owner_id = v_player.id,
         pending_rent = 0,
         rent = base_rent,
         updated_at = now()
   where id = v_prop.id
  returning * into v_prop;

  return v_prop;
end;
$$;

create or replace function public.collect_rent(p_property_id smallint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_player public.players;
  v_prop public.properties;
  v_amount integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_player from public.players where id = auth.uid() for update;
  if not found then
    raise exception 'player_not_found';
  end if;

  select * into v_prop from public.properties where id = p_property_id for update;
  if not found then
    raise exception 'property_not_found';
  end if;
  if v_prop.owner_id is distinct from auth.uid() then
    raise exception 'not_owner';
  end if;

  v_amount := v_prop.pending_rent;
  if v_amount <= 0 then
    raise exception 'nothing_to_collect';
  end if;

  update public.properties
     set pending_rent = 0,
         updated_at = now()
   where id = v_prop.id;

  update public.players
     set cash = cash + v_amount
   where id = v_player.id;

  return v_amount;
end;
$$;

create or replace function public.set_rent(p_property_id smallint, p_rent integer)
returns public.properties
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prop public.properties;
  v_min integer;
  v_max integer;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select * into v_prop from public.properties where id = p_property_id for update;
  if not found then
    raise exception 'property_not_found';
  end if;
  if v_prop.owner_id is distinct from auth.uid() then
    raise exception 'not_owner';
  end if;

  v_min := ceil(v_prop.base_rent * 0.5);
  v_max := floor(v_prop.base_rent * 1.8);
  if p_rent is null or p_rent < v_min or p_rent > v_max then
    raise exception 'rent_out_of_range';
  end if;

  update public.properties
     set rent = p_rent,
         updated_at = now()
   where id = v_prop.id
  returning * into v_prop;

  return v_prop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Daily world tick (service_role only)
--   1. Day moves forward by one.
--   2. Every owned property adds its rent to the owner's waiting rent.
--   3. Every price drifts up to 3% and stays inside 60%..160% of base price.
--   4. The day is recorded in public.ticks (last 14 days are kept).
-- ---------------------------------------------------------------------------

create or replace function public.run_daily_tick()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_day integer;
  v_rent_added bigint := 0;
  v_repriced integer := 0;
begin
  update public.world
     set day = day + 1,
         ticked_at = v_now
   where id = true
  returning day into v_day;

  if v_day is null then
    insert into public.world (id, day, ticked_at) values (true, 1, v_now);
    v_day := 1;
  end if;

  -- Wait for any purchase or rent change that is in flight.
  perform 1 from public.properties order by id for update;

  update public.properties
     set pending_rent = pending_rent + rent,
         updated_at = v_now
   where owner_id is not null;

  select coalesce(sum(rent), 0)
    into v_rent_added
    from public.properties
   where owner_id is not null;

  update public.properties
     set price = greatest(
                   round(base_price * 0.6)::integer,
                   least(
                     round(base_price * 1.6)::integer,
                     round(price * (1 + (random() * 0.06 - 0.03)))::integer
                   )
                 ),
         updated_at = v_now;

  select count(*) into v_repriced from public.properties;

  insert into public.ticks (day, ticked_at, summary)
  values (
    v_day,
    v_now,
    jsonb_build_object('rentAdded', v_rent_added, 'propertiesRepriced', v_repriced)
  );

  delete from public.ticks where day <= v_day - 14;

  return jsonb_build_object(
    'day', v_day,
    'tickedAt', v_now,
    'rentAdded', v_rent_added,
    'propertiesRepriced', v_repriced
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------

alter table public.world enable row level security;
alter table public.players enable row level security;
alter table public.properties enable row level security;
alter table public.ticks enable row level security;

-- Signed-in players can read the shared city. Nothing else.
create policy "signed-in players read the city" on public.world
  for select to authenticated using (true);

create policy "signed-in players read landlords" on public.players
  for select to authenticated using (true);

create policy "signed-in players read properties" on public.properties
  for select to authenticated using (true);

create policy "signed-in players read the tick log" on public.ticks
  for select to authenticated using (true);

-- No direct writes for anyone. The functions below do the writing.
revoke all on public.world, public.players, public.properties, public.ticks from public, anon, authenticated;
grant select on public.world, public.players, public.properties, public.ticks to authenticated;
grant all on public.world, public.players, public.properties, public.ticks to service_role;

-- Functions: signed-in players may call the three game actions; nobody else.
revoke all on function public.handle_new_user() from public, anon, authenticated;

revoke all on function public.buy_property(smallint) from public, anon;
grant execute on function public.buy_property(smallint) to authenticated;

revoke all on function public.collect_rent(smallint) from public, anon;
grant execute on function public.collect_rent(smallint) to authenticated;

revoke all on function public.set_rent(smallint, integer) from public, anon;
grant execute on function public.set_rent(smallint, integer) to authenticated;

revoke all on function public.run_daily_tick() from public, anon, authenticated;
grant execute on function public.run_daily_tick() to service_role;

-- ---------------------------------------------------------------------------
-- Realtime: push every change to open screens
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime add table public.world, public.players, public.properties, public.ticks';
  end if;
end;
$$;
