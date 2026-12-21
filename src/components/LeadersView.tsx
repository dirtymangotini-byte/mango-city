import { useState } from 'react';
import { AREAS, areaOf } from '../game/city';
import { avatarColor, formatMoney, formatCount, initials, leaderboard } from '../game/rules';
import type { CityState, LeaderScope } from '../game/types';

interface LeadersViewProps {
  city: CityState;
  meId: string;
  areaId: string;
  onArea: (areaId: string) => void;
}

const SCOPES: { id: LeaderScope; label: string }[] = [
  { id: 'area', label: 'Area' },
  { id: 'city', label: 'City' },
  { id: 'world', label: 'World' },
];

export function LeadersView({ city, meId, areaId, onArea }: LeadersViewProps) {
  const [scope, setScope] = useState<LeaderScope>('area');
  const rows = leaderboard(city, scope, areaId);
  const myRank = rows.findIndex((row) => row.player.id === meId) + 1;
  const area = areaOf(areaId);

  const valueLabel =
    scope === 'area' ? `Stake value in ${area.name}` : scope === 'city' ? 'Net worth in London' : 'Net worth worldwide';

  return (
    <section className="leaders-view" aria-labelledby="leaders-title">
      <div className="intro">
        <h1 id="leaders-title">Leaderboards.</h1>
        <p className="intro-text">
          Ranked by net worth: cash plus the market value of every stake. The area board counts only what each
          landlord holds inside the chosen area.
        </p>
      </div>

      <div className="tabs tabs--three" role="group" aria-label="Leaderboard scope">
        {SCOPES.map((item) => (
          <button key={item.id} type="button" aria-pressed={scope === item.id} onClick={() => setScope(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {scope === 'area' && (
        <div className="chips-scroll" role="group" aria-label="Area for the leaderboard">
          {AREAS.map((item) => (
            <button key={item.id} type="button" className="chip-btn" aria-pressed={item.id === areaId} onClick={() => onArea(item.id)}>
              {item.name}
            </button>
          ))}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <h2>{valueLabel}</h2>
          <span className="panel-sub">
            {rows.length} {rows.length === 1 ? 'landlord' : 'landlords'}
            {myRank > 0 ? ` · you are #${myRank}` : ''}
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="panel-empty">
            Nobody holds property in {area.name} yet. Be the first by buying any stake in the area.
          </p>
        ) : (
          <ol className="leaders">
            {rows.map((row, index) => (
              <li key={row.player.id} className={row.player.id === meId ? 'leader leader--me' : 'leader'}>
                <span className="leader-rank">{index + 1}</span>
                <span className="avatar avatar--sm" style={{ background: row.player.id === meId ? 'var(--mango)' : avatarColor(row.player.id) }} aria-hidden="true">
                  {initials(row.player.name)}
                </span>
                <span className="leader-who">
                  <span className="leader-name">
                    <strong>{row.player.name}</strong>
                    {row.player.id === meId && <em>You</em>}
                  </span>
                  <span>
                    Lv {row.player.level} · {row.venues} {row.venues === 1 ? 'venue' : 'venues'}
                    {row.player.city !== 'london' ? ` · ${row.player.city[0].toUpperCase()}${row.player.city.slice(1)}` : ''}
                  </span>
                </span>
                <span className="leader-worth">
                  {formatMoney(row.value)}
                  {scope === 'area' && (
                    <small className="leader-sub">
                      net {formatMoney(row.netWorth)} · {formatCount(row.venues)} held here
                    </small>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
        <p className="panel-foot">
          {scope === 'area'
            ? `Area boards only list landlords who own shares in ${area.name}. Switch to City or World for overall net worth.`
            : scope === 'city'
              ? 'City board: every landlord based in London. Your level raises the cash cap, so climb the ranks to hold more cash.'
              : 'World board: every landlord in every city, including the computer-run landlords in other cities (demo mode only).'}
        </p>
      </div>
    </section>
  );
}
