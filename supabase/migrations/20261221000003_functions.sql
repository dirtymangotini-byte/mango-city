-- Mango City 3/5: guards, helpers and the bank functions (buy, sell, upgrade).

-- Guards: total holdings of a venue can never pass 100% (1000 tenths)
-- ---------------------------------------------------------------------------

create or replace function public.check_holdings_total()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_others int;
begin
  select coalesce(sum(tenths), 0) into v_others
  from public.holdings
  where venue_id = new.venue_id and player_id <> new.player_id;
  if v_others + new.tenths > 1000 then
    raise exception 'not_enough_shares_available';
  end if;
  return new;
end;
$$;

drop trigger if exists holdings_total_guard on public.holdings;
create trigger holdings_total_guard
before insert or update on public.holdings
for each row execute function public.check_holdings_total();

-- Create a player row for every new auth user. The display name comes from
-- sign-up metadata (options.data.display_name); falls back to the email name.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.players (id, display_name)
  values (
    new.id,
    left(
      coalesce(
        nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'Landlord'
      ),
      40
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Internal helpers (not callable by clients)
-- ---------------------------------------------------------------------------

-- Level from counted venues (venues where the player holds at least 5%):
-- largest n with n(n-1)/2 <= venues. Thresholds: 1, 3, 6, 10, 15, 21, ...
create or replace function public.level_for(p_venues int)
returns int
language sql
immutable
as $$
  select greatest(1, floor((1 + sqrt(1 + 8 * greatest(p_venues, 0))) / 2)::int);
$$;

-- Cash cap: GBP 10,000 at level 1, plus GBP 10,000 per extra level.
create or replace function public.cash_cap(p_level int)
returns bigint
language sql
immutable
as $$
  select 10000::bigint + (greatest(p_level, 1) - 1) * 10000::bigint;
$$;

-- Cost of p_tenths of a venue at p_price, rounded to the nearest pound.
create or replace function public.share_cost(p_price bigint, p_tenths int)
returns bigint
language sql
immutable
as $$
  select round(p_price * p_tenths / 1000.0)::bigint;
$$;

-- The signed-in user, who must have a players row.
create or replace function public.require_player()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if not exists (select 1 from public.players where id = v_uid) then
    raise exception 'not_authenticated';
  end if;
  return v_uid;
end;
$$;

-- Lock two player rows in a fixed order (by id) so transfers cannot deadlock.
create or replace function public.lock_players(p_a uuid, p_b uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform id from public.players where id in (p_a, p_b) order by id for update;
end;
$$;

-- Recompute a player's level from the venues they hold (5% or more each).
create or replace function public.refresh_level(p_player uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if p_player is null then
    return;
  end if;
  select count(*) into v_count from public.holdings where player_id = p_player and tenths >= 50;
  update public.players set level = public.level_for(v_count) where id = p_player;
end;
$$;

-- Add money to a player. Positive inflows stop at the cash cap; losses are not capped.
create or replace function public.credit_player(p_player uuid, p_amount bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cash bigint;
  v_level int;
begin
  if p_amount <= 0 then
    update public.players set cash = cash + p_amount where id = p_player;
    return;
  end if;
  select cash, level into v_cash, v_level from public.players where id = p_player for update;
  update public.players
  set cash = cash + least(p_amount, greatest(0, public.cash_cap(v_level) - v_cash))
  where id = p_player;
end;
$$;

-- ---------------------------------------------------------------------------
-- Game functions callable by signed-in players
-- ---------------------------------------------------------------------------

-- Makes sure the signed-in user has a players row (the sign-up trigger normally
-- does this). Safe to call on every sign-in.
create or replace function public.ensure_player(p_display_name text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;
  if exists (select 1 from public.players where id = v_uid) then
    return;
  end if;
  insert into public.players (id, display_name)
  values (v_uid, left(coalesce(nullif(trim(p_display_name), ''), 'Landlord'), 40))
  on conflict (id) do nothing;
end;
$$;

-- Buy p_tenths (0.1%..100%) of a venue from the bank at the current price.
create or replace function public.buy_shares(p_venue_id text, p_tenths int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_venue public.venues%rowtype;
  v_available int;
  v_cost bigint;
  v_cash bigint;
begin
  if p_tenths is null or p_tenths < 1 or p_tenths > 1000 then
    raise exception 'invalid_tenths';
  end if;
  select * into v_venue from public.venues where id = p_venue_id for update;
  if not found then
    raise exception 'venue_not_found';
  end if;
  select cash into v_cash from public.players where id = v_uid for update;
  select coalesce(sum(tenths), 0) into v_available from public.holdings where venue_id = p_venue_id;
  v_available := 1000 - v_available;
  if v_available <= 0 then
    raise exception 'venue_fully_owned';
  end if;
  if p_tenths > v_available then
    raise exception 'not_enough_shares_available';
  end if;
  v_cost := public.share_cost(v_venue.price, p_tenths);
  if v_cash < 0 then
    raise exception 'in_debt';
  end if;
  -- Spending may use the overdraft, but never past the GBP 5,000 debt limit.
  if v_cash - v_cost < -5000 then
    raise exception 'not_enough_cash';
  end if;
  update public.players set cash = cash - v_cost where id = v_uid;
  insert into public.holdings (venue_id, player_id, tenths)
  values (p_venue_id, v_uid, p_tenths)
  on conflict (venue_id, player_id)
  do update set tenths = public.holdings.tenths + excluded.tenths;
  insert into public.sales (venue_id, seller_id, buyer_id, tenths, price, tax, kind)
  values (p_venue_id, null, v_uid, p_tenths, v_cost, 0, 'bank_buy');
  perform public.refresh_level(v_uid);
end;
$$;

-- Sell p_tenths back to the bank. The bank keeps 20% tax; sale proceeds stop at the cash cap.
create or replace function public.sell_shares(p_venue_id text, p_tenths int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_venue public.venues%rowtype;
  v_held int;
  v_gross bigint;
  v_tax bigint;
  v_net bigint;
begin
  if p_tenths is null or p_tenths < 1 or p_tenths > 1000 then
    raise exception 'invalid_tenths';
  end if;
  select * into v_venue from public.venues where id = p_venue_id for update;
  if not found then
    raise exception 'venue_not_found';
  end if;
  select tenths into v_held from public.holdings where venue_id = p_venue_id and player_id = v_uid for update;
  if coalesce(v_held, 0) < p_tenths then
    raise exception 'not_enough_shares';
  end if;
  v_gross := public.share_cost(v_venue.price, p_tenths);
  v_tax := round(v_gross * 0.2)::bigint;
  v_net := v_gross - v_tax;
  if v_held = p_tenths then
    delete from public.holdings where venue_id = p_venue_id and player_id = v_uid;
  else
    update public.holdings set tenths = tenths - p_tenths where venue_id = p_venue_id and player_id = v_uid;
  end if;
  perform public.credit_player(v_uid, v_net);
  insert into public.sales (venue_id, seller_id, buyer_id, tenths, price, tax, kind)
  values (p_venue_id, v_uid, null, p_tenths, v_net, v_tax, 'bank_sell');
  perform public.refresh_level(v_uid);
end;
$$;

-- Buy an upgrade for a venue you hold at least 25% of. All owners benefit.
create or replace function public.buy_upgrade(p_venue_id text, p_upgrade_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_venue public.venues%rowtype;
  v_def public.upgrade_defs%rowtype;
  v_held int;
  v_cost bigint;
  v_cash bigint;
  v_visitors_pct int;
  v_rent_pct int;
begin
  select * into v_venue from public.venues where id = p_venue_id for update;
  if not found then
    raise exception 'venue_not_found';
  end if;
  select * into v_def from public.upgrade_defs where category = v_venue.category and upgrade_id = p_upgrade_id;
  if not found then
    raise exception 'upgrade_not_found';
  end if;
  if exists (select 1 from public.venue_upgrades where venue_id = p_venue_id and upgrade_id = p_upgrade_id) then
    raise exception 'upgrade_already_bought';
  end if;
  select coalesce(tenths, 0) into v_held from public.holdings where venue_id = p_venue_id and player_id = v_uid;
  if v_held < 250 then
    raise exception 'need_quarter_share';
  end if;
  v_cost := round(v_venue.base_price * v_def.cost_pct / 100.0)::bigint;
  select cash into v_cash from public.players where id = v_uid for update;
  if v_cash < 0 then
    raise exception 'in_debt';
  end if;
  -- Spending may use the overdraft, but never past the GBP 5,000 debt limit.
  if v_cash - v_cost < -5000 then
    raise exception 'not_enough_cash';
  end if;
  update public.players set cash = cash - v_cost where id = v_uid;
  insert into public.venue_upgrades (venue_id, upgrade_id, category, bought_by)
  values (p_venue_id, p_upgrade_id, v_venue.category, v_uid);
  select coalesce(sum(d.visitors_pct), 0), coalesce(sum(d.rent_pct), 0)
    into v_visitors_pct, v_rent_pct
    from public.venue_upgrades u
    join public.upgrade_defs d on d.category = u.category and d.upgrade_id = u.upgrade_id
    where u.venue_id = p_venue_id;
  update public.venues
  set visitors = greatest(1, round(base_visitors * (1 + v_visitors_pct / 100.0))),
      rent_per_visitor = greatest(1, round(base_rent_per_visitor * (1 + v_rent_pct / 100.0)))
  where id = p_venue_id;
end;
$$;
