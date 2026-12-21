import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { GameError } from './errors';
import type { GameApi, SignUpResult } from './gameApi';
import type {
  CityState,
  Holding,
  Listing,
  ListingStatus,
  Offer,
  OfferStatus,
  Player,
  Sale,
  SaleKind,
  TickRecord,
  Venue,
  VenueUpgrade,
} from './types';

const LIVE_TABLES = ['world', 'players', 'venues', 'holdings', 'venue_upgrades', 'listings', 'offers', 'sales', 'ticks'];

interface WorldRow {
  day: number;
  last_tick_at: string | null;
}
interface PlayerRow {
  id: string;
  display_name: string;
  city: string;
  cash: number;
  level: number;
  created_at: string;
}
interface VenueRow {
  id: string;
  name: string;
  category: Venue['category'];
  area: string;
  lat: number;
  lon: number;
  price: number;
  visitors: number;
  rent_per_visitor: number;
  base_visitors: number;
  base_rent_per_visitor: number;
  base_price: number;
  daily_cost: number;
}
interface HoldingRow {
  venue_id: string;
  player_id: string;
  tenths: number;
}
interface UpgradeRow {
  venue_id: string;
  upgrade_id: string;
  bought_by: string | null;
  bought_at: string;
}
interface ListingRow {
  id: number;
  venue_id: string;
  seller_id: string;
  tenths: number;
  ask_price: number;
  status: ListingStatus;
  buyer_id: string | null;
  created_at: string;
  resolved_at: string | null;
}
interface OfferRow {
  id: number;
  venue_id: string;
  buyer_id: string;
  seller_id: string;
  tenths: number;
  price: number;
  status: OfferStatus;
  created_at: string;
  resolved_at: string | null;
}
interface SaleRow {
  id: number;
  venue_id: string;
  seller_id: string | null;
  buyer_id: string | null;
  tenths: number;
  price: number;
  tax: number;
  kind: SaleKind;
  created_at: string;
}
interface TickRow {
  day: number;
  ticked_at: string;
  rent_paid: number;
  costs_paid: number;
  properties_repriced: number;
  bankruptcies: number;
}

function fail(error: { message?: string } | null): never {
  const message = (error?.message ?? 'unknown_error').trim();
  // Database functions raise GameError codes as their message ("not_enough_cash", ...).
  const code = message.split(/\s+/)[0] ?? 'unknown_error';
  throw new GameError(code, message);
}

