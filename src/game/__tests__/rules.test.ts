import { describe, expect, it } from 'vitest';
import { AREAS, CATEGORIES, LONDON_BOUNDS, areaOf, categoryOf } from '../city';
import {
  BANK_SELL_TAX,
  CASH_CAP_STEP,
  DEBT_LIMIT,
  FULL_TENTHS,
  STARTING_CASH,
  UPGRADE_MIN_TENTHS,
  biggestOwners,
  cashCap,
  dailyTotals,
  distanceKm,
  formatMoney,
  formatPct,
  grossDailyRent,
  holdingOf,
  holdingsValue,
  leaderboard,
  levelFor,
  maxAffordableTenths,
  nearestAreaId,
  netDailyForShare,
  netWorth,
  ownerTenths,
  projectToMap,
  sellToBankQuote,
  shareCost,
  statsWithUpgrades,
  unprojectFromMap,
  upgradeCost,
  upgradeEffect,
  venuesForLevel,
  venuesNear,
} from '../rules';
import { UPGRADE_DEFS, upgradesFor } from '../upgrades';
import { VENUE_SEED } from '../seedVenues';
import type { CityState, Player, Venue, VenueUpgrade } from '../types';

function venue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: 'v1',
    name: 'Test Cafe',
    category: 'cafe',
    area: 'soho',
    lat: 51.5136,
    lon: -0.1365,
    baseVisitors: 200,
    baseRentPerVisitor: 120,
    basePrice: 24000,
    dailyCost: 53,
    price: 24000,
    visitors: 200,
    rentPerVisitor: 120,
    ...overrides,
  };
}

function player(id: string, overrides: Partial<Player> = {}): Player {
  return { id, name: id, city: 'london', cash: 10000, level: 1, createdAt: '2026-01-01T00:00:00.000Z', ...overrides };
}

describe('levels and cash cap', () => {
  it('gives level 1 at zero venues and steps up at 1, 3, 6, 10, 15, 21 venues', () => {
    expect([0, 1, 2, 3, 5, 6, 9, 10, 14, 15, 20, 21, 28].map(levelFor)).toEqual([1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8]);
    for (let level = 1; level <= 12; level += 1) {
      expect(levelFor(venuesForLevel(level))).toBe(level);
      if (level > 1) expect(levelFor(venuesForLevel(level) - 1)).toBe(level - 1);
    }
  });

  it('raises the cash cap by £10,000 per level from £10,000', () => {
    expect(STARTING_CASH).toBe(10000);
    expect(CASH_CAP_STEP).toBe(10000);
    expect([1, 2, 3, 7].map(cashCap)).toEqual([10000, 20000, 30000, 70000]);
    expect(cashCap(0)).toBe(10000);
  });
});

describe('shares and money', () => {
  it('prices tenths of a venue proportionally, rounded to the pound', () => {
    expect(FULL_TENTHS).toBe(1000);
    expect(shareCost(30000, 1000)).toBe(30000);
    expect(shareCost(30000, 1)).toBe(30);
    expect(shareCost(30000, 250)).toBe(7500);
    expect(shareCost(40555, 333)).toBe(13505);
  });

  it('charges 20% tax when selling back to the bank', () => {
    expect(BANK_SELL_TAX).toBe(0.2);
    expect(sellToBankQuote(50000, 200)).toEqual({ gross: 10000, tax: 2000, proceeds: 8000 });
    expect(sellToBankQuote(33333, 100)).toEqual({ gross: 3333, tax: 667, proceeds: 2666 });
  });

  it('finds the largest affordable stake without overspending', () => {
    expect(maxAffordableTenths(10000, 30000, 1000)).toBe(333);
    expect(shareCost(30000, 333)).toBeLessThanOrEqual(10000);
    expect(shareCost(30000, 334)).toBeGreaterThan(10000);
    expect(maxAffordableTenths(10000, 30000, 100)).toBe(100);
    expect(maxAffordableTenths(-5, 30000, 1000)).toBe(0);
    expect(maxAffordableTenths(0, 30000, 1000)).toBe(0);
  });

  it('formats pounds and percentages for the UI', () => {
    expect(formatMoney(12345)).toBe('£12,345');
    expect(formatMoney(-420)).toBe('-£420');
    expect(formatMoney(0)).toBe('£0');
    expect(formatPct(1000)).toBe('100%');
    expect(formatPct(1)).toBe('0.1%');
    expect(formatPct(125)).toBe('12.5%');
  });
});

