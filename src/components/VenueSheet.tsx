import { useState } from 'react';
import { areaOf, categoryOf, formatPct as pctLabel } from '../game/city';
import {
  DEBT_LIMIT,
  FULL_TENTHS,
  UPGRADE_MIN_TENTHS,
  avatarColor,
  formatMoney,
  grossDailyRent,
  holdingOf,
  initials,
  netDailyForShare,
  ownerTenths,
  sellToBankQuote,
  shareCost,
  shortName,
  upgradeOptionsFor,
  venueHoldings,
} from '../game/rules';
import type { CityState, Venue } from '../game/types';

interface VenueSheetProps {
  city: CityState;
  meId: string;
  venue: Venue;
  busy: boolean;
  onClose: () => void;
  onBuy: (tenths: number) => void;
  onSell: (tenths: number) => void;
  onUpgrade: (upgradeId: string) => void;
  onList: (tenths: number, askPrice: number) => void;
  onOffer: (sellerId: string, tenths: number, price: number) => void;
}

function round10(value: number): number {
  return Math.round(value / 10) * 10;
}

/** Parse a percent typed by the player (like "12.5") into tenths, clamped to 0..maxTenths. */
function parseTenths(input: string, maxTenths: number): number {
  const value = Number(input);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(maxTenths, Math.round(value * 10)));
}

function tenthsInput(tenths: number): string {
  const pct = tenths / 10;
  return Number.isInteger(pct) ? pct.toFixed(0) : pct.toFixed(1);
}

const BUY_CHIPS: { label: string; tenths: number }[] = [
  { label: '1%', tenths: 10 },
  { label: '5%', tenths: 50 },
  { label: '10%', tenths: 100 },
  { label: '25%', tenths: 250 },
];

