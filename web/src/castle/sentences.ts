/* The two sentences each card says, now and at the end, and the words for what a gain brings. They
   are made from the card's data, so a sentence and the rule behind it cannot differ. */
import type {
  Area,
  CardInfo,
  Deck,
  Effect,
  Gain,
  Place,
  Score,
  Shield,
  Tally,
  Unit,
} from '../protocol/generated/castle';
import { cardName, MESSENGER } from './names';

export const SHIELD_NAME: Record<Shield, string> = {
  nobility: 'Nobility',
  faith: 'Faith',
  scholarship: 'Scholarship',
  military: 'Military',
  crafts: 'Crafts',
  peasantry: 'Peasantry',
};
export const DECK_NAME: Record<Deck, string> = { castle: 'Castle', village: 'Village' };

const HOME = ' in your castle';

/** "2 gold", "1 key", "3 keys". */
const pay = (amount: number, unit: Unit): string => `${amount} ${unit === 'keys' && amount === 1 ? 'key' : unit}`;
const points = (n: number): string => `${n} ${n === 1 ? 'point' : 'points'}`;
/** "a, b and c". */
const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;
const sentence = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;

/** What is counted, after "for each". */
function thing(tally: Tally): string {
  switch (tally.kind) {
    case 'shields':
      return `${list(tally.of.map((s, i) => `${i ? 'each ' : ''}${SHIELD_NAME[s]}`))} shield`;
    case 'types':
      return 'different shield';
    case 'missingTypes':
      return 'kind of shield missing';
    case 'cards':
      return `${DECK_NAME[tally.deck]} card`;
    case 'placed':
      return 'filled spot';
    case 'empty':
      return 'open spot';
    case 'oneShield':
      return 'card with one shield';
    case 'twoShields':
      return 'card with two shields';
    case 'cost':
      return `card with a printed price of ${tally.is}`;
    case 'costFrom':
      return `card with a printed price of ${tally.least} or more`;
    case 'purseCards':
      return 'card with a purse';
    case 'discountCards':
      return 'card with a discount';
  }
}

const AREA: Record<Area, string> = {
  castle: HOME,
  row: ' in its row',
  column: ' in its column',
  cross: ' in its row and its column',
};
/** What is counted and where. What is missing is missing *from* a castle. */
const counted = (tally: Tally, where: string): string =>
  `for each ${thing(tally)}${tally.kind === 'missingTypes' ? where.replace(' in ', ' from ') : where}`;

function effect(e: Effect): string {
  switch (e.kind) {
    case 'gain': {
      const what = pay(e.amount, e.unit);
      return e.per === null ? what : `${what} ${counted(e.per, e.neighbour ? ' of one neighbour' : HOME)}`;
    }
    case 'everyone':
      return `all players gain ${pay(e.amount, e.unit)}`;
    case 'opponents':
      return `all other players gain ${pay(e.amount, e.unit)}`;
    case 'purses':
      return `${e.gold} gold on each of your purses`;
    case 'fillTwo':
      return 'fill two of your purses to the top';
    case 'discard':
      return `discard a card from the ${DECK_NAME[e.from]} row and gain its price in ${e.unit}`;
    case 'discount': {
      const which = e.castle && e.village ? 'All' : e.castle ? DECK_NAME.castle : DECK_NAME.village;
      return `${which} cards cost you 1 gold less from now on`;
    }
  }
}

/** What happens when the card is placed: "1 key for each Faith shield in your castle." */
export function nowSentence(card: CardInfo): string {
  const [first = '', ...more] = card.effects.map(effect);
  return sentence(
    more.reduce((said, next) => {
      if (card.either) return `${said}, or ${next}`;
      // Two gains from the same castle name it once.
      return said.endsWith(HOME) && next.endsWith(HOME)
        ? `${said.slice(0, -HOME.length)} and ${next}`
        : `${said}, and ${next}`;
    }, first),
  );
}