describe('rent and running costs', () => {
  it('computes daily gross rent from visitors and pence per visitor', () => {
    expect(grossDailyRent(venue())).toBe(240);
    expect(grossDailyRent(venue({ visitors: 6248, rentPerVisitor: 22 }))).toBe(1375);
  });

  it('pays each holder their share of rent minus their share of running costs', () => {
    const v = venue({ price: 50000, dailyCost: 100, basePrice: 50000 });
    expect(netDailyForShare(v, 1000)).toEqual({ rent: 240, costs: 100, net: 140 });
    expect(netDailyForShare(v, 250)).toEqual({ rent: 60, costs: 25, net: 35 });
    const tiny = netDailyForShare(v, 10);
    expect(tiny.rent + tiny.costs + tiny.net).toBe(tiny.rent + tiny.costs + (tiny.rent - tiny.costs));
  });

  it('adds up holdings and owners for a venue', () => {
    const holdings = [
      { venueId: 'a', playerId: 'p1', tenths: 300 },
      { venueId: 'a', playerId: 'p2', tenths: 700 },
      { venueId: 'b', playerId: 'p1', tenths: 100 },
    ];
    expect(ownerTenths(holdings, 'a')).toBe(1000);
    expect(holdingOf(holdings, 'a', 'p2')).toBe(700);
    expect(holdingOf(holdings, 'b', 'p2')).toBe(0);
  });
});

describe('upgrades', () => {
  it('gives every venue type 3 or 4 upgrades with unique ids', () => {
    for (const category of CATEGORIES) {
      const defs = upgradesFor(category.id);
      expect(defs.length).toBeGreaterThanOrEqual(3);
      expect(defs.length).toBeLessThanOrEqual(4);
      expect(new Set(defs.map((d) => d.id)).size).toBe(defs.length);
      expect(categoryOf(category.id).name.length).toBeGreaterThan(0);
    }
    expect(new Set(UPGRADE_DEFS.map((d) => `${d.category}:${d.id}`)).size).toBe(UPGRADE_DEFS.length);
    for (const def of UPGRADE_DEFS) {
      expect(def.costPct).toBeGreaterThan(0);
      expect(def.visitorsPct + def.rentPct).toBeGreaterThan(0);
    }
  });

  it('prices an upgrade from the base price and applies additive percentages', () => {
    const v = venue();
    const wifi = UPGRADE_DEFS.find((d) => d.category === 'cafe' && d.id === 'wifi');
    const terrace = UPGRADE_DEFS.find((d) => d.category === 'cafe' && d.id === 'terrace');
    if (!wifi || !terrace) throw new Error('missing upgrade defs');
    expect(upgradeCost(v, wifi)).toBe(1440); // 6% of £24,000
    expect(statsWithUpgrades(v, [])).toEqual({ visitors: 200, rentPerVisitor: 120 });
    expect(statsWithUpgrades(v, ['wifi'])).toEqual({ visitors: 230, rentPerVisitor: 126 });
    // 15% + 25% visitors on base = 280, not compounded.
    expect(statsWithUpgrades(v, ['wifi', 'terrace'])).toEqual({ visitors: 280, rentPerVisitor: 126 });
  });

  it('shows the extra rent per day and the payback time, including the buyer share', () => {
    const v = venue();
    const wifi = UPGRADE_DEFS.find((d) => d.category === 'cafe' && d.id === 'wifi');
    if (!wifi) throw new Error('missing def');
    const effect = upgradeEffect(v, [], wifi, 250);
    // Base rent £240/day -> £289.8/day = +£50/day. Cost £1,440 -> 29 days for the whole venue.
    expect(effect.cost).toBe(1440);
    expect(effect.extraRentPerDay).toBe(50);
    expect(effect.paybackDays).toBe(29);
    expect(effect.yourPaybackDays).toBe(115); // 25% owner gets £12.50/day
    expect(upgradeEffect(v, [], wifi, 0).yourPaybackDays).toBeNull();
  });

  it('counts bought upgrades per venue only', () => {
    const upgrades: VenueUpgrade[] = [{ venueId: 'v1', upgradeId: 'wifi', boughtBy: 'p1', boughtAt: '2026-01-01T00:00:00Z' }];
    const v = venue();
    expect(statsWithUpgrades(v, upgrades.filter((u) => u.venueId === 'v1').map((u) => u.upgradeId)).visitors).toBe(230);
    expect(statsWithUpgrades(venue({ id: 'v2' }), upgrades.filter((u) => u.venueId === 'v2').map((u) => u.upgradeId)).visitors).toBe(200);
  });

  it('needs a quarter stake to unlock upgrades', () => {
    expect(UPGRADE_MIN_TENTHS).toBe(250);
  });
});

