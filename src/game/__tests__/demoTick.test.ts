import { describe, expect, it } from 'vitest';
import { GameError } from '../errors';
import {
  DEBT_LIMIT,
  cashCap,
  grossDailyRent,
  holdingOf,
  netDailyForShare,
  sellToBankQuote,
  shareCost,
} from '../rules';
import type { Venue } from '../types';
import {
  MemoryStorage,
  round10,
  expectCode,
  signIn,
  cheapestFree,
  editState,
  reload,
} from './demoKit';

describe('demo backend: daily tick', () => {
  it('moves the day, pays each holder rent minus running costs, and logs the day', async () => {
    const { backend, state, me } = await signIn();
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 250);
    const before = await backend.fetchCity();
    const cashBefore = before.players.find((p) => p.id === me.id)?.cash as number;
    const slice = netDailyForShare(venue, 250);
    expect(slice.rent).toBeGreaterThan(slice.costs); // running costs are 22% of gross rent

    await backend.runTick();
    const after = await backend.fetchCity();
    expect(after.day).toBe(13);
    expect(after.ticks[0]).toMatchObject({ day: 13, summary: { propertiesRepriced: 90, bankruptcies: 0 } });
    expect(after.ticks[0].summary.rentPaid).toBeGreaterThanOrEqual(slice.rent);
    expect(after.ticks[0].summary.costsPaid).toBeGreaterThanOrEqual(slice.costs);
    // With random() = 0.5 prices drift by exactly +0.1%, so the rent was computed on the pre-drift venue.
    expect(after.players.find((p) => p.id === me.id)?.cash).toBe(cashBefore + slice.net);
    expect(after.venues.find((v) => v.id === venue.id)?.visitors).toBe(venue.visitors);
    expect(after.venues.find((v) => v.id === venue.id)?.rentPerVisitor).toBe(venue.rentPerVisitor);
    // Rivals who own shares also get paid every tick.
    expect(after.ticks[0].summary.rentPaid).toBeGreaterThan(slice.rent);
  });

  it('drifts prices up or down a little inside the 50%..200% band of base price', async () => {
    const storageA = new MemoryStorage();
    const storageB = new MemoryStorage();
    const base = await signIn(storageA).then((r) => r.state);
    const up = await signIn(storageB, () => 1).then((r) => r.backend);
    const down = reload(storageA, () => 0);

    await up.runTick();
    await down.runTick();
    const [upCity, downCity] = await Promise.all([up.fetchCity(), down.fetchCity()]);

    for (const venue of base.venues) {
      const basePrice = venue.basePrice;
      const hi = upCity.venues.find((v) => v.id === venue.id) as Venue;
      const lo = downCity.venues.find((v) => v.id === venue.id) as Venue;
      expect(hi.price).toBe(Math.min(Math.round(basePrice * 2), Math.round(venue.price * 1.031)));
      expect(lo.price).toBe(Math.max(Math.round(basePrice * 0.5), Math.round(venue.price * 0.971)));
      expect(lo.price).toBeLessThanOrEqual(venue.price);
      expect(hi.price).toBeGreaterThanOrEqual(venue.price);
      expect(hi.price).toBeLessThanOrEqual(Math.round(basePrice * 2));
      expect(lo.price).toBeGreaterThanOrEqual(Math.round(basePrice * 0.5));
      expect(hi.visitors).toBe(venue.visitors);
    }
  });

  it('answers the player offers at the next tick: good offers are accepted, lowballs refused', async () => {
    const { backend, state, me } = await signIn();
    const venues = state.venues
      .map((venue) => {
        const holder = state.holdings
          .filter((h) => h.venueId === venue.id && ['r-rita', 'r-dev', 'r-nora'].includes(h.playerId) && h.tenths >= 100)
          .sort((a, b) => b.tenths - a.tenths)[0];
        return { venue, holder };
      })
      .filter((item) => item.holder && shareCost(item.venue.price, 100) <= 8000);
    expect(venues.length).toBeGreaterThanOrEqual(2);

    const good = venues[0];
    const sellerId = (good.holder as NonNullable<typeof good.holder>).playerId;
    const fair = shareCost(good.venue.price, 100);
    const offerPrice = round10(fair * 1.2);
    const heldBefore = holdingOf(state.holdings, good.venue.id, sellerId);

    await backend.makeOffer(good.venue.id, sellerId, 100, offerPrice);
    const pending = await backend.fetchCity();
    const pendingOffer = pending.offers.find((o) => o.buyerId === me.id && o.status === 'pending');
    expect(pendingOffer).toMatchObject({ venueId: good.venue.id, sellerId, tenths: 100, price: offerPrice });
    expect(pending.players.find((p) => p.id === me.id)?.cash).toBe(10000); // cash is not locked

    const low = venues[1];
    const lowSeller = (low.holder as NonNullable<typeof low.holder>).playerId;
    await backend.makeOffer(low.venue.id, lowSeller, 100, 100);

    await backend.runTick();
    const after = await backend.fetchCity();
    const answered = after.offers.find((o) => o.id === pendingOffer?.id);
    expect(answered?.status).toBe('accepted');
    expect(holdingOf(after.holdings, good.venue.id, me.id)).toBe(100);
    expect(holdingOf(after.holdings, good.venue.id, sellerId)).toBe(heldBefore - 100);
    expect(after.sales.some((s) => s.kind === 'offer' && s.buyerId === me.id && s.venueId === good.venue.id && s.tax === 0)).toBe(true);
    const refused = after.offers.find((o) => o.buyerId === me.id && o.venueId === low.venue.id);
    expect(refused?.status).toBe('refused');
    expect(holdingOf(after.holdings, low.venue.id, me.id)).toBe(0);
  });

  it('checks offers when they are made: own offer, price, shares and cash', async () => {
    const { backend, state, me } = await signIn();
    const venue = cheapestFree(state);
    await expectCode(backend.makeOffer(venue.id, me.id, 100, 100), 'own_offer');
    const holder = state.holdings.find((h) => h.tenths >= 100 && h.tenths < 1000 && ['r-rita', 'r-dev', 'r-nora'].includes(h.playerId));
    if (!holder) throw new Error('expected a rival holding');
    await expectCode(backend.makeOffer(holder.venueId, holder.playerId, 100, 0), 'invalid_price');
    await expectCode(backend.makeOffer(holder.venueId, holder.playerId, 100, 999999), 'not_enough_cash');
    await expectCode(backend.makeOffer(holder.venueId, holder.playerId, holder.tenths + 1, 100), 'seller_not_enough_shares');
    await expectCode(backend.makeOffer(holder.venueId, holder.playerId, 0, 100), 'invalid_tenths');
  });

  it('lets the player withdraw an offer and answer offers from rivals', async () => {
    const { backend, state, me } = await signIn();
    const target = state.holdings.find((h) => h.tenths >= 100 && ['r-rita', 'r-dev', 'r-nora'].includes(h.playerId) && shareCost(state.venues.find((v) => v.id === h.venueId)?.price ?? 1, 100) <= 8000);
    if (!target) throw new Error('expected a rival holding');
    await backend.makeOffer(target.venueId, target.playerId, 100, 500);
    const pending = (await backend.fetchCity()).offers.find((o) => o.buyerId === me.id && o.status === 'pending');
    if (!pending) throw new Error('expected a pending offer');

    // Rivals' offers cannot be answered by the player.
    await expectCode(backend.respondOffer(pending.id, true), 'not_your_offer');
    await backend.cancelOffer(pending.id);
    await expectCode(backend.cancelOffer(pending.id), 'offer_not_pending');
    await expectCode(backend.respondOffer(pending.id, true), 'offer_not_pending');
    expect((await backend.fetchCity()).offers.find((o) => o.id === pending.id)?.status).toBe('withdrawn');

    // Own a stake, then tick until a rival makes a cash offer to the player.
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 250);
    let incoming: { id: number; tenths: number; price: number } | null = null;
    for (let i = 0; i < 80 && !incoming; i += 1) {
      await backend.runTick();
      const now = await backend.fetchCity();
      const offer = now.offers.find((o) => o.status === 'pending' && o.sellerId === me.id);
      if (offer) incoming = offer;
    }
    expect(incoming).not.toBeNull();
    if (!incoming) return;
    const before = await backend.fetchCity();
    const heldBefore = holdingOf(before.holdings, venue.id, me.id);
    const cashBefore = before.players.find((p) => p.id === me.id)?.cash as number;
    const cap = cashCap(before.players.find((p) => p.id === me.id)?.level ?? 1);
    try {
      await backend.respondOffer(incoming.id, true);
    } catch (error) {
      // A rival may have spent its cash in the meantime; then the offer cannot be paid.
      expect(error).toBeInstanceOf(GameError);
      expect((error as GameError).code).toBe('buyer_cannot_pay');
      return;
    }
    const after = await backend.fetchCity();
    expect(after.offers.find((o) => o.id === incoming?.id)?.status).toBe('accepted');
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(heldBefore - incoming.tenths);
    const cashAfter = after.players.find((p) => p.id === me.id)?.cash as number;
    expect(cashAfter).toBe(Math.min(cap, cashBefore + incoming.price));
    expect(after.sales.some((s) => s.kind === 'offer' && s.sellerId === me.id && s.tax === 0)).toBe(true);
  });

  it('banks 2% daily interest on debt and bankrupts a player below the debt limit', async () => {
    const { backend, storage, state, me } = await signIn();
    const venue = cheapestFree(state);
    await backend.buyShares(venue.id, 50);
    const gross = grossDailyRent(venue);
    const rent = Math.round((gross * 5) / 1000);
    const costs = Math.round((venue.dailyCost * 5) / 1000);
    const proceeds = sellToBankQuote(venue.price, 5).proceeds;

    editState(storage, (raw) => {
      const local = raw.players.find((p) => p.id === raw.meId);
      if (local) local.cash = -4990;
      for (const h of raw.holdings) {
        if (h.playerId === me.id && h.venueId === venue.id) h.tenths = 5;
      }
      raw.listings.push({ id: raw.nextId++, venueId: venue.id, sellerId: me.id, tenths: 3, askPrice: 5000, status: 'open', buyerId: null, createdAt: new Date().toISOString(), resolvedAt: null });
      raw.offers.push({ id: raw.nextId++, venueId: venue.id, buyerId: 'r-dev', sellerId: me.id, tenths: 5, price: 1000, status: 'pending', createdAt: new Date().toISOString(), resolvedAt: null });
    });
    const fresh = reload(storage);
    await fresh.runTick();
    const after = await fresh.fetchCity();
    const local = after.players.find((p) => p.id === me.id);
    const interest = Math.ceil(4990 * 0.02); // 100
    const bankrupt = -4990 + rent - costs - interest < -DEBT_LIMIT;
    expect(bankrupt).toBe(true);
    // Every holding is sold to the bank at 80% and the debt is written off.
    expect(holdingOf(after.holdings, venue.id, me.id)).toBe(0);
    expect(local?.cash).toBe(Math.max(0, -4990 + rent - costs - interest + proceeds));
    expect(local?.level).toBe(1);
    expect(after.ticks[0].summary.bankruptcies).toBe(1);
    const sale = after.sales.find((s) => s.kind === 'bankruptcy' && s.sellerId === me.id);
    const gross5 = shareCost(venue.price, 5);
    expect(sale).toMatchObject({ venueId: venue.id, tenths: 5, price: proceeds, tax: gross5 - proceeds });
    expect(sale?.tax).toBe(Math.round(gross5 * 0.2));
    expect(after.listings.find((l) => l.sellerId === me.id)?.status).toBe('cancelled');
    expect(after.offers.find((o) => o.sellerId === me.id && o.buyerId === 'r-dev')?.status).toBe('refused');
  });
});
