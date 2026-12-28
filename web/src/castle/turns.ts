/* Where everybody is in the game, from the turn the server names: seats play one after the other in
   the order of their numbers, and each of them has the same number of turns. */
import type { View } from '../protocol/generated/castle';

export interface YourTurn {
  /** The turn you are at, or your next one, counted from 1; after your last it stays the last. */
  number: number;
  of: number;
  /** How many turns of others come before it: 0 when it is yours now, null when you have none left. */
  away: number | null;
}

export function yourTurn({ turn, turns, active, you, seats }: View): YourTurn {
  const n = seats.length,
    away = (you - active + n) % n,
    of = turns / n;
  if (turn + away >= turns) return { number: of, of, away: null };
  return { number: Math.floor((turn + away) / n) + 1, of, away };
}

/** The seat that began the game. The server draws it and names it nowhere, but every turn since then tells it. */
export function firstOf({ turn, active, seats }: View): number {
  const n = seats.length;
  return (((active - turn) % n) + n) % n;
}

/** The other seats in the order they play in, from the one after you. */
export const othersOf = ({ you, seats }: View): number[] =>
  Array.from({ length: seats.length - 1 }, (_, i) => (you + 1 + i) % seats.length);
