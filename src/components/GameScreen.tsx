import { useCallback, useEffect, useRef, useState } from 'react';
import { BrandMark } from './BrandMark';
import { LeadersView } from './LeadersView';
import { MapView } from './MapView';
import { MarketView } from './MarketView';
import { ProfileView } from './ProfileView';
import { VenueSheet } from './VenueSheet';
import { areaOf, formatPct } from '../game/city';
import { describeError } from '../game/errors';
import type { GameApi } from '../game/gameApi';
import { avatarColor, cashCap, formatDayTime, formatMoney, initials, nearestAreaId, shareCost } from '../game/rules';
import type { CityState } from '../game/types';
import { upgradesFor } from '../game/upgrades';

type Tab = 'map' | 'market' | 'leaders' | 'profile';

const TABS: { id: Tab; label: string }[] = [
  { id: 'map', label: 'Map' },
  { id: 'market', label: 'Market' },
  { id: 'leaders', label: 'Leaders' },
  { id: 'profile', label: 'Profile' },
];

const TAB_ICONS: Record<Tab, string> = {
  map: 'M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  market: 'M4 8h16l-1.2 11H5.2L4 8Zm4 0V6a4 4 0 0 1 8 0v2',
  leaders: 'M8 21h8m-4-4v4M6 4h12v4a6 6 0 0 1-12 0V4Zm12 2h2a3 3 0 0 1-3 3M6 6H4a3 3 0 0 0 3 3',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 8a8 8 0 0 1 16 0',
};

interface GameScreenProps {
  api: GameApi;
  meId: string;
  onSignedOut: () => void;
}

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