describe('net worth, income and leaderboards', () => {
  const cafe = venue({ id: 'v1', price: 30000, area: 'soho', basePrice: 30000 });
  const station = venue({ id: 'v2', name: 'Station', category: 'station', area: 'city', price: 100000, basePrice: 100000, baseVisitors: 3000, baseRentPerVisitor: 25, visitors: 3000, rentPerVisitor: 25, dailyCost: 165 });
  const players = [player('me', { cash: 4000, name: 'Mango' }), player('rita', { cash: 8000, name: 'Rita' }), player('aiko', { cash: 50000, city: 'tokyo', name: 'Aiko' })];
  const state: CityState = {
    day: 5,
    lastTickAt: null,
    meId: 'me',
    players,
    venues: [cafe, station],
    holdings: [
      { venueId: 'v1', playerId: 'me', tenths: 250 },
      { venueId: 'v2', playerId: 'me', tenths: 100 },
      { venueId: 'v1', playerId: 'rita', tenths: 500 },
      { venueId: 'v2', playerId: 'rita', tenths: 300 },
    ],
    upgrades: [],
    listings: [],
    offers: [],
    sales: [],
    ticks: [],
  };

  it('computes net worth as cash plus the market value of every stake', () => {
    expect(holdingsValue(state, 'me')).toBe(7500 + 10000);
    expect(holdingsValue(state, 'me', 'soho')).toBe(7500);
    expect(netWorth(state, 'me')).toBe(4000 + 17500);
    expect(netWorth(state, 'rita')).toBe(8000 + 15000 + 30000);
    expect(netWorth(state, 'aiko')).toBe(50000);
    expect(netWorth(state, 'nobody')).toBe(0);
  });

  it('sums daily rent, costs and net income for a player', () => {
    // me: cafe 25% -> rent 60; station 10% -> rent 75 (10% of the 750 gross).
    const totals = dailyTotals(state, 'me');
    expect(totals.rent).toBe(60 + 75);
    expect(totals.costs).toBe(Math.round(cafe.dailyCost * 0.25) + Math.round(station.dailyCost * 0.1));
    expect(totals.net).toBe(totals.rent - totals.costs);
    expect(totals.venues).toBe(2);
  });

  it('ranks the local area by value held in that area only', () => {
    const rows = leaderboard(state, 'area', 'soho');
    expect(rows.map((r) => r.player.id)).toEqual(['rita', 'me']);
    expect(rows[0].value).toBe(15000);
    expect(rows[1].value).toBe(7500);
    expect(leaderboard(state, 'area', 'camden')).toEqual([]);
  });

  it('ranks the city among London players and the world among everyone', () => {
    const city = leaderboard(state, 'city', 'soho');
    expect(city.map((r) => r.player.id)).toEqual(['rita', 'me']); // Aiko is in Tokyo
    expect(city[0].value).toBe(53000);
    const world = leaderboard(state, 'world', 'soho');
    expect(world.map((r) => r.player.id)).toEqual(['rita', 'aiko', 'me']);
    expect(world[1].value).toBe(50000);
    expect(world.every((row) => row.value === row.netWorth)).toBe(true);
  });

  it('lists the biggest owners by the value of their holdings', () => {
    const owners = biggestOwners(state, 5);
    expect(owners.map((r) => r.player.id)).toEqual(['rita', 'me']);
    expect(owners[0].value).toBe(45000);
    expect(biggestOwners(state, 1)).toHaveLength(1);
  });
});

