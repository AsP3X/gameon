/* The other players, in the order they play in: name, gold, keys and a small castle. Never points:
   the server does not send them before the count. */
import type { TableInfo, View } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { SmallCastle } from './cards';
import type { Sizes } from './measures';
import { TileName } from './Name';
import { CoinSign, KeySign } from './signs';
import { waitsFor } from './own';
import { othersOf } from './turns';
import { noun } from './words';

export interface RivalsProps {
  view: View;
  table: TableInfo;
  sizes: Sizes;
  /** A player was pressed: their castle is to be seen in full. */
  onOpen: (seat: number) => void;
}

export function Rivals({ view, table, sizes, onOpen }: RivalsProps) {
  const others = othersOf(view),
    names = table.players.map((player) => player.name),
    // Four of them are too narrow on a phone for a picture and a castle: a dot in their colour.
    few = sizes.wide || others.length < 4,
    size = !sizes.wide ? 20 : sizes.rival < 42 ? 38 : 46;
  return (
    <section className="ct-others">
      <h2 className="go-sr">The other players</h2>
      <ul>
        {others.map((seat) => {
          const holds = view.seats[seat],
            player = table.players[seat];
          if (!holds || !player) return null;
          const active = waitsFor(view, seat),
            color = seatColor(seat);
          return (
            <li key={seat} data-seat={seat}>
              <button
                type="button"
                className={`ct-rival${active ? ' ct-active' : ''}${few ? '' : ' ct-narrow'}`}
                onClick={() => onOpen(seat)}
              >
                {few ? (
                  <Avatar name={player.name} color={color} size={size} clock={active ? table.deadline : null} />
                ) : (
                  <span className={`ct-dot ct-is-${color}`} />
                )}
                <TileName className="ct-name" among={names}>
                  {player.name}
                </TileName>
                {player.away && <span className="ct-away">Away</span>}
                {active && <span className="go-sr"> is choosing </span>}
                <span className="ct-gold">
                  <CoinSign /> <b data-n={holds.gold}>{holds.gold}</b>
                  <span className="go-sr"> gold </span>
                </span>
                <span className="ct-keys">
                  <KeySign light /> <b data-n={holds.keys}>{holds.keys}</b>
                  <span className="go-sr"> {noun(holds.keys, 'key')} </span>
                </span>
                {few && (
                  <span className="ct-small">
                    <SmallCastle castle={holds.castle} width={sizes.rival} />
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
