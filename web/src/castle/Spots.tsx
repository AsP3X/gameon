/* The spots in your castle while you choose one for the card you picked: each a button with what your
   whole score gains there, the chosen one with the card on it. */
import { useRef, useState } from 'react';
import type { KeyboardEvent, RefCallback } from 'react';
import type { CardInfo, Outcome } from '../protocol/generated/castle';
import { CardBack, CastleCard } from './cards';
import { purseFill } from './shape';
import { addsWords, beside, samePlace, signed } from './sums';
import type { Place } from './sums';

export interface Choosing {
  /** One outcome for each open spot. */
  spots: Outcome[];
  chosen: Place | null;
  /** The card that goes there; null when it goes face down. */
  card: CardInfo | null;
  onChoose: (spot: Place) => void;
}

const keyOf = ({ row, col }: Place): string => `${row} ${col}`;

export interface Stop {
  tabIndex: number;
  ref: RefCallback<HTMLButtonElement>;
  onFocus: () => void;
  onKeyDown: (e: KeyboardEvent) => void;
}
/**
 * The spots are one stop for the Tab key: the one last looked at, at first the chosen or the first
 * one. The arrows go from there to the next.
 */
export function useStops(choosing: Choosing | undefined): (spot: Place) => Stop {
  const [seen, setSeen] = useState<Place | null>(null),
    buttons = useRef(new Map<string, HTMLButtonElement>()),
    spots = choosing?.spots ?? [],
    stop = [seen, choosing?.chosen ?? null].find((s) => spots.some((o) => samePlace(o, s))) ?? spots[0] ?? null;
  return (spot) => ({
    tabIndex: samePlace(spot, stop) ? 0 : -1,
    ref: (button) => {
      if (button) buttons.current.set(keyOf(spot), button);
      return () => void buttons.current.delete(keyOf(spot));
    },
    onFocus: () => setSeen(spot),
    onKeyDown: (e) => {
      // Held down, Enter presses again and again: that would choose the spot and place the card in one.
      if (e.key === 'Enter' && e.repeat) e.preventDefault();
      if (!e.key.startsWith('Arrow')) return;
      e.preventDefault();
      const next = beside(spots, spot, e.key);
      if (next) buttons.current.get(keyOf(next))?.focus();
    },
  });
}

/** One spot. The button fills its cell, which is at least 44 px wide also where the card is not. */
export function Spot(p: { of: Outcome; name: string; width: number; choosing: Choosing; stop: Stop }) {
  const { of, width, choosing } = p,
    { card, chosen } = choosing,
    here = samePlace(of, chosen),
    points = of.parts.find((part) => part.kind === 'card')?.points ?? null;
  return (
    <button
      type="button"
      className="ct-put"
      aria-label={`${p.name}, ${addsWords(of.adds)}`}
      aria-pressed={here}
      onClick={() => choosing.onChoose({ row: of.row, col: of.col })}
      {...p.stop}
    >
      {!here ? (
        <span className={`ct-spot ct-open ${of.adds > 0 ? 'ct-gain' : of.adds < 0 ? 'ct-loss' : 'ct-none'}`}>
          {signed(of.adds)}
        </span>
      ) : card ? (
        <CastleCard
          card={card}
          width={width}
          points={points}
          purse={card.purse === null || points === null ? null : purseFill(points)}
          picked
        />
      ) : (
        <CardBack width={width} picked />
      )}
    </button>
  );
}
