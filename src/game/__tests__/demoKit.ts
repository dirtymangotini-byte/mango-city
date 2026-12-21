import { expect } from 'vitest';
import { DEMO_STORAGE_KEY, DemoBackend } from '../demoBackend';
import type { StorageLike } from '../demoBackend';
import { GameError } from '../errors';
import { ownerTenths } from '../rules';
import type {
  Category,
  CityState,
  Venue,
  VenueUpgrade,
} from '../types';
import { upgradesFor } from '../upgrades';

export function firstUpgradeId(category: Category): string {
  const def = upgradesFor(category)[0];
  if (!def) throw new Error(`no upgrades for ${category}`);
  return def.id;
}

export class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

export function round10(value: number): number {
  return Math.round(value / 10) * 10;
}

export async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(GameError);
  await expect(promise).rejects.toMatchObject({ code });
}

export async function signIn(storage = new MemoryStorage(), random: () => number = () => 0.5) {
  const backend = new DemoBackend({ storage, random });
  await backend.signIn('Mango', '', '');
  const state = await backend.fetchCity();
  const me = state.players.find((p) => p.id === state.meId);
  if (!me) throw new Error('sign in failed');
  return { backend, storage, state, me };
}

export function freeVenues(state: CityState): Venue[] {
  return state.venues.filter((v) => ownerTenths(state.holdings, v.id) === 0);
}

export function cheapestFree(state: CityState): Venue {
  const venues = freeVenues(state).sort((a, b) => a.price - b.price);
  if (!venues[0]) throw new Error('no free venue');
  return venues[0];
}

/** Edit the saved demo state between page loads (as if the city had moved on). */
export function editState(storage: MemoryStorage, edit: (state: DemoStateShape) => void) {
  const raw = JSON.parse(storage.getItem(DEMO_STORAGE_KEY) as string) as DemoStateShape;
  edit(raw);
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(raw));
}

export interface DemoPlayerShape {
  id: string;
  name: string;
  city: string;
  cash: number;
  level: number;
  kind: string;
  createdAt: string;
}

export interface DemoStateShape {
  day: number;
  meId: string | null;
  players: DemoPlayerShape[];
  venues: Venue[];
  holdings: { venueId: string; playerId: string; tenths: number }[];
  upgrades: VenueUpgrade[];
  listings: { id: number; venueId: string; sellerId: string; tenths: number; askPrice: number; status: string; buyerId: string | null; createdAt: string; resolvedAt: string | null }[];
  offers: { id: number; venueId: string; buyerId: string; sellerId: string; tenths: number; price: number; status: string; createdAt: string; resolvedAt: string | null }[];
  sales: { id: number; venueId: string; sellerId: string | null; buyerId: string | null; tenths: number; price: number; tax: number; kind: string; createdAt: string }[];
  ticks: unknown[];
  nextId: number;
}

export function reload(storage: MemoryStorage, random: () => number = () => 0.5) {
  return new DemoBackend({ storage, random });
}
