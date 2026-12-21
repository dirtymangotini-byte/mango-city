import { DISTRICTS } from './city';
import type { CityState, LeaderRow, Property } from './types';

/** Starting cash for every new landlord. Mirrors the `cash` column default in SQL. */
export const STARTING_CASH = 12000;

/** Rent must stay between 50% and 180% of the base rent. Mirrors `set_rent` in SQL. */
export const RENT_MIN_FACTOR = 0.5;
export const RENT_MAX_FACTOR = 1.8;

/** Market price drifts each tick, but stays between 60% and 160% of the base price. */
export const PRICE_MIN_FACTOR = 0.6;
export const PRICE_MAX_FACTOR = 1.6;
export const PRICE_DRIFT = 0.03;

/** Each Raise or Lower click moves the rent by 10% of the base rent, rounded to $5. */
export const RENT_STEP_FACTOR = 0.1;

export function rentBounds(baseRent: number): { min: number; max: number } {
  return {
    min: Math.ceil(baseRent * RENT_MIN_FACTOR),
    max: Math.floor(baseRent * RENT_MAX_FACTOR),
  };
}

export function rentStep(baseRent: number): number {
  return Math.max(5, Math.round((baseRent * RENT_STEP_FACTOR) / 5) * 5);
}

export function clampRent(rent: number, baseRent: number): number {
  const { min, max } = rentBounds(baseRent);
  return Math.min(max, Math.max(min, Math.round(rent)));
}

/**
 * Moves a price a little and keeps it inside the allowed band.
 * `roll` is a number from 0 to 1; the SQL tick uses random() in the same range.
 */
export function driftPrice(price: number, basePrice: number, roll: number): number {
  const change = roll * 2 - 1;
  const next = Math.round(price * (1 + change * PRICE_DRIFT));
  const min = Math.round(basePrice * PRICE_MIN_FACTOR);
  const max = Math.round(basePrice * PRICE_MAX_FACTOR);
  return Math.min(max, Math.max(min, next));
}

export function ownedProperties(state: CityState, playerId: string): Property[] {
  return state.properties.filter((p) => p.ownerId === playerId);
}

export function netWorth(state: CityState, playerId: string): number {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return 0;
  let total = player.cash;
  for (const property of state.properties) {
    if (property.ownerId !== playerId) continue;
    total += property.price + property.pendingRent;
  }
  return total;
}

/** Net worth = cash + rent waiting to be collected + today's market value of owned property. */
export function leaderboard(state: CityState): LeaderRow[] {
  const rows = state.players.map((player) => {
    const owned = ownedProperties(state, player.id);
    const pendingRent = owned.reduce((sum, p) => sum + p.pendingRent, 0);
    const holdings = owned.reduce((sum, p) => sum + p.price, 0);
    return {
      player,
      netWorth: player.cash + pendingRent + holdings,
      owned: owned.length,
      pendingRent,
    };
  });
  return rows.sort((a, b) => b.netWorth - a.netWorth || a.player.name.localeCompare(b.player.name));
}

export function formatMoney(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

const AVATAR_COLORS = DISTRICTS.map((district) => district.color);

/** Same landlord always gets the same district colour, on every screen. */
export function avatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) % 100000;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export function shortName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function formatDayTime(iso: string | null): string {
  if (!iso) return 'not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'not yet';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
