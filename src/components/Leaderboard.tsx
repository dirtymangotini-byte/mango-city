import type { CSSProperties } from 'react';
import { avatarColor, formatMoney, initials } from '../game/rules';
import type { LeaderRow } from '../game/types';

interface LeaderboardProps {
  rows: LeaderRow[];
  meId: string;
}

export function Leaderboard({ rows, meId }: LeaderboardProps) {
  return (
    <section className="panel" aria-labelledby="leaderboard-title">
      <div className="panel-head">
        <h2 id="leaderboard-title">Net worth</h2>
        <span className="panel-sub">cash + property + rent waiting</span>
      </div>
      <ol className="leaders">
        {rows.map((row, index) => {
          const isMe = row.player.id === meId;
          return (
            <li key={row.player.id} className={`leader${isMe ? ' leader--me' : ''}`}>
              <span className="leader-rank">{index + 1}</span>
              <span
                className="avatar avatar--sm"
                style={{ '--avatar': avatarColor(row.player.id) } as CSSProperties}
                aria-hidden="true"
              >
                {initials(row.player.name)}
              </span>
              <span className="leader-who">
                <span className="leader-name">
                  <strong>{row.player.name}</strong>
                  {isMe && <em>you</em>}
                </span>
                <span>
                  {row.owned} {row.owned === 1 ? 'property' : 'properties'}
                </span>
              </span>
              <span className="leader-worth">{formatMoney(row.netWorth)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
