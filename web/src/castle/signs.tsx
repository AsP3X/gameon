/* The signs on the cards, as the frame `Castle-Cards` draws them, and the lines of signs a card
   carries. They are drawn here and say what the printed game's say, in its colours: whoever knows its
   cards can read these. One sign has one meaning everywhere: points are the red seal, gold is the coin
   with the number on it, a purse is the bag with the most it holds on it. Every sign is as large as
   the text it stands in (`em`), so it can stand on a card, in a line of text or in the legend. */
import type { CSSProperties, ReactNode } from 'react';
import type {
  Area,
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

/** What stands on a shield: one of the six types, "each different one", "all alike", or nothing at all. */
type On = ShieldType | 'any' | 'same' | 'plain';

/* A shield: a white rim with a dark edge, and in it the type's colour, darker on its right half. */
const PLATE = 'M2 2H22V11.4C22 17.2 17.6 21.3 12 23.4C6.4 21.3 2 17.2 2 11.4Z';
const FIELD = 'M3.9 3.9H20.1V11.3C20.1 16.1 16.7 19.5 12 21.4C7.3 19.5 3.9 16.1 3.9 11.3Z';
const HALF = 'M12 3.9H20.1V11.3C20.1 16.1 16.7 19.5 12 21.4Z';
/** The pictures on the shields, as areas: lines this thin could not be told apart on a phone. */
const EMBLEM: Record<On, string> = {
  nobility: 'M5.9 7.3 9.2 10.1 12 6 14.8 10.1 18.1 7.3 16.9 14H7.1ZM7.1 15H16.9V16.9H7.1Z',
  faith: 'M10 4.7H14V8.7H18.1V12.7H14V18.6H10V12.7H5.9V8.7H10Z',
  scholarship:
    'M18.6 4.6C13 4.6 9.2 7 7.9 11.4L9.8 10.6 7.5 13.9 7.8 14.6 5.4 18.7 6.9 19.5 9.2 15.5C12.6 15.7 14.9 14.5 16.1 12.6L13.7 12.8 17 10.7C17.5 9.8 17.8 8.9 18 8L15.9 8.5 18.3 6.6ZM15.6 7.4 9.4 14.3 8.7 13.9Z',
  military:
    'M6.2 5.6 8.9 6.2 12 9.4 15.1 6.2 17.8 5.6 17.2 8.3 13.6 11.9 15.4 13.7 16.6 12.5 17.7 13.6 16.4 14.9 18 16.5 16.6 17.9 15 16.3 13.7 17.6 12.6 16.5 13.8 15.3 12 13.5 10.2 15.3 11.4 16.5 10.3 17.6 9 16.3 7.4 17.9 6 16.5 7.6 14.9 6.3 13.6 7.4 12.5 8.6 13.7 10.4 11.9 6.8 8.3Z',
  crafts: 'M6.4 6.2H16.3L17.9 7.8V11H13.4V18.3H10.6V11H6.4Z',
  peasantry:
    'M11.4 9.5H12.6V18.8H11.4ZM12 4.6C13.6 6 13.6 7.9 12 9.3C10.4 7.9 10.4 6 12 4.6ZM11.5 12.2C9.2 12.1 7.9 10.8 8 8.5C10.2 8.6 11.5 9.9 11.5 12.2ZM12.5 12.2C14.8 12.1 16.1 10.8 16 8.5C13.8 8.6 12.5 9.9 12.5 12.2ZM11.5 15.9C9.2 15.8 7.9 14.5 8 12.2C10.2 12.3 11.5 13.6 11.5 15.9ZM12.5 15.9C14.8 15.8 16.1 14.5 16 12.2C13.8 12.3 12.5 13.6 12.5 15.9Z',
  any: 'M7 8H12.7L13.6 6H15.6L14.7 8H17V10H13.8L12.9 12H17V14H12L11.1 16H9.1L10 14H7V12H10.9L11.8 10H7Z',
  same: 'M7 7.8H17V10H7ZM7 12H17V14.2H7Z',
  plain: '',
};
/** A shield on the grid of 24, put where `at` says. */
const shieldAt = (of: On, at = '', key?: number): ReactNode => (
  <g key={key} className={`ca-of-${of}`} transform={at || undefined}>
    <path className="ca-plate" d={PLATE} />
    <path className="ca-field" d={FIELD} />
    <path className="ca-half" d={HALF} />
    {EMBLEM[of] && <path className="ca-emblem" d={EMBLEM[of]} />}
  </g>
);
/** The arrow heads that lie against a shield: left and right are its row, up and down its column. */
const POINTS = {
  row: 'M5.6 6.4V17.2L.7 11.8ZM29.8 6.4V17.2L34.7 11.8Z',
  column: 'M5.6 5.4H16.4L11 .7ZM5.6 27.7H16.4L11 32.4Z',
  cross: 'M5.6 10.6V21.4L.7 16ZM29.8 10.6V21.4L34.7 16ZM12.3 5.4H23.1L17.7 .7ZM12.3 27.7H23.1L17.7 32.4Z',
};
/** A shield's size in text sizes, by itself and with its arrows. */
const SHIELD_WIDE = { castle: 1.2, row: 1.7, column: 0.93, cross: 1.5 };
/** A shield, or with an `area` the shields of its kind there: in the card's row, its column, or both. */
export function ShieldSign({ of, size = 1, area = 'castle' }: { of: On; size?: number; area?: Area }) {
  if (area === 'castle')
    return (
      <Svg sign={of} wide={size} high={size} box="0 0 24 24">
        {shieldAt(of)}
      </Svg>
    );
  const tall = area !== 'row',
    wide = area !== 'column';
  return (
    <Svg
      sign={`${of} ${area}`}
      wide={SHIELD_WIDE[area] * size}
      high={(tall ? 1.4 : 1.15) * size}
      box={`0 0 ${wide ? 35.4 : 22} ${tall ? 33.1 : 24}`}
    >
      <path className={`ca-heads ca-of-${of}`} d={POINTS[area]} />
      {shieldAt(of, `translate(${wide ? 5.7 : -1} ${tall ? 4.1 : 0})`)}
    </Svg>
  );
}
/** What only counts together lies on one white band. */
function BandSign(p: { sign: string; of: ReactNode[]; step: number; each: number; children?: ReactNode }) {
  const wide = p.step * (p.of.length - 1) + p.each + 13;
  return (
    <Svg sign={p.sign} wide={(wide / 24) * 1.15} high={1.15} box={`0 0 ${wide} 24`}>
      <rect className="ca-band" x=".7" y="5.4" width={wide - 1.4} height="13.2" rx="6.6" />
      {p.of.map((node, i) => (
        <g key={i} transform={`translate(${6.5 + i * p.step} 0)`}>
          {node}
        </g>
      ))}
    </Svg>
  );
}
/** How wide such a band is, in text sizes. */
const bandWide = (n: number, step: number, each: number): number => ((step * (n - 1) + each + 13) / 24) * 1.15;
/** One of each of these shields together. */
const SetSign = ({ of }: { of: ShieldType[] }) => (
  <BandSign sign={`set of ${of.join(' ')}`} of={of.map((s) => shieldAt(s))} step={22} each={24} />
);
/** Three shields of the same kind. */
const SameSign = () => <BandSign sign="threeSame" of={[0, 1, 2].map(() => shieldAt('same'))} step={18} each={24} />;

// ---------------------------------------------------------------- gold, keys, points, purses

/** Gold. With a number it is that much gold, as the price of a card shows it. */
export const CoinSign = ({ n }: { n?: number | string }) =>
  n === undefined ? (
    <Box sign="gold" className="ca-coin" />
  ) : (
    <Svg sign="gold" wide={1.15} high={1.15} box="0 0 24 24">
      {coinAt(String(n))}
    </Svg>
  );
/** You cannot: a red dot with a cross, at the edge of the price that is more than you have. */
export const CannotSign = () => (
  <svg className="ca-cannot" viewBox="0 0 12 12" aria-hidden="true">
    <circle cx="6" cy="6" r="5.3" />
    <path d="M4 4L8 8M8 4L4 8" />
  </svg>
);
/** The gold of a price, with that dot where you have too little of it. */
export const PriceSign = ({ payable }: { payable: boolean }) =>
  payable ? (
    <CoinSign />
  ) : (
    <span className="ca-dear">
      <CoinSign />
      <CannotSign />
    </span>
  );
/** A coin with a number on it, on the grid of 24. */
const coinAt = (text: string, at?: string): ReactNode => (
  <g transform={at}>
    <circle className="ca-coin-on" cx="12" cy="12" r="11" />
    <circle className="ca-coin-rim" cx="12" cy="12" r="9.2" />
    <text className="ca-letter" x="12" y={text.length > 1 ? 16.4 : 17.4} fontSize={text.length > 1 ? 12.6 : 15.4}>
      {text}
    </text>
  </g>
);

const KEY = 'M7 9.6V21.4M7 16.4H11.2M7 21H11.2M10.6 6A3.6 3.6 0 1 1 3.4 6A3.6 3.6 0 1 1 10.6 6Z';
/** A key. `light` is for the dark table. */
export const KeySign = ({ light = false }: { light?: boolean }) => (
  <Svg sign="keys" className={light ? 'ca-key ca-light' : 'ca-key'} wide={0.68} high={1.12} box="0 0 14.6 24">
    {!light && <path className="ca-key-edge" d={KEY} />}
    <path className="ca-key-line" d={KEY} />
  </Svg>
);
const SEAL =
  'M12 .8C14.6 .6 16 2 18 2.9C20.3 3.8 21.6 5.3 22.2 7.7C22.8 9.8 23.4 11.2 23 13.3C22.6 15.7 22 17.8 20.2 19.6C18.5 21.3 16.9 22.2 14.6 22.8C12.4 23.4 10.5 23.3 8.3 22.6C5.9 21.8 4.1 20.6 2.7 18.4C1.5 16.5 .8 14.7 .9 12.4C1 10 1.3 7.9 2.8 5.9C4.2 4 5.8 2.7 8 1.8C9.4 1.2 10.5 .9 12 .8Z';
/** Points are always this red seal. */
export const PointsSign = ({ n }: { n: number }) => (
  <Svg sign="points" wide={1.3} high={1.3} box="0 0 24 24">
    <path className="ca-seal" d={SEAL} />
    <circle className="ca-seal-ring" cx="12" cy="12" r="8.7" />
    <text className="ca-letter ca-on-seal" x="12" y={n > 9 ? 16.6 : 17.1} fontSize={n > 9 ? 13 : 14.6}>
      {n}
    </text>
  </Svg>
);
const BAG =
  'M9.6 9.4C7 7.2 6.2 5 7.8 4C10.2 3.4 12 5.6 13.8 6.8C18 2.4 28.4 .8 34 5.6C39.4 10.4 39 19.4 34.6 23H16.8C13.4 23 11.4 19.8 11.8 16.8C9.6 18.4 7 19.2 5.6 17.8C5 15.8 7.6 13.8 9.6 13Z';
const TIE = 'M9.6 9.4C11.4 10.2 11.4 12.2 9.6 13';
/** A purse, with the most it holds. With `coin` its gold lies at its mouth: that is what scores. */
export const PurseSign = ({ holds, coin = false }: { holds?: number; coin?: boolean }) => (
  <Svg sign="purse" wide={coin ? 2.13 : 1.72} high={1.15} box={coin ? '-6.5 0 45 24.2' : '3 0 36 24.2'}>
    <path className="ca-bag" d={BAG} />
    <path className="ca-tie" d={TIE} />
    {coin && <circle className="ca-coin-on" cx="1.6" cy="11.6" r="7.2" />}
    {holds !== undefined && (
      <text className="ca-letter" x="25" y="19" fontSize="16">
        {holds}
      </text>
    )}
  </Svg>
);
/** A padlock on the grid of 24, 20 wide. Open, its shackle stands up and lets go on one side. */
const lockAt = (open: boolean): ReactNode => {
  const shackle = open ? 'M5.4 11V6A4.6 4.6 0 0 1 14.6 6V7.4' : 'M5.4 11V7.8A4.6 4.6 0 0 1 14.6 7.8V11';
  return (
    <>
      <path className="ca-shackle-edge" d={shackle} />
      <path className="ca-shackle" d={shackle} />
      <rect className="ca-lock" x="2" y="10.6" width="16" height="12" rx="2.6" />
      <path className="ca-keyhole" d="M10 13.2A1.9 1.9 0 0 1 11 16.7L11.6 19.8H8.4L9 16.7A1.9 1.9 0 0 1 10 13.2Z" />
    </>
  );
};
/** A padlock: what stands behind it can be done once, with the key that lies on the card. */
export const LockSign = ({ open = false }: { open?: boolean }) => (
  <Svg sign={open ? 'open padlock' : 'padlock'} wide={1} high={1.2} box="0 0 20 24">
    {lockAt(open)}
  </Svg>
);
/** All the purses you have: gold on top of one. */
const PursesSign = () => (
  <Svg sign="allPurses" wide={1.72} high={1.28} box="3 -3 36 27.2">
    <path className="ca-bag" d={BAG} />
    <path className="ca-tie" d={TIE} />
    <circle className="ca-coin-on" cx="25" cy="8.4" r="9.4" />
  </Svg>
);

// ---------------------------------------------------------------- cards

/* A deck is its banner, in the colour of its cards: Castle's ends in a swallow's tail, Village's is a
   split board. */
const BANNER: Record<Deck, string> = {
  castle: 'M1 1H15V23L8 17.4 1 23Z',
  village: 'M1 1H15V23L10.6 19 7.2 20.6 1 15.6Z',
};
const bannerAt = (deck: Deck, at?: string): ReactNode => (
  <path key={at} className={`ca-banner ca-${deck}`} d={BANNER[deck]} transform={at} />
);
export const DeckSign = ({ deck }: { deck: Deck }) => (
  <Svg sign={`${deck} card`} wide={0.74} high={1.12} box="0 0 16 24.2">
    {bannerAt(deck)}
  </Svg>
);
/** A pair of one Castle and one Village card. */
export const PairSign = () => (
  <BandSign sign="pair" of={[bannerAt('castle'), bannerAt('village')]} step={19} each={16} />
);
/** Three Village cards. */
const ThreeCardsSign = ({ deck }: { deck: Deck }) => (
  <BandSign sign={`three ${deck} cards`} of={[0, 1, 2].map(() => bannerAt(deck))} step={16.5} each={16} />
);
/** Towers and roofs on the gold ribbon of a discount, from 0 to 22 wide. */
const SKYLINE: Record<Deck, string> = {
  castle: 'M0 9V3H2V4.6H4V3H6V4.6H7.4V0H9.4V1.6H11.4V0H13.4V1.6H15V4.6H16V3H18V4.6H20V3H22V9Z',
  village: 'M0 9V5L4 1.4 8 5V9ZM9 9V4L13.4 0 17.8 4V9ZM18.4 9V6L20.4 4.2 22.4 6V9Z',
};
/** Cards of these decks cost you 1 gold less from now on. */
export const DiscountSign = ({ castle, village }: { castle: boolean; village: boolean }) => {
  const both = castle && village,
    only: Deck = castle ? 'castle' : 'village';
  return (
    <Svg sign={both ? 'discount castle village' : `discount ${only}`} wide={3.5} high={1.36} box="0 0 87.5 34">
      <path className="ca-ribbon-gold" d="M1 12H86.5L81.5 19.5L86.5 27H1L6 19.5Z" />
      <path
        className="ca-skyline"
        d={SKYLINE[castle ? 'castle' : 'village']}
        transform="translate(9 15.6) scale(.95 1.1)"
      />
      <path
        className="ca-skyline"
        d={SKYLINE[village ? 'village' : 'castle']}
        transform="translate(58 15.6) scale(.95 1.1)"
      />
      {both
        ? [bannerAt('castle', 'translate(27.2 9)'), bannerAt('village', 'translate(44.3 9)')]
        : bannerAt(only, 'translate(35.7 9)')}
      {coinAt('−1', 'translate(33.3 0) scale(.87)')}
    </Svg>
  );
};
/** The first of a row of cards: the pile of its deck, face down. */
const pileAt = (deck: Deck): ReactNode => (
  <>
    <rect className={`ca-${deck}`} x=".7" y="5" width="12.6" height="18" rx="2" />
    <path
      className="ca-emblem"
      d={deck === 'castle' ? 'M3 18V11H5V12.6H6V11H8V12.6H9V11H11V18Z' : 'M3 18V13.4L7 9.6 11 13.4V18Z'}
    />
  </>
);
/** The card you throw away, on a card's place that is 14 wide. */
const thrown = (
  <g transform="rotate(10 7 12)">
    <rect className="ca-any" x=".7" y="2.6" width="13.4" height="19" rx="2" />
    <path className="ca-cross" d="M4.1 7.6 10.7 16.6M10.7 7.6 4.1 16.6" />
  </g>
);
/** One of the three cards of a row that you throw away: the crossed one is yours to choose. */
const DiscardSign = ({ deck }: { deck: Deck }) => (
  <Svg sign={`discard a ${deck} card`} wide={3.1} high={1.3} box="0 0 62 26">
    {pileAt(deck)}
    <rect className="ca-any" x="15.7" y="5" width="12.6" height="18" rx="2" />
    <rect className="ca-any" x="30.7" y="5" width="12.6" height="18" rx="2" />
    <g transform="translate(45.6 0)">{thrown}</g>
  </Svg>
);
/** All three cards of a row you pick are thrown away, and new ones come. */
const NewRowSign = () => (
  <Svg sign="newRow" wide={3.1} high={1.3} box="0 0 62 26">
    {[0, 13, 26].map((x) => (
      <g key={x} transform={`translate(${x} 0)`}>
        <rect className="ca-any" x=".7" y="4" width="11.6" height="18" rx="2" />
        <path className="ca-cross" d="M3.4 8.6 9.6 17.4M9.6 8.6 3.4 17.4" />
      </g>
    ))}
    <path className="ca-round" d="M43.4 11.4A8 8 0 0 1 58 9.4M58.8 14.6A8 8 0 0 1 44.2 16.6" />
    <path className="ca-round-head" d="M60.6 4.4V11.6L53.8 9.8ZM41.6 21.6V14.4L48.4 16.2Z" />
  </Svg>
);
/** A card, and the four that can lie against it. */
export const BesideSign = () => (
  <Svg sign="beside" wide={1.5} high={1.4} box="0 0 35.4 33.1">
    <path className="ca-heads ca-of-plain" d={POINTS.cross} />
    <rect className="ca-any" x="10.7" y="6.6" width="14" height="19.6" rx="2.2" />
  </Svg>
);
/** The card you threw away, whose price you gain. */
const ThrownSign = () => (
  <Svg sign="thrown" wide={0.95} high={1.3} box="-2 0 19 26">
    {thrown}
  </Svg>
);
/** Any card that has this on it: shields, a printed price, a purse, a discount. */
const CardWithSign = ({
  sign,
  x = 1,
  wide = 27,
  children,
}: {
  sign: string;
  x?: number;
  wide?: number;
  children: ReactNode;
}) => (
  <Svg sign={sign} wide={(wide / 28) * 1.3} high={1.3} box={`0 0 ${wide} 28`}>
    <rect className="ca-any" x={x} y="5" width="16" height="22" rx="2.4" />
    {children}
  </Svg>
);
/** The printed prices of the cards in this row or column, all together. */
export const PricesSign = ({ area }: { area: Area }) => {
  if (area === 'castle' || area === 'cross')
    return (
      <CardWithSign sign={`prices ${area}`} x={10}>
        {coinAt('', 'translate(0 0) scale(.8)')}
      </CardWithSign>
    );
  const tall = area === 'column';
  return (
    <Svg
      sign={`prices ${area}`}
      wide={tall ? 1 : 1.7}
      high={tall ? 1.4 : 1.15}
      box={tall ? '-.8 0 23.7 33.1' : '0 0 35.4 24'}
    >
      <path className="ca-heads ca-of-plain" d={POINTS[area]} />
      <g transform={tall ? 'translate(-1 4.5)' : 'translate(5.7 0)'}>
        <rect className="ca-any" x="5" y="2.4" width="14" height="19.2" rx="2.2" />
        {coinAt('', 'translate(3.6 3.4) scale(.7)')}
      </g>
    </Svg>
  );
};
/** A card placed face down. */
export const FaceDownSign = () => (
  <img className="ca-sign ca-back-sign" data-sign="faceDown" src="/cards/castle/back.jpg" alt="" draggable={false} />
);
/** A wide hat with a long feather, round its middle. */
const HAT =
  'M-8.2 1.6C-6.4 3-3.4 3.8 0 3.8C3.4 3.8 6.4 3 8.2 1.6C6.6 2 5.4 2 4.6 1.8C4.5-.6 3.4-2.9 1.4-3.4C.2-3.7-.6-3-1.6-3C-3.6-3-4.5-.6-4.6 1.8C-5.4 2-6.6 2-8.2 1.6ZM5.3 .8C8 .2 9.4-1.8 9.2-4.6C7.4-4.4 5-3 4.4-.6Z';
/** The Messenger's hat in an arrow head: with this card he walks to the other row. It has that row's colour
    and points to it: down to Village, up to Castle. */
export const HatSign = ({ to }: { to: Deck }) => (
  <Svg sign="walks" wide={1.16} high={1.04} box="0 0 29 26">
    <path
      className={`ca-hat-ground ca-${to}`}
      d={to === 'village' ? 'M14.5 24.4 1.6 2H27.4Z' : 'M14.5 1.6 27.4 24H1.6Z'}
    />
    <path className="ca-hat-felt" d={HAT} transform={`translate(14.5 ${to === 'village' ? 8.4 : 17.4})`} />
  </Svg>
);

// ---------------------------------------------------------------- where

/** A player beside you. */
export const NeighbourSign = () => (
  <Svg sign="neighbour" wide={0.96} high={1.05} box="0 0 22 24">
    <path
      className="ca-person"
      d="M11 1.4A5.2 5.2 0 1 1 11 11.8A5.2 5.2 0 1 1 11 1.4ZM1.4 22.6C1.4 16.6 5.4 13.4 11 13.4C16.6 13.4 20.6 16.6 20.6 22.6Z"
    />
  </Svg>
);
/** The nine spots of a castle, those it has to stand on marked. */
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
/** A pin on a map, round its middle. */
const PIN = 'M0 5C-1 3-3.5 1.6-3.5-1.1A3.5 3.5 0 1 1 3.5-1.1C3.5 1.6 1 3 0 5Z';
const Grid = ({ sign, spot }: { sign: string; spot: (i: number) => 'on' | 'off' | 'open' | 'full' }) => (
  <Svg sign={sign} wide={1.14} high={1.32} box="0 0 38 44">
    {Array.from({ length: 9 }, (_, i) => {
      const x = 1 + (i % 3) * 12.6,
        y = 1 + Math.floor(i / 3) * 14.4,
        is = spot(i);
      return (
        <g key={i}>
          <rect className={`ca-spot-${is}`} x={x} y={y} width="10.8" height="13" rx="1.8" />
          {is === 'on' && <path className="ca-pin" d={PIN} transform={`translate(${x + 5.4} ${y + 6.5})`} />}
        </g>
      );
    })}
  </Svg>
);
export const PlaceSign = ({ place }: { place: Place }) => (
  <Grid sign={place} spot={(i) => (SPOTS[place].includes(i) ? 'on' : 'off')} />
);
/** The spots of your castle: those with a card, those still open. */
export const FilledSign = () => <Grid sign="placed" spot={() => 'full'} />;
export const OpenSign = () => <Grid sign="empty" spot={() => 'open'} />;

// ---------------------------------------------------------------- a card's lines

/** One sign or word in a line, and how wide it is in text sizes. */
interface Part {
  wide: number;
  node: ReactNode;
}
const part = (wide: number, node: ReactNode): Part => ({ wide, node });
/** The words between the signs, and how wide the page's letters set them, in the size of `.ca-word`. */
const WORDS = {
  'fill 2': 1.78,
  per: 1.26,
  if: 0.54,
  missing: 2.88,
  'on each': 2.9,
  empty: 2.38,
  'cost of': 2.56,
  as: 0.83,
  all: 0.99,
  gain: 1.63,
  of: 0.78,
  others: 2.44,
  or: 0.81,
  full: 1.33,
  any: 1.34,
  use: 1.3,
};
const word = (text: keyof typeof WORDS): Part =>
  part(WORDS[text], <b className={text === 'missing' ? 'ca-word ca-missing' : 'ca-word'}>{text}</b>);
const PER = word('per');
const coin = (n?: number): Part => (n === undefined ? part(0.95, <CoinSign />) : part(1.15, <CoinSign n={n} />));
/** This much of it: a number on the coin, but as many keys as they are. */
const much = (u: Unit, n: number): Part[] =>
  u === 'gold'
    ? [coin(n)]
    : [
        part(
          0.68 * n,
          <span className="ca-keys">
            {Array.from({ length: n }, (_, i) => (
              <KeySign key={i} />
            ))}
          </span>,
        ),
      ];
const shield = (of: On, area: Area = 'castle'): Part =>
  area === 'castle'
    ? part(SHIELD_WIDE.castle, <ShieldSign of={of} size={SHIELD_WIDE.castle} />)
    : part(SHIELD_WIDE[area], <ShieldSign of={of} area={area} />);
const deckCard = (deck: Deck): Part => part(0.74, <DeckSign deck={deck} />);
const purseCard: Part = part(
  1.3,
  <CardWithSign sign="purseCards" wide={28}>
    <g transform="translate(5.4 13.4) scale(.58)">
      <path className="ca-bag" d={BAG} />
    </g>
  </CardWithSign>,
);
const seal = (n: number): Part => part(1.3, <PointsSign n={n} />);
const priced = (sign: string, text: string): Part =>
  part(
    1.25,
    <CardWithSign sign={sign} x={10}>
      {coinAt(text, 'translate(0 0) scale(.8)')}
    </CardWithSign>,
  );

function counted(tally: Tally, area: Area = 'castle'): Part[] {
  switch (tally.kind) {
    case 'shields':
      return tally.of.map((of) => shield(of, area));
    case 'types':
      return [shield('any', area)];
    case 'missingTypes':
      return [word('missing'), shield('any')];
    case 'cards':
      return [deckCard(tally.deck)];
    case 'placed':
      return [word('full'), part(1.14, <FilledSign />)];
    case 'empty':
      return [word('empty'), part(1.14, <OpenSign />)];
    case 'oneShield':
      return [
        part(1.25, <CardWithSign sign="oneShield">{shieldAt('plain', 'translate(9.4 0) scale(.72)')}</CardWithSign>),
      ];
    case 'twoShields':
      return [
        part(
          1.25,
          <CardWithSign sign="twoShields">
            {shieldAt('plain', 'translate(9.4 10.4) scale(.72)')}
            {shieldAt('plain', 'translate(9.4 0) scale(.72)')}
          </CardWithSign>,
        ),
      ];
    case 'cost':
      return [priced('cost', String(tally.is))];
    case 'costFrom':
      return [priced('costFrom', `${tally.least}+`)];
    case 'purseCards':
      return [purseCard];
    case 'discountCards':
      return [
        part(
          1.67,
          <CardWithSign sign="discountCards" x={10} wide={36}>
            <path className="ca-ribbon-gold" d="M1 10H35L31.5 16L35 22H1L4.5 16Z" />
            {coinAt('−1', 'translate(8.4 6.4) scale(.8)')}
          </CardWithSign>,
        ),
      ];
    case 'prices':
      return [part(area === 'column' ? 1 : area === 'row' ? 1.7 : 1.25, <PricesSign area={area} />)];
    case 'differentPrices':
      return [
        part(
          1.25,
          <CardWithSign sign="differentPrices" x={10}>
            {coinAt('', 'translate(0 0) scale(.8)')}
            <path className="ca-unlike" d={EMBLEM.any} transform="translate(0 0) scale(.8)" />
          </CardWithSign>,
        ),
      ];
    case 'padlocks':
      return [
        part(
          1.3,
          <CardWithSign sign="padlockCards" wide={28}>
            <g transform="translate(12 .6) scale(.74)">{lockAt(false)}</g>
          </CardWithSign>,
        ),
      ];
  }
}

/** One line of signs, or two where cards are thrown away: which, and what that brings. */
function effectParts(e: Effect): Part[][] {
  switch (e.kind) {
    case 'gain':
      return [
        [
          ...much(e.unit, e.amount),
          ...(e.per === null ? [] : [PER, ...counted(e.per)]),
          ...(e.neighbour ? [word('of'), part(0.96, <NeighbourSign />)] : []),
        ],
      ];
    case 'everyone':
      return [[word('all'), word('gain'), ...much(e.unit, e.amount)]];
    case 'opponents':
      return [[word('others'), word('gain'), ...much(e.unit, e.amount)]];
    case 'purses':
      return [[coin(e.gold), word('on each'), purseCard]];
    case 'fillTwo':
      return [[word('fill 2'), purseCard]];
    case 'discard':
      return [
        [part(3.1, <DiscardSign deck={e.from} />)],
        [word('cost of'), part(0.95, <ThrownSign />), word('as'), ...(e.unit === 'gold' ? [coin()] : much('keys', 1))],
      ];
    case 'discount':
      return [[part(3.5, <DiscountSign castle={e.castle} village={e.village} />)]];
    case 'newRow':
      return [[part(3.1, <NewRowSign />)], ...(e.per ? [[...much('keys', e.keys), PER, ...counted(e.per)]] : [])];
    case 'beside':
      return [[word('use'), part(1.5, <BesideSign />)]];
  }
}
/** What counts two types of shield is said in two lines, one for each. */
const apart = (e: Effect): Effect[] =>
  e.kind === 'gain' && e.per?.kind === 'shields' && e.per.of.length > 1
    ? e.per.of.map((of) => ({ ...e, per: { kind: 'shields', of: [of] } }))
    : [e];

const LOCK: Part = part(1, <LockSign />);
/** The lines of signs for what a card does when it is placed: one or two. The second begins with "or"
    when only one of them happens. What a padlock does stands behind one. */
export const nowSigns = (card: CardInfo): Part[][] =>
  card.padlock
    ? effectParts(card.padlock).map((line, i) => (i ? line : [LOCK, ...line]))
    : card.effects
        .flatMap(apart)
        .flatMap(effectParts)
        .map((line, i) => (card.either && i ? [word('or'), ...line] : line));

function scoreParts(s: Score, holds: number | null): Part[] {
  switch (s.kind) {
    case 'per':
      return [seal(s.points), PER, ...counted(s.tally, s.area)];
    case 'set':
      return [seal(s.points), PER, part(bandWide(s.of.length, 22, 24), <SetSign of={s.of} />)];
    case 'pair':
      return [seal(s.points), PER, part(bandWide(2, 19, 16), <PairSign />)];
    case 'three':
      return [
        seal(s.points),
        PER,
        s.village
          ? part(bandWide(3, 16.5, 16), <ThreeCardsSign deck="village" />)
          : part(bandWide(3, 18, 24), <SameSign />),
      ];
    case 'at':
      return [seal(s.points), word('if'), part(1.14, <PlaceSign place={s.place} />)];
    case 'without':
      return [seal(s.points), word('if'), shield(s.shield), word('missing')];
    case 'faceDown':
      return [seal(s.points), word('if'), word('any'), part(0.86, <FaceDownSign />)];
    case 'keys':
      return [seal(s.points), PER, ...much('keys', 1)];
    case 'purse':
      return [seal(2), PER, part(2.13, <PurseSign holds={holds ?? undefined} coin />)];
    case 'allPurses':
      return [seal(1), PER, part(1.72, <PursesSign />)];
    case 'any':
      return [seal(s.points), word('if'), ...counted(s.tally, s.area)];
    case 'noneOf':
      return [seal(s.points), word('if'), ...counted(s.tally), word('missing')];
    case 'allUp':
      return [seal(s.points), word('if'), part(0.86, <FaceDownSign />), word('missing')];
  }
}

/** The line of signs for what a card scores at the end. */
export const endSigns = (card: CardInfo): Part[] => scoreParts(card.score, card.purse);

/** What a card placed face down brings: 6 gold and 2 keys. */
export const FACE_DOWN_SIGNS: Part[] = [coin(6), ...much('keys', 2)];

/** How full a purse is, which counts more than its rule once the card stands in a castle: "3 of 5". */
export const purseSigns = (gold: number, holds: number): Part[] => [
  part(1.72, <PurseSign />),
  part(2.1, <b className="ca-word">{`${gold} of ${holds}`}</b>),
];

/** One line of signs, `size` px large, and smaller only when it would not fit into `room` px. */
export function SignLine(p: { parts: Part[]; size: number; room: number; className?: string }) {
  const { parts, size, room } = p;
  const need = parts.reduce((n, q) => n + q.wide, 0) + 0.16 * (parts.length - 1);
  const fits = Math.min(size, room / need);
  return (
    <span
      className={p.className ? `ca-signs ${p.className}` : 'ca-signs'}
      style={{ fontSize: `${Math.round(fits * 100) / 100}px` }}
    >
      {parts.map((q, i) => (
        // The parts of a line never change places.
        <span key={i} className="ca-part">
          {q.node}
        </span>
      ))}
    </span>
  );
}