export function GameScreen({ api, meId, onSignedOut }: GameScreenProps) {
  const [city, setCity] = useState<CityState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('map');
  const [areaId, setAreaId] = useState('soho');
  const [pin, setPin] = useState(() => {
    const soho = areaOf('soho');
    return { lat: soho.lat, lon: soho.lon };
  });
  const [radiusKm, setRadiusKm] = useState(1);
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const requestSeq = useRef(0);
  const busyRef = useRef(false);
  const toastSeq = useRef(0);

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current;
    try {
      const next = await api.fetchCity();
      if (seq !== requestSeq.current) return;
      setCity(next);
      setLoadError(null);
    } catch (error) {
      if (seq !== requestSeq.current) return;
      setLoadError(describeError(error));
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const stop = api.subscribe(() => {
      void refresh();
    });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, refresh]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const notify = useCallback((text: string, tone: Toast['tone']) => {
    const id = ++toastSeq.current;
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((current) => (current && current.id === id ? null : current));
    }, 3600);
  }, []);

  const act = useCallback(
    async (key: string, action: () => Promise<void>, successText?: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusyKey(key);
      try {
        await action();
        await refresh();
        if (successText) notify(successText, 'ok');
      } catch (error) {
        notify(describeError(error), 'error');
        // The city may have changed under us (another landlord bought or sold first).
        await refresh();
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [notify, refresh],
  );

  const pickArea = useCallback((nextAreaId: string) => {
    const area = areaOf(nextAreaId);
    setAreaId(nextAreaId);
    setPin({ lat: area.lat, lon: area.lon });
  }, []);

  const movePin = useCallback((lat: number, lon: number) => {
    setPin({ lat, lon });
    setAreaId(nearestAreaId(lat, lon));
  }, []);

  if (!city) {
    return (
      <div className="centered-screen">
        <div>
          <BrandMark size={46} />
          {loadError ? (
            <>
              <p>{loadError}</p>
              <button type="button" className="btn btn--primary" onClick={() => void refresh()}>
                Try again
              </button>
            </>
          ) : (
            <p>Opening London…</p>
          )}
        </div>
      </div>
    );
  }

  const myId = city.meId ?? meId;
  const me = city.players.find((player) => player.id === myId);

  if (!me) {
    return (
      <div className="centered-screen">
        <div>
          <BrandMark size={46} />
          <p>Setting up your landlord account…</p>
          <button type="button" className="btn btn--primary" onClick={() => void refresh()}>
            Refresh
          </button>
        </div>
      </div>
    );
  }

  const selectedVenue = selectedVenueId ? city.venues.find((v) => v.id === selectedVenueId) : undefined;
  const venueBusy = busyKey !== null && busyKey.startsWith('venue:');
  const tickBusy = busyKey === 'tick';
  const cap = cashCap(me.level);
  const incomingOffers = city.offers.filter((o) => o.status === 'pending' && o.sellerId === me.id).length;
  const lastTick = city.ticks[0];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark size={30} />
          <span>Mango City</span>
        </div>

        <div className="topbar-stats">
          <span className="chip chip--day" title="Every daily tick moves the day forward">
            Day {city.day}
          </span>
          <span className={`chip chip--cash${me.cash < 0 ? ' chip--debt' : ''}`} title={`Your cash. Cash cap at level ${me.level} is ${formatMoney(cap)}.`}>
            <span className="chip-label">Cash</span>
            <span>{formatMoney(me.cash)}</span>
            <span className="chip-cap">cap {formatMoney(cap)}</span>
          </span>
          <span className="chip chip--level" title="Buying property raises your level and your cash cap">
            Lv {me.level}
          </span>
        </div>

        <div className="topbar-user">
          <span className="avatar" style={{ background: avatarColor(me.id) }} aria-hidden="true">
            {initials(me.name)}
          </span>
          <span className="topbar-name">{me.name}</span>
          <button
            type="button"
            className="btn btn--ghost btn--small"
            onClick={() => {
              void api.signOut().then(onSignedOut);
              onSignedOut();
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <nav className="tabs-nav" aria-label="Sections">
        {TABS.map((item) => (
          <button key={item.id} type="button" aria-current={tab === item.id ? 'page' : undefined} onClick={() => setTab(item.id)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={TAB_ICONS[item.id]} />
            </svg>
            <span>{item.label}</span>
            {item.id === 'market' && incomingOffers > 0 && <em className="nav-badge">{incomingOffers}</em>}
          </button>
        ))}
      </nav>

      <main className="main">
        {tab === 'map' && (
          <MapView
            city={city}
            meId={me.id}
            areaId={areaId}
            pin={pin}
            radiusKm={radiusKm}
            onArea={pickArea}
            onPin={movePin}
            onRadius={setRadiusKm}
            onSelectVenue={setSelectedVenueId}
          />
        )}

        {tab === 'market' && (
          <MarketView
            city={city}
            meId={me.id}
            busy={busyKey !== null}
            onOpenVenue={setSelectedVenueId}
            onRespondOffer={(offerId, accept) =>
              void act(
                `offer:${offerId}`,
                () => api.respondOffer(offerId, accept),
                accept ? 'Offer accepted. The shares are yours, tax free.' : 'Offer refused.',
              )
            }
            onCancelOffer={(offerId) => void act(`offer:${offerId}`, () => api.cancelOffer(offerId), 'Offer withdrawn.')}
            onBuyListing={(listingId) => void act(`listing:${listingId}`, () => api.buyListing(listingId), 'Bought from the marketplace, tax free.')}
            onCancelListing={(listingId) => void act(`listing:${listingId}`, () => api.cancelListing(listingId), 'Listing cancelled.')}
          />
        )}

        {tab === 'leaders' && <LeadersView city={city} meId={me.id} areaId={areaId} onArea={pickArea} />}

        {tab === 'profile' && <ProfileView city={city} meId={me.id} onOpenVenue={setSelectedVenueId} />}

        {api.mode === 'demo' && tab === 'map' && (
          <div className="demo-bar">
            <p>
              <strong>Demo mode.</strong> London, its rivals and your progress live in this browser only. Last tick:{' '}
              {lastTick ? `day ${lastTick.day}, ${formatDayTime(lastTick.tickedAt)}` : 'not yet'}. Connect Supabase to share one
              city with every player.
            </p>
            <button
              type="button"
              className="btn btn--ghost btn--small demo-tick"
              disabled={tickBusy}
              onClick={() => void act('tick', () => api.runTick(), 'A new day begins: rent paid, costs charged, prices drifted.')}
            >
              {tickBusy ? 'Ticking…' : 'Run the daily tick'}
            </button>
          </div>
        )}
      </main>

      {selectedVenue && (
        <VenueSheet
          key={selectedVenue.id}
          city={city}
          meId={me.id}
          venue={selectedVenue}
          busy={venueBusy}
          onClose={() => setSelectedVenueId(null)}
          onBuy={(tenths) =>
            void act(
              'venue:buy',
              () => api.buyShares(selectedVenue.id, tenths),
              `Bought ${formatPct(tenths)} of ${selectedVenue.name} for ${formatMoney(shareCost(selectedVenue.price, tenths))}.`,
            )
          }
          onSell={(tenths) =>
            void act(
              'venue:sell',
              () => api.sellShares(selectedVenue.id, tenths),
              `Sold ${formatPct(tenths)} of ${selectedVenue.name} to the bank.`,
            )
          }
          onUpgrade={(upgradeId) => {
            const def = upgradesFor(selectedVenue.category).find((d) => d.id === upgradeId);
            void act(`venue:upgrade`, () => api.buyUpgrade(selectedVenue.id, upgradeId), `${def?.name ?? 'Upgrade'} installed at ${selectedVenue.name}.`);
          }}
          onList={(tenths, askPrice) =>
            void act(
              'venue:list',
              () => api.createListing(selectedVenue.id, tenths, askPrice),
              `Listed ${formatPct(tenths)} of ${selectedVenue.name} for ${formatMoney(askPrice)}.`,
            )
          }
          onOffer={(sellerId, tenths, price) => {
            const seller = city.players.find((p) => p.id === sellerId);
            void act(
              'venue:offer',
              () => api.makeOffer(selectedVenue.id, sellerId, tenths, price),
              `Offer of ${formatMoney(price)} sent to ${seller?.name ?? 'the owner'}.`,
            );
          }}
        />
      )}

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status">
          {toast.text}
        </div>
      )}
    </div>
  );
}
