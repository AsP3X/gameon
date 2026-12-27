/* A move in words, from what the server says it did (docs/castle-protocol.md, "What happened"). */
import type { CardId, Happening, TableInfo, View } from '../protocol/generated/castle';
import { theCard } from './countWhy';
import { MESSENGER } from './names';
import { DECK_NAME } from './sentences';

export interface Move {
  seat: number;
  /** What follows the player's name, or "You": "took the Knight for 5 gold". */
  did: string;
  /** When the move took a card: the gold paid, and which it was, if it lies face up. */
  paid?: number;
  card?: CardId | null;
  /** It is yours, and the server made it for you. */
  forYou?: boolean;
}

/** The move of a view. None when no move was behind it, or only the decision that finished one. */
export function lastMove(happened: Happening[]): Move | null {
  let move: Move | null = null;
  for (const h of happened) {
    if (h.t === 'key') move = { seat: h.seat, did: h.use === 'move' ? `moved the ${MESSENGER}` : 'brought new cards' };
    if (h.t === 'take')
      move = {
        seat: h.seat,
        did:
          h.card === null
            ? 'placed a card face down'
            : `took ${theCard(h.card)} for ${h.paid === 0 ? 'free' : `${h.paid} gold`}`,
        paid: h.paid,
        card: h.card,
      };
  }
  return move;
}

/** Who made a move, at the head of its sentence. `forYou`: yours was the server's. */
export const moverOf = (seat: number, { you }: View, { players }: TableInfo, forYou: boolean): string =>
  seat !== you ? (players[seat]?.name ?? '') : forYou ? 'The table' : 'You';

/** Words at the head of a sentence: "The Monk". */
export const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** Who made a card leave its row, and what they did; without a `seat`, `did` is the whole sentence. */
export interface Gone {
  seat: number | null;
  did: string;
}

const same = (a: CardId[], b: CardId[]): boolean => a.length === b.length && a.every((id, i) => id === b[i]);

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
    // Without a seat it was a key that swept the row.
    else if (h.seat !== null) gone = { seat: h.seat, did: `threw away ${theCard(card)}` };
    else if (spent !== null) gone = { seat: spent, did: `brought new cards, and ${theCard(card)} is gone` };
  }
  const known = same(now.castle, rows.castle.cards) && same(now.village, rows.village.cards);
  return (known && gone) || { seat: null, did: `${capital(theCard(card))} is gone from the row` };
}
