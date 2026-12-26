/* Every sign that stands on a card, and what it means (`Castle-Cards` and `Castle-Rules` in
   design/web.quill). Rules.test.tsx walks through the 78 cards and fails when one has a sign that is
   not here. The rarer signs are taken from the line of a card that has them, so the legend shows
   exactly what the player saw there. */
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo } from '../protocol/generated/castle';
import { MESSENGER } from './names';
import { DECK_NAME, SHIELD_NAME } from './sentences';
import {
  CoinSign,
  DeckSign,
  endSigns,
  FaceDownSign,
  FilledSign,
  HatSign,
  KeySign,
  KindsSign,
  MissingSign,
  NeighbourSign,
  nowSigns,
  OpenSign,
  PairSign,
  PlaceSign,
  PointsSign,
  PurseSign,
  ShieldSign,
  WhereSign,
} from './signs';

interface Entry {
  sign: ReactNode;
  /** The sign's text size in px: a sign is as large as the text it stands in. */
  size: number;
  says: string;
}
const entry = (size: number, sign: ReactNode, says: string): Entry => ({ sign, size, says });

const SHIELDS = (['nobility', 'faith', 'scholarship', 'military', 'crafts', 'peasantry'] as const).map((of) => ({
  sign: <ShieldSign of={of} />,
  says: SHIELD_NAME[of],
}));

const SIGNS: Entry[] = [
  entry(30.5, <CoinSign />, 'Gold'),
  entry(26, <KeySign />, 'Key'),
  entry(24, <PointsSign n={8} />, 'Points, always in green'),
  entry(28.3, <PurseSign holds={5} />, 'Purse, and the most it holds'),
  entry(28, <DeckSign deck="castle" />, `${DECK_NAME.castle} card`),
  entry(28, <DeckSign deck="village" />, `${DECK_NAME.village} card`),
  entry(27, <PairSign />, `Each ${DECK_NAME.castle} and ${DECK_NAME.village} pair`),
  entry(
    24,
    <>
      <DeckSign deck="castle" />
      <b className="cr-less">−1</b>
    </>,
    'They cost you 1 less',
  ),
  entry(32, <HatSign />, `The ${MESSENGER} walks`),
  entry(26, <WhereSign area="row" />, 'In its row'),
  entry(26, <WhereSign area="column" />, 'In its column'),
  entry(26, <WhereSign area="cross" />, 'In its row and column'),
  entry(25, <PlaceSign place="bottomRow" />, 'If it stands on these spots'),
  entry(26, <FilledSign />, 'Each card you have placed'),
  entry(26, <OpenSign />, 'Each spot still open'),
  entry(24, <KindsSign />, 'Each different shield'),
  entry(30, <MissingSign />, 'Each shield you don’t have'),
  entry(27.5, <FaceDownSign />, 'A card placed face down'),
  entry(26, <NeighbourSign />, 'The neighbour who gives more'),
  entry(17, <b>or</b>, 'You choose one'),
  entry(14, <b>others</b>, 'All other players get it'),
];

/** The card a rarer sign is shown from. */
function from(slug: string): CardInfo {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card;
}
/** What a card counts stands last in its line: in the first of the two for now, or in the one for the end. */
const countedNow = (slug: string): ReactNode => nowSigns(from(slug))[0]?.at(-1)?.node;
const countedAtEnd = (slug: string): ReactNode => endSigns(from(slug)).at(-1)?.node;

const RARER: Entry[] = [
  entry(19, countedAtEnd('glassblower'), 'Each set of these shields'),
  entry(23, countedAtEnd('general'), 'Every three shields alike'),
  entry(27, countedAtEnd('brigand'), `Every three ${DECK_NAME.village} cards`),
  entry(27, countedNow('usurper'), 'Each card with one shield'),
  entry(27, countedAtEnd('blacksmith'), 'Each card with two shields'),
  entry(27, countedNow('miraculously-cured'), 'Each card with a purse'),
  entry(27, countedAtEnd('alchemist'), 'Each card with a discount'),
  entry(27, countedAtEnd('pawnbroker'), 'Each card with this printed price'),
  entry(27, countedAtEnd('patron'), 'Each printed price of 5 or more'),
  entry(
    19.5,
    nowSigns(from('gravedigger'))[0]
      ?.slice(0, 2)
      .map((part, i) => <span key={i}>{part.node}</span>),
    'Discard a card from that row and gain its price',
  ),
  entry(17, <b>fill</b>, 'Fill two of your purses to the top'),
  entry(17, <b>all</b>, 'All players get it, you too'),
];

/* In two columns what belongs together stands side by side: a row and a column, one shield and two. */
const SIGNS_IN_PAIRS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 17, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 19];
const RARER_IN_PAIRS = [0, 1, 3, 4, 5, 6, 7, 8, 2, 9, 10, 11];

function Entries({ all, order }: { all: Entry[]; order: number[] | null }) {
  const shown = order ? order.flatMap((i) => all[i] ?? []) : all;
  return (
    <ul className="cr-entries">
      {shown.map(({ sign, size, says }) => (
        <li key={says} className="cr-sign">
          <span className="cr-shown" style={{ fontSize: `${size}px` }} aria-hidden="true">
            {sign}
          </span>
          <span className="cr-says">{says}</span>
        </li>
      ))}
    </ul>
  );
}

/** Every sign and what it means, in as many columns as there is room for. */
export function Legend({ columns }: { columns: 2 | 3 }) {
  const pairs = columns === 2;
  return (
    <div className={pairs ? 'cr-legend' : 'cr-legend cr-wide'}>
      <ul className="cr-shields">
        {SHIELDS.map(({ sign, says }) => (
          <li key={says} className="cr-sign">
            <span className="cr-shown" aria-hidden="true">
              {sign}
            </span>
            <span className="cr-says">{says}</span>
          </li>
        ))}
      </ul>
      <Entries all={SIGNS} order={pairs ? SIGNS_IN_PAIRS : null} />
      <h3 className="cr-rarer">Rarer signs</h3>
      <Entries all={RARER} order={pairs ? RARER_IN_PAIRS : null} />
    </div>
  );
}
