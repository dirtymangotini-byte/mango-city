import { useEffect, useRef, type CSSProperties } from 'react';
import { districtOf } from '../game/city';
import { avatarColor, formatMoney, initials, rentBounds, rentStep } from '../game/rules';
import type { Player, Property } from '../game/types';

interface PropertySheetProps {
  property: Property;
  owner: Player | undefined;
  me: Player;
  busy: boolean;
  onClose: () => void;
  onBuy: () => void;
  onCollect: () => void;
  onSetRent: (rent: number) => void;
}

export function PropertySheet({ property, owner, me, busy, onClose, onBuy, onCollect, onSetRent }: PropertySheetProps) {
  const sheetRef = useRef<HTMLElement>(null);
  const district = districtOf(property.district);
  const isMine = owner?.id === me.id;
  const { min, max } = rentBounds(property.baseRent);
  const step = rentStep(property.baseRent);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    sheetRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const canAfford = me.cash >= property.price;
  const waiting = property.pendingRent;

  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} aria-hidden="true" />
      <section
        ref={sheetRef}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        tabIndex={-1}
        style={{ '--district': district.color } as CSSProperties}
      >
        <div className="sheet-grab" aria-hidden="true" />

        <header className="sheet-head">
          <div>
            <span className="sheet-district">{district.name}</span>
            <h2 id="sheet-title">{property.name}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close property details">
            ×
          </button>
        </header>

        <dl className="stats">
          <div>
            <dt>Price</dt>
            <dd>{formatMoney(property.price)}</dd>
          </div>
          <div>
            <dt>Rent a day</dt>
            <dd>{formatMoney(property.rent)}</dd>
          </div>
          <div>
            <dt>Rent range</dt>
            <dd>
              {formatMoney(min)}–{formatMoney(max)}
            </dd>
          </div>
        </dl>

        {!owner && (
          <>
            <p className="sheet-note">
              For sale. Buy it now, then set your rent before the next daily tick adds rent to your pot.
            </p>
            <button type="button" className="btn btn--primary btn--wide" disabled={busy || !canAfford} onClick={onBuy}>
              {busy
                ? 'Buying…'
                : canAfford
                  ? `Buy for ${formatMoney(property.price)}`
                  : `Need ${formatMoney(property.price - me.cash)} more`}
            </button>
            {!canAfford && (
              <p className="sheet-hint-below">Collect rent from a property you own, or save up for a cheaper one.</p>
            )}
          </>
        )}

        {isMine && (
          <>
            <div className="collect-box">
              <div>
                <span className="collect-label">Rent waiting</span>
                <strong className="collect-amount">{formatMoney(waiting)}</strong>
              </div>
              <button
                type="button"
                className="btn btn--mint"
                disabled={busy || waiting <= 0}
                onClick={onCollect}
              >
                {busy ? 'One moment…' : 'Collect rent'}
              </button>
            </div>
            <p className="sheet-note">
              {waiting > 0
                ? 'Each daily tick adds one day of rent to this pot until you collect it.'
                : 'Nothing waiting yet. The next daily tick adds one day of rent here.'}
            </p>

            <fieldset className="rent-control">
              <legend>Set the rent</legend>
              <div className="rent-row">
                <button
                  type="button"
                  className="btn btn--ghost rent-step"
                  disabled={busy || property.rent <= min}
                  onClick={() => onSetRent(Math.max(min, property.rent - step))}
                  aria-label={`Lower rent by ${formatMoney(step)}`}
                >
                  − {formatMoney(step)}
                </button>
                <output className="rent-value" aria-live="polite">
                  {formatMoney(property.rent)}
                </output>
                <button
                  type="button"
                  className="btn btn--ghost rent-step"
                  disabled={busy || property.rent >= max}
                  onClick={() => onSetRent(Math.min(max, property.rent + step))}
                  aria-label={`Raise rent by ${formatMoney(step)}`}
                >
                  + {formatMoney(step)}
                </button>
              </div>
              <p className="rent-hint">
                You can charge {formatMoney(min)} to {formatMoney(max)} a day. Rent is paid at the next daily tick.
              </p>
            </fieldset>
          </>
        )}

        {owner && !isMine && (
          <>
            <div className="owner-banner">
              <span className="avatar" style={{ background: avatarColor(owner.id) }} aria-hidden="true">
                {initials(owner.name)}
              </span>
              <div>
                <strong>{owner.name}</strong>
                <span className="owner-sub">
                  Owns this place · {formatMoney(property.rent)} rent a day
                </span>
              </div>
            </div>
            <p className="sheet-note">
              Not for sale. Out-buy them somewhere else and catch them on the net worth leaderboard.
            </p>
          </>
        )}
      </section>
    </>
  );
}