export function VenueSheet({ city, meId, venue, busy, onClose, onBuy, onSell, onUpgrade, onList, onOffer }: VenueSheetProps) {
  const cat = categoryOf(venue.category);
  const area = areaOf(venue.area);
  const me = city.players.find((p) => p.id === meId);
  const holdings = venueHoldings(city.holdings, venue.id);
  const held = ownerTenths(city.holdings, venue.id);
  const myTenths = holdingOf(city.holdings, venue.id, meId);
  const available = FULL_TENTHS - held;
  const others = holdings.filter((h) => h.playerId !== meId);
  const nameOf = (playerId: string) => {
    if (playerId === meId) return 'You';
    return city.players.find((p) => p.id === playerId)?.name ?? 'Landlord';
  };

  const gross = grossDailyRent(venue);
  const slice = myTenths > 0 ? netDailyForShare(venue, myTenths) : null;
  const upgrades = upgradeOptionsFor(venue, city.upgrades, myTenths);

  // --- Buy from the bank ---
  const [buyInput, setBuyInput] = useState(() => tenthsInput(Math.min(10, available > 0 ? available : 10)));
  const buyTenths = Math.min(available, parseTenths(buyInput, FULL_TENTHS));
  const buyCost = shareCost(venue.price, buyTenths);
  const cash = me?.cash ?? 0;
  const overdraft = buyCost > cash ? buyCost - cash : 0;
  const buyBlocked = !me || cash < 0 || cash - buyCost < -DEBT_LIMIT;

  // --- Sell to the bank ---
  const [sellInput, setSellInput] = useState(() => tenthsInput(myTenths));
  const sellTenths = Math.min(myTenths, parseTenths(sellInput, FULL_TENTHS));
  const quote = sellToBankQuote(venue.price, sellTenths);

  // --- List for sale ---
  const [listInput, setListInput] = useState(() => tenthsInput(myTenths));
  const listTenths = Math.min(myTenths, parseTenths(listInput, FULL_TENTHS));
  const [askInput, setAskInput] = useState(() =>
    String(Math.max(1, round10(shareCost(venue.price, myTenths) * 1.05))),
  );
  const askPrice = Math.round(Number(askInput));
  const askValid = Number.isFinite(askPrice) && askPrice >= 1;

  // --- Make an offer ---
  const [sellerChoice, setSellerChoice] = useState(() => others[0]?.playerId ?? '');
  const sellerId = others.some((h) => h.playerId === sellerChoice) ? sellerChoice : (others[0]?.playerId ?? '');
  const sellerTenths = holdingOf(city.holdings, venue.id, sellerId);
  const [offerInput, setOfferInput] = useState(() => tenthsInput(Math.min(100, sellerTenths || 100)));
  const offerTenths = Math.min(sellerTenths, parseTenths(offerInput, FULL_TENTHS));
  const suggestedOffer = Math.max(1, round10(shareCost(venue.price, offerTenths) * 1.05));
  const [offerPriceInput, setOfferPriceInput] = useState('');
  const offerPrice = offerPriceInput === '' ? suggestedOffer : Math.round(Number(offerPriceInput));
  const offerPriceValid = Number.isFinite(offerPrice) && offerPrice >= 1;

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section className="sheet" role="dialog" aria-modal="true" aria-labelledby="venue-title" style={{ ['--district' as string]: cat.color }}>
        <div className="sheet-grab" aria-hidden="true" />
        <header className="sheet-head">
          <div>
            <span className="sheet-district">
              {cat.name} · {area.name}
            </span>
            <h2 id="venue-title">{venue.name}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close venue" onClick={onClose}>
            ×
          </button>
        </header>

        <dl className="stats stats--venue">
          <div>
            <dt>Visitors / day</dt>
            <dd>{venue.visitors.toLocaleString('en-GB')}</dd>
          </div>
          <div>
            <dt>Rent / day (100%)</dt>
            <dd>{formatMoney(gross)}</dd>
          </div>
          <div>
            <dt>Running cost / day</dt>
            <dd>{formatMoney(venue.dailyCost)}</dd>
          </div>
          <div>
            <dt>Price per 1%</dt>
            <dd>{formatMoney(shareCost(venue.price, 10))}</dd>
          </div>
          <div>
            <dt>Full price (100%)</dt>
            <dd>{formatMoney(venue.price)}</dd>
          </div>
          <div>
            <dt>Your daily net</dt>
            <dd>
              {slice ? (
                <>
                  {formatMoney(slice.net)}
                  <small className="dd-sub">
                    {formatMoney(slice.rent)} rent − {formatMoney(slice.costs)} costs
                  </small>
                </>
              ) : (
                '—'
              )}
            </dd>
          </div>
        </dl>

        <div className="own-block">
          <div className="own-head">
            <h3>Ownership</h3>
            <span className="panel-sub">
              {held === 0 ? 'Bank holds 100%' : held >= FULL_TENTHS ? '100% owned — closed to the bank' : `${pctLabel(held)} owned`}
            </span>
          </div>
          <div className="own-bar" aria-hidden="true">
            {holdings.map((h) => (
              <span
                key={h.playerId}
                style={{
                  width: `${h.tenths / 10}%`,
                  background: h.playerId === meId ? 'var(--mango)' : avatarColor(h.playerId),
                }}
              />
            ))}
          </div>
          {holdings.length === 0 ? (
            <p className="panel-empty">Nobody owns this venue yet. Buy any slice from the bank to start earning rent.</p>
          ) : (
            <ul className="holders">
              {holdings.map((h) => {
                const holder = city.players.find((p) => p.id === h.playerId);
                const net = netDailyForShare(venue, h.tenths).net;
                return (
                  <li key={h.playerId}>
                    <span className="avatar avatar--sm" style={{ background: h.playerId === meId ? 'var(--mango)' : avatarColor(h.playerId) }} aria-hidden="true">
                      {initials(nameOf(h.playerId))}
                    </span>
                    <span className="holder-name">
                      <strong>{holder ? nameOf(h.playerId) : 'Landlord'}</strong>
                      <span>
                        {pctLabel(h.tenths)} · {formatMoney(shareCost(venue.price, h.tenths))} value
                      </span>
                    </span>
                    <span className="holder-net">{formatMoney(net)}/day</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {available > 0 ? (
          <div className="trade-block">
            <h3>Buy from the bank</h3>
            <p className="trade-lead">
              {available >= FULL_TENTHS
                ? 'The whole venue is available. Pick any stake from 0.1% to 100%.'
                : `${pctLabel(available)} is still held by the bank. When it runs out nobody can buy from the bank again — only make offers to owners.`}
            </p>
            <div className="chips-row">
              {BUY_CHIPS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  className="chip-btn chip-btn--small"
                  aria-pressed={buyTenths === Math.min(chip.tenths, available)}
                  onClick={() => setBuyInput(tenthsInput(Math.min(chip.tenths, available)))}
                >
                  {chip.label}
                </button>
              ))}
              <button
                type="button"
                className="chip-btn chip-btn--small"
                onClick={() => setBuyInput(tenthsInput(Math.max(1, Math.floor((Math.max(cash, 0) * FULL_TENTHS) / venue.price))))}
              >
                Max with cash
              </button>
            </div>
            <div className="trade-row">
              <label className="input-wrap">
                <span>Stake %</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  max={available / 10}
                  step={0.1}
                  value={buyInput}
                  onChange={(event) => setBuyInput(event.target.value)}
                  aria-label="Percent to buy"
                />
              </label>
              <div className="trade-quote">
                <span>Cost</span>
                <strong>{formatMoney(buyCost)}</strong>
              </div>
            </div>
            {myTenths + buyTenths < UPGRADE_MIN_TENTHS && myTenths < UPGRADE_MIN_TENTHS && (
              <p className="trade-hint">Hold 25% or more to buy upgrades · 5% or more counts toward your level.</p>
            )}
            {!me ? null : cash < 0 ? (
              <p className="form-note form-note--error">You are in debt ({formatMoney(cash)}). Rent must bring your cash back above £0 before you can buy.</p>
            ) : overdraft > 0 ? (
              <p className="form-note form-note--warn">
                This uses your overdraft: you would owe {formatMoney(overdraft)} (limit {formatMoney(DEBT_LIMIT)}). Debt is
                charged 2% interest every day; below -{formatMoney(DEBT_LIMIT)} you go bankrupt.
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn--primary btn--wide"
              disabled={busy || buyTenths < 1 || buyBlocked}
              onClick={() => onBuy(buyTenths)}
            >
              {busy ? 'One moment…' : buyTenths < 1 ? 'Enter a stake to buy' : `Buy ${pctLabel(buyTenths)} for ${formatMoney(buyCost)}`}
            </button>
          </div>
        ) : (
          <p className="form-note form-note--info">
            This venue is 100% owned. The bank has nothing left to sell — make an offer to one of its owners below.
          </p>
        )}

        {myTenths > 0 && (
          <div className="trade-block">
            <h3>Sell to the bank</h3>
            <p className="trade-lead">The bank charges 20% tax on the sale. You are paid 80% of the market value.</p>
            <div className="trade-row">
              <label className="input-wrap">
                <span>Sell %</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  max={myTenths / 10}
                  step={0.1}
                  value={sellInput}
                  onChange={(event) => setSellInput(event.target.value)}
                  aria-label="Percent to sell to the bank"
                />
              </label>
              <div className="trade-quote">
                <span>
                  Value {formatMoney(quote.gross)} · tax {formatMoney(quote.tax)}
                </span>
                <strong>You get {formatMoney(quote.proceeds)}</strong>
              </div>
            </div>
            <div className="chips-row">
              <button type="button" className="chip-btn chip-btn--small" onClick={() => setSellInput(tenthsInput(Math.max(1, Math.round(myTenths / 2))))}>
                Half
              </button>
              <button type="button" className="chip-btn chip-btn--small" onClick={() => setSellInput(tenthsInput(myTenths))}>
                All my {pctLabel(myTenths)}
              </button>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--wide"
              disabled={busy || sellTenths < 1}
              onClick={() => onSell(sellTenths)}
            >
              {sellTenths < 1 ? 'Enter a stake to sell' : `Sell ${pctLabel(sellTenths)} to the bank for ${formatMoney(quote.proceeds)}`}
            </button>
          </div>
        )}

        {myTenths > 0 && (
          <div className="trade-block">
            <h3>Sell to another player</h3>
            <p className="trade-lead">List shares on the market at your price. No tax when another player buys them.</p>
            <div className="trade-row">
              <label className="input-wrap">
                <span>Stake %</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  max={myTenths / 10}
                  step={0.1}
                  value={listInput}
                  onChange={(event) => setListInput(event.target.value)}
                  aria-label="Percent to list for sale"
                />
              </label>
              <label className="input-wrap">
                <span>Ask price £</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={10}
                  value={askInput}
                  onChange={(event) => setAskInput(event.target.value)}
                  aria-label="Ask price in pounds"
                />
              </label>
            </div>
            <p className="trade-hint">
              Market value of {pctLabel(listTenths)} is {formatMoney(shareCost(venue.price, listTenths))}.
            </p>
            <button
              type="button"
              className="btn btn--ghost btn--wide"
              disabled={busy || listTenths < 1 || !askValid}
              onClick={() => onList(listTenths, askPrice)}
            >
              {listTenths < 1 || !askValid ? 'Enter a stake and a price' : `List ${pctLabel(listTenths)} for ${formatMoney(askPrice)}`}
            </button>
          </div>
        )}

        {others.length > 0 && (
          <div className="trade-block">
            <h3>Make an offer to an owner</h3>
            <p className="trade-lead">
              A cash offer for part of someone else&apos;s shares. It waits until they accept or refuse; the money is
              only taken if they accept. No tax.
            </p>
            <div className="trade-row">
              <label className="input-wrap">
                <span>Owner</span>
                <select value={sellerId} onChange={(event) => setSellerChoice(event.target.value)} aria-label="Owner to make an offer to">
                  {others.map((h) => (
                    <option key={h.playerId} value={h.playerId}>
                      {shortName(nameOf(h.playerId))} · holds {pctLabel(h.tenths)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="input-wrap">
                <span>Stake %</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  max={sellerTenths / 10}
                  step={0.1}
                  value={offerInput}
                  onChange={(event) => setOfferInput(event.target.value)}
                  aria-label="Percent to offer for"
                />
              </label>
            </div>
            <div className="trade-row">
              <label className="input-wrap">
                <span>Offer £</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={10}
                  value={offerPriceInput === '' ? String(suggestedOffer) : offerPriceInput}
                  onChange={(event) => setOfferPriceInput(event.target.value)}
                  aria-label="Offer price in pounds"
                />
              </label>
              <div className="trade-quote">
                <span>Market value</span>
                <strong>{formatMoney(shareCost(venue.price, offerTenths))}</strong>
              </div>
            </div>
            <button
              type="button"
              className="btn btn--mint btn--wide"
              disabled={busy || offerTenths < 1 || !offerPriceValid}
              onClick={() => onOffer(sellerId, offerTenths, offerPrice)}
            >
              {offerTenths < 1 || !offerPriceValid ? 'Enter a stake and an offer' : `Offer ${formatMoney(offerPrice)} for ${pctLabel(offerTenths)}`}
            </button>
            {cash >= 0 && offerPriceValid && offerPrice > cash && (
              <p className="trade-hint">
                More than your {formatMoney(cash)} cash: if the owner accepts, {formatMoney(offerPrice - cash)} would come
                from your overdraft (limit {formatMoney(DEBT_LIMIT)}).
              </p>
            )}
          </div>
        )}

        <div className="trade-block">
          <h3>Upgrades</h3>
          <p className="trade-lead">
            {myTenths >= UPGRADE_MIN_TENTHS
              ? 'Each upgrade lifts visitors or the rent per visitor for every owner. You pay the full cost.'
              : `You hold ${pctLabel(myTenths)}. Own at least 25% to buy upgrades for this venue.`}
          </p>
          <ul className="upgrade-list">
            {upgrades.map(({ def, bought, effect }) => (
              <li key={def.id} className={`upgrade${bought ? ' upgrade--bought' : ''}`}>
                <div className="upgrade-top">
                  <strong>{def.name}</strong>
                  {bought ? (
                    <span className="tag tag--mine">Installed</span>
                  ) : (
                    <span className="upgrade-cost">{formatMoney(effect.cost)}</span>
                  )}
                </div>
                <p className="upgrade-blurb">{def.blurb}</p>
                <p className="upgrade-meta">
                  {def.visitorsPct > 0 && <span className="tag">+{def.visitorsPct}% visitors</span>}
                  {def.rentPct > 0 && <span className="tag">+{def.rentPct}% rent</span>}
                  {!bought && effect.extraRentPerDay > 0 && (
                    <span>
                      +{formatMoney(effect.extraRentPerDay)}/day
                      {effect.paybackDays !== null && ` · pays back in ${effect.paybackDays} days`}
                      {effect.yourPaybackDays !== null && effect.yourPaybackDays !== effect.paybackDays && myTenths > 0 && ` (${effect.yourPaybackDays} for your share)`}
                    </span>
                  )}
                </p>
                {!bought && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--small upgrade-buy"
                    disabled={busy || myTenths < UPGRADE_MIN_TENTHS}
                    onClick={() => onUpgrade(def.id)}
                  >
                    {myTenths < UPGRADE_MIN_TENTHS ? 'Needs 25% stake' : `Buy for ${formatMoney(effect.cost)}`}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>

        <p className="panel-foot">
          Rent and running costs are settled automatically on the daily tick, whether or not you are online. Prices
          drift a little each day.
        </p>
      </section>
    </>
  );
}
