import { CITY_ID } from './city';
import { GameError } from './errors';
import type { SignUpResult } from './gameApi';
import {
  DEBT_LIMIT,
  FULL_TENTHS,
  UPGRADE_MIN_TENTHS,
  cashCap,
  countedVenues,
  holdingOf,
  levelFor,
  ownerTenths,
  sellToBankQuote,
  shareCost,
  statsWithUpgrades,
  upgradeCost,
} from './rules';
import { findUpgrade } from './upgrades';
import type {
  CityState,
  Sale,
  Venue,
} from './types';
import {
  STORAGE_KEY,
  defaultStorage,
  RESERVED_NAMES,
  emptyState,
} from './demoCore';
import type {
  StorageLike,
  DemoOptions,
  DemoPlayer,
  DemoState,
} from './demoCore';

export abstract class DemoBackendBase {
  mode = 'demo' as const;
  protected state: DemoState;
  protected listeners = new Set<() => void>();
  protected storage: StorageLike;
  protected random: () => number;

  constructor(options: DemoOptions = {}) {
    this.storage = options.storage ?? defaultStorage();
    this.random = options.random ?? Math.random;
    this.state = this.load();
  }

  protected load(): DemoState {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (parsed && parsed.day >= 1 && Array.isArray(parsed.venues) && parsed.venues.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Ignore broken storage and start fresh.
    }
    const fresh = emptyState();
    this.persist(fresh);
    return fresh;
  }

