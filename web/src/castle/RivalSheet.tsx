/* Another player's castle in full (`Castle-Phone-Rival`): every card, their gold, keys and discounts.
   All of it is open to everybody. Their points are not sent before the count, so there are none.

   A native modal dialog like the explained card: from the bottom edge on a phone, in the middle of a
   wide window. It shows the running game, so it follows every view. */
import { useId, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import { CARDS } from '../protocol/generated/castle';
import type { Seat } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { CardBack, CastleCard } from './cards';
import type { Sizes } from './measures';
import { Name } from './Name';
import { DECK_NAME } from './names';
import { shape } from './shape';
import { CoinSign, DeckSign, KeySign } from './signs';
import { spotName } from './sums';
import { amount, noun } from './words';

export interface RivalSheetProps {
  name: string;
  seat: number;
  holds: Seat;
  /** How many cards a castle has at the end: one for each of a player's turns. */
  full: number;
  sizes: Sizes;
  onClose: () => void;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

export function RivalSheet({ name, seat, holds, full, sizes, onClose }: RivalSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null),
    title = useId(),
    { castle } = holds,
    lines = shape(castle, false),
    left = full - castle.length;
  // Before the name in it is measured (Name.tsx).
  useLayoutEffect(() => {
    // Opened once. React's second mount in development finds it open already.
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  const close = (): void => dialog.current?.close();

  const spot = (row: number, col: number): ReactNode => {
    const placed = castle.find((c) => c.row === row && c.col === col),
      card = placed?.card == null ? undefined : CARDS[placed.card];
    return (
      <>
        <span className="go-sr">
          {spotName(row, col, lines)}
          {!placed ? ', empty' : !card && ', a face-down card'}
        </span>
        {!placed ? (
          <span className="ct-spot" />
        ) : card ? (
          <CastleCard card={card} width={sizes.sheet} points={null} purse={placed.purse} locked={placed.key} />
        ) : (
          <CardBack width={sizes.sheet} />
        )}
      </>
    );
  };
  const offs = (['castle', 'village'] as const).filter((deck) => holds[`${deck}Off`] > 0);

  return (
    <dialog
      ref={dialog}
      className="go-sheet ct-sheet"
      aria-labelledby={title}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        // The dialog fills the window: what is beside the panel is the dialog itself.
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="ct-sheet-panel"
        style={{ '--card': `${sizes.sheet}px` } as CSSProperties & Record<'--card', string>}
      >
        <header>
          <Avatar name={name} color={seatColor(seat)} size={46} />
          <div>
            <h2 id={title}>
              <Name hugs>{name}</Name>’s castle
            </h2>
            <p>
              {amount(castle.length, 'card')} placed, {left} to go
            </p>
          </div>
          <button type="button" className="ct-icon" onClick={close}>
            <Icon name="x" />
            <span className="go-sr">Close</span>
          </button>
        </header>
        <div className="ct-sheet-in">
          <div className="ct-grid">
            {lines.rows.map((row) => (
              <div key={row} className="ct-across">
                {lines.cols.map((col) => (
                  <div key={col} className="ct-cell">
                    {spot(row, col)}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <ul className="ct-holds">
            <li>
              <CoinSign /> <b>{holds.gold}</b> <span>gold</span>
            </li>
            <li>
              <KeySign light /> <b>{holds.keys}</b> <span>{noun(holds.keys, 'key')}</span>
            </li>
            {offs.length > 0 && (
              <li>
                {offs.map((deck) => (
                  <span key={deck}>
                    <DeckSign deck={deck} /> <b>−{holds[`${deck}Off`]}</b>
                    <span className="go-sr"> on {DECK_NAME[deck]} cards </span>
                  </span>
                ))}{' '}
                <span>gold off</span>
              </li>
            )}
          </ul>
        </div>
        <p>Everything on the table is open. Points are counted when all {WORDS[full] ?? full} cards are down.</p>
      </div>
    </dialog>
  );
}
