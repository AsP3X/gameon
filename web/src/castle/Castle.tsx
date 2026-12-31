/* Your own castle, with what you hold and what it is worth: gold, keys and discounts, the points and
   one line that explains them, and the cards on their spots. Every number is the server's.

   While you choose a spot it also shows what would become of them: the numbers before and after, the
   cards that lose points, and on each open spot a button (Spots.tsx). While a card of yours asks which
   purses to fill, or your last gold is yours to place, the purses are the buttons. A card with a key is one
   while its padlock can be used.

   A purse always shows the gold that lies on it. Gold you hold never lies there by itself. */
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import { CARDS } from '../protocol/generated/castle';
import type { Deck, Offer, Outcome, Placed, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { CardBack, CastleCard } from './cards';
import type { Sizes } from './measures';
import { DECK_NAME } from './names';
import { spokenPlaced } from './sentences';
import { shape } from './shape';
import { CoinSign, DeckSign, KeySign } from './signs';
import { Spot, useStops } from './Spots';
import type { Choosing } from './Spots';
import { spotName } from './sums';
import { noun } from './words';

/** The purses you may fill, by their cards' places in the castle, and those you have chosen. */
export interface Purses {
  open: number[];
  chosen: number[];
  onTap: (at: number) => void;
  /** With the gold where you have put it: what lies on a card's purse, and its points where they change. */
  shown?: (at: number) => { purse: number; points: number | undefined };
}

/** The padlocks you can use, by their cards' places in the castle. */
export interface Locks {
  open: number[];
  /** The one that the panel in the place of the rows is about, while that is open. */
  chosen: number | null;
  shown: boolean;
  onTap: (at: number) => void;
}

export interface CastleProps {
  view: View;
  sizes: Sizes;
  /** You are choosing a spot: a castle two wide or two high shows one more on either side. */
  choosing?: Choosing;
  /** Gold, keys and points as they will be. One that is not certain yet is left out. */
  after?: Partial<Pick<Outcome, 'gold' | 'keys' | 'points'>>;
  /** Your cards that are certain to lose points. */
  falls?: Offer['loses'];
  /** The card that asks you for a decision, by its place in the castle. */
  asks?: number;
  purses?: Purses;
  locks?: Locks;
  /** The line under the points, when it is not the usual one. */
  why?: ReactNode;
  /** On a wide window, the foot of the table: whose turn it is, or the main button. */
  foot?: ReactNode;
}

/** "9 → 5", or only "9" where nothing changes or it is not known yet. Read aloud, it is "9 to 5". */
export const Change = ({ from, to, always = false }: { from?: number; to?: number; always?: boolean }) =>
  to === undefined || (to === from && !always) ? (
    <b data-n={from}>{from}</b>
  ) : (
    <>
      <span className="ct-was">{from}</span>
      <svg className="ct-onward" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M5 12h14M12 5l7 7-7 7" />
      </svg>
      <span className="go-sr"> to </span>
      <b className="ct-then">{to}</b>
    </>
  );

/** A sentence for the line under your points: `[words, width]`, all of it and fewer words for the same.
    The width is in sizes of its letters, as the browser draws them. */
type Sentence = Record<'whole' | 'brief', readonly [string, number]>;
const NOW: Sentence = {
  whole: ['What you would score if the game ended now', 21.5],
  brief: ['If the game ended now', 10.8],
};
/** The same while you hold gold that a purse has room for: nothing has put it there. */
const COUNTED: Sentence = {
  whole: ['Your score now if you put your gold on purses', 21.3],
  brief: ['If you put your gold on purses', 14],
};
/** Once all turns are played. */
const LIES: Sentence = {
  whole: ['What your castle scores as it lies', 15.4],
  brief: ['As your castle lies', 8.5],
};
/** What the numbers on the spots are: `most` for a card that leaves you a decision. */
export const EACH: Record<'what' | 'most', Sentence> = {
  what: {
    whole: ['Each number is what your whole score gains there', 23.4],
    brief: ['What your whole score gains there', 16.4],
  },
  most: {
    whole: ['Each number is the most your whole score gains there', 25.2],
    brief: ['The most your whole score gains there', 18.1],
  },
};
/** The smallest letters of such a sentence, in px. */
const SMALLEST = 13;

/** It is never cut. Its letters get smaller first, then it has fewer words. Read aloud, it is always whole. */
export function Says({ of: { whole, brief }, sizes }: { of: Sentence; sizes: Sizes }) {
  const { width, letters } = sizes.under,
    size = ([, wide]: Sentence['whole']): number => Math.min(letters, Math.floor((width / wide) * 10) / 10),
    fits = size(whole) >= SMALLEST,
    shown = fits ? whole : brief;
  return (
    <>
      {!fits && <span className="go-sr">{whole[0]}</span>}
      <span aria-hidden={!fits || undefined} style={size(shown) < letters ? { fontSize: size(shown) } : undefined}>
        {shown[0]}
      </span>
    </>
  );
}

export function Castle(p: CastleProps) {
  const { view, sizes, choosing, after, purses, locks } = p,
    you = view.seats[view.you],
    cards = you?.castle ?? [],
    lines = shape(cards, choosing !== undefined),
    { rows, cols } = lines,
    room = cards.some(({ card, purse }) => card !== null && purse !== null && purse < (CARDS[card]?.purse ?? 0)),
    now = view.leftover ? LIES : room && you?.gold ? COUNTED : NOW,
    // Places that cannot be used are left out where there are more than three by three to look at.
    large = rows.length > 3 || cols.length > 3,
    yours = view.active === view.you && view.phase === 'turn',
    // Four rows on a phone, and on a wide window four columns too, take the room of three.
    width = rows.length > 3 || (sizes.wide && large) ? sizes.four : sizes.stood,
    stopOf = useStops(choosing);

  const placed = (own: Placed, at: number, name: string): ReactNode => {
    const card = own.card === null ? undefined : CARDS[own.card],
      put = purses?.open.includes(at) ? purses.shown?.(at) : undefined,
      points = put?.points ?? view.mine.cards.find((c) => c.at === at)?.points ?? null,
      falls = p.falls?.find((f) => f.at === at),
      purse = put?.purse ?? own.purse,
      place = <span className="go-sr">{name}</span>;
    if (!card)
      return (
        <>
          {place}
          <CardBack width={width} dim={purses !== undefined} />
          <span className="go-sr">A face-down card</span>
        </>
      );
    const chosen = purses?.chosen.includes(at),
      front = (
        <CastleCard
          card={card}
          width={width}
          points={points}
          purse={purse}
          locked={own.key}
          falls={falls}
          picked={chosen || p.asks === at || (locks?.shown && locks.chosen === at)}
          dim={purses !== undefined && !purses.open.includes(at)}
        />
      );
    if (locks?.open.includes(at))
      return (
        <button
          type="button"
          className="ct-put ct-locked"
          aria-pressed={locks.shown ? locks.chosen === at : undefined}
          aria-label={`${name}: use ${theCard(card.id)}’s padlock. ${spokenPlaced(card, points, purse, { key: own.key })}`}
          onClick={() => locks.onTap(at)}
        >
          {front}
        </button>
      );
    if (!purses?.open.includes(at))
      return (
        <>
          {place}
          {front}
        </>
      );
    return (
      <button
        type="button"
        className="ct-put"
        aria-pressed={chosen}
        aria-label={`${name}: ${spokenPlaced(card, points, purse)}`}
        onClick={() => purses.onTap(at)}
      >
        {front}
      </button>
    );
  };
  const place = (row: number, col: number): ReactNode => {
    const at = cards.findIndex((c) => c.row === row && c.col === col),
      own = cards[at],
      name = spotName(row, col, lines),
      open = choosing?.spots.find((s) => s.row === row && s.col === col);
    if (own) return placed(own, at, name);
    if (choosing && open)
      return <Spot of={open} name={name} width={width} choosing={choosing} stop={stopOf({ row, col })} />;
    if (large) return null;
    const free = yours && view.mine.down.some((s) => s.row === row && s.col === col);
    return (
      <>
        <span className="go-sr">
          {name}, {free ? 'open' : 'empty'}
        </span>
        <span className={free ? 'ct-spot ct-open' : 'ct-spot'}>{free && <Icon name="plus" />}</span>
      </>
    );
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
          <CoinSign /> <Change from={you?.gold} to={after?.gold} />
          <span className="go-sr"> gold</span>
        </span>
        <span className="ct-keys">
          <KeySign light /> <Change from={you?.keys} to={after?.keys} />
          <span className="go-sr"> {noun(after?.keys ?? you?.keys ?? 0, 'key')}</span>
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
        <span>
          <Change from={view.mine.points} to={after?.points} always />
        </span>{' '}
        {/* Beside wide numbers there is no room for the last words (castle-table.css). */}
        <span>{noun(after?.points ?? view.mine.points, 'point')}</span>
        {after?.points === undefined && (
          <>
            {' '}
            <span>so far</span>
          </>
        )}
      </p>
      <p className="ct-why">{p.why ?? <Says of={now} sizes={sizes} />}</p>
      <div
        className="ct-grid"
        role={choosing && 'grid'}
        aria-label={choosing && 'Where to place it'}
        style={
          { '--card': `${width}px`, '--cols': cols.length } as CSSProperties & Record<`--${string}`, string | number>
        }
      >
        {rows.map((row) => (
          <div key={row} className="ct-across" role={choosing && 'row'}>
            {cols.map((col) => (
              <div
                key={col}
                className="ct-cell"
                role={choosing && 'gridcell'}
                data-at={cards.findIndex((c) => c.row === row && c.col === col)}
              >
                {place(row, col)}
              </div>
            ))}
          </div>
        ))}
      </div>
      {p.foot}
    </section>
  );
}