describe('map and distance', () => {
  it('computes distances in kilometres', () => {
    expect(distanceKm(51.5136, -0.1365, 51.5136, -0.1365)).toBe(0);
    const sohoToCity = distanceKm(51.5136, -0.1365, 51.5155, -0.0922);
    expect(sohoToCity).toBeGreaterThan(3);
    expect(sohoToCity).toBeLessThan(3.3);
  });

  it('projects venues into the SVG map and back again', () => {
    for (const v of VENUE_SEED.slice(0, 12)) {
      const { x, y } = projectToMap(v.lat, v.lon);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(1000);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(530);
      const back = unprojectFromMap(x, y);
      expect(back.lat).toBeCloseTo(v.lat, 4);
      expect(back.lon).toBeCloseTo(v.lon, 4);
    }
    expect(projectToMap(LONDON_BOUNDS.maxLat, LONDON_BOUNDS.minLon)).toEqual({ x: 0, y: 0 });
  });

  it('lists venues near a point, nearest first, inside the radius', () => {
    const soho = areaOf('soho');
    const near = venuesNear(VENUE_SEED as Venue[], soho.lat, soho.lon, 1);
    expect(near.length).toBeGreaterThan(3);
    for (let i = 1; i < near.length; i += 1) expect(near[i].distanceKm).toBeGreaterThanOrEqual(near[i - 1].distanceKm);
    expect(near.every((n) => n.distanceKm <= 1)).toBe(true);
    expect(venuesNear(VENUE_SEED as Venue[], soho.lat, soho.lon, 0.01).length).toBeLessThan(near.length);
    expect(nearestAreaId(soho.lat, soho.lon)).toBe('soho');
  });
});

describe('London venue seed', () => {
  it('has real venues across all ten areas and all five categories with sensible prices', () => {
    expect(VENUE_SEED.length).toBeGreaterThanOrEqual(80);
    expect(AREAS).toHaveLength(10);
    const areaIds = new Set(AREAS.map((a) => a.id));
    for (const v of VENUE_SEED) {
      expect(areaIds.has(v.area), `unknown area ${v.area}`).toBe(true);
      expect(v.lat).toBeGreaterThan(LONDON_BOUNDS.minLat - 0.02);
      expect(v.lat).toBeLessThan(LONDON_BOUNDS.maxLat + 0.02);
      expect(v.lon).toBeGreaterThan(LONDON_BOUNDS.minLon - 0.02);
      expect(v.lon).toBeLessThan(LONDON_BOUNDS.maxLon + 0.02);
      expect(v.basePrice % 100).toBe(0);
      expect(v.basePrice).toBeGreaterThanOrEqual(5000);
      expect(v.baseVisitors).toBeGreaterThan(0);
      expect(v.baseRentPerVisitor).toBeGreaterThan(0);
      expect(v.dailyCost).toBeGreaterThan(0);
      expect(v.dailyCost).toBeLessThan(Math.round((v.baseVisitors * v.baseRentPerVisitor) / 100));
    }
    expect(new Set(VENUE_SEED.map((v) => v.id)).size).toBe(VENUE_SEED.length);
    expect(new Set(VENUE_SEED.map((v) => v.category))).toEqual(new Set(['cafe', 'shop', 'office', 'landmark', 'station']));
    for (const area of AREAS) {
      expect(VENUE_SEED.filter((v) => v.area === area.id).length, `no venues in ${area.id}`).toBeGreaterThanOrEqual(6);
    }
  });

  it('gives stations the biggest footfall and offices the highest rent per visitor', () => {
    const avg = (category: string, pick: (v: (typeof VENUE_SEED)[number]) => number) => {
      const list = VENUE_SEED.filter((v) => v.category === category);
      return list.reduce((sum, v) => sum + pick(v), 0) / list.length;
    };
    expect(avg('station', (v) => v.baseVisitors)).toBeGreaterThan(avg('cafe', (v) => v.baseVisitors));
    expect(avg('office', (v) => v.baseRentPerVisitor)).toBeGreaterThan(avg('cafe', (v) => v.baseRentPerVisitor));
    expect(avg('landmark', (v) => v.baseVisitors)).toBeGreaterThan(avg('office', (v) => v.baseVisitors));
    expect(DEBT_LIMIT).toBe(5000);
  });
});
