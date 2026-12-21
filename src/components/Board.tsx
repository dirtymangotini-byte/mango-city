import type { CSSProperties } from 'react';
import { districtOf } from '../game/city';
import { formatMoney, shortName } from '../game/rules';
import type { Player, Property } from '../game/types';

interface BoardProps {
  properties: Property[];
  players: Player[];
  meId: string;
  selectedId: number | null;
  onSelect: (id: number) => void;
}

export function Board({ properties, players, meId, selectedId, onSelect }: BoardProps) {
  const playersById = new Map(players.map((player) => [player.id, player]));
  const ordered = [...properties].sort((a, b) => a.id - b.id);

  return (
    <div className="board" role="group" aria-label="Mango City properties">
      {ordered.map((property) => {
        const district = districtOf(property.district);
        const owner = property.ownerId ? playersById.get(property.ownerId) : undefined;
        const isMine = owner?.id === meId;
        const isSelected = property.id === selectedId;
        const pendingMine = isMine && property.pendingRent > 0;

        const className = [
          'tile',
          owner ? 'tile--owned' : '',
          isMine ? 'tile--mine' : '',
          isSelected ? 'tile--selected' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const label = owner
          ? `${property.name}, ${district.name}. Owned by ${isMine ? 'you' : owner.name}, rent ${formatMoney(property.rent)} a day.`
          : `${property.name}, ${district.name}. For sale, ${formatMoney(property.price)}.`;

        return (
          <button
            key={property.id}
            type="button"
            className={className}
            style={{ '--district': district.color } as CSSProperties}
            aria-label={label}
            aria-pressed={isSelected}
            onClick={() => onSelect(property.id)}
          >
            <span className="tile-top">
              <span className="tile-name">{property.name}</span>
              {pendingMine && <span className="tile-dot" aria-hidden="true" />}
            </span>
            <span className="tile-bottom">
              {owner ? (
                <>
                  <span className="tile-owner">{isMine ? 'You' : shortName(owner.name)}</span>
                  <span className="tile-rent">{formatMoney(property.rent)}/day</span>
                </>
              ) : (
                <span className="tile-price">{formatMoney(property.price)}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