  protected persist(state: DemoState) {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Private mode or full storage: the game still works for this page view.
    }
  }

  protected save() {
    this.persist(this.state);
    for (const listener of this.listeners) listener();
  }

  protected me(): DemoPlayer {
    const me = this.state.players.find((p) => p.id === this.state.meId);
    if (!me) throw new GameError('not_authenticated');
    return me;
  }

  protected player(id: string): DemoPlayer {
    const player = this.state.players.find((p) => p.id === id);
    if (!player) throw new GameError('not_authenticated');
    return player;
  }

  protected venue(id: string): Venue {
    const venue = this.state.venues.find((v) => v.id === id);
    if (!venue) throw new GameError('venue_not_found');
    return venue;
  }

  protected refreshLevel(player: DemoPlayer) {
    if (player.kind === 'world') return;
    player.level = levelFor(countedVenues(this.state.holdings, player.id));
  }

  /** Add money for a positive inflow, capped at the player's cash cap. Losses are not capped. */
  protected credit(player: DemoPlayer, amount: number) {
    if (amount <= 0) {
      player.cash += amount;
      return;
    }
    const room = Math.max(0, cashCap(player.level) - player.cash);
    player.cash += Math.min(amount, room);
  }

  protected addHolding(venueId: string, playerId: string, tenths: number) {
    const existing = this.state.holdings.find((h) => h.venueId === venueId && h.playerId === playerId);
    if (existing) existing.tenths += tenths;
    else this.state.holdings.push({ venueId, playerId, tenths });
  }

  protected removeHolding(venueId: string, playerId: string, tenths: number) {
    const index = this.state.holdings.findIndex((h) => h.venueId === venueId && h.playerId === playerId);
    if (index < 0) return;
    const holding = this.state.holdings[index];
    holding.tenths -= tenths;
    if (holding.tenths <= 0) this.state.holdings.splice(index, 1);
  }

  protected recordSale(sale: Omit<Sale, 'id' | 'createdAt'>, createdAt: string = new Date().toISOString()) {
    this.state.sales.unshift({ ...sale, id: this.state.nextId++, createdAt });
    if (this.state.sales.length > 40) this.state.sales.length = 40;
  }

  protected requireTenths(tenths: number) {
    if (!Number.isInteger(tenths) || tenths < 1 || tenths > FULL_TENTHS) throw new GameError('invalid_tenths');
  }

  protected requirePrice(price: number) {
    if (!Number.isInteger(price) || price < 1) throw new GameError('invalid_price');
  }

  // You may spend into the overdraft, but never below the debt limit. Once cash is negative you cannot spend at all.
  protected checkCanSpend(player: DemoPlayer, amount: number) {
    if (player.cash < 0) throw new GameError('in_debt');
    if (player.cash - amount < -DEBT_LIMIT) throw new GameError('not_enough_cash');
  }

  async currentPlayerId(): Promise<string | null> {
    return this.state.meId;
  }

  async signUp(displayName: string, _email: string, _password: string): Promise<SignUpResult> {
    await this.signIn(displayName, _email, _password);
    return { needsConfirmation: false };
  }

  async signIn(displayName: string, _email: string, _password: string): Promise<void> {
    const name = displayName.trim().replace(/\s+/g, ' ');
    if (!name) throw new GameError('name_required');
    if (RESERVED_NAMES.has(name.toLowerCase())) throw new GameError('demo_name_taken');
    let player = this.state.players.find((p) => p.kind === 'local' && p.name.toLowerCase() === name.toLowerCase());
    if (!player) {
      const base = `p-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'player'}`;
      let id = base;
      let n = 2;
      while (this.state.players.some((p) => p.id === id)) id = `${base}-${n++}`;
      player = {
        id,
        name,
        kind: 'local',
        city: CITY_ID,
        cash: 10000,
        level: 1,
        createdAt: new Date().toISOString(),
      };
      this.state.players.push(player);
      this.state.meId = id;
      this.save();
      return;
    }
    this.state.meId = player.id;
    this.save();
  }

  async signOut(): Promise<void> {
    this.state.meId = null;
    this.save();
  }

  async fetchCity(): Promise<CityState> {
    const s = this.state;
    return {
      day: s.day,
      lastTickAt: s.lastTickAt,
      meId: s.meId,
      players: s.players
        .map(({ kind: _kind, ...player }) => player)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
      venues: [...s.venues].sort((a, b) => a.id.localeCompare(b.id)),
      holdings: s.holdings.map((h) => ({ ...h })),
      upgrades: s.upgrades.map((u) => ({ ...u })),
      listings: [...s.listings].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id),
      offers: [...s.offers].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id),
      sales: [...s.sales].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).slice(0, 25),
      ticks: [...s.ticks].sort((a, b) => b.day - a.day),
    };
  }

  async buyShares(venueId: string, tenths: number): Promise<void> {
    const me = this.me();
    const venue = this.venue(venueId);
    this.requireTenths(tenths);
    const available = FULL_TENTHS - ownerTenths(this.state.holdings, venueId);
    if (available <= 0) throw new GameError('venue_fully_owned');
    if (tenths > available) throw new GameError('not_enough_shares_available');
    const cost = shareCost(venue.price, tenths);
    this.checkCanSpend(me, cost);
    me.cash -= cost;
    this.addHolding(venueId, me.id, tenths);
    this.recordSale({ venueId, sellerId: null, buyerId: me.id, tenths, price: cost, tax: 0, kind: 'bank_buy' });
    this.refreshLevel(me);
    this.save();
  }

  async sellShares(venueId: string, tenths: number): Promise<void> {
    const me = this.me();
    const venue = this.venue(venueId);
    this.requireTenths(tenths);
    if (holdingOf(this.state.holdings, venueId, me.id) < tenths) throw new GameError('not_enough_shares');
    const quote = sellToBankQuote(venue.price, tenths);
    this.removeHolding(venueId, me.id, tenths);
    this.credit(me, quote.proceeds);
    this.recordSale({
      venueId,
      sellerId: me.id,
      buyerId: null,
      tenths,
      price: quote.proceeds,
      tax: quote.tax,
      kind: 'bank_sell',
    });
    this.refreshLevel(me);
    this.save();
  }

  async buyUpgrade(venueId: string, upgradeId: string): Promise<void> {
    const me = this.me();
    const venue = this.venue(venueId);
    const def = findUpgrade(venue.category, upgradeId);
    if (!def) throw new GameError('upgrade_not_found');
    if (this.state.upgrades.some((u) => u.venueId === venueId && u.upgradeId === upgradeId)) {
      throw new GameError('upgrade_already_bought');
    }
    if (holdingOf(this.state.holdings, venueId, me.id) < UPGRADE_MIN_TENTHS) throw new GameError('need_quarter_share');
    const cost = upgradeCost(venue, def);
    this.checkCanSpend(me, cost);
    me.cash -= cost;
    this.state.upgrades.push({ venueId, upgradeId, boughtBy: me.id, boughtAt: new Date().toISOString() });
    const stats = statsWithUpgrades(
      venue,
      this.state.upgrades.filter((u) => u.venueId === venueId).map((u) => u.upgradeId),
    );
    venue.visitors = stats.visitors;
    venue.rentPerVisitor = stats.rentPerVisitor;
    this.save();
  }
}
