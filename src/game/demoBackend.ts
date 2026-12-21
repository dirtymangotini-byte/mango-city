import { PROPERTY_DEFS } from './city';
import { GameError } from './errors';
import type { GameApi, SignUpResult } from './gameApi';
import { STARTING_CASH, driftPrice, rentBounds } from './rules';
import type { CityState, Player, Property, TickRecord } from './types';

export const DEMO_STORAGE_KEY = 'mango-city-demo-v2';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface DemoPlayer extends Player {
  rival: boolean;
}

interface DemoProperty {
  id: number;
  price: number;
  rent: number;
  ownerId: string | null;
  pendingRent: number;
}

interface DemoState {
  day: number;
  lastTickAt: string | null;
  meId: string | null;
  players: DemoPlayer[];
  properties: DemoProperty[];
  ticks: TickRecord[];
}

export interface DemoOptions {
  storage?: StorageLike | null;
  now?: () => number;
  random?: () => number;
}

const DEF_BY_ID = new Map(PROPERTY_DEFS.map((def) => [def.id, def]));

const SEED_OWNERS: Record<number, string> = {
  1: 'rival-rita', 10: 'rival-rita', 15: 'rival-rita', 23: 'rival-rita', 28: 'rival-rita',
  4: 'rival-dev', 7: 'rival-dev', 14: 'rival-dev', 21: 'rival-dev',
  5: 'rival-nora', 12: 'rival-nora', 19: 'rival-nora', 27: 'rival-nora',
};

/** Prices that already drifted a little from the base price. */
const SEED_PRICES: Record<number, number> = {
  2: 2240, 3: 1870, 6: 3250, 8: 2310, 9: 2010, 11: 3790, 13: 2090, 16: 2940, 17: 2710,
  18: 2210, 20: 2880, 22: 3140, 24: 4180, 25: 4450, 26: 3680, 29: 2620, 30: 2290,
  1: 2710, 10: 2820, 15: 3490, 23: 3560, 28: 4880,
  4: 2410, 7: 3050, 14: 1660, 21: 3950,
  5: 1810, 12: 2520, 19: 3340, 27: 4070,
};

/** Rivals already changed a few rents: one raised to the top, one cut low. */
const SEED_RENTS: Record<number, number> = { 15: 300, 28: 380, 14: 110 };

const SEED_DAY = 12;
const SEED_RENT_HISTORY = [2815, 2860, 2925, 2980];

export function seedDemoState(now: number = Date.now()): DemoState {
  const hour = 3600 * 1000;
  const players: DemoPlayer[] = [
    { id: 'rival-rita', name: 'Rita Ricci', cash: 8450, rival: true },
    { id: 'rival-dev', name: 'Dev Patel', cash: 5200, rival: true },
    { id: 'rival-nora', name: 'Nora Kim', cash: 11300, rival: true },
  ];

  const properties: DemoProperty[] = PROPERTY_DEFS.map((def) => {
    const ownerId = SEED_OWNERS[def.id] ?? null;
    const rent = SEED_RENTS[def.id] ?? def.baseRent;
    return {
      id: def.id,
      price: SEED_PRICES[def.id] ?? def.basePrice,
      rent,
      ownerId,
      pendingRent: ownerId ? rent : 0,
    };
  });

  const ticks: TickRecord[] = SEED_RENT_HISTORY.map((rentAdded, index) => {
    const day = SEED_DAY - (SEED_RENT_HISTORY.length - 1 - index);
    const hoursAgo = 5 + (SEED_DAY - day) * 24;
    return {
      day,
      tickedAt: new Date(now - hoursAgo * hour).toISOString(),
      summary: { rentAdded, propertiesRepriced: PROPERTY_DEFS.length },
    };
  }).reverse();

  return {
    day: SEED_DAY,
    lastTickAt: ticks[0]?.tickedAt ?? null,
    meId: null,
    players,
    properties,
    ticks,
  };
}

function randomId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

function normalizeName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 24);
}

function cloneState(state: DemoState): DemoState {
  return JSON.parse(JSON.stringify(state)) as DemoState;
}

/**
 * Demo backend: the same city and rules as the SQL backend, kept in browser storage.
 * Two tabs on the same browser stay in sync through `storage` events.
 */
export class DemoBackend implements GameApi {
  readonly mode = 'demo' as const;

  private readonly storage: StorageLike | null;
  private readonly now: () => number;
  private readonly random: () => number;
  private state: DemoState | null = null;
  private readonly changeListeners = new Set<() => void>();
  private readonly authListeners = new Set<() => void>();

