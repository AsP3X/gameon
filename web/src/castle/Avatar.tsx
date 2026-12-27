/* A player's round picture at the castle game: a letter on the colour of the seat. The server sends
   no colours for this game, so a seat has one by its number, the same for everybody at the table. */
import type { CSSProperties } from 'react';
import type { Deadline } from './clock';
import { Ring } from './Ring';

/** The seats' colours, in the order of play. Each is a class, `ct-is-…`, never a value in a style. */
const COLORS = ['green', 'orange', 'blue', 'purple', 'pink'] as const;
export type SeatColor = (typeof COLORS)[number];

export const seatColor = (seat: number): SeatColor => COLORS[seat % COLORS.length] ?? 'green';

/** Anything that shows on its own: no space, no sign that only turns or joins others, no lone accent. */
const LETTER = /[^\p{Default_Ignorable_Code_Point}\p{C}\p{Z}\p{M}\u2800]/u;
/** The first letter of a name that can be seen, whole: a sign of two code units is not cut in half. */
const letterOf = (name: string): string => (LETTER.exec(name)?.[0] ?? '?').toUpperCase();

/**
 * `size` is its width in px. `clock` runs around it, outside that size. It says nothing to a screen
 * reader; the name stands beside it.
 */
export function Avatar(p: { name: string; color: SeatColor; size: number; clock?: Deadline | null }) {
  const picture = (
    <span
      className={`avatar ct-avatar ct-is-${p.color}`}
      style={{ '--size': `${p.size}px` } as CSSProperties & Record<`--${string}`, string>}
      aria-hidden="true"
    >
      {letterOf(p.name)}
    </span>
  );
  if (!p.clock) return picture;
  return (
    <span className="ct-ring" aria-hidden="true">
      {picture}
      <Ring deadline={p.clock} />
    </span>
  );
}
