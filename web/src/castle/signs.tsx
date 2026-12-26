/* The signs on the cards, as the frame `Castle-Cards` draws them, and the two lines of signs a card
   carries. One sign has one meaning everywhere: points wear the green tag, gold is the coin, a purse
   is the bag with the most it holds on it. Every sign is as large as the text it stands in (`em`),
   so it can stand on a card, in a line of text or in the legend.

   The outlines inside the shields, the key, the arrows and the two people are the ones of the Lucide
   icon set; its licence is in src/gameon/icons.tsx. */
import type { CSSProperties, ReactNode } from 'react';
import type {
  CardInfo,
  Deck,
  Effect,
  Place,
  Score,
  Shield as ShieldType,
  Tally,
  Unit,
} from '../protocol/generated/castle';

const em = (n: number): string => `${Math.round(n * 1000) / 1000}em`;

/** A drawn sign: `wide` by `high` text sizes, on a grid of 24 to one text size unless `box` says else. */
function Svg(p: { sign: string; wide?: number; high?: number; box?: string; className?: string; children: ReactNode }) {
  const { wide = 1, high = 1 } = p;
  return (
    <svg
      className={`ca-sign ${p.className ?? ''}`}
      data-sign={p.sign}
      viewBox={p.box ?? `0 0 ${24 * wide} ${24 * high}`}
      style={{ width: em(wide), height: em(high) }}
      aria-hidden="true"
    >
      {p.children}
    </svg>
  );
}
/** A sign made of plain boxes and text. */
function Box(p: { sign: string; className: string; style?: CSSProperties; children?: ReactNode }) {
  return (
    <span className={`ca-sign ${p.className}`} data-sign={p.sign} style={p.style} aria-hidden="true">
      {p.children}
    </span>
  );
}

// ---------------------------------------------------------------- shields

const ICON: Record<ShieldType, string> = {
  nobility:
    'M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294zM5 21h14',
  faith:
    'M10 9h4M12 7v5M14 21v-3a2 2 0 0 0-4 0v3m8-12 3.52 2.147a1 1 0 0 1 .48.854V19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6.999a1 1 0 0 1 .48-.854L6 9m0 12V7a1 1 0 0 1 .376-.782l5-3.999a1 1 0 0 1 1.249.001l5 4A1 1 0 0 1 18 7v14',
  scholarship:
    'M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z',
  military:
    'M14.5 17.5 3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2M14.5 6.5 18 3h3v3l-3.5 3.5M5 14l4 4M7 17l-3 3M3 19l2 2',
  crafts:
    'm15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9M18 15l4-4M21.5 11.5l-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5',
  peasantry:
    'M2 22 16 8M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94ZM7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94ZM11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94ZM20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4ZM11.47 17.47 13 19l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L5 19l1.53-1.53a3.5 3.5 0 0 1 4.94 0ZM15.47 13.47 17 15l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L9 15l1.53-1.53a3.5 3.5 0 0 1 4.94 0ZM19.47 9.47 21 11l-1.53 1.53a3.5 3.5 0 0 1-4.94 0L13 11l1.53-1.53a3.5 3.5 0 0 1 4.94 0Z',
};
const SHIELD = 'M3 2H21V12C21 17.5 17 21 12 23C7 21 3 17.5 3 12Z';

/** A shield's outline and icon on the grid of 24, `x` to the right. */
const shieldAt = (of: ShieldType, x = 0): ReactNode => (
  <g key={x} transform={x ? `translate(${x} 0)` : undefined}>
    <path className={`ca-shield ca-of-${of}`} d={SHIELD} />
    <path className="ca-icon" transform="translate(5.76 4.08) scale(.52)" d={ICON[of]} />
  </g>
);
/** A shield with a letter instead of an icon: grey, or white. */
const blankAt = (letter: string, x = 0, className = 'ca-of-none'): ReactNode => (
  <g key={x} transform={x ? `translate(${x} 0)` : undefined}>
    <path className={`ca-shield ${className}`} d={SHIELD} />
    {letter && (
      <text className="ca-letter" x="12" y="16.2" fontSize="14.5">
        {letter}
      </text>
    )}
  </g>
);

