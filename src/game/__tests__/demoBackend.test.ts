import { describe, expect, it } from 'vitest';
import { DEMO_STORAGE_KEY, DemoBackend } from '../demoBackend';
import {
  DEBT_LIMIT,
  FULL_TENTHS,
  cashCap,
  holdingOf,
  levelFor,
  netWorth,
  ownerTenths,
  sellToBankQuote,
  shareCost,
  upgradeCost,
} from '../rules';
import type { Venue } from '../types';
import { upgradesFor } from '../upgrades';
import {
  firstUpgradeId,
  MemoryStorage,
  expectCode,
  signIn,
  freeVenues,
  cheapestFree,
  editState,
  reload,
} from './demoKit';

describe('demo backend: seed and sign in', () => {
  it('seeds a shared London board with rivals, listings, sales and past ticks', async () => {
    const { state } = await signIn();
    expect(state.day).toBe(12);
    expect(state.players.map((p) => p.name).sort()).toEqual(['Aiko Tanaka', 'Dev Patel', 'Mango', 'Marco Silva', 'Nora Kim', 'Rita Ricci']);
    expect(state.venues).toHaveLength(90);
    expect(state.players.filter((p) => p.id !== state.meId)).toHaveLength(5);
    expect(state.listings.filter((l) => l.status === 'open').length).toBeGreaterThanOrEqual(1);
    expect(state.sales.length).toBeGreaterThan(0);
    expect(state.ticks.length).toBe(3);
    // Some venues are fully owned by a rival, some are still free.
    const fullyOwned = state.venues.filter((v) => ownerTenths(state.holdings, v.id) === FULL_TENTHS);
    expect(fullyOwned.length).toBeGreaterThan(0);
    expect(freeVenues(state).length).toBeGreaterThan(10);
    // World rivals live in other cities, London rivals in London.
    expect(state.players.find((p) => p.name === 'Aiko Tanaka')?.city).toBe('tokyo');
    expect(state.players.find((p) => p.name === 'Dev Patel')?.city).toBe('london');
    expect(state.players.find((p) => p.name === 'Rita Ricci')?.level).toBe(levelFor(state.holdings.filter((h) => h.playerId === 'r-rita' && h.tenths >= 50).length));
  });

  it('signs in by name with starting cash, resumes later, persists and notifies listeners', async () => {
    const storage = new MemoryStorage();
    const backend = new DemoBackend({ storage });
    let calls = 0;
    const stop = backend.subscribe(() => {
      calls += 1;
    });
    await backend.signIn('Mango', '', '');
    expect(calls).toBeGreaterThan(0);
    stop();
    const first = await backend.fetchCity();
    const me = first.players.find((p) => p.id === first.meId);
    expect(me).toMatchObject({ name: 'Mango', cash: 10000, level: 1, city: 'london' });
    expect(first.players).toHaveLength(6);

    await backend.signOut();
    expect(await backend.currentPlayerId()).toBeNull();
    const before = calls;

    const reopened = new DemoBackend({ storage });
    expect(await reopened.currentPlayerId()).toBeNull();
    await reopened.signIn('mango', '', '');
    const second = await reopened.fetchCity();
    expect(second.players).toHaveLength(6);
    expect(second.meId).toBe(first.meId);
    expect(calls).toBe(before);
    expect(storage.getItem(DEMO_STORAGE_KEY)).toContain('Mango');
  });

  it('rejects an empty name and the names of seeded rivals', async () => {
    const backend = new DemoBackend({ storage: new MemoryStorage() });
    await expectCode(backend.signIn('   ', '', ''), 'name_required');
    await expectCode(backend.signIn('Rita Ricci', '', ''), 'demo_name_taken');
    await expectCode(backend.signIn('aiko tanaka', '', ''), 'demo_name_taken');
  });

  it('refuses actions before sign-in', async () => {
    const backend = new DemoBackend({ storage: new MemoryStorage() });
    const state = await backend.fetchCity();
    await expectCode(backend.buyShares(cheapestFree(state).id, 10), 'not_authenticated');
    await expectCode(backend.sellShares(cheapestFree(state).id, 10), 'not_authenticated');
    await expectCode(backend.makeOffer(cheapestFree(state).id, 'r-rita', 10, 100), 'not_authenticated');
  });
});

