/* A move in words, from what the server says it did (docs/castle-protocol.md, "What happened"). */
import type { Happening } from '../protocol/generated/castle';
import { theCard } from './countWhy';
import { MESSENGER } from './names';

export interface Move {
  seat: number;
  /** What follows the player's name, or "You": "took the Knight for 5 gold". */
  did: string;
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
      };
  }
  return move;
}
