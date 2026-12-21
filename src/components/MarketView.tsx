import {
  avatarColor,
  biggestOwners,
  formatMoney,
  formatPct,
  initials,
  ownerTenths,
  shareCost,
  timeAgo,
} from '../game/rules';
import type { CityState, Sale } from '../game/types';

interface MarketViewProps {
  city: CityState;
  meId: string;
  busy: boolean;
  onOpenVenue: (venueId: string) => void;
  onRespondOffer: (offerId: number, accept: boolean) => void;
  onCancelOffer: (offerId: number) => void;
  onBuyListing: (listingId: number) => void;
  onCancelListing: (listingId: number) => void;
}

function saleLabel(sale: Sale): string {
  switch (sale.kind) {
    case 'bank_buy':
      return 'Bought from bank';
    case 'bank_sell':
      return 'Sold to bank (20% tax)';
    case 'offer':
      return 'Offer accepted';
    case 'listing':
      return 'Marketplace sale';
    case 'bankruptcy':
      return 'Bankruptcy sale';
  }
}

function saleColor(kind: Sale['kind']): string {
  switch (kind) {
    case 'bank_buy':
      return 'var(--mint)';
    case 'bank_sell':
      return 'var(--mango)';
    case 'offer':
      return '#74a9ff';
    case 'listing':
      return '#c79cff';
    case 'bankruptcy':
      return 'var(--danger)';
  }
}

