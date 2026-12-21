import { describe, expect, it } from 'vitest';
import { DISTRICTS, PROPERTY_DEFS } from '../city';
import {
  RENT_MAX_FACTOR,
  RENT_MIN_FACTOR,
  STARTING_CASH,
  avatarColor,
  clampRent,
  driftPrice,
  formatMoney,
  initials,
  leaderboard,
  netWorth,
  rentBounds,
  rentStep,
  shortName,
} from '../rules';
import type { CityState } from '../types';

function city(overrides: Partial<CityState> = {}): CityState {
  return {
    day: 3,
    lastTickAt: null,
    meId: 'p1',
    players: [
      { id: 'p1', name: 'Mango', cash: 1000 },
      { id: 'p2', name: 'Rita', cash: 2500 },
      { id: 'p3', name: 'Dev', cash: 2500 },
    ],
    properties: [
      {
        id: 1,
        name: 'Sunrise Flats',
        district: 'mango',
        basePrice: 2600,
        price: 2600,
        baseRent: 190,
        rent: 190,
        ownerId: 'p1',
        pendingRent: 200,
      },
      {
        id: 2,
        name: 'Palm Court',
        district: 'palm',
        basePrice: 2200,
        price: 2200,
        baseRent: 160,
        rent: 160,
        ownerId: 'p2',
        pendingRent: 0,
      },
      {
        id: 3,
        name: 'Brick & Bell',
        district: 'oldtown',
        basePrice: 1900,
        price: 1900,
        baseRent: 140,
        rent: 140,
        ownerId: null,
        pendingRent: 0,
      },
    ],
    ticks: [],
    ...overrides,
  };
}

describe('city data', () => {
  it('has 30 properties with unique ids and known districts', () => {
    expect(PROPERTY_DEFS).toHaveLength(30);
    expect(new Set(PROPERTY_DEFS.map((p) => p.id)).size).toBe(30);
    const districtIds = new Set(DISTRICTS.map((d) => d.id));
    for (const def of PROPERTY_DEFS) {
      expect(districtIds.has(def.district)).toBe(true);
      expect(def.basePrice).toBeGreaterThan(0);
      expect(def.baseRent).toBeGreaterThan(0);
    }
  });
});

describe('rent rules', () => {
  it('keeps rent between 50% and 180% of base rent', () => {
    expect(RENT_MIN_FACTOR).toBe(0.5);
    expect(RENT_MAX_FACTOR).toBe(1.8);
    expect(rentBounds(190)).toEqual({ min: 95, max: 342 });
    expect(rentBounds(135)).toEqual({ min: 68, max: 243 });
  });

  it('steps rent by 10% of base rent, rounded to $5, at least $5', () => {
    expect(rentStep(190)).toBe(20);
    expect(rentStep(135)).toBe(15);
    expect(rentStep(20)).toBe(5);
  });

  it('clamps rent into the allowed range', () => {
    expect(clampRent(10, 190)).toBe(95);
    expect(clampRent(9999, 190)).toBe(342);
    expect(clampRent(200.4, 190)).toBe(200);
  });
});

describe('price drift', () => {
  it('leaves the price alone when the roll is in the middle', () => {
    expect(driftPrice(2600, 2600, 0.5)).toBe(2600);
  });

  it('moves at most 3% up or down per tick', () => {
    expect(driftPrice(2600, 2600, 1)).toBe(2678);
    expect(driftPrice(2600, 2600, 0)).toBe(2522);
  });

  it('stays inside 60% to 160% of the base price', () => {
    expect(driftPrice(3200, 2000, 1)).toBe(3200);
    expect(driftPrice(1200, 2000, 0)).toBe(1200);
  });
});

describe('net worth and leaderboard', () => {
  it('counts cash, waiting rent and market value of owned property', () => {
    const state = city();
    expect(netWorth(state, 'p1')).toBe(1000 + 200 + 2600);
    expect(netWorth(state, 'p2')).toBe(2500 + 2200);
    expect(netWorth(state, 'nobody')).toBe(0);
  });

  it('sorts by net worth, then by name, and counts owned properties', () => {
    const rows = leaderboard(city());
    expect(rows.map((r) => r.player.id)).toEqual(['p2', 'p1', 'p3']);
    expect(rows[0]).toMatchObject({ netWorth: 4700, owned: 1, pendingRent: 0 });
    expect(rows[1]).toMatchObject({ netWorth: 3800, owned: 1, pendingRent: 200 });
    expect(rows[2]).toMatchObject({ netWorth: 2500, owned: 0 });
  });

  it('pays every new landlord the same starting cash', () => {
    expect(STARTING_CASH).toBe(12000);
  });
});

describe('formatting helpers', () => {
  it('formats whole dollars', () => {
    expect(formatMoney(0)).toBe('$0');
    expect(formatMoney(12345.6)).toBe('$12,346');
  });

  it('makes short names and initials for avatars', () => {
    expect(shortName('Rita Ricci')).toBe('Rita');
    expect(shortName('  ')).toBe('  ');
    expect(initials('Rita Ricci')).toBe('RR');
    expect(initials('Mango')).toBe('M');
    expect(initials('  ')).toBe('?');
  });

  it('gives the same landlord the same colour every time', () => {
    expect(avatarColor('player-1')).toBe(avatarColor('player-1'));
    const palette = new Set(DISTRICTS.map((d) => d.color));
    for (const id of ['a', 'b', 'c', 'rival-rita', 'rival-dev', 'rival-nora', '00000000-0000-0000-0000-000000000001']) {
      expect(palette.has(avatarColor(id))).toBe(true);
    }
  });
});