describe('demo backend: buying shares', () => {
  it('buys a partial stake from the bank, takes the price and records the sale', async () => {
    const { backend, state, me } = await signIn();
    const venue = cheapestFree(state);
    const cost = shareCost(venue.price, 250);
    expect(cost).toBeLessThanOrEqual(10000);

    await backend.buyShares(venue.id, 250);
    const after = await backend.fetchCity();
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(250);
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(10000 - cost);
    const sale = after.sales[0];
    expect(sale).toMatchObject({ venueId: venue.id, sellerId: null, buyerId: me.id, tenths: 250, price: cost, tax: 0, kind: 'bank_buy' });
    // 25% is a counted stake, so the player levels up to 2.
    expect(after.players.find((p) => p.id === me.id)?.level).toBe(2);
    expect(netWorth(after, me.id)).toBe(10000);
  });

  it('lets a player buy up to 100%, after which the bank has nothing left to sell', async () => {
    const { storage, state, me } = await signIn();
    editState(storage, (raw) => {
      const local = raw.players.find((p) => p.id === raw.meId);
      if (local) local.cash = 200000;
    });
    const fresh = reload(storage);
    const venue = cheapestFree(state);
    const price = venue.price;

    await fresh.buyShares(venue.id, 400);
    await fresh.buyShares(venue.id, 600);
    let after = await fresh.fetchCity();
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(1000);
    expect(ownerTenths(after.holdings, venue.id)).toBe(1000);
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(200000 - price);

    await expectCode(fresh.buyShares(venue.id, 1), 'venue_fully_owned');

    // A venue that is already partly owned can only be bought up to the shares left.
    const partly = after.venues.find((v) => {
      const held = ownerTenths(after.holdings, v.id);
      return held > 0 && held < FULL_TENTHS;
    });
    if (!partly) throw new Error('expected a partly owned venue');
    const left = FULL_TENTHS - ownerTenths(after.holdings, partly.id);
    await expectCode(fresh.buyShares(partly.id, left + 1), 'not_enough_shares_available');
    await fresh.buyShares(partly.id, left);
    after = await fresh.fetchCity();
    expect(ownerTenths(after.holdings, partly.id)).toBe(FULL_TENTHS);
  });

  it('rejects bad amounts, missing venues and stakes the buyer cannot afford', async () => {
    const { backend, state } = await signIn();
    const venue = cheapestFree(state);
    await expectCode(backend.buyShares(venue.id, 0), 'invalid_tenths');
    await expectCode(backend.buyShares(venue.id, 1001), 'invalid_tenths');
    await expectCode(backend.buyShares(venue.id, 10.5), 'invalid_tenths');
    await expectCode(backend.buyShares('no-such-venue', 10), 'venue_not_found');
    await expectCode(backend.buyShares(venue.id, 1000), 'not_enough_cash');
    const after = await backend.fetchCity();
    expect(ownerTenths(after.holdings, venue.id)).toBe(0);
  });

  it('allows spending into the overdraft down to the debt limit, then blocks further spending', async () => {
    const { backend, state, me } = await signIn();
    const venue = freeVenues(state)
      .filter((v) => v.price >= 45000 && v.price <= 60000)
      .sort((a, b) => b.price - a.price)[0];
    if (!venue) throw new Error('expected a mid-priced free venue');
    const tenths = Math.floor((15000 * FULL_TENTHS) / venue.price);
    const cost = shareCost(venue.price, tenths);
    expect(cost).toBeLessThanOrEqual(15000);
    expect(cost).toBeGreaterThan(10000);
    expect(tenths).toBeGreaterThanOrEqual(250);

    await backend.buyShares(venue.id, tenths);
    let after = await backend.fetchCity();
    const cash = after.players.find((p) => p.id === me.id)?.cash as number;
    expect(cash).toBe(10000 - cost);
    expect(cash).toBeLessThan(0);
    expect(cash).toBeGreaterThanOrEqual(-DEBT_LIMIT);

    await expectCode(backend.buyShares(venue.id, 1), 'in_debt');
    await expectCode(backend.buyUpgrade(venue.id, firstUpgradeId(venue.category)), 'in_debt');
    after = await backend.fetchCity();
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(tenths);
  });
});