const PLACE: Record<Place, string> = {
  topRow: 'the top row',
  middleRow: 'the middle row',
  bottomRow: 'the bottom row',
  leftColumn: 'the left column',
  middleColumn: 'the middle column',
  rightColumn: 'the right column',
  corner: 'a corner',
  edgeMiddle: 'the middle of an edge',
};

function score(s: Score, purse: number | null): string {
  switch (s.kind) {
    case 'per':
      return `${points(s.points)} ${counted(s.tally, AREA[s.area])}`;
    case 'set':
      return `${points(s.points)} for each set of ${list(s.of.map((q) => `one ${SHIELD_NAME[q]}`))} shield`;
    case 'pair':
      return `${points(s.points)} for each pair of one ${DECK_NAME.castle} and one ${DECK_NAME.village} card`;
    case 'three':
      return `${points(s.points)} for every three ${s.village ? `${DECK_NAME.village} cards` : 'shields of the same kind'}`;
    case 'at':
      return `${points(s.points)} if it lies in ${PLACE[s.place]}`;
    case 'without':
      return `${points(s.points)} if you have no ${SHIELD_NAME[s.shield]} shield`;
    case 'faceDown':
      return `${points(s.points)} if you have a face-down card`;
    case 'keys':
      return `${points(s.points)} for each key you have left`;
    case 'purse':
      return `its purse holds up to ${purse ?? 0} gold. Each gold on it is worth 2 points`;
    case 'allPurses':
      return '1 point for each gold on all your purses';
  }
}

/** What the card scores when the game is over: "10 points if you have no Military shield." */
export const endSentence = (card: CardInfo): string => sentence(score(card.score, card.purse));

/** What an effect brings, option by option: "2 keys", "3 gold or 2 keys", "2 gold on purses". */
export function gainWords(gains: Gain[]): string {
  const one = (g: Gain): string => {
    const parts = [
      ...(g.gold ? [pay(g.gold, 'gold')] : []),
      ...(g.keys ? [pay(g.keys, 'keys')] : []),
      ...(g.purses ? [`${g.purses} gold on purses`] : []),
    ];
    return list(parts) || 'nothing';
  };
  return gains.map(one).join(' or ') || 'nothing';
}

/** "Faith and Peasantry shields", "Military shield", "two Nobility shields". */
function shieldWords(shields: Shield[]): string {
  const [one, two] = shields.map((s) => SHIELD_NAME[s]);
  if (two === undefined) return `${one ?? ''} shield`;
  return one === two ? `two ${two} shields` : `${one ?? ''} and ${two} shields`;
}

/** A card in a row as it is read aloud: name, deck, the price you would pay, shields, both sentences. */
export function spokenCard(card: CardInfo, price: number): string {
  const facts = [
    cardName(card.id),
    `${DECK_NAME[card.deck]} card`,
    `costs ${price ? pay(price, 'gold') : 'nothing'}`,
    shieldWords(card.shields),
    ...(card.messenger ? [`moves the ${MESSENGER}`] : []),
  ];
  return `${facts.join(', ')}. Now: ${nowSentence(card)} At the end: ${endSentence(card)}`;
}

/**
 * A card in a castle as it is read aloud. Its price is paid, but some cards count the printed one:
 * the sentences call it the same. `worth` is null where its points are not told, and
 * `after` is what they are about to fall to.
 */
export function spokenPlaced(card: CardInfo, worth: number | null, purse: number | null, after?: number): string {
  const says = [
    `${cardName(card.id)}, ${DECK_NAME[card.deck]} card, printed price ${card.cost}, ${shieldWords(card.shields)}.`,
    ...(worth === null ? [] : [`${points(worth)} now${after === undefined ? '' : `, about to fall to ${after}`}.`]),
    ...(card.purse === null || purse === null ? [] : [`${purse} of ${card.purse} gold on its purse.`]),
    `At the end: ${endSentence(card)}`,
  ];
  return says.join(' ');
}
