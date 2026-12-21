import { AREAS, CATEGORIES, CITY_ID, LONDON_BOUNDS, MAP_HEIGHT, MAP_WIDTH, categoryOf } from './city';
import { findUpgrade, upgradesFor } from './upgrades';
import type {
  CityState,
  Holding,
  LeaderRow,
  LeaderScope,
  UpgradeDef,
  Venue,
  VenueUpgrade,
} from './types';

/** Every new landlord starts with this much cash. Mirrors the `cash` column default in SQL. */
export const STARTING_CASH = 10000;
/** Each level adds this much to the cash cap. Mirrors cash_cap() in SQL. */
export const CASH_CAP_STEP = 10000;
/** A player may owe up to this much. Below it, the daily tick makes them bankrupt. */
export const DEBT_LIMIT = 5000;
/** Daily interest charged by the tick on any negative cash balance. */
export const DEBT_INTEREST_RATE = 0.02;
/** Selling back to the bank costs 20% tax. Player-to-player sales are tax free. */
export const BANK_SELL_TAX = 0.2;
/** A stake of at least 5% counts as a venue you hold for levelling. Mirrors refresh_level() in SQL. */
export const MIN_LEVEL_STAKE_TENTHS = 50;
/** You must own at least 25% of a venue to buy upgrades for it. Mirrors buy_upgrade() in SQL. */
export const UPGRADE_MIN_TENTHS = 250;
export const FULL_TENTHS = 1000;
/** Daily price drift: +0.1% average (inflation), plus or minus 3% at random. Mirrors run_daily_tick(). */
export const INFLATION_DRIFT = 0.001;
export const PRICE_SWING = 0.03;
export const PRICE_FLOOR = 0.5;
export const PRICE_CEILING = 2.0;

