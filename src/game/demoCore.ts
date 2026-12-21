import { CITY_ID } from './city';
import {
  FULL_TENTHS,
  countedVenues,
  levelFor,
  shareCost,
} from './rules';
import { VENUE_SEED } from './seedVenues';
import type {
  Holding,
  Listing,
  Offer,
  Player,
  Sale,
  TickRecord,
  Venue,
  VenueUpgrade,
} from './types';

export const DEMO_STORAGE_KEY = 'mango-city-demo-v3';
export const STORAGE_KEY = DEMO_STORAGE_KEY;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface DemoOptions {
  storage?: StorageLike;
  random?: () => number;
}

export function defaultStorage(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    // Storage blocked: fall through to memory.
  }
  const memory = new Map<string, string>();
  return {
    getItem: (key) => (memory.has(key) ? (memory.get(key) as string) : null),
    setItem: (key, value) => {
      memory.set(key, value);
    },
  };
}

export type PlayerKind = 'local' | 'london' | 'world';

export interface DemoPlayer extends Player {
  kind: PlayerKind;
}

export interface DemoState {
  day: number;
  lastTickAt: string | null;
  meId: string | null;
  players: DemoPlayer[];
  venues: Venue[];
  holdings: Holding[];
  upgrades: VenueUpgrade[];
  listings: Listing[];
  offers: Offer[];
  sales: Sale[];
  ticks: TickRecord[];
  nextId: number;
}

export const RIVALS: { id: string; name: string; kind: PlayerKind; city: string; cash: number; level: number }[] = [
  { id: 'r-rita', name: 'Rita Ricci', kind: 'london', city: CITY_ID, cash: 5200, level: 1 },
  { id: 'r-dev', name: 'Dev Patel', kind: 'london', city: CITY_ID, cash: 7400, level: 1 },
  { id: 'r-nora', name: 'Nora Kim', kind: 'london', city: CITY_ID, cash: 8600, level: 1 },
  { id: 'w-aiko', name: 'Aiko Tanaka', kind: 'world', city: 'tokyo', cash: 36400, level: 4 },
  { id: 'w-marco', name: 'Marco Silva', kind: 'world', city: 'lisbon', cash: 22800, level: 3 },
];

export const RESERVED_NAMES = new Set(RIVALS.map((r) => r.name.toLowerCase()));
export const LONDON_RIVAL_IDS = RIVALS.filter((r) => r.kind === 'london').map((r) => r.id);

export function hash01(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100000;
}

export function round10(value: number): number {
  return Math.round(value / 10) * 10;
}

