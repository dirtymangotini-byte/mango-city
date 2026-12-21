import { areaOf, categoryOf } from '../game/city';
import {
  DEBT_INTEREST_RATE,
  DEBT_LIMIT,
  MIN_LEVEL_STAKE_TENTHS,
  cashCap,
  countedVenuesInState,
  dailyTotals,
  formatMoney,
  formatPct,
  holdingsValue,
  initials,
  netDailyForShare,
  netWorth,
  shareCost,
  venuesForLevel,
} from '../game/rules';
import type { CityState } from '../game/types';

interface ProfileViewProps {
  city: CityState;
  meId: string;
  onOpenVenue: (venueId: string) => void;
}

export function ProfileView({ city, meId, onOpenVenue }: ProfileViewProps) {
  const me = city.players.find((p) => p.id === meId);
  if (!me) return null;

  const cap = cashCap(me.level);
  const worth = netWorth(city, meId);
  const stakeValue = holdingsValue(city, meId);
  const totals = dailyTotals(city, meId);
  const counted = countedVenuesInState(city, meId);
  const nextLevel = me.level + 1;
  const needForNext = venuesForLevel(nextLevel);
  const needForNow = venuesForLevel(me.level);
  const progress = Math.max(0, Math.min(1, (counted - needForNow) / Math.max(1, needForNext - needForNow)));

  const myHoldings = city.holdings
    .filter((h) => h.playerId === meId && h.tenths > 0)
    .map((h) => ({ holding: h, venue: city.venues.find((v) => v.id === h.venueId) }))
    .filter((item): item is { holding: (typeof city.holdings)[number]; venue: NonNullable<(typeof city.venues)[number]> } => item.venue !== undefined)
    .sort((a, b) => shareCost(b.venue.price, b.holding.tenths) - shareCost(a.venue.price, a.holding.tenths));

  const totalRentShares = myHoldings.reduce((sum, item) => sum + netDailyForShare(item.venue, item.holding.tenths).net, 0);

  return (
    <section className="profile-view" aria-labelledby="profile-title">
      <div className="intro">
        <h1 id="profile-title">Your empire.</h1>
        <p className="intro-text">
          Every stake of 5% or more in a venue counts toward your level, and each level raises the cash cap by
          £10,000. Income and charges land on the daily tick.
        </p>
      </div>

      <div className="panel profile-card">
        <div className="profile-head">
          <span className="avatar avatar--lg" style={{ background: 'var(--mango)' }} aria-hidden="true">
            {initials(me.name)}
          </span>
          <div>
            <h2>{me.name}</h2>
            <p className="profile-sub">
              Level {me.level} landlord · London · joined {new Date(me.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </p>
          </div>
        </div>

        <dl className="stats stats--profile">
          <div>
            <dt>Net worth</dt>
            <dd>{formatMoney(worth)}</dd>
          </div>
          <div>
            <dt>Cash</dt>
            <dd className={me.cash < 0 ? 'dd-danger' : undefined}>
              {formatMoney(me.cash)}
              <small className="dd-sub">cap {formatMoney(cap)}</small>
            </dd>
          </div>
          <div>
            <dt>Daily net income</dt>
            <dd>
              {formatMoney(totals.net)}
              <small className="dd-sub">
                {formatMoney(totals.rent)} rent − {formatMoney(totals.costs)} costs
              </small>
            </dd>
          </div>
          <div>
            <dt>Properties</dt>
            <dd>
              {totals.venues}
              <small className="dd-sub">{counted} count toward level</small>
            </dd>
          </div>
          <div>
            <dt>Stake value</dt>
            <dd>{formatMoney(stakeValue)}</dd>
          </div>
          <div>
            <dt>Counted for level</dt>
            <dd>
              {counted} counted
              <small className="dd-sub">
                {nextLevel === me.level + 1 ? `${Math.max(0, needForNext - counted)} more to level ${nextLevel}` : ''}
              </small>
            </dd>
          </div>
        </dl>

        <div className="level-block">
          <div className="level-head">
            <strong>Level {me.level}</strong>
            <span className="panel-sub">
              {counted} / {needForNext} venues at 5%+ for level {nextLevel}
            </span>
          </div>
          <div className="level-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} aria-label={`Progress to level ${nextLevel}`}>
            <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
          </div>
          <p className="trade-hint">
            A stake of {formatPct(MIN_LEVEL_STAKE_TENTHS)} or more in a venue counts once. Level {me.level} cap is{' '}
            {formatMoney(cap)}; level {nextLevel} raises it to {formatMoney(cashCap(nextLevel))}. Next level needs{' '}
            {needForNext} counted {needForNext === 1 ? 'venue' : 'venues'}.
          </p>
        </div>

        {totals.venues > 0 && (
          <p className="panel-foot">
            Your stakes earn about {formatMoney(totalRentShares)} a day after running costs, before any price drift.
          </p>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Your properties</h2>
          <span className="panel-sub">{myHoldings.length} {myHoldings.length === 1 ? 'holding' : 'holdings'}</span>
        </div>
        {myHoldings.length === 0 ? (
          <p className="panel-empty">
            You do not own anything yet. Open the Map, pick a venue and buy a slice from the bank — even 0.1% pays rent.
          </p>
        ) : (
          <ul className="deal-list">
            {myHoldings.map(({ holding, venue }) => {
              const cat = categoryOf(venue.category);
              const value = shareCost(venue.price, holding.tenths);
              const net = netDailyForShare(venue, holding.tenths).net;
              const all = city.holdings.filter((h) => h.venueId === venue.id).reduce((sum, h) => sum + h.tenths, 0);
              return (
                <li key={venue.id} className="deal holding-row">
                  <i className="holding-dot" style={{ background: cat.color }} aria-hidden="true" />
                  <div className="deal-main">
                    <button type="button" className="link-btn" onClick={() => onOpenVenue(venue.id)}>
                      {venue.name}
                    </button>
                    <span className="deal-sub">
                      {cat.name} · {areaOf(venue.area).name} · you hold {formatPct(holding.tenths)}
                      {all >= 1000 ? ' · venue fully owned' : ''}
                      {holding.tenths >= MIN_LEVEL_STAKE_TENTHS ? ' · counts for level' : ''}
                    </span>
                    <span className="deal-sub">
                      Worth {formatMoney(value)} · {formatMoney(net)}/day net
                    </span>
                  </div>
                  <strong className="leader-worth">{formatMoney(value)}</strong>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>How the money works</h2>
        </div>
        <ul className="rules-list">
          <li>You start with {formatMoney(10000)} cash. Each level raises your cash cap by {formatMoney(10000)}; inflows above the cap are not paid out.</li>
          <li>A venue has 100% of shares sold in 0.1% lots. Once 100% is sold, the bank has none left and the only way in is an offer to an owner.</li>
          <li>Every day the tick pays your share of the rent and charges your share of running costs, online or not. Unpaid negative cash is charged {Math.round(DEBT_INTEREST_RATE * 100)}% interest a day.</li>
          <li>Selling back to the bank costs 20% tax. Offers and marketplace sales between players are tax free.</li>
          <li>Spending can use an overdraft down to -{formatMoney(DEBT_LIMIT)}. Below that, the tick sells everything to the bank at 80% and writes the debt off: bankruptcy.</li>
          <li>Property prices drift each day: +0.1% inflation plus or minus 3% at random, kept between 50% and 200% of the base price.</li>
        </ul>
      </div>
    </section>
  );
}
