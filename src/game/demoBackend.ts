import { GameError } from './errors';
import {
  DEBT_INTEREST_RATE,
  DEBT_LIMIT,
  FULL_TENTHS,
  INFLATION_DRIFT,
  PRICE_CEILING,
  PRICE_FLOOR,
  PRICE_SWING,
  holdingOf,
  ownerTenths,
  sellToBankQuote,
  shareCost,
} from './rules';
import {
  STORAGE_KEY,
  LONDON_RIVAL_IDS,
  hash01,
  round10,
} from './demoCore';
import type { DemoState } from './demoCore';
import { DemoBackendBase } from './demoBase';
export { DEMO_STORAGE_KEY } from './demoCore';
export type { StorageLike, DemoOptions } from './demoCore';

export class DemoBackend extends DemoBackendBase {
  async makeOffer(venueId: string, sellerId: string, tenths: number, price: number): Promise<void> {
    const me = this.me();
    this.venue(venueId);
    const seller = this.player(sellerId);
    if (seller.id === me.id) throw new GameError('own_offer');
    this.requireTenths(tenths);
    this.requirePrice(price);
    if (holdingOf(this.state.holdings, venueId, seller.id) < tenths) throw new GameError('seller_not_enough_shares');
    this.checkCanSpend(me, price);
    this.state.offers.unshift({
      id: this.state.nextId++,
      venueId,
      buyerId: me.id,
      sellerId: seller.id,
      tenths,
      price,
      status: 'pending',
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    });
    this.save();
  }

  async respondOffer(offerId: number, accept: boolean): Promise<void> {
    const me = this.me();
    const offer = this.state.offers.find((o) => o.id === offerId);
    if (!offer) throw new GameError('offer_not_found');
    if (offer.status !== 'pending') throw new GameError('offer_not_pending');
    if (offer.sellerId !== me.id) throw new GameError('not_your_offer');
    const now = new Date().toISOString();
    if (!accept) {
      offer.status = 'refused';
      offer.resolvedAt = now;
      this.save();
      return;
    }
    const venue = this.venue(offer.venueId);
    const buyer = this.player(offer.buyerId);
    if (holdingOf(this.state.holdings, offer.venueId, me.id) < offer.tenths) throw new GameError('seller_not_enough_shares');
    if (buyer.cash < 0 || buyer.cash - offer.price < -DEBT_LIMIT) throw new GameError('buyer_cannot_pay');
    this.removeHolding(offer.venueId, me.id, offer.tenths);
    buyer.cash -= offer.price;
    this.addHolding(offer.venueId, buyer.id, offer.tenths);
    this.credit(me, offer.price);
    offer.status = 'accepted';
    offer.resolvedAt = now;
    this.recordSale({ venueId: venue.id, sellerId: me.id, buyerId: buyer.id, tenths: offer.tenths, price: offer.price, tax: 0, kind: 'offer' });
    this.refreshLevel(me);
    this.refreshLevel(buyer);
    this.save();
  }

  async cancelOffer(offerId: number): Promise<void> {
    const me = this.me();
    const offer = this.state.offers.find((o) => o.id === offerId);
    if (!offer) throw new GameError('offer_not_found');
    if (offer.status !== 'pending') throw new GameError('offer_not_pending');
    if (offer.buyerId !== me.id) throw new GameError('not_your_offer');
    offer.status = 'withdrawn';
    offer.resolvedAt = new Date().toISOString();
    this.save();
  }

  async createListing(venueId: string, tenths: number, askPrice: number): Promise<void> {
    const me = this.me();
    this.venue(venueId);
    this.requireTenths(tenths);
    this.requirePrice(askPrice);
    if (holdingOf(this.state.holdings, venueId, me.id) < tenths) throw new GameError('not_enough_shares');
    this.state.listings.unshift({
      id: this.state.nextId++,
      venueId,
      sellerId: me.id,
      tenths,
      askPrice,
      status: 'open',
      buyerId: null,
      createdAt: new Date().toISOString(),
      resolvedAt: null,
    });
    this.save();
  }

  async cancelListing(listingId: number): Promise<void> {
    const me = this.me();
    const listing = this.state.listings.find((l) => l.id === listingId);
    if (!listing) throw new GameError('listing_not_found');
    if (listing.status !== 'open') throw new GameError('listing_closed');
    if (listing.sellerId !== me.id) throw new GameError('not_your_listing');
    listing.status = 'cancelled';
    listing.resolvedAt = new Date().toISOString();
    this.save();
  }

