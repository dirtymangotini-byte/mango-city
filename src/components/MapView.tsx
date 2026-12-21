import { useMemo, useRef } from 'react';
import {
  AREAS,
  CATEGORIES,
  MAP_HEIGHT,
  MAP_WIDTH,
  THAMES_PATH,
  areaOf,
  categoryOf,
} from '../game/city';
import {
  formatMoney,
  formatPct,
  holdingOf,
  maxAffordableTenths,
  ownerTenths,
  projectToMap,
  unprojectFromMap,
  venuesNear,
} from '../game/rules';
import type { CityState } from '../game/types';

const RADIUS_CHOICES = [0.5, 1, 2, 4];
/** Pixels per kilometre in the 1000 x 530 map space (matches the lat/lon projection). */
const PX_PER_KM = 72;

interface MapViewProps {
  city: CityState;
  meId: string;
  areaId: string;
  pin: { lat: number; lon: number };
  radiusKm: number;
  onArea: (areaId: string) => void;
  onPin: (lat: number, lon: number) => void;
  onRadius: (km: number) => void;
  onSelectVenue: (venueId: string) => void;
}

export function MapView({ city, meId, areaId, pin, radiusKm, onArea, onPin, onRadius, onSelectVenue }: MapViewProps) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const area = areaOf(areaId);

  const nearby = useMemo(() => venuesNear(city.venues, pin.lat, pin.lon, radiusKm), [city.venues, pin.lat, pin.lon, radiusKm]);
  const nearbyIds = useMemo(() => new Set(nearby.map((item) => item.venue.id)), [nearby]);

  const me = city.players.find((p) => p.id === meId);
  const pinPoint = projectToMap(pin.lat, pin.lon);
  const pinLeft = `${(pinPoint.x / MAP_WIDTH) * 100}%`;
  const pinTop = `${(pinPoint.y / MAP_HEIGHT) * 100}%`;

  const thames = THAMES_PATH.map(([lon, lat], index) => {
    const { x, y } = projectToMap(lat, lon);
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');

  function movePin(event: React.PointerEvent<HTMLDivElement>) {
    const rect = mapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * MAP_WIDTH;
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) * MAP_HEIGHT;
    const next = unprojectFromMap(x, y);
    onPin(next.lat, next.lon);
  }

  const radiusPct = ((radiusKm * PX_PER_KM * 2) / MAP_WIDTH) * 100;

  return (
    <section className="map-view" aria-labelledby="map-title">
      <div className="intro">
        <h1 id="map-title">London is for sale.</h1>
        <p className="intro-text">
          {city.venues.length} real venues across ten areas. Move the pin or pick an area to see what is nearby,
          then buy a slice from 0.1% up.
        </p>
      </div>

      <div className="chips-scroll" role="group" aria-label="Pick an area">
        {AREAS.map((item) => (
          <button
            key={item.id}
            type="button"
            className="chip-btn"
            aria-pressed={item.id === areaId}
            onClick={() => onArea(item.id)}
          >
            {item.name}
          </button>
        ))}
      </div>

      <div
        ref={mapRef}
        className="map-canvas"
        role="application"
        aria-label={`Map of London. Pin near ${area.name}. Drag or tap to move the pin.`}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          movePin(event);
        }}
        onPointerMove={(event) => {
          if (dragging.current) movePin(event);
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" className="map-svg">
          <defs>
            <linearGradient id="mapGlow" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#17362e" />
              <stop offset="1" stopColor="#0e211c" />
            </linearGradient>
          </defs>
          <rect width={MAP_WIDTH} height={MAP_HEIGHT} fill="url(#mapGlow)" />
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <line key={`v${i}`} x1={(i * MAP_WIDTH) / 8} y1="0" x2={(i * MAP_WIDTH) / 8} y2={MAP_HEIGHT} stroke="#ffffff" strokeOpacity="0.04" />
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <line key={`h${i}`} x1="0" y1={(i * MAP_HEIGHT) / 4} x2={MAP_WIDTH} y2={(i * MAP_HEIGHT) / 4} stroke="#ffffff" strokeOpacity="0.04" />
          ))}
          <path d={thames} fill="none" stroke="#1f566b" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
          <path d={thames} fill="none" stroke="#2f7d96" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" opacity="0.6" />
        </svg>

        {AREAS.map((item) => {
          const point = projectToMap(item.lat, item.lon);
          return (
            <span
              key={item.id}
              className={`map-area-label${item.id === areaId ? ' map-area-label--on' : ''}`}
              style={{ left: `${(point.x / MAP_WIDTH) * 100}%`, top: `${(point.y / MAP_HEIGHT) * 100}%` }}
              aria-hidden="true"
            >
              {item.name}
            </span>
          );
        })}

        <div
          className="map-radius"
          style={{ left: pinLeft, top: pinTop, width: `${radiusPct}%` }}
          aria-hidden="true"
        />

        {city.venues.map((venue) => {
          const point = projectToMap(venue.lat, venue.lon);
          const mine = holdingOf(city.holdings, venue.id, meId) > 0;
          const inside = nearbyIds.has(venue.id);
          const cat = categoryOf(venue.category);
          const label = `${venue.name}, ${cat.name}${mine ? ', you own a share' : ''}`;
          return (
            <button
              key={venue.id}
              type="button"
              tabIndex={inside ? 0 : -1}
              className={`map-dot${inside ? ' map-dot--in' : ''}${mine ? ' map-dot--mine' : ''}`}
              style={{
                left: `${(point.x / MAP_WIDTH) * 100}%`,
                top: `${(point.y / MAP_HEIGHT) * 100}%`,
                ['--dot' as string]: cat.color,
              }}
              aria-label={label}
              title={venue.name}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => onSelectVenue(venue.id)}
            >
              <i aria-hidden="true" />
            </button>
          );
        })}

        <div className="map-pin" style={{ left: pinLeft, top: pinTop }} aria-hidden="true">
          <i />
        </div>
      </div>

      <div className="map-meta">
        <div className="legend" aria-label="Venue types">
          {CATEGORIES.map((cat) => (
            <span className="legend-item" key={cat.id}>
              <i style={{ background: cat.color }} aria-hidden="true" />
              {cat.plural}
            </span>
          ))}
        </div>
        <p className="map-credit">
          Schematic map, not to scale. Venue data © OpenStreetMap contributors (ODbL).
        </p>
      </div>

      <div className="radius-row">
        <span className="radius-label">Show within</span>
        <div className="chips-scroll chips-scroll--tight" role="group" aria-label="Radius around the pin">
          {RADIUS_CHOICES.map((km) => (
            <button key={km} type="button" className="chip-btn chip-btn--small" aria-pressed={radiusKm === km} onClick={() => onRadius(km)}>
              {km} km
            </button>
          ))}
        </div>
      </div>

      {me && me.cash < 0 && (
        <p className="debt-banner" role="status">
          You are in debt ({formatMoney(me.cash)}). You cannot buy until rent brings your cash back above £0. Debt is
          charged 2% interest a day, and below -{formatMoney(5000)} you go bankrupt.
        </p>
      )}

      <div className="nearby-head">
        <h2>
          {nearby.length} {nearby.length === 1 ? 'venue' : 'venues'} near {area.name}
        </h2>
        <span className="panel-sub">
          pin {pin.lat.toFixed(3)}, {pin.lon.toFixed(3)} · {radiusKm} km
        </span>
      </div>

      {nearby.length === 0 ? (
        <p className="panel-empty">
          Nothing within {radiusKm} km of the pin. Widen the radius or drag the pin closer to an area.
        </p>
      ) : (
        <ul className="venue-list">
          {nearby.map(({ venue, distanceKm: away }) => {
            const held = ownerTenths(city.holdings, venue.id);
            const mine = holdingOf(city.holdings, venue.id, meId);
            const cat = categoryOf(venue.category);
            return (
              <li key={venue.id}>
                <button
                  type="button"
                  className={`venue-card${mine > 0 ? ' venue-card--mine' : ''}`}
                  style={{ ['--dot' as string]: cat.color }}
                  onClick={() => onSelectVenue(venue.id)}
                >
                  <span className="venue-card-top">
                    <strong>{venue.name}</strong>
                    <span className="venue-per">{formatMoney(Math.round(venue.price / 100))} / 1%</span>
                  </span>
                  <span className="venue-card-meta">
                    <span className="tag">{cat.name}</span>
                    <span>{away < 0.1 ? 'at the pin' : `${away.toFixed(1)} km`}</span>
                    <span>{held >= 1000 ? '100% owned' : held === 0 ? 'Bank holds 100%' : `${formatPct(held)} owned`}</span>
                    {mine > 0 && <span className="tag tag--mine">You {formatPct(mine)}</span>}
                  </span>
                  <span className="venue-card-foot">
                    <span>{formatMoney(venue.price)} for 100%</span>
                    <span>{(maxAffordableTenths(me?.cash ?? 0, venue.price, 1000 - held) / 10).toFixed(1)}% affordable</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="map-hint">
        Each 1% of a venue pays 1% of the day&apos;s rent and 1% of the running costs on the daily tick. Prices
        drift a little every day.
      </p>
    </section>
  );
}