export function emptyState(): DemoState {
  const now = Date.now();
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString();

  const venues: Venue[] = VENUE_SEED.map((seed) => ({
    ...seed,
    price: round10(seed.basePrice * (0.94 + 0.12 * hash01(`${seed.id}:price`))),
    visitors: seed.baseVisitors,
    rentPerVisitor: seed.baseRentPerVisitor,
  }));

  const players: DemoPlayer[] = RIVALS.map((rival) => ({
    ...rival,
    createdAt: iso(12 * 24 * 3600 * 1000),
  }));
  const holdings: Holding[] = [];
  const addHolding = (venueId: string, playerId: string, tenths: number) => {
    if (tenths <= 0) return;
    holdings.push({ venueId, playerId, tenths });
  };

  const day = 12;
  const listings: Listing[] = [];
  const offers: Offer[] = [];
  let nextId = 1000;

  for (const venue of venues) {
    const r = hash01(`${venue.id}:owner`);
    if (r < 0.1) {
      addHolding(venue.id, 'r-rita', FULL_TENTHS);
    } else if (r < 0.21) {
      addHolding(venue.id, 'r-rita', 200 + Math.floor(hash01(`${venue.id}:rita`) * 350));
    } else if (r < 0.31) {
      addHolding(venue.id, 'r-dev', 150 + Math.floor(hash01(`${venue.id}:dev`) * 350));
    } else if (r < 0.41) {
      addHolding(venue.id, 'r-nora', 100 + Math.floor(hash01(`${venue.id}:nora`) * 350));
    } else if (r < 0.46) {
      addHolding(venue.id, 'r-rita', 260 + Math.floor(hash01(`${venue.id}:rita2`) * 120));
      addHolding(venue.id, 'r-dev', 180 + Math.floor(hash01(`${venue.id}:dev2`) * 100));
    }
  }

  // Seed a few open listings from rivals.
  const listedVenues: string[] = [];
  for (const venue of venues) {
    if (listings.length >= 3) break;
    const holder = holdings.find((h) => h.venueId === venue.id && h.tenths >= 250 && LONDON_RIVAL_IDS.includes(h.playerId));
    if (!holder || holder.tenths >= FULL_TENTHS) continue;
    if (hash01(`${venue.id}:listed`) > 0.35) continue;
    const tenths = Math.min(holder.tenths, 100 + Math.floor(hash01(`${venue.id}:lt`) * 150));
    listings.push({
      id: nextId++,
      venueId: venue.id,
      sellerId: holder.playerId,
      tenths,
      askPrice: Math.max(1, round10(shareCost(venue.price, tenths) * 1.07)),
      status: 'open',
      buyerId: null,
      createdAt: iso((1 + listings.length) * 3600 * 1000),
      resolvedAt: null,
    });
    listedVenues.push(venue.id);
  }

  // Seed a couple of rival-to-rival offers. Rivals answer them on the next tick.
  for (const venue of venues) {
    if (offers.length >= 2) break;
    if (listedVenues.includes(venue.id)) continue;
    const holder = holdings.find((h) => h.venueId === venue.id && h.playerId === 'r-rita' && h.tenths < FULL_TENTHS && h.tenths >= 200);
    if (!holder) continue;
    const buyerId = offers.length === 0 ? 'r-dev' : 'r-nora';
    const tenths = 100;
    offers.push({
      id: nextId++,
      venueId: venue.id,
      buyerId,
      sellerId: 'r-rita',
      tenths,
      price: Math.max(1, round10(shareCost(venue.price, tenths) * 1.08)),
      status: 'pending',
      createdAt: iso((offers.length + 1) * 5400 * 1000),
      resolvedAt: null,
    });
  }

  // Recent sales feed: bank purchases by rivals over the last day.
  const sales: Sale[] = [];
  for (const venue of venues) {
    if (sales.length >= 8) break;
    const holder = holdings.find((h) => h.venueId === venue.id && LONDON_RIVAL_IDS.includes(h.playerId));
    if (!holder) continue;
    if (hash01(`${venue.id}:sale`) > 0.3) continue;
    const tenths = Math.min(holder.tenths, 50 + Math.floor(hash01(`${venue.id}:st`) * 120));
    sales.push({
      id: nextId++,
      venueId: venue.id,
      sellerId: null,
      buyerId: holder.playerId,
      tenths,
      price: shareCost(venue.price, tenths),
      tax: 0,
      kind: 'bank_buy',
      createdAt: iso((sales.length * 2 + 1) * 3600 * 1000),
    });
  }
  sales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Seeded ticks for the last few days.
  const ticks: TickRecord[] = [0, 1, 2].map((back) => ({
    day: day - back,
    tickedAt: iso(2 * 3600 * 1000 + back * 24 * 3600 * 1000),
    summary: {
      rentPaid: 12400 + (day - back) * 137,
      costsPaid: 3100 + (day - back) * 29,
      propertiesRepriced: venues.length,
      bankruptcies: 0,
    },
  }));

  for (const player of players) {
    if (player.kind === 'london') player.level = levelFor(countedVenues(holdings, player.id));
  }

  return {
    day,
    lastTickAt: ticks[0].tickedAt,
    meId: null,
    players,
    venues,
    holdings,
    upgrades: [],
    listings,
    offers,
    sales,
    ticks,
    nextId,
  };
}
