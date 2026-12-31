/* A move in words, from what the server says it did (docs/castle-protocol.md, "What happened"). */
import type { CardId, Gain, Happening, TableInfo, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { DECK_NAME, MESSENGER } from './names';
import { capital, plain } from './words';

export interface Move {
  seat: number;
  /** What follows the player's name, or "You": "took the Knight". */
  did: string;
  /** When the move took a card: the gold paid, and which it was, if it lies face up. */
  paid?: number;
  card?: CardId | null;
  /** It is yours, and the server made it for you. */
  forYou?: boolean;
  /** What it brought you, whoever made it. */
  got?: Gain;
}
/** The same with what was paid for a card that lies face up: "took the Knight for 5 gold". */
export const atItsPrice = ({ did, card, paid }: Move): string =>
  card === null || card === undefined ? did : `${did} for ${paid ? `${paid} gold` : 'free'}`;

/** The same in fewer words, where there is little room. A card has one name only. */
export const briefly = ({ card }: Move): string | undefined => (card === null ? 'played face down' : undefined);

/** What became of the gold somebody had left: "put 3 gold on purses and kept 2". */
const stowed = ({ gold, left }: { gold: number; left: number }): string =>
  gold ? `put ${gold} gold on purses${left ? ` and kept ${left}` : ''}` : `kept ${left} gold`;

/**
 * The move of a view. None when no move was behind it, or only the decision that finished one. `seats` are the
 * view's own: they tell whose padlock was used.
 */
export function lastMove(happened: Happening[], seats: View['seats'] = []): Move | null {
  let move: Move | null = null;
  for (const h of happened) {
    if (h.t === 'key') move = { seat: h.seat, did: h.use === 'move' ? `moved the ${MESSENGER}` : 'brought new cards' };
    if (h.t === 'take')
      move = {
        seat: h.seat,
        did: h.card === null ? 'placed a card face down' : `took ${theCard(h.card)}`,
        paid: h.paid,
        card: h.card,
      };
    if (h.t === 'unlock') {
      const card = seats[h.seat]?.castle[h.at]?.card ?? null;
      move = { seat: h.seat, did: `used ${card === null ? 'a' : `${theCard(card)}’s`} padlock` };
    }
    if (h.t === 'stow') move = { seat: h.seat, did: stowed(h) };
  }
  return move;
}

/** What a view brought a seat, with what it brought before. Gold that it put on its purses itself is none. */
export function gainOf(happened: Happening[], seat: number, before?: Gain): Gain {
  const all = { gold: 0, keys: 0, purses: 0, ...before },
    own = happened.some((h) => h.t === 'stow' && h.seat === seat);
  for (const h of happened) {
    if (h.t === 'gain' && h.seat === seat) {
      all.gold += h.gold;
      all.keys += h.keys;
    }
    if (h.t === 'purse' && h.seat === seat && !own) all.purses += h.gold;
  }
  return all;
}
export const isGain = ({ gold, keys, purses }: Gain): boolean => gold + keys + purses > 0;

/** Who made a move of yours. `forYou`: the server did. */
export const yourself = (forYou = false): string => (forYou ? 'The table' : 'You');
/** Who made a move, at the head of a sentence that is read aloud. */
export const moverOf = (seat: number, { you }: View, { players }: TableInfo, forYou: boolean): string =>
  seat === you ? yourself(forYou) : plain(players[seat]?.name ?? '');

/** Who made a card leave its row, and what they did; without a `seat`, `did` is the whole sentence. */
export interface Gone {
  seat: number | null;
  did: string;
}

/** The same cards in the same order. */
export const same = (a: CardId[], b: CardId[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * Why a card that lay in the rows of `before` is not in those of the next view.
 *
 * A slot is a place in a row at its moment, so the rows are followed step by step. That also tells
 * which card was placed face down: no message names it, but it lay in the row for all to see. When
 * the steps don't lead to the rows there are now, a view between the two was missed. Then only a
 * card that is named says anything, and otherwise nobody is.
 */
export function whereTo(card: CardId, before: View['rows'], { rows, happened }: Pick<View, 'rows' | 'happened'>): Gone {
  const now = { castle: [...before.castle.cards], village: [...before.village.cards] };
  let spent: number | null = null,
    gone: Gone | null = null;
  for (const h of happened) {
    if (h.t === 'take' && h.card === card) return { seat: h.seat, did: `took ${theCard(card)}` };
    if (h.t === 'key') spent = h.seat;
    if (h.t === 'fill') now[h.deck].splice(h.slot, 0, h.card);
    if (h.t === 'closed') {
      if (now[h.deck].includes(card))
        gone = { seat: null, did: `The ${DECK_NAME[h.deck]} row is closed, and ${theCard(card)} is out of the game` };
      now[h.deck] = [];
    }
    if (h.t !== 'take' && h.t !== 'discard') continue;
    const [left] = now[h.deck].splice(h.slot, 1);
    if (left !== card) continue;
    if (h.t === 'take') gone = { seat: h.seat, did: `placed ${theCard(card)} face down` };
    // Without a seat it was a key of somebody's counter that swept the row.
    else if (h.seat !== null) gone = { seat: h.seat, did: `threw away ${theCard(card)}` };
    else if (spent !== null) gone = { seat: spent, did: `brought new cards, and ${theCard(card)} is gone` };
  }
  const known = same(now.castle, rows.castle.cards) && same(now.village, rows.village.cards);
  return (known && gone) || { seat: null, did: `${capital(theCard(card))} is gone from the row` };
}