describe('demo backend: selling to the bank', () => {
  it('keeps 20% tax, pays the rest, and drops the level when the stake falls under 5%', async () => {
    const { backend, state, me } = await signIn();
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 250);
    const held = await backend.fetchCity();
    const price = held.venues.find((v) => v.id === venue.id)?.price as number;
    const cashBefore = held.players.find((p) => p.id === me.id)?.cash as number;
    const quote = sellToBankQuote(price, 100);
    expect(quote.tax).toBe(Math.round(quote.gross * 0.2));

    await backend.sellShares(venue.id, 100);
    const after = await backend.fetchCity();
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(150);
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(cashBefore + quote.proceeds);
    expect(after.sales[0]).toMatchObject({ venueId: venue.id, sellerId: me.id, buyerId: null, tenths: 100, price: quote.proceeds, tax: quote.tax, kind: 'bank_sell' });

    await backend.sellShares(venue.id, 150);
    const done = await backend.fetchCity();
    expect(holdingOf(done.holdings, venue.id, me.id)).toBe(0);
    expect(done.players.find((p) => p.id === me.id)?.level).toBe(1);
  });

  it('refuses to sell more shares than the player holds', async () => {
    const { backend, state } = await signIn();
    const venue = cheapestFree(state);
    await expectCode(backend.sellShares(venue.id, 10), 'not_enough_shares');
    await backend.buyShares(venue.id, 100);
    await expectCode(backend.sellShares(venue.id, 101), 'not_enough_shares');
  });

  it('caps positive inflows, including sale proceeds, at the cash cap for the level', async () => {
    const { backend, storage } = await signIn();
    const state = await backend.fetchCity();
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 50); // level 2, cap 20,000
    editState(storage, (raw) => {
      const local = raw.players.find((p) => p.id === raw.meId);
      if (local) local.cash = 19990;
    });
    const fresh = reload(storage);
    // 50 tenths of the cheapest venue is worth at least GBP 1,000, so proceeds are far above GBP 10.
    await fresh.sellShares(venue.id, 50);
    const after = await fresh.fetchCity();
    const me = after.players.find((p) => p.id === after.meId);
    expect(me?.level).toBe(1);
    expect(me?.cash).toBe(cashCap(2)); // 20,000: the room left under the level-2 cap, nothing more
  });
});

describe('demo backend: upgrades', () => {
  it('needs a 25% stake, charges cost from base price and raises visitors and rent for everyone', async () => {
    const { backend, state, me } = await signIn();
    const cafe = freeVenues(state)
      .filter((v) => v.category === 'cafe' && shareCost(v.price, 250) <= 10000)
      .sort((a, b) => a.price - b.price)[0];
    if (!cafe) throw new Error('expected an affordable cafe');
    await backend.buyShares(cafe.id, 250);
    const before = await backend.fetchCity();
    const cashBefore = before.players.find((p) => p.id === me.id)?.cash as number;
    const def = upgradesFor('cafe')[0];
    const cost = upgradeCost(cafe, def);

    await backend.buyUpgrade(cafe.id, def.id);
    const after = await backend.fetchCity();
    const venue = after.venues.find((v) => v.id === cafe.id) as Venue;
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(cashBefore - cost);
    expect(venue.visitors).toBe(Math.round(cafe.baseVisitors * (1 + def.visitorsPct / 100)));
    expect(venue.rentPerVisitor).toBe(Math.round(cafe.baseRentPerVisitor * (1 + def.rentPct / 100)));
    expect(after.upgrades).toContainEqual(expect.objectContaining({ venueId: cafe.id, upgradeId: def.id, boughtBy: me.id }));

    await expectCode(backend.buyUpgrade(cafe.id, def.id), 'upgrade_already_bought');
    await expectCode(backend.buyUpgrade(cafe.id, 'jacuzzi'), 'upgrade_not_found');
  });

  it('refuses upgrades for players holding less than 25% or a venue that does not exist', async () => {
    const { backend, state } = await signIn();
    const venue = cheapestFree(state);
    const upgradeId = firstUpgradeId(venue.category);
    await expectCode(backend.buyUpgrade(venue.id, upgradeId), 'need_quarter_share'); // not an owner at all
    await backend.buyShares(venue.id, 200);
    await expectCode(backend.buyUpgrade(venue.id, upgradeId), 'need_quarter_share');
    await expectCode(backend.buyUpgrade('missing', upgradeId), 'venue_not_found');
  });
});
