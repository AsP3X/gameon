/* Your own castle, with what you hold and what it is worth: gold, keys and discounts, the points and
   one line that explains them, and the cards on their spots. Every number is the server's.

   While you choose a spot it also shows what would become of them: the numbers before and after, the
   cards that lose points, and on each open spot a button (Spots.tsx). While a card of yours asks which
   purses to fill, the purses are the buttons. */
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import { CARDS } from '../protocol/generated/castle';
import type { Deck, Offer, Outcome, Placed, View } from '../protocol/generated/castle';
import { CardBack, CastleCard } from './cards';
import type { Sizes } from './measures';
import { DECK_NAME } from './names';
import { spokenPlaced } from './sentences';
import { purseFill, shape } from './shape';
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
  const { view, sizes, choosing, after, purses } = p,
    you = view.seats[view.you],
    cards = you?.castle ?? [],
    lines = shape(cards, choosing !== undefined),
    { rows, cols } = lines,
    // Places that cannot be used are left out where there are more than three by three to look at.
    large = rows.length > 3 || cols.length > 3,
    yours = view.active === view.you && view.phase === 'turn',
    // Four rows on a phone, and on a wide window four columns too, take the room of three.
    width = rows.length > 3 || (sizes.wide && large) ? sizes.four : sizes.stood,
    stopOf = useStops(choosing);

  const placed = (own: Placed, at: number, name: string): ReactNode => {
    const card = own.card === null ? undefined : CARDS[own.card],
      points = view.mine.cards.find((c) => c.at === at)?.points ?? null,
      falls = p.falls?.find((f) => f.at === at),
      worth = falls?.after ?? points,
      // Asked which purses to fill, you see what really lies on each: by its points a purse that your
      // loose gold will fill at the end is full, and nobody would ask about it.
      purse = card?.purse == null || worth === null || purses ? own.purse : purseFill(worth),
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
          falls={falls}
          picked={chosen || p.asks === at}
          dim={purses !== undefined && !purses.open.includes(at)}
        />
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
      <p className="ct-why">{p.why ?? <Says of={NOW} sizes={sizes} />}</p>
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