  async buyListing(listingId: number): Promise<void> {
    const me = this.me();
    const listing = this.state.listings.find((l) => l.id === listingId);
    if (!listing) throw new GameError('listing_not_found');
    if (listing.status !== 'open') throw new GameError('listing_closed');
    if (listing.sellerId === me.id) throw new GameError('own_listing');
    const seller = this.player(listing.sellerId);
    this.venue(listing.venueId);
    if (holdingOf(this.state.holdings, listing.venueId, seller.id) < listing.tenths) throw new GameError('seller_not_enough_shares');
    this.checkCanSpend(me, listing.askPrice);
    this.removeHolding(listing.venueId, seller.id, listing.tenths);
    me.cash -= listing.askPrice;
    this.addHolding(listing.venueId, me.id, listing.tenths);
    this.credit(seller, listing.askPrice);
    listing.status = 'sold';
    listing.buyerId = me.id;
    listing.resolvedAt = new Date().toISOString();
    this.recordSale({
      venueId: listing.venueId,
      sellerId: seller.id,
      buyerId: me.id,
      tenths: listing.tenths,
      price: listing.askPrice,
      tax: 0,
      kind: 'listing',
    });
    this.refreshLevel(me);
    this.refreshLevel(seller);
    this.save();
  }

  async runTick(): Promise<void> {
    const s = this.state;
    const nowIso = new Date().toISOString();
    s.day += 1;
    s.lastTickAt = nowIso;

    // 1. Rent and running costs for every holder.
    let rentPaid = 0;
    let costsPaid = 0;
    for (const holding of [...s.holdings]) {
      const venue = s.venues.find((v) => v.id === holding.venueId);
      const player = s.players.find((p) => p.id === holding.playerId);
      if (!venue || !player) continue;
      const gross = Math.round((venue.visitors * venue.rentPerVisitor) / 100);
      const rent = Math.round((gross * holding.tenths) / FULL_TENTHS);
      const costs = Math.round((venue.dailyCost * holding.tenths) / FULL_TENTHS);
      this.credit(player, rent);
      player.cash -= costs;
      rentPaid += rent;
      costsPaid += costs;
    }

    // 2. Debt interest on negative balances, then bankruptcy for anyone below the debt limit.
    for (const player of s.players) {
      if (player.cash >= 0) continue;
      const interest = Math.ceil(-player.cash * DEBT_INTEREST_RATE);
      player.cash -= interest;
      costsPaid += interest;
    }
    let bankruptcies = 0;
    for (const player of s.players) {
      if (player.cash >= -DEBT_LIMIT) continue;
      bankruptcies += 1;
      let proceeds = 0;
      for (const holding of s.holdings.filter((h) => h.playerId === player.id)) {
        const venue = s.venues.find((v) => v.id === holding.venueId);
        if (!venue) continue;
        const quote = sellToBankQuote(venue.price, holding.tenths);
        proceeds += quote.proceeds;
        this.recordSale(
          { venueId: venue.id, sellerId: player.id, buyerId: null, tenths: holding.tenths, price: quote.proceeds, tax: quote.tax, kind: 'bankruptcy' },
          nowIso,
        );
      }
      s.holdings = s.holdings.filter((h) => h.playerId !== player.id);
      for (const listing of s.listings) {
        if (listing.sellerId === player.id && listing.status === 'open') {
          listing.status = 'cancelled';
          listing.resolvedAt = nowIso;
        }
      }
      for (const offer of s.offers) {
        if (offer.status === 'pending' && (offer.sellerId === player.id || offer.buyerId === player.id)) {
          offer.status = 'refused';
          offer.resolvedAt = nowIso;
        }
      }
      player.cash = Math.max(0, player.cash + proceeds);
      this.refreshLevel(player);
    }

    // 3. Price drift: inflation plus a random swing, clamped to 50%..200% of base price.
    for (const venue of s.venues) {
      const factor = 1 + INFLATION_DRIFT + (this.random() * 2 - 1) * PRICE_SWING;
      const floor = Math.round(venue.basePrice * PRICE_FLOOR);
      const ceiling = Math.round(venue.basePrice * PRICE_CEILING);
      venue.price = Math.min(ceiling, Math.max(floor, Math.round(venue.price * factor)));
    }

    // 4. Rivals answer offers they have received.
    for (const offer of s.offers.filter((o) => o.status === 'pending')) {
      const seller = s.players.find((p) => p.id === offer.sellerId);
      const buyer = s.players.find((p) => p.id === offer.buyerId);
      const venue = s.venues.find((v) => v.id === offer.venueId);
      if (!seller || !buyer || !venue || seller.kind === 'local') continue;
      const fair = shareCost(venue.price, offer.tenths);
      const accepts = offer.price >= Math.round(fair * 1.12);
      const canPay = buyer.cash >= 0 && buyer.cash - offer.price >= -DEBT_LIMIT;
      const hasShares = holdingOf(s.holdings, offer.venueId, seller.id) >= offer.tenths;
      if (accepts && canPay && hasShares) {
        this.removeHolding(offer.venueId, seller.id, offer.tenths);
        buyer.cash -= offer.price;
        this.addHolding(offer.venueId, buyer.id, offer.tenths);
        this.credit(seller, offer.price);
        offer.status = 'accepted';
        offer.resolvedAt = nowIso;
        this.recordSale(
          { venueId: venue.id, sellerId: seller.id, buyerId: buyer.id, tenths: offer.tenths, price: offer.price, tax: 0, kind: 'offer' },
          nowIso,
        );
        this.refreshLevel(seller);
        this.refreshLevel(buyer);
      } else {
        offer.status = 'refused';
        offer.resolvedAt = nowIso;
      }
    }

    // 5. Rivals sometimes make a cash offer to the player.
    const me = s.players.find((p) => p.id === s.meId && p.kind === 'local');
    if (me) {
      const candidates = s.holdings.filter((h) => h.playerId === me.id && h.tenths >= 100);
      let made = false;
      for (const holding of candidates) {
        if (made) break;
        const venue = s.venues.find((v) => v.id === holding.venueId);
        if (!venue) continue;
        const already = s.offers.some(
          (o) => o.status === 'pending' && o.venueId === venue.id && o.sellerId === me.id && LONDON_RIVAL_IDS.includes(o.buyerId),
        );
        if (already) continue;
        if (hash01(`rival-offer:${s.day}:${venue.id}:${me.id}`) > 0.45) continue;
        const buyerId = LONDON_RIVAL_IDS[Math.floor(hash01(`rival-buyer:${s.day}:${venue.id}`) * LONDON_RIVAL_IDS.length)];
        const buyer = s.players.find((p) => p.id === buyerId);
        if (!buyer) continue;
        const tenths = Math.min(holding.tenths, 100 + Math.floor(hash01(`rival-tenths:${s.day}:${venue.id}`) * 250));
        const price = Math.max(1, round10(shareCost(venue.price, tenths) * (0.9 + 0.3 * hash01(`rival-price:${s.day}:${venue.id}`))));
        if (price > buyer.cash) continue;
        s.offers.unshift({
          id: s.nextId++,
          venueId: venue.id,
          buyerId: buyer.id,
          sellerId: me.id,
          tenths,
          price,
          status: 'pending',
          createdAt: nowIso,
          resolvedAt: null,
        });
        made = true;
      }
    }

    // 6. Now and then a rival buys a small stake from the bank.
    for (const rivalId of LONDON_RIVAL_IDS) {
      if (hash01(`rival-bank:${s.day}:${rivalId}`) > 0.5) continue;
      const rival = s.players.find((p) => p.id === rivalId);
      if (!rival) continue;
      const index = Math.floor(hash01(`rival-pick:${s.day}:${rivalId}`) * s.venues.length);
      const venue = s.venues[index];
      const available = FULL_TENTHS - ownerTenths(s.holdings, venue.id);
      const cost = shareCost(venue.price, 50);
      if (available < 50 || rival.cash < cost || rival.cash < 0) continue;
      rival.cash -= cost;
      this.addHolding(venue.id, rival.id, 50);
      this.recordSale({ venueId: venue.id, sellerId: null, buyerId: rival.id, tenths: 50, price: cost, tax: 0, kind: 'bank_buy' }, nowIso);
      this.refreshLevel(rival);
    }

    // 7. Log the tick and trim old history.
    s.ticks.unshift({
      day: s.day,
      tickedAt: nowIso,
      summary: { rentPaid, costsPaid, propertiesRepriced: s.venues.length, bankruptcies },
    });
    if (s.ticks.length > 8) s.ticks.length = 8;
    if (s.offers.length > 80) s.offers.length = 80;
    if (s.listings.length > 80) s.listings.length = 80;

    this.save();
  }

  subscribe(onChange: () => void): () => void {
    this.listeners.add(onChange);
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      try {
        this.state = JSON.parse(event.newValue) as DemoState;
        onChange();
      } catch {
        // Ignore a corrupted write from another tab.
      }
    };
    if (typeof window === 'undefined') {
      return () => {
        this.listeners.delete(onChange);
      };
    }
    window.addEventListener('storage', onStorage);
    return () => {
      this.listeners.delete(onChange);
      window.removeEventListener('storage', onStorage);
    };
  }

  onAuthChange(_onChange: () => void): () => void {
    // Demo auth lives in this tab; the game screen refreshes after its own sign-in and sign-out.
    return () => {};
  }
}
