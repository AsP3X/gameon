/* Every sign that stands on a card, and what it means (`Castle-Cards` and `Castle-Rules` in
   design/web.quill). Rules.test.tsx walks through all the cards and fails when one has a sign that is
   not here. The rarer signs are taken from the line of a card that has them, so the legend shows
   exactly what the player saw there. */
import type { ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo } from '../protocol/generated/castle';
import { DECK_NAME, EXTRA, MESSENGER, SHIELD_NAME } from './names';
import {
  BesideSign,
  CoinSign,
  DeckSign,
  DiscountSign,
  endSigns,
  FaceDownSign,
  FilledSign,
  HatSign,
  KeySign,
  LockSign,
  NeighbourSign,
  nowSigns,
  OpenSign,
  PairSign,
  PlaceSign,
  PointsSign,
  PricesSign,
  PurseSign,
  ShieldSign,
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
  entry(27, <PointsSign n={8} />, 'Points, always on the red seal'),
  entry(28.3, <PurseSign holds={5} />, 'Purse, and the most it holds'),
  entry(28, <DeckSign deck="castle" />, `${DECK_NAME.castle} card`),
  entry(28, <DeckSign deck="village" />, `${DECK_NAME.village} card`),
  entry(22, <PairSign />, `Each ${DECK_NAME.castle} and ${DECK_NAME.village} pair`),
  entry(14.8, <DiscountSign castle village={false} />, 'They cost you 1 less'),
  entry(32, <HatSign to="village" />, `The ${MESSENGER} walks`),
  entry(26, <ShieldSign of="nobility" area="row" />, 'In its row'),
  entry(26, <ShieldSign of="nobility" area="column" />, 'In its column'),
  entry(26, <ShieldSign of="nobility" area="cross" />, 'In its row and column'),
  entry(27, <PlaceSign place="bottomRow" />, 'If it stands on these spots'),
  entry(26, <FilledSign />, 'Each card you have placed'),
  entry(26, <OpenSign />, 'Each spot still open'),
  entry(27, <ShieldSign of="any" />, 'Each different shield'),
  entry(13.5, <b className="ca-missing">missing</b>, 'Each kind you don’t have'),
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
  entry(18, countedAtEnd('glassblower'), 'Each set of these shields'),
  entry(14.8, countedAtEnd('general'), 'Every three shields alike'),
  entry(17.4, countedAtEnd('brigand'), `Every three ${DECK_NAME.village} cards`),
  entry(27, countedNow('usurper'), 'Each card with one shield'),
  entry(27, countedAtEnd('blacksmith'), 'Each card with two shields'),
  entry(27, countedNow('miraculously-cured'), 'Each card with a purse'),
  entry(27, countedAtEnd('banker'), 'Each gold on any of your purses'),
  entry(27, countedAtEnd('alchemist'), 'Each card with a discount'),
  entry(27, countedAtEnd('pawnbroker'), 'Each card with this printed price'),
  entry(27, countedAtEnd('patron'), 'Each printed price of 5 or more'),
  entry(16.6, countedNow('gravedigger'), 'Discard a card from that row and gain its price'),
  entry(17, <b>fill 2</b>, 'Fill two of your purses to the top'),
  entry(17, <b>all</b>, 'All players get it, you too'),
];

/** Those that are only on the extra cards. */
const EXTRAS: Entry[] = [
  entry(26, <LockSign />, 'Once, with the key on the card'),
  entry(18, countedNow('ambassador'), 'A row you pick gets new cards'),
  entry(23, <BesideSign />, 'What a card beside it does'),
  entry(26, <PricesSign area="row" />, 'Each gold of the printed prices'),
  entry(26, countedAtEnd('grand-archivist'), 'Each different printed price'),
  entry(26, countedAtEnd('night-watchman'), 'Each card with a padlock'),
];

/* In two columns what belongs together stands side by side: a row and a column, one shield and two. */
const SIGNS_IN_PAIRS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 17, 9, 10, 11, 12, 13, 14, 15, 16, 18, 20, 19];
const RARER_IN_PAIRS = [0, 1, 3, 4, 5, 6, 8, 9, 7, 2, 10, 11, 12];
const EXTRAS_IN_PAIRS = [0, 5, 1, 2, 3, 4];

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
      <h3 className="cr-rarer">{EXTRA.name}</h3>
      <Entries all={EXTRAS} order={pairs ? EXTRAS_IN_PAIRS : null} />
    </div>
  );
}