  constructor(options: DemoOptions = {}) {
    if (options.storage !== undefined) {
      this.storage = options.storage;
    } else {
      try {
        this.storage = typeof localStorage !== 'undefined' ? localStorage : null;
      } catch {
        this.storage = null;
      }
    }
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? (() => Math.random());

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key !== DEMO_STORAGE_KEY) return;
        this.state = null;
        this.emitChange();
        this.emitAuth();
      });
    }
  }

  private read(): DemoState {
    if (this.state) return this.state;
    let loaded: DemoState | null = null;
    try {
      const raw = this.storage?.getItem(DEMO_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoState;
        if (parsed && typeof parsed.day === 'number' && Array.isArray(parsed.properties) && parsed.properties.length === PROPERTY_DEFS.length) {
          loaded = parsed;
        }
      }
    } catch {
      loaded = null;
    }
    this.state = loaded ?? seedDemoState(this.now());
    return this.state;
  }

  private write(state: DemoState): void {
    this.state = state;
    try {
      this.storage?.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage can be full or blocked (private mode). The game still works for this tab.
    }
  }

  private emitChange(): void {
    for (const listener of this.changeListeners) listener();
  }

  private emitAuth(): void {
    for (const listener of this.authListeners) listener();
  }

  private requirePlayer(state: DemoState): DemoPlayer {
    const me = state.players.find((p) => p.id === state.meId);
    if (!me) throw new GameError('not_authenticated');
    return me;
  }

  async currentPlayerId(): Promise<string | null> {
    return this.read().meId;
  }

  async signUp(displayName: string, _email: string, _password: string): Promise<SignUpResult> {
    await this.signIn(displayName, '', '');
    return { needsConfirmation: false };
  }

  async signIn(displayName: string, _email: string, _password: string): Promise<void> {
    const name = normalizeName(displayName);
    if (!name) throw new GameError('name_required', 'Enter a landlord name.');
    const state = this.read();

    const rival = state.players.find((p) => p.rival && p.name.toLowerCase() === name.toLowerCase());
    if (rival) throw new GameError('demo_name_taken');

    let player = state.players.find((p) => !p.rival && p.name.toLowerCase() === name.toLowerCase());
    if (!player) {
      player = { id: `local-${randomId()}`, name, cash: STARTING_CASH, rival: false };
      state.players.push(player);
    }
    state.meId = player.id;
    this.write(state);
    this.emitAuth();
    this.emitChange();
  }

  async signOut(): Promise<void> {
    const state = this.read();
    state.meId = null;
    this.write(state);
    this.emitAuth();
  }

  async fetchCity(): Promise<CityState> {
    const state = this.read();
    return {
      day: state.day,
      lastTickAt: state.lastTickAt,
      meId: state.meId,
      players: state.players.map(({ id, name, cash }) => ({ id, name, cash })),
      properties: state.properties.map((p) => {
        const def = DEF_BY_ID.get(p.id);
        if (!def) throw new Error(`Unknown property ${p.id}`);
        return {
          id: def.id,
          name: def.name,
          district: def.district,
          basePrice: def.basePrice,
          price: p.price,
          baseRent: def.baseRent,
          rent: p.rent,
          ownerId: p.ownerId,
          pendingRent: p.pendingRent,
        } satisfies Property;
      }),
      ticks: state.ticks.map((t) => ({ ...t, summary: { ...t.summary } })),
    };
  }

  async buy(propertyId: number): Promise<void> {
    const state = this.read();
    const me = this.requirePlayer(state);
    const prop = state.properties.find((p) => p.id === propertyId);
    if (!prop) throw new GameError('property_not_found');
    if (prop.ownerId) throw new GameError('property_already_owned');
    if (me.cash < prop.price) throw new GameError('not_enough_cash');

    const def = DEF_BY_ID.get(propertyId);
    if (!def) throw new GameError('property_not_found');
    me.cash -= prop.price;
    prop.ownerId = me.id;
    prop.pendingRent = 0;
    prop.rent = def.baseRent;
    this.write(state);
    this.emitChange();
  }

  async collectRent(propertyId: number): Promise<void> {
    const state = this.read();
    const me = this.requirePlayer(state);
    const prop = state.properties.find((p) => p.id === propertyId);
    if (!prop) throw new GameError('property_not_found');
    if (prop.ownerId !== me.id) throw new GameError('not_owner');
    if (prop.pendingRent <= 0) throw new GameError('nothing_to_collect');

    me.cash += prop.pendingRent;
    prop.pendingRent = 0;
    this.write(state);
    this.emitChange();
  }

  async setRent(propertyId: number, rent: number): Promise<void> {
    const state = this.read();
    const me = this.requirePlayer(state);
    const prop = state.properties.find((p) => p.id === propertyId);
    const def = DEF_BY_ID.get(propertyId);
    if (!prop || !def) throw new GameError('property_not_found');
    if (prop.ownerId !== me.id) throw new GameError('not_owner');

    const { min, max } = rentBounds(def.baseRent);
    if (!Number.isInteger(rent) || rent < min || rent > max) throw new GameError('rent_out_of_range');

    prop.rent = rent;
    this.write(state);
    this.emitChange();
  }

  async runTick(): Promise<void> {
    const state = this.read();
    state.day += 1;
    let rentAdded = 0;

    for (const prop of state.properties) {
      const def = DEF_BY_ID.get(prop.id);
      if (!def) continue;
      if (prop.ownerId) {
        prop.pendingRent += prop.rent;
        rentAdded += prop.rent;
      }
      prop.price = driftPrice(prop.price, def.basePrice, this.random());
    }

    const tickedAt = new Date(this.now()).toISOString();
    state.lastTickAt = tickedAt;
    state.ticks = [
      { day: state.day, tickedAt, summary: { rentAdded, propertiesRepriced: state.properties.length } },
      ...state.ticks,
    ].slice(0, 8);

    this.write(state);
    this.emitChange();
  }

  subscribe(onChange: () => void): () => void {
    this.changeListeners.add(onChange);
    return () => this.changeListeners.delete(onChange);
  }

  onAuthChange(onChange: () => void): () => void {
    this.authListeners.add(onChange);
    return () => this.authListeners.delete(onChange);
  }
}

export { cloneState };