export function formatMoney(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}£${Math.round(Math.abs(amount)).toLocaleString('en-GB')}`;
}

export function formatCount(amount: number): string {
  return Math.round(amount).toLocaleString('en-GB');
}

/** 1000 tenths -> "100%", 1 -> "0.1%", 125 -> "12.5%". */
export function formatPct(tenths: number): string {
  const pct = tenths / 10;
  return `${Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1)}%`;
}

/** Level for a number of counted venues: the largest n with n(n-1)/2 <= venues. */
export function levelFor(venuesHeld: number): number {
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + 8 * Math.max(venuesHeld, 0))) / 2));
}

/** Counted venues needed to reach `level` (level 1 needs 0, level 2 needs 1, level 3 needs 3...). */
export function venuesForLevel(level: number): number {
  return (Math.max(level, 1) * (Math.max(level, 1) - 1)) / 2;
}

export function cashCap(level: number): number {
  return STARTING_CASH + (Math.max(level, 1) - 1) * CASH_CAP_STEP;
}

/** Venues where the player holds at least 5%. These drive the level. */
export function countedVenues(holdings: Holding[], playerId: string): number {
  return holdings.filter((h) => h.playerId === playerId && h.tenths >= MIN_LEVEL_STAKE_TENTHS).length;
}

/** Cost of `tenths` of a venue at a 100% price. Rounds to the nearest pound. */
export function shareCost(price: number, tenths: number): number {
  return Math.round((price * tenths) / FULL_TENTHS);
}

/** What the bank pays when you sell `tenths` back: market value minus 20% tax. */
export function sellToBankQuote(price: number, tenths: number): { gross: number; tax: number; proceeds: number } {
  const gross = shareCost(price, tenths);
  const tax = Math.round(gross * BANK_SELL_TAX);
  return { gross, tax, proceeds: gross - tax };
}

/** Interest the daily tick adds to a negative cash balance (zero when cash is not negative). */
export function debtInterest(cash: number): number {
  return cash < 0 ? Math.ceil(-cash * DEBT_INTEREST_RATE) : 0;
}

/** The most tenths of a venue you can buy from the bank with `cash` and `available`. */
export function maxAffordableTenths(cash: number, price: number, available: number): number {
  if (cash <= 0 || available <= 0) return 0;
  let tenths = Math.min(available, Math.floor((cash * FULL_TENTHS) / price));
  while (tenths > 0 && shareCost(price, tenths) > cash) tenths -= 1;
  return Math.max(0, tenths);
}

export function grossDailyRent(venue: Venue): number {
  return Math.round((venue.visitors * venue.rentPerVisitor) / 100);
}

/** Rent and running cost for one holder's slice, per day. */
export function netDailyForShare(venue: Venue, tenths: number): { rent: number; costs: number; net: number } {
  const rent = Math.round((grossDailyRent(venue) * tenths) / FULL_TENTHS);
  const costs = Math.round((venue.dailyCost * tenths) / FULL_TENTHS);
  return { rent, costs, net: rent - costs };
}

export function ownerTenths(holdings: Holding[], venueId: string): number {
  return holdings.reduce((sum, h) => (h.venueId === venueId ? sum + h.tenths : sum), 0);
}

export function venueHoldings(holdings: Holding[], venueId: string): Holding[] {
  return holdings
    .filter((h) => h.venueId === venueId)
    .sort((a, b) => b.tenths - a.tenths || a.playerId.localeCompare(b.playerId));
}

export function holdingOf(holdings: Holding[], venueId: string, playerId: string): number {
  return holdings.find((h) => h.venueId === venueId && h.playerId === playerId)?.tenths ?? 0;
}

export function upgradeCost(venue: Venue, def: UpgradeDef): number {
  return Math.round((venue.basePrice * def.costPct) / 100);
}

export function ownedUpgradeIds(upgrades: VenueUpgrade[], venueId: string): Set<string> {
  return new Set(upgrades.filter((u) => u.venueId === venueId).map((u) => u.upgradeId));
}

/** Visitors and rent per visitor after a set of upgrades, using additive percentages of base. */
export function statsWithUpgrades(venue: Venue, bought: Iterable<string>): { visitors: number; rentPerVisitor: number } {
  const ids = new Set(bought);
  let visitorsPct = 0;
  let rentPct = 0;
  for (const def of upgradesFor(venue.category)) {
    if (!ids.has(def.id)) continue;
    visitorsPct += def.visitorsPct;
    rentPct += def.rentPct;
  }
  return {
    visitors: Math.max(1, Math.round(venue.baseVisitors * (1 + visitorsPct / 100))),
    rentPerVisitor: Math.max(1, Math.round(venue.baseRentPerVisitor * (1 + rentPct / 100))),
  };
}

export interface UpgradeEffect {
  cost: number;
  extraRentPerDay: number;
  paybackDays: number | null;
  yourPaybackDays: number | null;
}

/** What a new upgrade would add per day, and how long it takes to pay for itself. */
export function upgradeEffect(venue: Venue, upgrades: VenueUpgrade[], def: UpgradeDef, yourTenths: number): UpgradeEffect {
  const owned = ownedUpgradeIds(upgrades, venue.id);
  const before = statsWithUpgrades(venue, owned);
  const after = statsWithUpgrades(venue, [...owned, def.id]);
  const beforeGross = Math.round((before.visitors * before.rentPerVisitor) / 100);
  const afterGross = Math.round((after.visitors * after.rentPerVisitor) / 100);
  const extraRentPerDay = afterGross - beforeGross;
  const cost = upgradeCost(venue, def);
  const yourShare = Math.max(0, Math.min(1, yourTenths / FULL_TENTHS));
  return {
    cost,
    extraRentPerDay,
    paybackDays: extraRentPerDay > 0 ? Math.round(cost / extraRentPerDay) : null,
    yourPaybackDays: extraRentPerDay > 0 && yourShare > 0 ? Math.round(cost / (extraRentPerDay * yourShare)) : null,
  };
}

export function holdingsValue(state: CityState, playerId: string, areaId?: string): number {
  let total = 0;
  for (const holding of state.holdings) {
    if (holding.playerId !== playerId) continue;
    const venue = state.venues.find((v) => v.id === holding.venueId);
    if (!venue) continue;
    if (areaId && venue.area !== areaId) continue;
    total += shareCost(venue.price, holding.tenths);
  }
  return total;
}

/** Net worth = cash + today's market value of every stake. Cash can be negative. */
export function netWorth(state: CityState, playerId: string): number {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return 0;
  return player.cash + holdingsValue(state, playerId);
}

export function dailyTotals(state: CityState, playerId: string): { rent: number; costs: number; net: number; venues: number } {
  let rent = 0;
  let costs = 0;
  let venues = 0;
  for (const holding of state.holdings) {
    if (holding.playerId !== playerId) continue;
    const venue = state.venues.find((v) => v.id === holding.venueId);
    if (!venue) continue;
    const slice = netDailyForShare(venue, holding.tenths);
    rent += slice.rent;
    costs += slice.costs;
    venues += 1;
  }
  return { rent, costs, net: rent - costs, venues };
}

export function countedVenuesInState(state: CityState, playerId: string): number {
  return countedVenues(state.holdings, playerId);
}

/**
 * area:  value of holdings inside the chosen area, ranked among landlords who hold there.
 * city:  net worth of every landlord in London, ranked by net worth.
 * world: net worth of every landlord, ranked by net worth.
 */
export function leaderboard(state: CityState, scope: LeaderScope, areaId: string): LeaderRow[] {
  const rows: LeaderRow[] = [];
  for (const player of state.players) {
    const net = netWorth(state, player.id);
    if (scope === 'area') {
      const value = holdingsValue(state, player.id, areaId);
      const venues = state.holdings.filter(
        (h) => h.playerId === player.id && state.venues.some((v) => v.id === h.venueId && v.area === areaId),
      ).length;
      if (value <= 0) continue;
      rows.push({ player, value, netWorth: net, venues });
    } else if (scope === 'city') {
      if (player.city !== CITY_ID) continue;
      rows.push({ player, value: net, netWorth: net, venues: dailyTotals(state, player.id).venues });
    } else {
      rows.push({ player, value: net, netWorth: net, venues: dailyTotals(state, player.id).venues });
    }
  }
  return rows.sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name));
}

/** Largest landlords by the market value of their stakes. */
export function biggestOwners(state: CityState, limit = 5): LeaderRow[] {
  return state.players
    .map((player) => ({
      player,
      value: holdingsValue(state, player.id),
      netWorth: netWorth(state, player.id),
      venues: dailyTotals(state, player.id).venues,
    }))
    .filter((row) => row.venues > 0)
    .sort((a, b) => b.value - a.value || a.player.name.localeCompare(b.player.name))
    .slice(0, limit);
}

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const toRad = Math.PI / 180;
  const dLat = (bLat - aLat) * 111.32;
  const dLon = (bLon - aLon) * 111.32 * Math.cos(((aLat + bLat) / 2) * toRad);
  return Math.sqrt(dLat * dLat + dLon * dLon);
}

/** Venues inside `radiusKm` of a point, nearest first. */
export function venuesNear(venues: Venue[], lat: number, lon: number, radiusKm: number): { venue: Venue; distanceKm: number }[] {
  return venues
    .map((venue) => ({ venue, distanceKm: distanceKm(lat, lon, venue.lat, venue.lon) }))
    .filter((item) => item.distanceKm <= radiusKm)
    .sort((a, b) => a.distanceKm - b.distanceKm || a.venue.name.localeCompare(b.venue.name));
}

/** Nearest area to a point, used to label a moved pin. */
export function nearestAreaId(lat: number, lon: number): string {
  let best = 'soho';
  let bestDistance = Infinity;
  for (const area of AREAS) {
    const distance = distanceKm(lat, lon, area.lat, area.lon);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = area.id;
    }
  }
  return best;
}

/** Map lon/lat to SVG coordinates (0..MAP_WIDTH, 0..MAP_HEIGHT). */
export function projectToMap(lat: number, lon: number): { x: number; y: number } {
  const x = ((lon - LONDON_BOUNDS.minLon) / (LONDON_BOUNDS.maxLon - LONDON_BOUNDS.minLon)) * MAP_WIDTH;
  const y = ((LONDON_BOUNDS.maxLat - lat) / (LONDON_BOUNDS.maxLat - LONDON_BOUNDS.minLat)) * MAP_HEIGHT;
  return { x, y };
}

export function unprojectFromMap(x: number, y: number): { lat: number; lon: number } {
  const lon = LONDON_BOUNDS.minLon + (x / MAP_WIDTH) * (LONDON_BOUNDS.maxLon - LONDON_BOUNDS.minLon);
  const lat = LONDON_BOUNDS.maxLat - (y / MAP_HEIGHT) * (LONDON_BOUNDS.maxLat - LONDON_BOUNDS.minLat);
  return { lat, lon };
}

/** Same landlord always gets the same category colour, on every screen. */
export function avatarColor(id: string): string {
  const palette = CATEGORIES.map((c) => c.color);
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) % 100000;
  }
  return palette[hash % palette.length];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function shortName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

export function formatDayTime(iso: string | null): string {
  if (!iso) return 'not yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'not yet';
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Category summaries used by the venue sheet when listing upgrades. */
export function upgradeOptionsFor(venue: Venue, upgrades: VenueUpgrade[], yourTenths: number) {
  return upgradesFor(venue.category).map((def) => ({
    def,
    bought: upgrades.some((u) => u.venueId === venue.id && u.upgradeId === def.id),
    effect: upgradeEffect(venue, upgrades, def, yourTenths),
  }));
}

export { categoryOf, findUpgrade };
