import { formatDayTime, formatMoney } from '../game/rules';
import type { TickRecord } from '../game/types';

interface CityLogProps {
  ticks: TickRecord[];
  lastTickAt: string | null;
  mode: 'demo' | 'live';
}

export function CityLog({ ticks, lastTickAt, mode }: CityLogProps) {
  const recent = ticks.slice(0, 5);
  return (
    <section className="panel" aria-labelledby="city-log-title">
      <div className="panel-head">
        <h2 id="city-log-title">City log</h2>
        <span className="panel-sub">last tick {formatDayTime(lastTickAt)}</span>
      </div>
      {recent.length === 0 ? (
        <p className="panel-empty">No ticks yet. Day 1 is waiting for the first daily tick.</p>
      ) : (
        <ul className="log">
          {recent.map((tick) => (
            <li key={tick.day}>
              <span className="log-day">Day {tick.day}</span>
              <span>
                {formatMoney(tick.summary.rentAdded)} rent added · {tick.summary.propertiesRepriced} prices moved
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="panel-foot">
        {mode === 'demo'
          ? 'Demo ticks run when you press “Run the daily tick”. In the live game the city ticks once a day on its own.'
          : 'The city ticks once a day on its own. Rent waits for its owner to collect it.'}
      </p>
    </section>
  );
}