export const ShieldSign = ({ of, size = 1 }: { of: ShieldType; size?: number }) => (
  <Svg sign={of} wide={size} high={size} box="0 0 24 24">
    {shieldAt(of)}
  </Svg>
);
/** Each different shield. */
export const KindsSign = () => (
  <Svg sign="types" wide={1.5}>
    {shieldAt('nobility')}
    {shieldAt('scholarship', 12)}
  </Svg>
);
/** Each shield you don't have. */
export const MissingSign = () => (
  <Svg sign="missingTypes" wide={1.05} high={1.05} box="0 0 24 24">
    {blankAt('?')}
  </Svg>
);
/** Three shields of the same kind. */
const SameSign = () => (
  <Svg sign="threeSame" wide={1.9}>
    {blankAt('', 0, 'ca-of-any')}
    {blankAt('', 10.8, 'ca-of-any')}
    {blankAt('=', 21.6, 'ca-of-any')}
  </Svg>
);
/** The plus that joins what has to come together. */
const plusAt = (x: number, y = 12): ReactNode => (
  <g key={`plus${x}`}>
    <circle className="ca-plus" cx={x} cy={y} r="6" />
    <path className="ca-icon" transform={`translate(${x - 4.6} ${y - 4.6}) scale(.383)`} d="M5 12h14M12 5v14" />
  </g>
);
/** One of each of these shields together. */
const SetSign = ({ of }: { of: ShieldType[] }) => (
  <Svg sign={`set of ${of.join(' ')}`} wide={of.length * 1.2 - 0.12}>
    {of.map((s, i) => shieldAt(s, i * 28.8))}
    {of.slice(1).map((_, i) => plusAt((i + 1) * 28.8 - 2.4, 11))}
  </Svg>
);

// ---------------------------------------------------------------- gold, keys, points, purses

export const CoinSign = () => <Box sign="gold" className="ca-coin" />;

const KEY =
  'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z';
/** A key: blue on a card and on light ground, `light` on the dark table. */
export const KeySign = ({ light = false }: { light?: boolean }) => (
  <Svg sign="keys" className={light ? 'ca-key ca-light' : 'ca-key'}>
    <path d={KEY} />
    <circle className="ca-hole" cx="16.5" cy="7.5" r="1" />
  </Svg>
);
/** How wide the tag around `n` points is. */
const tagWidth = (n: number): number => Math.max(1.3, String(n).length * 0.56 + 0.62);
/** Points always wear this green tag. */
export const PointsSign = ({ n }: { n: number }) => (
  <Box sign="points" className="ca-tag" style={{ width: em(tagWidth(n)) }}>
    <b>{n}</b>
  </Box>
);
/** A purse, with the most it holds. */
export const PurseSign = ({ holds }: { holds?: number }) => (
  <Svg sign="purse" wide={1.2} high={1.2} box="0 0 24 24">
    <path
      className="ca-bag"
      d="M8.5 1.5H15.5L14 6C20 8.5 23 13 23 17C23 21 19 23 12 23C5 23 1 21 1 17C1 13 4 8.5 10 6Z"
    />
    {holds !== undefined && (
      <text className="ca-letter" x="12" y="19" fontSize="13">
        {holds}
      </text>
    )}
  </Svg>
);

// ---------------------------------------------------------------- cards

export const DeckSign = ({ deck }: { deck: Deck }) => <Box sign={`${deck} card`} className={`ca-mini ca-${deck}`} />;
/** A pair of one Castle and one Village card. */
export const PairSign = () => (
  <Svg sign="pair" wide={1.62}>
    <rect className="ca-castle" x=".5" y=".5" width="17" height="23" rx="2" />
    <rect className="ca-village" x="21.4" y=".5" width="17" height="23" rx="2" />
    {plusAt(19.4)}
  </Svg>
);
/** Three Village cards. */
const ThreeCardsSign = ({ deck }: { deck: Deck }) => (
  <Svg sign={`three ${deck} cards`} wide={1.62}>
    {[0, 10.4, 20.8].map((x) => (
      <rect key={x} className={`ca-${deck}`} x={x + 0.5} y=".5" width="17" height="23" rx="2" />
    ))}
  </Svg>
);
/** A card of the row you throw away. Its price stands where every card has it, with the mark that
    comes back behind the arrow: "+?" is as much as that price. */
