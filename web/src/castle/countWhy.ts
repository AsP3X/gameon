/* Why a card scored what it did, in one line, with how many things it counted: "2 for each of the 4
   Nobility shields in its row and column". The rule is the card's own data and the points are the
   server's, so the number of things is one divided by the other and is never counted here. */
import { CARDS } from '../protocol/generated/castle';
import type { Area, CardInfo, Deck, Shield, Tally } from '../protocol/generated/castle';
import { DECK_NAME, SHIELD_NAME } from './names';
import { endSentence } from './sentences';
import { list } from './words';

/** What is counted, as one and as many. */
type Thing = [one: string, many: string];
const cards = (which: string): Thing => [`card ${which}`, `cards ${which}`];
const shields = (of: Shield[]): string => list(of.map((s) => SHIELD_NAME[s]));

function thing(tally: Tally): Thing {
  switch (tally.kind) {
    case 'shields':
      return [`${shields(tally.of)} shield`, `${shields(tally.of)} shields`];
    case 'types':
    case 'missingTypes':
      return ['kind of shield', 'kinds of shield'];
    case 'cards':
      return [`${DECK_NAME[tally.deck]} card`, `${DECK_NAME[tally.deck]} cards`];
    case 'placed':
      return ['filled spot', 'filled spots'];
    case 'empty':
      return ['open spot', 'open spots'];
    case 'oneShield':
      return cards('with one shield');
    case 'twoShields':
      return cards('with two shields');
    case 'cost':
      return cards(`with a printed price of ${tally.is}`);
    case 'costFrom':
      return cards(`with a printed price of ${tally.least} or more`);
    case 'purseCards':
      return cards('with a purse');
    case 'discountCards':
      return cards('with a discount');
    case 'prices':
      return ['gold of the printed prices', 'gold of the printed prices'];
    case 'differentPrices':
      return ['printed price', 'different printed prices'];
    case 'padlocks':
      return cards('with a padlock');
  }
}

const where = (area: Area, castle: string): string =>
  ({ castle: ` in ${castle}`, row: ' in its row', column: ' in its column', cross: ' in its row and column' })[area];

/** "2 for each of the 4 …", "3 for the one …", and what to say when there is none. */
const each = (points: number, worth: number, [one, many]: Thing, none: string): string => {
  const times = points / worth;
  if (times === 0) return none;
  return times === 1 ? `${worth} for the one ${one}` : `${worth} for each of the ${times} ${many}`;
};

/** Why the keys gave what they gave, for the castle and for a card that scores by them. */
export const whyKeys = (points: number, worth = 1): string =>
  each(points, worth, ['key left', 'keys left'], 'No keys are left');

const aCard = (deck: Deck): string => `a ${DECK_NAME[deck]}`;

/** Why this card scored `points`. `yours`: it lies in the castle of the player who reads this. */
export function whyCard(card: CardInfo, points: number, yours: boolean): string {
  const { score } = card,
    castle = yours ? 'your castle' : 'the castle';
  switch (score.kind) {
    case 'per': {
      const [one, many] = thing(score.tally),
        missing = score.tally.kind === 'missingTypes',
        at = missing ? ` missing from ${castle}` : where(score.area, castle);
      return each(
        points,
        score.points,
        [one + at, many + at],
        missing ? `No ${one} is missing from ${castle}` : `No ${one}${at}`,
      );
    }
    case 'set': {
      const set = `set of ${shields(score.of)}`;
      return each(points, score.points, [set, set.replace('set', 'sets')], `No full ${set}`);
    }
    case 'pair': {
      const pair = `of ${aCard('castle')} and ${aCard('village')} card`;
      return each(points, score.points, [`pair ${pair}`, `pairs ${pair}`], `No pair ${pair}`);
    }
    case 'three': {
      const three = `three ${score.village ? `${DECK_NAME.village} cards` : 'shields of the same kind'}`;
      return each(points, score.points, [`time there are ${three}`, `times there are ${three}`], `No ${three}`);
    }
    case 'at': {
      // The card's own words: it lies there, or it does not.
      const rule = endSentence(card).replace(/\.$/, '');
      return points ? rule : rule.replace(' if ', ' only if ');
    }
    case 'without':
      return `There is ${points ? 'no' : 'a'} ${SHIELD_NAME[score.shield]} shield in ${castle}`;
    case 'faceDown':
      return `There is ${points ? 'a' : 'no'} face-down card in ${castle}`;
    case 'allUp':
      return `There is ${points ? 'no' : 'a'} face-down card in ${castle}`;
    case 'any':
      return `There is ${points ? 'a' : 'no'} ${thing(score.tally)[0]}${where(score.area, castle)}`;
    case 'noneOf':
      return `There is ${points ? 'no' : 'a'} ${thing(score.tally)[0]} in ${castle}`;
    case 'keys':
      return whyKeys(points, score.points);
    case 'purse':
      return each(points, 2, ['gold on its purse', 'gold on its purse'], 'No gold on its purse');
    case 'allPurses': {
      const gold = `gold on ${yours ? 'your' : 'the'} purses`;
      return each(points, 1, [gold, gold], `No ${gold}`);
    }
  }
}

/** The card with this id, or undefined for one that lies face down. */
export const cardOf = (id: number | null | undefined): CardInfo | undefined =>
  id === null || id === undefined ? undefined : CARDS[id];