export class SupabaseBackend implements GameApi {
  mode = 'live' as const;
  private client: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey);
  }

  async currentPlayerId(): Promise<string | null> {
    const { data, error } = await this.client.auth.getSession();
    if (error) fail(error);
    return data.session?.user.id ?? null;
  }

  async signUp(displayName: string, email: string, password: string): Promise<SignUpResult> {
    const name = displayName.trim().replace(/\s+/g, ' ');
    if (!name) throw new GameError('name_required');
    const { data, error } = await this.client.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { display_name: name } },
    });
    if (error) throw new GameError(error.message);
    if (data.session) {
      // Signed in straight away: make sure the player row exists (the DB trigger normally makes it).
      await this.ensurePlayerRow(name);
      return { needsConfirmation: false };
    }
    // Email confirmation is on: the player row is created by the trigger, or on first sign-in.
    return { needsConfirmation: true };
  }

  async signIn(displayName: string, email: string, password: string): Promise<void> {
    const { error } = await this.client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new GameError(error.message);
    await this.ensurePlayerRow(displayName.trim().replace(/\s+/g, ' '));
  }

  /**
   * The SQL trigger creates the player row on sign-up. This RPC covers accounts
   * made before the trigger existed, or a missing display name.
   */
  private async ensurePlayerRow(displayName: string) {
    const { error } = await this.client.rpc('ensure_player', { p_display_name: displayName || null });
    if (error) fail(error);
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
  }

  async fetchCity(): Promise<CityState> {
    const meId = await this.currentPlayerId();
    const [
      worldResult,
      playersResult,
      venuesResult,
      holdingsResult,
      upgradesResult,
      listingsResult,
      offersResult,
      salesResult,
      ticksResult,
    ] = await Promise.all([
      this.client.from('world').select('day,last_tick_at').eq('id', 1).single(),
      this.client.from('players').select('id,display_name,city,cash,level,created_at').order('created_at', { ascending: true }),
      this.client.from('venues').select('*').order('id', { ascending: true }),
      this.client.from('holdings').select('venue_id,player_id,tenths'),
      this.client.from('venue_upgrades').select('venue_id,upgrade_id,bought_by,bought_at'),
      this.client.from('listings').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(150),
      this.client.from('offers').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(150),
      this.client.from('sales').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(25),
      this.client.from('ticks').select('*').order('day', { ascending: false }).limit(8),
    ]);

    for (const result of [worldResult, playersResult, venuesResult, holdingsResult, upgradesResult, listingsResult, offersResult, salesResult, ticksResult]) {
      if (result.error) fail(result.error);
    }

    const world = worldResult.data as WorldRow;
    const players: Player[] = ((playersResult.data ?? []) as PlayerRow[]).map((row) => ({
      id: row.id,
      name: row.display_name,
      city: row.city,
      cash: row.cash,
      level: row.level,
      createdAt: row.created_at,
    }));
    const venues: Venue[] = ((venuesResult.data ?? []) as VenueRow[]).map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      area: row.area,
      lat: row.lat,
      lon: row.lon,
      price: row.price,
      visitors: row.visitors,
      rentPerVisitor: row.rent_per_visitor,
      baseVisitors: row.base_visitors,
      baseRentPerVisitor: row.base_rent_per_visitor,
      basePrice: row.base_price,
      dailyCost: row.daily_cost,
    }));
    const holdings: Holding[] = ((holdingsResult.data ?? []) as HoldingRow[]).map((row) => ({
      venueId: row.venue_id,
      playerId: row.player_id,
      tenths: row.tenths,
    }));
    const upgrades: VenueUpgrade[] = ((upgradesResult.data ?? []) as UpgradeRow[]).map((row) => ({
      venueId: row.venue_id,
      upgradeId: row.upgrade_id,
      boughtBy: row.bought_by,
      boughtAt: row.bought_at,
    }));
    const listings: Listing[] = ((listingsResult.data ?? []) as ListingRow[]).map((row) => ({
      id: row.id,
      venueId: row.venue_id,
      sellerId: row.seller_id,
      tenths: row.tenths,
      askPrice: row.ask_price,
      status: row.status,
      buyerId: row.buyer_id,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
    }));
    const offers: Offer[] = ((offersResult.data ?? []) as OfferRow[]).map((row) => ({
      id: row.id,
      venueId: row.venue_id,
      buyerId: row.buyer_id,
      sellerId: row.seller_id,
      tenths: row.tenths,
      price: row.price,
      status: row.status,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
    }));
    const sales: Sale[] = ((salesResult.data ?? []) as SaleRow[]).map((row) => ({
      id: row.id,
      venueId: row.venue_id,
      sellerId: row.seller_id,
      buyerId: row.buyer_id,
      tenths: row.tenths,
      price: row.price,
      tax: row.tax,
      kind: row.kind,
      createdAt: row.created_at,
    }));
    const ticks: TickRecord[] = ((ticksResult.data ?? []) as TickRow[]).map((row) => ({
      day: row.day,
      tickedAt: row.ticked_at,
      summary: {
        rentPaid: row.rent_paid,
        costsPaid: row.costs_paid,
        propertiesRepriced: row.properties_repriced,
        bankruptcies: row.bankruptcies,
      },
    }));

    return { day: world.day, lastTickAt: world.last_tick_at, meId, players, venues, holdings, upgrades, listings, offers, sales, ticks };
  }

  private async rpc(name: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.client.rpc(name, args);
    if (error) fail(error);
  }

  async buyShares(venueId: string, tenths: number): Promise<void> {
    await this.rpc('buy_shares', { p_venue_id: venueId, p_tenths: tenths });
  }

  async sellShares(venueId: string, tenths: number): Promise<void> {
    await this.rpc('sell_shares', { p_venue_id: venueId, p_tenths: tenths });
  }

  async buyUpgrade(venueId: string, upgradeId: string): Promise<void> {
    await this.rpc('buy_upgrade', { p_venue_id: venueId, p_upgrade_id: upgradeId });
  }

  async makeOffer(venueId: string, sellerId: string, tenths: number, price: number): Promise<void> {
    await this.rpc('make_offer', { p_venue_id: venueId, p_seller_id: sellerId, p_tenths: tenths, p_price: price });
  }

  async respondOffer(offerId: number, accept: boolean): Promise<void> {
    await this.rpc('respond_offer', { p_offer_id: offerId, p_accept: accept });
  }

  async cancelOffer(offerId: number): Promise<void> {
    await this.rpc('cancel_offer', { p_offer_id: offerId });
  }

  async createListing(venueId: string, tenths: number, askPrice: number): Promise<void> {
    await this.rpc('create_listing', { p_venue_id: venueId, p_tenths: tenths, p_ask_price: askPrice });
  }

  async cancelListing(listingId: number): Promise<void> {
    await this.rpc('cancel_listing', { p_listing_id: listingId });
  }

  async buyListing(listingId: number): Promise<void> {
    await this.rpc('buy_listing', { p_listing_id: listingId });
  }

  async runTick(): Promise<void> {
    // The daily tick runs on the server (see scripts/tick.mjs). There is nothing to do in the browser.
  }

  subscribe(onChange: () => void): () => void {
    const channel = this.client.channel('mango-city-live');
    for (const table of LIVE_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => onChange());
    }
    channel.subscribe();
    return () => {
      void this.client.removeChannel(channel);
    };
  }

  onAuthChange(onChange: () => void): () => void {
    const { data } = this.client.auth.onAuthStateChange(() => onChange());
    return () => data.subscription.unsubscribe();
  }
}
