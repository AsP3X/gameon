/* The playing cards, as the frames `Castle-Cards` and `Castle-Deck` draw them: deck colour all the
   way round, a white inner line, the figure, a stone wall across its foot, and on it what the card
   does and scores. Only the figure and the wall are pictures; price, shields, signs and name are
   drawn here from the card's data, so a card is complete before its picture is there, and without it.

   Every measure is a part of the card's width, which the caller gives in px (styles/castle.css). A
   card is read aloud as one picture; inside a button that has a label of its own, that label counts. */
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Placed } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { spokenCard, spokenPlaced } from './sentences';
import { endSigns, HatSign, nowSigns, purseSigns, ShieldSign, SignLine } from './signs';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** From this width on a card has the ribbon with its name. */
const NAMED = 130;
/** Below this width the signs on a card in a castle are too small to read: they are left out. */
const READABLE = 44;
/** Below this width a square of a small castle is a colour instead of a picture. */
const PICTURED = 20;

/** The figure. When it cannot be loaded nothing is in its place, and the deck colour with its emblem shows. */
function Picture({ name }: { name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      className="ca-picture"
      src={`/cards/castle/${name}.jpg`}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}

/** What every card can be: picked, with the green outline, or dimmed because it is out of reach. */
interface State {
  picked?: boolean;
  dim?: boolean;
}
const classes = (...names: (string | false | undefined)[]): string => names.filter(Boolean).join(' ');
const state = ({ picked, dim }: State): string => classes(picked && 'ca-picked', dim && 'ca-dim');

function Shields({ card }: { card: CardInfo }) {
  return (
    <span className="ca-shields">
      {card.shields.map((shield, i) => (
        // Two shields can be the same, and they never change places.
        <ShieldSign key={i} of={shield} />
      ))}
    </span>
  );
}

/** From this length on a name in one line would be too small to read: it is set in two. */
const TWO_LINES = 17;
/** The ribbon with the name, its ends cut to a swallow's tail. A long name in one line is of several
    words and so narrower for each letter: it is set a tenth larger than its length alone allows. */
function Ribbon({ name }: { name: string }) {
  return (
    <span className="ca-ribbon" style={{ '--letters': name.length > 14 ? name.length * 0.9 : name.length } as Vars}>
      <svg viewBox="0 0 140.25 22" aria-hidden="true">
        <path className="ca-ribbon-cloth" d="M0 0H140.25L132.25 11L140.25 22H0L8 11Z" />
        <path className="ca-ribbon-seam" d="M8 3H14M8 19H14M132.25 3H126.25M132.25 19H126.25" />
      </svg>
      <span className={classes('ca-name', name.length >= TWO_LINES && 'ca-long-name')}>{name}</span>
    </span>
  );
}

/**
 * A card in a row: its price for you, its shields, the hat when the Messenger walks, one line for
 * each thing it does and one for what it scores.
 *
 * `price` is what you would pay, after your discounts; `payable` is false when you have too little
 * gold for it. `named` puts the ribbon on a card narrower than 130 px, or leaves it off a wider one.
 */
export function CardFront(
  p: { card: CardInfo; width: number; price?: number; payable?: boolean; named?: boolean } & State,
) {
  const { card, width, price = card.cost, payable = true, named = width >= NAMED } = p;
  const now = nowSigns(card),
    two = now.length > 1,
    unit = width / (named ? 165 : 100),
    size = (named ? 22.5 : 17.5) * unit,
    // The box is as wide as the card without its margins, and a line keeps a little air at both ends.
    box = width - 2 * (named ? 9 : 5) * unit,
    room = box - Math.max(3, box * 0.04);
  return (
    <span
      className={classes('ca-card', `ca-${card.deck}`, 'ca-front', named && 'ca-named', two && 'ca-two', state(p))}
      style={{ '--w': `${width}px` } as Vars}
      role="img"
      aria-label={spokenCard(card, price)}
    >
      <Picture key={card.slug} name={card.slug} />
      <span className="ca-wall" />
      <span className="ca-line" />
      <span className={classes('ca-price', !payable && 'ca-poor')}>{price}</span>
      {price < card.cost && <span className="ca-off">{`−${card.cost - price}`}</span>}
      {card.messenger && (
        <span className="ca-hat">
          <HatSign to={card.deck === 'castle' ? 'village' : 'castle'} />
        </span>
      )}
      <Shields card={card} />
      {named && <Ribbon name={cardName(card.id)} />}
      <span className="ca-rule">
        {now.map((parts, i) => (
          <SignLine key={i} className="ca-now" parts={parts} size={two ? size * 0.82 : size} room={room} />
        ))}
        <SignLine className="ca-end" parts={endSigns(card)} size={size} room={room} />
      </span>
    </span>
  );
}

/**
 * A card standing in a castle. Its effect is over: it shows its shields, what it scores and, in the
 * place of the price, the points it is worth now; `points` is null where nobody is told them. A card
 * with a purse shows how full that is instead of the sign.
 *
 * `falls`: its points are certain to become fewer with the card that is picked. The badge turns
 * orange and shows both numbers.
 */
export function CastleCard(
  p: {
    card: CardInfo;
    width: number;
    points: number | null;
    purse: number | null;
    falls?: { before: number; after: number };
  } & State,
) {
  const { card, width, points, purse, falls } = p;
  const big = width > 100,
    unit = width / 72,
    box = width - 7 * unit;
  return (
    <span
      className={classes(
        'ca-card',
        `ca-${card.deck}`,
        'ca-stood',
        big && 'ca-big',
        width < READABLE && 'ca-tiny',
        falls && 'ca-falling',
        state(p),
      )}
      style={{ '--w': `${width}px` } as Vars}
      role="img"
      aria-label={spokenPlaced(card, falls?.before ?? points, purse, falls?.after)}
    >
      <Picture key={card.slug} name={card.slug} />
      <span className="ca-wall" />
      <span className="ca-line" />
      <Shields card={card} />
      {falls ? (
        <span
          className={classes('ca-worth', 'ca-falls', `${falls.before}${falls.after}`.length > 3 && 'ca-long')}
          data-falls={`${falls.before} to ${falls.after}`}
        >
          <small>{falls.before}</small>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path className="ca-icon" d="M5 12h14M12 5l7 7-7 7" />
          </svg>
          {falls.after}
        </span>
      ) : (
        points !== null && <span className="ca-worth">{points}</span>
      )}
      {width >= READABLE && (
        <span className="ca-rule">
          <SignLine
            className="ca-end"
            parts={card.purse !== null && purse !== null ? purseSigns(purse, card.purse) : endSigns(card)}
            size={(big ? 12.5 : 15) * unit}
            room={box - Math.max(3, box * 0.04)}
          />
        </span>
      )}
    </span>
  );
}

/** The back both decks share: on the draw piles and on every card placed face down. */
export function CardBack(p: { width: number } & State) {
  return (
    <span
      className={classes('ca-card', 'ca-down', state(p))}
      style={{ '--w': `${p.width}px` } as Vars}
      aria-hidden="true"
    >
      <Picture name="back" />
    </span>
  );
}

/** The first row, or column, of the three a castle lies in: one three long fills them, and a smaller
    one keeps its first card in the middle. */
const first = (places: number[]): number => (Math.max(...places) === 2 ? 0 : Math.min(...places) === -2 ? -2 : -1);

/**
 * Another player's castle, small: only the pictures, and the back for a card face down. `width` is
 * one card's width. Below 20 px the squares are the decks' colours.
 */
export function SmallCastle({ castle, width }: { castle: Placed[]; width: number }) {
  const top = first(castle.map((c) => c.row)),
    left = first(castle.map((c) => c.col)),
    pictured = width >= PICTURED;
  const square = (i: number): ReactNode => {
    const placed = castle.find((c) => c.row === top + Math.floor(i / 3) && c.col === left + (i % 3));
    if (!placed) return <span key={i} className="ca-square ca-open" />;
    const card = placed.card === null ? undefined : CARDS[placed.card];
    return (
      <span
        key={i}
        className={classes('ca-square', card ? `ca-${card.deck}` : 'ca-down')}
        data-at={castle.indexOf(placed)}
      >
        {pictured && <Picture key={card?.slug ?? 'back'} name={card?.slug ?? 'back'} />}
      </span>
    );
  };
  const up = castle.flatMap((c) => (c.card === null ? [] : [cardName(c.card)])),
    down = castle.length - up.length;
  const says = [
    ...up,
    ...(down ? [down === 1 ? 'a face-down card' : `${down} face-down cards`] : []),
    ...(castle.length ? [] : ['no cards yet']),
  ];
  return (
    <span
      className={classes('ca-small', !pictured && 'ca-coloured')}
      style={{ '--w': `${width}px` } as Vars}
      role="img"
      aria-label={`Castle: ${says.join(', ')}`}
    >
      {Array.from({ length: 9 }, (_, i) => square(i))}
    </span>
  );
}
