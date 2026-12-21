-- Mango City: a Landlord-style property game on real London venues.
-- Run this whole file once in a new Supabase project (SQL editor), or with `supabase db push`.
--
-- Game rules live in Postgres functions so no client can cheat:
--   * shares are stored in tenths of a percent (1..1000, 1000 = 100%)
--   * money is whole pounds (bigint)
--   * clients can only SELECT; every change goes through a function below
--   * spending may use an overdraft down to -GBP 5,000; once cash is negative
--     no more spending is allowed until rent brings it back above zero
--   * the daily tick (scripts/tick.mjs -> run_daily_tick) pays rent, charges
--     running costs, adds 2% interest on negative cash, drifts prices, and
--     bankrupts players below -GBP 5,000

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.world (
  id int primary key check (id = 1),
  day int not null default 1 check (day >= 1),
  last_tick_at timestamptz
);

insert into public.world (id, day, last_tick_at)
values (1, 1, null)
on conflict (id) do nothing;

create table if not exists public.players (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  city text not null default 'london',
  cash bigint not null default 10000,
  level int not null default 1 check (level between 1 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.venues (
  id text primary key,
  name text not null,
  category text not null check (category in ('cafe', 'shop', 'office', 'landmark', 'station')),
  area text not null,
  lat double precision not null,
  lon double precision not null,
  base_price bigint not null check (base_price > 0),
  price bigint not null check (price > 0),
  base_visitors int not null check (base_visitors > 0),
  visitors int not null check (visitors > 0),
  base_rent_per_visitor int not null check (base_rent_per_visitor > 0),
  rent_per_visitor int not null check (rent_per_visitor > 0),
  daily_cost bigint not null check (daily_cost >= 0)
);

create table if not exists public.holdings (
  venue_id text not null references public.venues (id) on delete cascade,
  player_id uuid not null references public.players (id) on delete cascade,
  tenths int not null check (tenths between 1 and 1000),
  primary key (venue_id, player_id)
);

create table if not exists public.upgrade_defs (
  category text not null check (category in ('cafe', 'shop', 'office', 'landmark', 'station')),
  upgrade_id text not null,
  name text not null,
  blurb text not null,
  cost_pct int not null check (cost_pct > 0),
  visitors_pct int not null check (visitors_pct >= 0),
  rent_pct int not null check (rent_pct >= 0),
  sort int not null default 0,
  primary key (category, upgrade_id)
);

create table if not exists public.venue_upgrades (
  venue_id text not null references public.venues (id) on delete cascade,
  upgrade_id text not null,
  category text not null,
  bought_by uuid references public.players (id) on delete set null,
  bought_at timestamptz not null default now(),
  primary key (venue_id, upgrade_id),
  foreign key (category, upgrade_id) references public.upgrade_defs (category, upgrade_id)
);

create table if not exists public.listings (
  id bigserial primary key,
  venue_id text not null references public.venues (id) on delete cascade,
  seller_id uuid not null references public.players (id) on delete cascade,
  tenths int not null check (tenths between 1 and 1000),
  ask_price bigint not null check (ask_price >= 1),
  status text not null default 'open' check (status in ('open', 'sold', 'cancelled')),
  buyer_id uuid references public.players (id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists public.offers (
  id bigserial primary key,
  venue_id text not null references public.venues (id) on delete cascade,
  buyer_id uuid not null references public.players (id) on delete cascade,
  seller_id uuid not null references public.players (id) on delete cascade,
  tenths int not null check (tenths between 1 and 1000),
  price bigint not null check (price >= 1),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'refused', 'withdrawn')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (buyer_id <> seller_id)
);

create table if not exists public.sales (
  id bigserial primary key,
  venue_id text not null references public.venues (id) on delete cascade,
  seller_id uuid references public.players (id) on delete set null,
  buyer_id uuid references public.players (id) on delete set null,
  tenths int not null check (tenths between 1 and 1000),
  price bigint not null check (price >= 0),
  tax bigint not null default 0 check (tax >= 0),
  kind text not null check (kind in ('bank_buy', 'bank_sell', 'listing', 'offer', 'bankruptcy')),
  created_at timestamptz not null default now()
);

create table if not exists public.ticks (
  day int primary key,
  ticked_at timestamptz not null default now(),
  rent_paid bigint not null default 0,
  costs_paid bigint not null default 0,
  properties_repriced int not null default 0,
  bankruptcies int not null default 0
);

create index if not exists offers_seller_pending_idx on public.offers (seller_id) where status = 'pending';
create index if not exists offers_buyer_pending_idx on public.offers (buyer_id) where status = 'pending';
create index if not exists listings_open_idx on public.listings (created_at desc) where status = 'open';
create index if not exists sales_created_idx on public.sales (created_at desc);

-- ---------------------------------------------------------------------------

-- Upgrade definitions (mirror of src/game/upgrades.ts).
insert into public.upgrade_defs (category, upgrade_id, name, blurb, cost_pct, visitors_pct, rent_pct, sort) values
  ('cafe', 'wifi', 'Free Wi-Fi', 'Fast internet keeps laptop crowds in their seats.', 6, 15, 5, 1),
  ('cafe', 'pastries', 'Pastry counter', 'Fresh bakes add a little to every bill.', 9, 0, 10, 2),
  ('cafe', 'terrace', 'Pavement seating', 'More tables outside pull in passers-by.', 12, 25, 0, 3),
  ('cafe', 'music', 'Live music nights', 'Evening crowds stay longer and spend more.', 16, 15, 15, 4),
  ('shop', 'window', 'Window display', 'A good window stops more shoppers.', 6, 15, 0, 1),
  ('shop', 'tills', 'Self-checkout tills', 'Shorter queues mean more sales per visitor.', 9, 0, 10, 2),
  ('shop', 'late', 'Late-night opening', 'Two extra hours catch the evening crowd.', 12, 20, 5, 3),
  ('shop', 'loyalty', 'Loyalty card', 'Regulars come back and spend more.', 15, 0, 15, 4),
  ('office', 'fibre', 'Full-fibre internet', 'Fast links let you charge more rent.', 7, 0, 10, 1),
  ('office', 'meeting', 'Meeting rooms', 'Bookable rooms add service income.', 11, 0, 20, 2),
  ('office', 'bikes', 'Bike storage', 'Cyclists pick this office first.', 12, 20, 0, 3),
  ('office', 'rooftop', 'Rooftop terrace', 'A perk that pulls in tenants and clients.', 16, 15, 10, 4),
  ('landmark', 'audio', 'Audio guide', 'Visitors stay longer and pay more.', 6, 10, 10, 1),
  ('landmark', 'gift', 'Gift shop', 'Every visitor leaves with a souvenir.', 10, 0, 20, 2),
  ('landmark', 'tours', 'Evening tours', 'Opens the doors after hours.', 13, 25, 0, 3),
  ('landmark', 'light', 'Light show', 'A nightly show doubles the crowds.', 17, 35, 0, 4),
  ('station', 'gates', 'Contactless gates', 'Smoother exits, more retail spend.', 5, 0, 10, 1),
  ('station', 'kiosk', 'Coffee kiosk', 'Commuters grab a cup on the way through.', 8, 15, 10, 2),
  ('station', 'racks', 'Bike racks', 'More people start and end their trip here.', 10, 15, 0, 3),
  ('station', 'ads', 'Departure board ads', 'Every waiting passenger sees the ads.', 14, 0, 25, 4);
on conflict (category, upgrade_id) do nothing;