const DiscardSign = ({ deck }: { deck: Deck }) => (
  <Svg sign={`discard a ${deck} card`} wide={1.25} high={1.25} box="0 0 30 30">
    <rect className={`ca-${deck}`} x="8" y=".7" width="20" height="28.6" rx="3" />
    <path className="ca-cross-edge" d="M14 15.5l10 10M24 15.5l-10 10" />
    <path className="ca-cross" d="M14 15.5l10 10M24 15.5l-10 10" />
    <circle className="ca-coin-on" cx="9.2" cy="9.2" r="8.6" />
    <text className="ca-letter" x="9.2" y="14.5" fontSize="14.6">
      ?
    </text>
  </Svg>
);
/** Any card that has this on it: shields, a printed price, a purse, a discount. */
const CardWithSign = ({ sign, children }: { sign: string; children: ReactNode }) => (
  <Svg sign={sign} wide={1.25} high={1.25} box="0 0 30 30">
    <rect className="ca-any" x="5" y=".7" width="20" height="28.6" rx="3" />
    {children}
  </Svg>
);
const priceOn = (text: string): ReactNode => (
  <>
    <circle className="ca-coin-on" cx="15" cy="15" r="11.5" />
    <text className="ca-letter" x="15" y="20.4" fontSize="15">
      {text}
    </text>
  </>
);
/** A card placed face down. */
export const FaceDownSign = () => (
  <img className="ca-sign ca-back-sign" data-sign="faceDown" src="/cards/castle/back.jpg" alt="" draggable={false} />
);
/** The Messenger's hat over the two arrows: with this card the Messenger walks to the other row. */
export const HatSign = ({ size = 1 }: { size?: number }) => (
  <Svg sign="walks" wide={size} high={size} box="0 0 100 100" className="ca-hat-sign">
    <circle className="ca-hat-ground" cx="50" cy="50" r="50" />
    <g transform="translate(8 3) scale(1.2286 1.3158) translate(-25 -4)">
      <path className="ca-hat-felt" d="M29 36C32 18 60 14 76 32L70 38Z" />
      <path className="ca-hat-feather" d="M66 28C70 12 84 6 92 8C88 18 82 28 71 33Z" />
    </g>
    <path
      className="ca-icon"
      transform="translate(28 49) scale(1.8333)"
      d="m21 16-4 4-4-4M17 20V4M3 8l4-4 4 4M7 4v16"
    />
  </Svg>
);

// ---------------------------------------------------------------- where

const ARROWS = {
  row: 'm18 8 4 4-4 4M2 12h20M6 8l-4 4 4 4',
  column: 'M12 2v20M8 18l4 4 4-4M8 6l4-4 4 4',
  cross: 'M12 2v20M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M5 9l-3 3 3 3M9 5l3-3 3 3',
  onward: 'M5 12h14M12 5l7 7-7 7',
};
/** In its row, in its column, in both. */
export const WhereSign = ({ area }: { area: 'row' | 'column' | 'cross' }) => (
  <Svg sign={area}>
    <path className="ca-icon" d={ARROWS[area]} />
  </Svg>
);
const ThenSign = () => (
  <Svg sign="then" wide={0.9} high={0.9} box="0 0 24 24">
    <path className="ca-icon" d={ARROWS.onward} />
  </Svg>
);
/** A player beside you. */
export const NeighbourSign = () => (
  <Svg sign="neighbour">
    <path
      className="ca-icon"
      d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.128a4 4 0 0 1 0 7.744M22 21v-2a4 4 0 0 0-3-3.87M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z"
    />
  </Svg>
);
/** The nine spots, those it has to stand on filled. */
const SPOTS: Record<Place, number[]> = {
  topRow: [0, 1, 2],
  middleRow: [3, 4, 5],
  bottomRow: [6, 7, 8],
  leftColumn: [0, 3, 6],
  middleColumn: [1, 4, 7],
  rightColumn: [2, 5, 8],
  corner: [0, 2, 6, 8],
  edgeMiddle: [1, 3, 5, 7],
};
export const PlaceSign = ({ place }: { place: Place }) => (
  <Svg sign={place} wide={1.12} high={1.12} box="0 0 100 100">
    {Array.from({ length: 9 }, (_, i) => {
      const x = (i % 3) * 35.7,
        y = Math.floor(i / 3) * 35.7;
      return SPOTS[place].includes(i) ? (
        <rect key={i} className="ca-spot-on" x={x} y={y} width="28.6" height="28.6" rx="4" />
      ) : (
        <rect key={i} className="ca-spot-off" x={x + 2.2} y={y + 2.2} width="24.2" height="24.2" rx="3" />
      );
    })}
  </Svg>
);
/** Each card you have placed; each spot still open. */
export const FilledSign = () => <Box sign="placed" className="ca-square-on" />;
export const OpenSign = () => <Box sign="empty" className="ca-square-off" />;

