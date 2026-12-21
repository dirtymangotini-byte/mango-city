import { describe, expect, it } from 'vitest';
import {
  cashCap,
  dailyTotals,
  holdingOf,
  leaderboard,
  netDailyForShare,
  netWorth,
  shareCost,
} from '../rules';
import type { Venue } from '../types';
import {
  expectCode,
  signIn,
  freeVenues,
  cheapestFree,
  editState,
  reload,
} from './demoKit';

describe('demo backend: listings and leaderboards', () => {
  it('lets an owner list shares, cancel the listing, and buy another owner\'s listing tax free', async () => {
    const { backend, storage, state, me } = await signIn();
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 300);

    await backend.createListing(venue.id, 100, 4000);
    let after = await backend.fetchCity();
    const mine = after.listings.find((l) => l.sellerId === me.id && l.status === 'open');
    expect(mine).toMatchObject({ venueId: venue.id, tenths: 100, askPrice: 4000 });
    if (!mine) throw new Error('expected own listing');

    const other = after.listings.find((l) => l.status === 'open' && l.sellerId !== me.id);
    if (other) await expectCode(backend.cancelListing(other.id), 'not_your_listing');
    await expectCode(backend.buyListing(mine.id), 'own_listing');

    await backend.cancelListing(mine.id);
    await expectCode(backend.cancelListing(mine.id), 'listing_closed');
    await expectCode(backend.buyListing(mine.id), 'listing_closed');
    await expectCode(backend.createListing(venue.id, 301, 4000), 'not_enough_shares');
    await expectCode(backend.createListing(venue.id, 100, 0), 'invalid_price');

    // A listing from a rival can be bought for cash, no tax.
    const otherVenue = freeVenues(state).filter((v) => v.id !== venue.id).sort((a, b) => a.price - b.price)[0];
    editState(storage, (raw) => {
      raw.holdings.push({ venueId: otherVenue.id, playerId: 'r-rita', tenths: 200 });
      raw.listings.push({ id: raw.nextId++, venueId: otherVenue.id, sellerId: 'r-rita', tenths: 100, askPrice: 700, status: 'open', buyerId: null, createdAt: new Date().toISOString(), resolvedAt: null });
    });
    const fresh = reload(storage);
    const before = await fresh.fetchCity();
    const listing = before.listings.find((l) => l.venueId === otherVenue.id && l.sellerId === 'r-rita' && l.status === 'open');
    if (!listing) throw new Error('expected rival listing');
    const myCash = before.players.find((p) => p.id === me.id)?.cash as number;
    const ritaCash = before.players.find((p) => p.id === 'r-rita')?.cash as number;
    const ritaCap = cashCap(before.players.find((p) => p.id === 'r-rita')?.level ?? 1);

    await fresh.buyListing(listing.id);
    after = await fresh.fetchCity();
    expect(holdingOf(after.holdings, otherVenue.id, me.id)).toBe(100);
    expect(holdingOf(after.holdings, otherVenue.id, 'r-rita')).toBe(100);
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(myCash - 700);
    expect(after.players.find((p) => p.id === 'r-rita')?.cash).toBe(Math.min(ritaCap, ritaCash + 700));
    expect(after.listings.find((l) => l.id === listing.id)).toMatchObject({ status: 'sold', buyerId: me.id });
    expect(after.sales[0]).toMatchObject({ kind: 'listing', venueId: otherVenue.id, sellerId: 'r-rita', buyerId: me.id, tenths: 100, price: 700, tax: 0 });
    await expectCode(fresh.buyListing(listing.id), 'listing_closed');
  });

  it('ranks area, city and world leaderboards and keeps the profile numbers in step', async () => {
    const { backend, state, me } = await signIn();
    const venue = freeVenues(state)
      .filter((v) => v.area === 'soho')
      .sort((a, b) => a.price - b.price)[0];
    if (!venue) throw new Error('expected a free Soho venue');
    await backend.buyShares(venue.id, 250);
    const after = await backend.fetchCity();

    const area = leaderboard(after, 'area', 'soho');
    expect(area.some((row) => row.player.id === me.id)).toBe(true);
    expect(area.every((row) => row.player.city === 'london')).toBe(true);
    expect(area.every((row) => row.value > 0)).toBe(true);
    // Area value counts only what is held inside that area.
    const myArea = area.find((row) => row.player.id === me.id);
    expect(myArea?.value).toBe(shareCost((after.venues.find((v) => v.id === venue.id) as Venue).price, 250));
    expect(myArea?.venues).toBe(1);

    const city = leaderboard(after, 'city', 'soho');
    expect(city.map((r) => r.player.name)).not.toContain('Aiko Tanaka');
    expect(city.some((r) => r.player.id === me.id)).toBe(true);
    const world = leaderboard(after, 'world', 'soho');
    expect(world.map((r) => r.player.name)).toContain('Aiko Tanaka');
    expect(world.map((r) => r.player.name)).toContain('Marco Silva');
    expect(world.length).toBe(city.length + 2);

    const totals = dailyTotals(after, me.id);
    expect(totals.venues).toBe(1);
    expect(totals.net).toBe(netDailyForShare(after.venues.find((v) => v.id === venue.id) as Venue, 250).net);
    expect(netWorth(after, me.id)).toBe(10000);
  });
});
