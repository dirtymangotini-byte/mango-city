-- Mango City 4/5: offers and marketplace listings (player-to-player, tax free).

-- Cash offer from the signed-in buyer to one owner for some of their shares.
-- The money is not locked here; it is checked again when the seller accepts.
create or replace function public.make_offer(p_venue_id text, p_seller_id uuid, p_tenths int, p_price bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_cash bigint;
  v_held int;
begin
  if p_tenths is null or p_tenths < 1 or p_tenths > 1000 then
    raise exception 'invalid_tenths';
  end if;
  if p_price is null or p_price < 1 then
    raise exception 'invalid_price';
  end if;
  if p_seller_id = v_uid then
    raise exception 'own_offer';
  end if;
  if not exists (select 1 from public.venues where id = p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  perform public.lock_players(v_uid, p_seller_id);
  select cash into v_cash from public.players where id = v_uid;
  if v_cash < 0 then
    raise exception 'in_debt';
  end if;
  if v_cash - p_price < -5000 then
    raise exception 'not_enough_cash';
  end if;
  select coalesce(tenths, 0) into v_held from public.holdings where venue_id = p_venue_id and player_id = p_seller_id;
  if v_held < p_tenths then
    raise exception 'seller_not_enough_shares';
  end if;
  insert into public.offers (venue_id, buyer_id, seller_id, tenths, price)
  values (p_venue_id, v_uid, p_seller_id, p_tenths, p_price);
end;
$$;

-- The seller accepts or refuses a pending offer. Accepted offers transfer shares at the offer price, tax free.
create or replace function public.respond_offer(p_offer_id bigint, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_offer public.offers%rowtype;
  v_held int;
  v_cash bigint;
begin
  select * into v_offer from public.offers where id = p_offer_id for update;
  if not found then
    raise exception 'offer_not_found';
  end if;
  if v_offer.status <> 'pending' then
    raise exception 'offer_not_pending';
  end if;
  if v_offer.seller_id <> v_uid then
    raise exception 'not_your_offer';
  end if;
  if not p_accept then
    update public.offers set status = 'refused', resolved_at = now() where id = p_offer_id;
    return;
  end if;
  if not exists (select 1 from public.venues where id = v_offer.venue_id) then
    raise exception 'venue_not_found';
  end if;
  perform public.lock_players(v_offer.buyer_id, v_offer.seller_id);
  select coalesce(tenths, 0) into v_held from public.holdings where venue_id = v_offer.venue_id and player_id = v_uid;
  if v_held < v_offer.tenths then
    raise exception 'seller_not_enough_shares';
  end if;
  select cash into v_cash from public.players where id = v_offer.buyer_id;
  if v_cash < 0 or v_cash - v_offer.price < -5000 then
    raise exception 'buyer_cannot_pay';
  end if;
  if v_held = v_offer.tenths then
    delete from public.holdings where venue_id = v_offer.venue_id and player_id = v_uid;
  else
    update public.holdings set tenths = tenths - v_offer.tenths where venue_id = v_offer.venue_id and player_id = v_uid;
  end if;
  insert into public.holdings (venue_id, player_id, tenths)
  values (v_offer.venue_id, v_offer.buyer_id, v_offer.tenths)
  on conflict (venue_id, player_id)
  do update set tenths = public.holdings.tenths + excluded.tenths;
  update public.players set cash = cash - v_offer.price where id = v_offer.buyer_id;
  perform public.credit_player(v_uid, v_offer.price);
  update public.offers set status = 'accepted', resolved_at = now() where id = p_offer_id;
  insert into public.sales (venue_id, seller_id, buyer_id, tenths, price, tax, kind)
  values (v_offer.venue_id, v_uid, v_offer.buyer_id, v_offer.tenths, v_offer.price, 0, 'offer');
  perform public.refresh_level(v_offer.buyer_id);
  perform public.refresh_level(v_uid);
end;
$$;

-- The buyer withdraws a pending offer.
create or replace function public.cancel_offer(p_offer_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_offer public.offers%rowtype;
begin
  select * into v_offer from public.offers where id = p_offer_id for update;
  if not found then
    raise exception 'offer_not_found';
  end if;
  if v_offer.status <> 'pending' then
    raise exception 'offer_not_pending';
  end if;
  if v_offer.buyer_id <> v_uid then
    raise exception 'not_your_offer';
  end if;
  update public.offers set status = 'withdrawn', resolved_at = now() where id = p_offer_id;
end;
$$;

-- List p_tenths of a venue for sale at your ask price. Any other player can buy it; no tax.
create or replace function public.create_listing(p_venue_id text, p_tenths int, p_ask_price bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_held int;
begin
  if p_tenths is null or p_tenths < 1 or p_tenths > 1000 then
    raise exception 'invalid_tenths';
  end if;
  if p_ask_price is null or p_ask_price < 1 then
    raise exception 'invalid_price';
  end if;
  if not exists (select 1 from public.venues where id = p_venue_id) then
    raise exception 'venue_not_found';
  end if;
  select coalesce(tenths, 0) into v_held from public.holdings where venue_id = p_venue_id and player_id = v_uid;
  if v_held < p_tenths then
    raise exception 'not_enough_shares';
  end if;
  insert into public.listings (venue_id, seller_id, tenths, ask_price)
  values (p_venue_id, v_uid, p_tenths, p_ask_price);
end;
$$;

create or replace function public.cancel_listing(p_listing_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_listing public.listings%rowtype;
begin
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then
    raise exception 'listing_not_found';
  end if;
  if v_listing.status <> 'open' then
    raise exception 'listing_closed';
  end if;
  if v_listing.seller_id <> v_uid then
    raise exception 'not_your_listing';
  end if;
  update public.listings set status = 'cancelled', resolved_at = now() where id = p_listing_id;
end;
$$;

-- Buy an open listing at the seller's ask price. No tax.
create or replace function public.buy_listing(p_listing_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.require_player();
  v_listing public.listings%rowtype;
  v_held int;
  v_cash bigint;
begin
  select * into v_listing from public.listings where id = p_listing_id for update;
  if not found then
    raise exception 'listing_not_found';
  end if;
  if v_listing.status <> 'open' then
    raise exception 'listing_closed';
  end if;
  if v_listing.seller_id = v_uid then
    raise exception 'own_listing';
  end if;
  if not exists (select 1 from public.venues where id = v_listing.venue_id) then
    raise exception 'venue_not_found';
  end if;
  perform public.lock_players(v_listing.seller_id, v_uid);
  select coalesce(tenths, 0) into v_held from public.holdings where venue_id = v_listing.venue_id and player_id = v_listing.seller_id;
  if v_held < v_listing.tenths then
    raise exception 'seller_not_enough_shares';
  end if;
  select cash into v_cash from public.players where id = v_uid;
  if v_cash < 0 then
    raise exception 'in_debt';
  end if;
  if v_cash - v_listing.ask_price < -5000 then
    raise exception 'not_enough_cash';
  end if;
  if v_held = v_listing.tenths then
    delete from public.holdings where venue_id = v_listing.venue_id and player_id = v_listing.seller_id;
  else
    update public.holdings set tenths = tenths - v_listing.tenths where venue_id = v_listing.venue_id and player_id = v_listing.seller_id;
  end if;
  insert into public.holdings (venue_id, player_id, tenths)
  values (v_listing.venue_id, v_uid, v_listing.tenths)
  on conflict (venue_id, player_id)
  do update set tenths = public.holdings.tenths + excluded.tenths;
  update public.players set cash = cash - v_listing.ask_price where id = v_uid;
  perform public.credit_player(v_listing.seller_id, v_listing.ask_price);
  update public.listings set status = 'sold', buyer_id = v_uid, resolved_at = now() where id = p_listing_id;
  insert into public.sales (venue_id, seller_id, buyer_id, tenths, price, tax, kind)
  values (v_listing.venue_id, v_listing.seller_id, v_uid, v_listing.tenths, v_listing.ask_price, 0, 'listing');
  perform public.refresh_level(v_uid);
  perform public.refresh_level(v_listing.seller_id);
end;
$$;

-- ---------------------------------------------------------------------------
