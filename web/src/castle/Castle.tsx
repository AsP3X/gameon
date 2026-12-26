/* Your own castle, with what you hold and what it is worth: gold, keys and discounts, the points and
   one line that explains them, and the cards on their spots. Every number is the server's. */
import type { ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import { CARDS } from '../protocol/generated/castle';
import type { Deck, View } from '../protocol/generated/castle';
import { CardBack, CastleCard } from './cards';
import type { Sizes } from './measures';
import { DECK_NAME } from './sentences';
import { purseFill, shape } from './shape';
import { CoinSign, DeckSign, KeySign } from './signs';

export interface CastleProps {
  view: View;
  sizes: Sizes;
  /** You are choosing a spot: a castle two wide or two high shows one more on either side. */
  choosing?: boolean;
  /** The line under the points, when it is not the usual one. */
  why?: ReactNode;
  /** What stands on a spot in reach, instead of the plus. */
  spot?: (row: number, col: number) => ReactNode;
  /** On a wide window, the foot of the table: whose turn it is, or the main button. */
  foot?: ReactNode;
}

export function Castle({ view, sizes, choosing = false, why, spot, foot }: CastleProps) {
  const you = view.seats[view.you],
    cards = you?.castle ?? [],
    { rows, cols } = shape(cards, choosing),
    // Places that cannot be used are left out where there are more than three by three to look at.
    large = rows.length > 3 || cols.length > 3,
    yours = view.active === view.you && view.phase === 'turn',
    // Four rows on a phone, and on a wide window four columns too, take the room of three.
    width = rows.length > 3 || (sizes.wide && large) ? sizes.four : sizes.stood;

  const place = (row: number, col: number): ReactNode => {
    const at = cards.findIndex((c) => c.row === row && c.col === col),
      placed = cards[at];
    if (placed) {
      const card = placed.card === null ? undefined : CARDS[placed.card],
        points = view.mine.cards.find((c) => c.at === at)?.points ?? null;
      if (!card)
        return (
          <>
            <CardBack width={width} />
            <span className="go-sr">A face-down card</span>
          </>
        );
      const purse = card.purse === null || points === null ? placed.purse : purseFill(points);
      return <CastleCard card={card} width={width} points={points} purse={purse} />;
    }
    if ((yours || choosing) && view.mine.down.some((s) => s.row === row && s.col === col))
      return <span className="ct-spot ct-open">{spot ? spot(row, col) : <Icon name="plus" />}</span>;
    return large ? null : <span className="ct-spot" />;
  };

  const offs = (
    [
      ['castle', you?.castleOff ?? 0],
      ['village', you?.villageOff ?? 0],
    ] satisfies [Deck, number][]
  ).filter(([, off]) => off > 0);

  // On a wide window there is room to say what one of them is; two are signs and numbers, as on a phone.
  const inWords = sizes.wide && offs.length === 1;

  return (
    <section className="ct-castle">
      <h2>Your castle</h2>
      <div className="ct-held">
        <span className="ct-gold">
          <CoinSign /> <b>{you?.gold}</b>
          <span className="go-sr"> gold</span>
        </span>
        <span className="ct-keys">
          <KeySign light /> <b>{you?.keys}</b>
          <span className="go-sr"> keys</span>
        </span>
        {offs.length > 0 && (
          <span className="ct-offs">
            {offs.map(([deck, off]) => (
              <span key={deck}>
                <DeckSign deck={deck} /> <b>{inWords ? off : `−${off}`}</b>
                <span className="go-sr">{` gold off your next ${DECK_NAME[deck]} card`}</span>
              </span>
            ))}
            {inWords && <span aria-hidden="true">gold off</span>}
          </span>
        )}
      </div>
      <p className="ct-points">
        <b>{view.mine.points}</b> {view.mine.points === 1 ? 'point' : 'points'} so far
      </p>
      <p className="ct-why">{why ?? 'What you would score if the game ended now'}</p>
      <div
        className="ct-grid"
        style={
          { '--card': `${width}px`, '--cols': cols.length } as React.CSSProperties &
            Record<`--${string}`, string | number>
        }
      >
        {rows.flatMap((row) =>
          cols.map((col) => (
            <div key={`${row} ${col}`} className="ct-cell">
              {place(row, col)}
            </div>
          )),
        )}
      </div>
      {foot}
    </section>
  );
}
