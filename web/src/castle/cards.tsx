/* The playing cards, as the frames `Castle-Cards` and `Castle-Deck` draw them. They are laid out like the
   printed game's, so that whoever knows those finds everything at its place: the price top left and the
   name on the banner that hangs from it, the shields top right, the figure before a panel in the colours
   of its shields, under it what the card does, and on a scroll what it scores. Castle's
   cards are pale blue stone, Village's pale wood. Only the figure is a picture (and it is our own); the
   rest is drawn here from the card's data, so a card is complete before its picture is there, and
   without it.

   Every measure is a part of the card's width, which the caller gives in px (styles/castle.css). A
   card is read aloud as one picture; inside a button that has a label of its own, that label counts. */
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Deck, Placed } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { spokenCard, spokenPlaced } from './sentences';
import {
  CannotSign,
  endSigns,
  FACE_DOWN_SIGNS,
  HatSign,
  KeySign,
  LockSign,
  nowSigns,
  purseSigns,
  ShieldSign,
  SignLine,
} from './signs';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

/** From this width on a card has its name: its letters are 8 px there. */
const NAMED = 95;
/** Below this width the signs on a card in a castle are too small to read: they are left out. */
const READABLE = 44;
/** Below this width a square of a small castle is a colour instead of a picture. */
const PICTURED = 20;

/** A picture. When it cannot be loaded nothing is in its place, and what is drawn behind it shows. */
function Picture({ file }: { file: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      className="ca-picture"
      src={`/cards/castle/${file}`}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(true)}
    />
  );
}
/** The figure before its panel, which has the colour of the card's shield, or is quartered in those of two, or
    has three stripes. */
const Panel = ({ card }: { card: CardInfo }) => (
  <span
    className={classes('ca-panel', card.shields.length > 2 && 'ca-striped')}
    data-colours={[...new Set(card.shields)].join(' ')}
    style={panelColours(card)}
  >
    <Picture key={card.slug} file={`${card.slug}.webp`} />
  </span>
);
const panelColours = ({ shields: [one, two = one, three] }: CardInfo): Vars => ({
  '--one': `var(--c-${one})`,
  '--two': `var(--c-${two})`,
  ...(three && { '--three': `var(--c-${three})` }),
});
/** The back. */
const Back = () => <Picture file="back.jpg" />;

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

/** The banner that hangs from the top left corner, with the card's name where it can be read. Castle's is
    a cloth cut to a swallow's tail, Village's a split board. */
const Banner = ({ card, width }: { card: CardInfo; width: number }) => {
  const name = cardName(card.id);
  return (
    <span className="ca-hangs" style={{ '--letters': name.length } as Vars}>
      {width >= NAMED && <span className="ca-name">{name}</span>}
    </span>
  );
};

/**
 * A card in a row: its price for you, its name, its shields, the Messenger's sign when he walks, one line
 * for each thing it does and one for what it scores.
 *
 * `price` is what you would pay, after your discounts; `payable` is false when you have too little
 * gold for it.
 */
export function CardFront(p: { card: CardInfo; width: number; price?: number; payable?: boolean } & State) {
  const { card, width, price = card.cost, payable = true } = p;
  const now = nowSigns(card),
    two = now.length > 1,
    unit = width / 100;
  return (
    <span
      className={classes(
        'ca-card',
        `ca-${card.deck}`,
        'ca-front',
        two && 'ca-two',
        card.messenger && 'ca-walks',
        state(p),
      )}
      style={{ '--w': `${width}px` } as Vars}
      role="img"
      aria-label={spokenCard(card, price)}
    >
      <Panel card={card} />
      <Banner card={card} width={width} />
      {card.messenger && (
        <span className="ca-hat">
          <HatSign to={card.deck === 'castle' ? 'village' : 'castle'} />
        </span>
      )}
      <span className="ca-price">
        {price}
        {!payable && <CannotSign />}
      </span>
      {price < card.cost && <span className="ca-off">{`−${card.cost - price}`}</span>}
      <Shields card={card} />
      <span className="ca-does">
        {now.map((parts, i) => (
          <SignLine key={i} className="ca-now" parts={parts} size={(two ? 14.6 : 17.6) * unit} room={74 * unit} />
        ))}
      </span>
      <span className="ca-scroll">
        <SignLine parts={endSigns(card)} size={17.6 * unit} room={80 * unit} />
      </span>
    </span>
  );
}

/**
 * A card standing in a castle. Its effect is over: it shows its shields, what it scores and, in the
 * place of the price, the points it is worth now; `points` is null where nobody is told them. A card
 * with a purse shows how full that is instead of the sign.
 *
 * `locked`: a key lies on it, for its padlock. Once that is used the padlock stands open. Left out, or for a
 * card that has no padlock, nothing is said of it.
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
    locked?: boolean;
    falls?: { before: number; after: number };
  } & State,
) {
  const { card, width, points, purse, falls } = p;
  const locked = card.padlock ? p.locked : undefined,
    big = width > 100,
    unit = width / 100;
  return (
    <span
      className={classes(
        'ca-card',
        `ca-${card.deck}`,
        'ca-stood',
        big && 'ca-big',
        width < READABLE && 'ca-tiny',
        falls && 'ca-falling',
        locked !== undefined && 'ca-keyed',
        state(p),
      )}
      style={{ '--w': `${width}px` } as Vars}
      role="img"
      aria-label={spokenPlaced(card, falls?.before ?? points, purse, { after: falls?.after, key: locked })}
    >
      <Panel card={card} />
      {width >= NAMED && <Banner card={card} width={width} />}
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
      {locked !== undefined && <span className="ca-holds">{locked ? <KeySign /> : <LockSign open />}</span>}
      {width >= READABLE && (
        <span className="ca-scroll">
          <SignLine
            parts={card.purse !== null && purse !== null ? purseSigns(purse, card.purse) : endSigns(card)}
            size={(big ? 17.6 : 20.6) * unit}
            room={78 * unit}
          />
        </span>
      )}
    </span>
  );
}

/** A card face down. On a draw pile it has the colour of its `deck` round it, and across it what a card
    placed like this brings. In a castle nothing says which deck it came from. */
export function CardBack(p: { width: number; deck?: Deck } & State) {
  const { width, deck } = p;
  return (
    <span
      className={classes('ca-card', 'ca-down', deck && `ca-pile ca-${deck}`, state(p))}
      style={{ '--w': `${width}px` } as Vars}
      aria-hidden="true"
    >
      <Back />
      {deck && width >= READABLE && (
        <span className="ca-sash">
          <SignLine parts={FACE_DOWN_SIGNS} size={width * 0.2} room={width * 0.8} />
        </span>
      )}
    </span>
  );
}

/** The first row, or column, of the three a castle lies in: one three long fills them, and a smaller
    one keeps its first card in the middle. */
const first = (places: number[]): number => (Math.max(...places) === 2 ? 0 : Math.min(...places) === -2 ? -2 : -1);

/**
 * Another player's castle, small: only the pictures, and the back for a card face down. `width` is
 * one card's width. Below 20 px the squares are the decks' colours, unless they are to be `pictured` for
 * the look of it.
 */
export function SmallCastle(p: { castle: Placed[]; width: number; pictured?: boolean }) {
  const { castle, width, pictured = width >= PICTURED } = p;
  const top = first(castle.map((c) => c.row)),
    left = first(castle.map((c) => c.col));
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
        {pictured && (card ? <Panel card={card} /> : <Back />)}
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