// ---------------------------------------------------------------- a card's two lines

/** One sign or word in a line, and how wide it is in text sizes. */
interface Part {
  wide: number;
  node: ReactNode;
}
const part = (wide: number, node: ReactNode): Part => ({ wide, node });
/** A word or a number between the signs. `air` keeps it off a coin or a bag beside it. */
const word = (text: string, air = false): Part =>
  part(
    Array.from(text).reduce((n, c) => n + (c === ' ' ? 0.28 : c === '×' ? 0.56 : 0.6), air ? 0.5 : 0),
    <b className={air ? 'ca-word ca-air' : 'ca-word'}>{text}</b>,
  );
const TIMES = word('×');
const coin = part(0.95, <CoinSign />);
const key = part(1, <KeySign />);
const unit = (u: Unit): Part => (u === 'gold' ? coin : key);
const shield = (of: ShieldType): Part => part(1.08, <ShieldSign of={of} size={1.08} />);
const deckCard = (deck: Deck): Part => part(0.74, <DeckSign deck={deck} />);
const purse = (holds?: number): Part => part(1.2, <PurseSign holds={holds} />);
const tag = (n: number): Part => part(tagWidth(n), <PointsSign n={n} />);
const cardWith = (sign: string, on: ReactNode): Part => part(1.25, <CardWithSign sign={sign}>{on}</CardWithSign>);

function counted(tally: Tally): Part[] {
  switch (tally.kind) {
    case 'shields':
      return tally.of.map(shield);
    case 'types':
      return [part(1.5, <KindsSign />)];
    case 'missingTypes':
      return [part(1.05, <MissingSign />)];
    case 'cards':
      return [deckCard(tally.deck)];
    case 'placed':
      return [part(0.8, <FilledSign />)];
    case 'empty':
      return [part(0.8, <OpenSign />)];
    case 'oneShield':
      return [
        cardWith(
          'oneShield',
          <path className="ca-shield ca-of-none" transform="translate(6 6) scale(.75)" d={SHIELD} />,
        ),
      ];
    case 'twoShields':
      return [
        cardWith(
          'twoShields',
          <>
            <path className="ca-shield ca-of-none" transform="translate(8.4 2.4) scale(.55)" d={SHIELD} />
            <path className="ca-shield ca-of-none" transform="translate(8.4 14.6) scale(.55)" d={SHIELD} />
          </>,
        ),
      ];
    case 'cost':
      return [cardWith('cost', priceOn(String(tally.is)))];
    case 'costFrom':
      return [cardWith('costFrom', priceOn(`${tally.least}+`))];
    case 'purseCards':
      return [
        cardWith(
          'purseCards',
          <path
            className="ca-bag"
            transform="translate(5.4 5) scale(.8)"
            d="M8.5 1.5H15.5L14 6C20 8.5 23 13 23 17C23 21 19 23 12 23C5 23 1 21 1 17C1 13 4 8.5 10 6Z"
          />,
        ),
      ];
    case 'discountCards':
      return [
        cardWith(
          'discountCards',
          <text className="ca-letter" x="14.6" y="20.4" fontSize="15">
            −1
          </text>,
        ),
      ];
  }
}