export function MarketView({ city, meId, busy, onOpenVenue, onRespondOffer, onCancelOffer, onBuyListing, onCancelListing }: MarketViewProps) {
  const nameOf = (id: string | null) => {
    if (!id) return 'the bank';
    if (id === meId) return 'You';
    return city.players.find((p) => p.id === id)?.name ?? 'Landlord';
  };
  const venueOf = (id: string) => city.venues.find((v) => v.id === id);
  const myCash = city.players.find((p) => p.id === meId)?.cash ?? 0;

  const incoming = city.offers.filter((o) => o.status === 'pending' && o.sellerId === meId);
  const outgoing = city.offers.filter((o) => o.status === 'pending' && o.buyerId === meId);
  const openListings = city.listings
    .filter((l) => l.status === 'open')
    .sort((a, b) => Number(a.sellerId === meId) - Number(b.sellerId === meId) || b.createdAt.localeCompare(a.createdAt));
  const recentSales = city.sales.slice(0, 8);
  const owners = biggestOwners(city, 5);

  return (
    <section className="market-view" aria-labelledby="market-title">
      <div className="intro">
        <h1 id="market-title">The market.</h1>
        <p className="intro-text">
          Offers from other landlords, shares listed for sale, and what changed hands lately. Player-to-player deals
          pay no tax.
        </p>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Offers to you</h2>
          <span className="panel-sub">{incoming.length} waiting</span>
        </div>
        {incoming.length === 0 ? (
          <p className="panel-empty">
            No offers right now. When another landlord wants your shares, their cash offer appears here for you to
            accept or refuse.
          </p>
        ) : (
          <ul className="deal-list">
            {incoming.map((offer) => {
              const venue = venueOf(offer.venueId);
              if (!venue) return null;
              const fair = shareCost(venue.price, offer.tenths);
              const pctDiff = Math.round(((offer.price - fair) / Math.max(1, fair)) * 100);
              return (
                <li key={offer.id} className="deal">
                  <div className="deal-main">
                    <button type="button" className="link-btn" onClick={() => onOpenVenue(venue.id)}>
                      {venue.name}
                    </button>
                    <span className="deal-sub">
                      {nameOf(offer.buyerId)} offers <strong>{formatMoney(offer.price)}</strong> for{' '}
                      {formatPct(offer.tenths)}
                    </span>
                    <span className="deal-sub">
                      Market value {formatMoney(fair)} ({pctDiff >= 0 ? '+' : ''}
                      {pctDiff}%) · {timeAgo(offer.createdAt)}
                    </span>
                  </div>
                  <div className="deal-actions">
                    <button type="button" className="btn btn--mint btn--small" disabled={busy} onClick={() => onRespondOffer(offer.id, true)}>
                      Accept
                    </button>
                    <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={() => onRespondOffer(offer.id, false)}>
                      Refuse
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Your offers</h2>
          <span className="panel-sub">{outgoing.length} waiting</span>
        </div>
        {outgoing.length === 0 ? (
          <p className="panel-empty">
            You have no open offers. Open a venue, find an owner under “Make an offer”, and send them a cash offer for
            part of their shares.
          </p>
        ) : (
          <ul className="deal-list">
            {outgoing.map((offer) => {
              const venue = venueOf(offer.venueId);
              if (!venue) return null;
              return (
                <li key={offer.id} className="deal">
                  <div className="deal-main">
                    <button type="button" className="link-btn" onClick={() => onOpenVenue(venue.id)}>
                      {venue.name}
                    </button>
                    <span className="deal-sub">
                      You offered <strong>{formatMoney(offer.price)}</strong> to {nameOf(offer.sellerId)} for{' '}
                      {formatPct(offer.tenths)}
                    </span>
                    <span className="deal-sub">
                      Market value {formatMoney(shareCost(venue.price, offer.tenths))} · sent {timeAgo(offer.createdAt)}
                    </span>
                  </div>
                  <div className="deal-actions">
                    <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={() => onCancelOffer(offer.id)}>
                      Withdraw
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>For sale by owners</h2>
          <span className="panel-sub">{openListings.length} listings</span>
        </div>
        {openListings.length === 0 ? (
          <p className="panel-empty">
            Nothing listed right now. Open a venue you own and use “Sell to another player” to list some shares.
          </p>
        ) : (
          <ul className="deal-list">
            {openListings.map((listing) => {
              const venue = venueOf(listing.venueId);
              if (!venue) return null;
              const mine = listing.sellerId === meId;
              const sellerLeft = ownerTenths(city.holdings.filter((h) => h.playerId === listing.sellerId), venue.id);
              const fair = shareCost(venue.price, listing.tenths);
              const diff = Math.round(((listing.askPrice - fair) / Math.max(1, fair)) * 100);
              return (
                <li key={listing.id} className="deal">
                  <div className="deal-main">
                    <button type="button" className="link-btn" onClick={() => onOpenVenue(venue.id)}>
                      {venue.name}
                    </button>
                    <span className="deal-sub">
                      {mine ? 'You are selling' : `${nameOf(listing.sellerId)} sells`} {formatPct(listing.tenths)} for{' '}
                      <strong>{formatMoney(listing.askPrice)}</strong>
                    </span>
                    <span className="deal-sub">
                      Market value {formatMoney(fair)} ({diff >= 0 ? '+' : ''}
                      {diff}%) · {timeAgo(listing.createdAt)}
                    </span>
                  </div>
                  <div className="deal-actions">
                    {mine ? (
                      <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={() => onCancelListing(listing.id)}>
                        Cancel
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--primary btn--small"
                        disabled={busy || sellerLeft < listing.tenths || myCash < 0}
                        onClick={() => onBuyListing(listing.id)}
                      >
                        Buy {formatMoney(listing.askPrice)}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="market-grid">
        <div className="panel">
          <div className="panel-head">
            <h2>Recent sales</h2>
            <span className="panel-sub">last {recentSales.length}</span>
          </div>
          {recentSales.length === 0 ? (
            <p className="panel-empty">No sales yet.</p>
          ) : (
            <ul className="sale-list">
              {recentSales.map((sale) => {
                const venue = venueOf(sale.venueId);
                return (
                  <li key={sale.id} className="sale">
                    <i style={{ background: saleColor(sale.kind) }} aria-hidden="true" />
                    <div className="sale-main">
                      <strong>{venue ? venue.name : 'Venue'}</strong>
                      <span>
                        {formatPct(sale.tenths)} · {formatMoney(sale.price)}
                        {sale.tax > 0 ? ` (${formatMoney(sale.tax)} tax)` : ''} · {saleLabel(sale)}
                      </span>
                      <span>
                        {sale.buyerId && sale.sellerId
                          ? `${nameOf(sale.sellerId)} → ${nameOf(sale.buyerId)}`
                          : sale.kind === 'bank_buy'
                            ? 'Bank → buyer'
                            : `${nameOf(sale.sellerId)} → bank`}
                        {' · '}
                        {timeAgo(sale.createdAt)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="panel">
          <div className="panel-head">
            <h2>Biggest owners</h2>
            <span className="panel-sub">by stake value</span>
          </div>
          {owners.length === 0 ? (
            <p className="panel-empty">Nobody owns anything yet. Be the first.</p>
          ) : (
            <ol className="owner-list">
              {owners.map((row, index) => (
                <li key={row.player.id} className={row.player.id === meId ? 'owner-row owner-row--me' : 'owner-row'}>
                  <span className="leader-rank">{index + 1}</span>
                  <span className="avatar avatar--sm" style={{ background: row.player.id === meId ? 'var(--mango)' : avatarColor(row.player.id) }} aria-hidden="true">
                    {initials(row.player.name)}
                  </span>
                  <span className="owner-name">
                    <strong>{row.player.name}</strong>
                    <span>
                      {row.venues} {row.venues === 1 ? 'venue' : 'venues'} · {row.player.city === 'london' ? 'London' : row.player.city}
                    </span>
                  </span>
                  <strong className="leader-worth">{formatMoney(row.value)}</strong>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      <p className="panel-foot market-foot">
        Offers and listings are tax free for both sides; the bank keeps 20% when you sell to it. Rival landlords
        answer offers on the daily tick in demo mode, and buyers and sellers answer for themselves in the live city.
      </p>
    </section>
  );
}
