/* A player's round picture at the castle game: a letter on the colour of the seat. The server sends
   no colours for this game, so a seat has one by its number, the same for everybody at the table. */
import type { CSSProperties } from 'react';

/** The seats' colours, in the order of play. Each is a class, `ct-is-…`, never a value in a style. */
const COLORS = ['green', 'orange', 'blue', 'purple', 'pink'] as const;
export type SeatColor = (typeof COLORS)[number];

export const seatColor = (seat: number): SeatColor => COLORS[seat % COLORS.length] ?? 'green';

/** The first letter of a name, whole: a sign of two code units is not cut in half. */
const letterOf = (name: string): string => (Array.from(name.trim())[0] ?? '?').toUpperCase();

/**
 * `size` is its width in px. `ring` draws the clock around it, outside that size: the part of the
 * time that is left, from 0 to 1. It says nothing to a screen reader; the name stands beside it.
 */
export function Avatar(p: { name: string; color: SeatColor; size: number; ring?: number }) {
  const picture = (
    <span
      className={`avatar ct-avatar ct-is-${p.color}`}
      style={{ '--size': `${p.size}px` } as CSSProperties & Record<`--${string}`, string>}
      aria-hidden="true"
    >
      {letterOf(p.name)}
    </span>
  );
  if (p.ring === undefined) return picture;
  return (
    <span className="ct-ring" aria-hidden="true">
      {picture}
      <svg viewBox="0 0 100 100">
        <circle className="ct-ring-all" cx="50" cy="50" r="45.5" />
        <circle
          className="ct-ring-left"
          cx="50"
          cy="50"
          r="45.5"
          pathLength="1"
          strokeDasharray={`${Math.min(1, Math.max(0, p.ring))} 1`}
        />
      </svg>
    </span>
  );
}