function effectParts(e: Effect): Part[] {
  switch (e.kind) {
    case 'gain':
      return [
        word(`+${e.amount}`),
        unit(e.unit),
        ...(e.per === null ? [] : [TIMES, ...(e.neighbour ? [part(1, <NeighbourSign />)] : []), ...counted(e.per)]),
      ];
    case 'everyone':
      return [word('all', true), word(`+${e.amount}`), unit(e.unit)];
    case 'opponents':
      return [word('others', true), word(`+${e.amount}`), unit(e.unit)];
    case 'purses':
      return [word(`+${e.gold}`), coin, word('each', true), purse()];
    case 'fillTwo':
      return [word('fill', true), purse(), purse()];
    case 'discard':
      return [part(1.25, <DiscardSign deck={e.from} />), part(0.9, <ThenSign />), word('+?'), unit(e.unit)];
    case 'discount':
      return [...(e.castle ? [deckCard('castle')] : []), ...(e.village ? [deckCard('village')] : []), word('−1'), coin];
  }
}

/** The lines of signs for what a card does when it is placed: two only when both effects happen. */
export function nowSigns(card: CardInfo): Part[][] {
  // Side by side with "or", the word "each" has no room: the bag beside the coin says it.
  if (card.either)
    return [
      card.effects.flatMap((e, i) => [
        ...(i ? [word('or')] : []),
        ...(e.kind === 'purses' ? [word(`+${e.gold}`), coin, purse()] : effectParts(e)),
      ]),
    ];
  return card.effects.map(effectParts);
}

function scoreParts(s: Score, holds: number | null): Part[] {
  switch (s.kind) {
    case 'per':
      return [
        tag(s.points),
        TIMES,
        ...counted(s.tally),
        ...(s.area === 'castle' ? [] : [part(1, <WhereSign area={s.area} />)]),
      ];
    case 'set':
      return [tag(s.points), TIMES, part(s.of.length * 1.2 - 0.12, <SetSign of={s.of} />)];
    case 'pair':
      return [tag(s.points), TIMES, part(1.62, <PairSign />)];
    case 'three':
      return [
        tag(s.points),
        TIMES,
        s.village ? part(1.62, <ThreeCardsSign deck="village" />) : part(1.9, <SameSign />),
      ];
    case 'at':
      return [tag(s.points), part(1.12, <PlaceSign place={s.place} />)];
    case 'without':
      return [tag(s.points), word('if no'), shield(s.shield)];
    case 'faceDown':
      return [tag(s.points), word('if'), part(0.8, <FaceDownSign />)];
    case 'keys':
      return [tag(s.points), TIMES, key];
    case 'purse':
      return [tag(2), TIMES, coin, word('in', true), purse(holds ?? undefined)];
    case 'allPurses':
      return [tag(1), TIMES, coin, word('in', true), purse()];
  }
}

/** The line of signs for what a card scores at the end. */
export const endSigns = (card: CardInfo): Part[] => scoreParts(card.score, card.purse);

/** How full a purse is, which counts more than its rule once the card stands in a castle: "3 of 5". */
export const purseSigns = (gold: number, holds: number): Part[] => [
  purse(),
  part(1.9, <b className="ca-word">{`${gold} of ${holds}`}</b>),
];

/** One line of signs, `size` px large, and smaller only when it would not fit into `room` px. */
export function SignLine(p: { parts: Part[]; size: number; room: number; className: string }) {
  const { parts, size, room } = p;
  const need = parts.reduce((n, q) => n + q.wide, 0) + 0.15 * (parts.length - 1);
  const fits = Math.min(size, room / need);
  return (
    <span className={`ca-signs ${p.className}`} style={{ fontSize: `${Math.round(fits * 100) / 100}px` }}>
      {parts.map((q, i) => (
        // The parts of a line never change places.
        <span key={i} className="ca-part">
          {q.node}
        </span>
      ))}
    </span>
  );
}
