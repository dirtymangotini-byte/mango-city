import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Board } from './Board';
import { BrandMark } from './BrandMark';
import { CityLog } from './CityLog';
import { Leaderboard } from './Leaderboard';
import { PropertySheet } from './PropertySheet';
import { DISTRICTS } from '../game/city';
import { describeError } from '../game/errors';
import type { GameApi } from '../game/gameApi';
import { avatarColor, formatMoney, initials, leaderboard } from '../game/rules';
import type { CityState } from '../game/types';

interface GameScreenProps {
  api: GameApi;
  meId: string;
}

interface Toast {
  id: number;
  text: string;
  tone: 'ok' | 'error';
}

export function GameScreen({ api, meId }: GameScreenProps) {
  const [city, setCity] = useState<CityState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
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

  const notify = useCallback((text: string, tone: Toast['tone']) => {
    const id = ++toastSeq.current;
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((current) => (current && current.id === id ? null : current));
    }, 3400);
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
        // The city may have changed under us (for example a rival bought the place first).
        await refresh();
      } finally {
        busyRef.current = false;
        setBusyKey(null);
      }
    },
    [notify, refresh],
  );

  const closeSheet = useCallback(() => setSelectedId(null), []);

  const rows = useMemo(() => (city ? leaderboard(city) : []), [city]);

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
            <p>Opening the city…</p>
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

  const selected = selectedId !== null ? city.properties.find((p) => p.id === selectedId) : undefined;
  const owner = selected?.ownerId ? city.players.find((p) => p.id === selected.ownerId) : undefined;
  const ownedCount = city.properties.filter((p) => p.ownerId !== null).length;
  const openCount = city.properties.length - ownedCount;
  const selectedBusy = selected !== undefined && busyKey === `slot:${selected.id}`;
  const tickBusy = busyKey === 'tick';

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <BrandMark size={30} />
          <span>Mango City</span>
        </div>

        <div className="topbar-stats">
          <span className="chip chip--day" title="The day moves forward with every city tick">
            Day {city.day}
          </span>
          <span className="chip chip--cash" title="Your cash. Collect rent to grow it.">
            <span className="chip-label">Cash</span>
            <span>{formatMoney(me.cash)}</span>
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
              void api.signOut();
            }}
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="layout">
        <section className="board-section" aria-labelledby="city-title">
          <div className="intro">
            <h1 id="city-title">The city is open.</h1>
            <p className="intro-text">
              {openCount} of {city.properties.length} properties are for sale. Tap a tile to buy it, set the
              rent, or collect the takings.
            </p>
          </div>

          <div className="legend" aria-label="City districts">
            {DISTRICTS.map((district) => (
              <span className="legend-item" key={district.id}>
                <i style={{ background: district.color }} aria-hidden="true" />
                {district.name}
              </span>
            ))}
          </div>

          <Board
            properties={city.properties}
            players={city.players}
            meId={me.id}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />

          {api.mode === 'demo' && (
            <div className="demo-bar">
              <p>
                <strong>Demo mode.</strong> This city lives in this browser only. Connect Supabase to share it
                with other players.
              </p>
              <button
                type="button"
                className="btn btn--ghost btn--small demo-tick"
                disabled={tickBusy}
                onClick={() => void act('tick', () => api.runTick(), 'A new day begins in Mango City.')}
              >
                {tickBusy ? 'Ticking…' : 'Run the daily tick'}
              </button>
            </div>
          )}
        </section>

        <aside className="rail" aria-label="City standings and history">
          <Leaderboard rows={rows} meId={me.id} />
          <CityLog ticks={city.ticks} lastTickAt={city.lastTickAt} mode={api.mode} />
        </aside>
      </main>

      {selected && (
        <PropertySheet
          key={selected.id}
          property={selected}
          owner={owner}
          me={me}
          busy={selectedBusy}
          onClose={closeSheet}
          onBuy={() =>
            void act(
              `slot:${selected.id}`,
              () => api.buy(selected.id),
              `You bought ${selected.name} for ${formatMoney(selected.price)}.`,
            )
          }
          onCollect={() =>
            void act(
              `slot:${selected.id}`,
              () => api.collectRent(selected.id),
              `Collected ${formatMoney(selected.pendingRent)} from ${selected.name}.`,
            )
          }
          onSetRent={(rent) => void act(`slot:${selected.id}`, () => api.setRent(selected.id, rent))}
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
