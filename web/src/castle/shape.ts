/* Which rows and columns of a castle are drawn. A castle has no fixed place until it is three wide
   and three high; spots count from its first card, which lies at 0,0 (docs/castle-protocol.md). */
import type { Placed } from '../protocol/generated/castle';

/**
 * One side, from the places its cards take. Three long, it is what it is. Shorter, there is one more
 * place on either side to choose from; at rest it sits in the three round its first card.
 */
function side(places: number[], choosing: boolean): number[] {
  // Before the first card the middle is the one spot there is.
  const least = Math.min(0, ...places),
    most = Math.max(0, ...places);
  if (most - least === 2) return [least, least + 1, most];
  return choosing && most > least ? [least - 1, least, most, most + 1] : [-1, 0, 1];
}

/** The rows and columns to draw a castle in, top to bottom and left to right: three of each, or four
    where it is two long and its owner is choosing a spot. */
export function shape(castle: Placed[], choosing: boolean): { rows: number[]; cols: number[] } {
  return {
    rows: side(
      castle.map((c) => c.row),
      choosing,
    ),
    cols: side(
      castle.map((c) => c.col),
      choosing,
    ),
  };
}

/**
 * How much gold a purse in your own castle counts as holding, from the points its card has now.
 * Those already take your loose gold into the purses, which `Placed.purse` does not. The contract
 * fixes "2 points for each gold on this card's purse" (docs/castle-protocol.md), so this is the
 * server's number in another unit and not a rule worked out here. For your castle only: a rival's
 * points are not sent, and their purses show what is on them.
 */
export const purseFill = (points: number): number => points / 2;
