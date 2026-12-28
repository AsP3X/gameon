/* The achievements of a finished game: what each is called, its badge, and what it was won with. The server
   says who won which, and with what number. */
import type { CSSProperties, ReactNode } from 'react';
import type { Award, AwardGiven, CastleCount } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { SHIELD_NAME } from './names';
import { amount, noun } from './words';

/** Each has a name, a colour of the page and a picture, drawn in lines. */
const AWARD: Record<Award, { name: string; color: string; shape: ReactNode }> = {
  strongestRow: {
    name: 'Grand hall',
    color: 'var(--blue)',
    shape: (
      <>
        <path d="M10 5V3M14 5V3M15 21v-3a3 3 0 0 0-6 0v3M18 3v8M18 5H6M22 11H2M6 3v8" />
        <path d="M22 9v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9" />
      </>
    ),
  },
  bestCard: {
    name: 'Guest of honor',
    color: 'var(--gold)',
    shape: (
      <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />
    ),
  },
  fullestPurses: {
    name: 'Treasurer',
    color: 'var(--orange)',
    shape: (
      <>
        <circle cx="8" cy="8" r="6" />
        <path d="M18.09 10.37A6 6 0 1 1 10.34 18M7 6h1v4M16.71 13.88l.7.71-2.82 2.82" />
      </>
    ),
  },
  mostKeys: {
    name: 'Key keeper',
    color: 'var(--pink)',
    shape: (
      <>
        <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
        <circle cx="16.5" cy="7.5" r=".5" />
      </>
    ),
  },
  cheapest: {
    name: 'Bargain hunter',
    color: 'var(--green)',
    shape: (
      <>
        <path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z" />
        <circle cx="7.5" cy="7.5" r=".5" />
      </>
    ),
  },
  mostOfOneShield: {
    name: 'Banner bearer',
    color: 'var(--purple)',
    shape: (
      <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
    ),
  },
};
export const awardName = (award: Award): string => AWARD[award].name;
/** The seats that won it, you first. */
export const wonBy = ({ winners }: AwardGiven, you: number): number[] =>
  winners.map((w) => w.seat).sort((a, b) => Number(b === you) - Number(a === you) || a - b);

/** The badge of an award. Its colour is `--of`, for the class to lay on. */
export function Badge({ award, className }: { award: Award; className: string }) {
  const style: CSSProperties & Record<`--${string}`, string> = { '--of': AWARD[award].color };
  return (
    <span className={className} style={style} aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        {AWARD[award].shape}
      </svg>
    </span>
  );
}

/** Which row of a castle is worth `value`: the server names the points, and the row that has them. */
function rowWorth(castle: CastleCount | undefined, value: number): string | null {
  const row = [0, 3, 6].findIndex(
    (from) => castle?.cards.slice(from, from + 3).reduce((n, c) => n + c.points, 0) === value,
  );
  return ['top row', 'middle row', 'bottom row'][row] ?? null;
}

/**
 * What an award was won with: "33 points, bottom row", "6 keys left". Two who are equal have it each; beside
 * their names there is no room for two rows, two cards or two kinds of shield as well.
 */
export function wonWith({ award, value, winners }: AwardGiven, castles: CastleCount[]): string {
  const each = winners.length > 1 ? ' each' : '';
  /** What all the winners have in common, if there is one such thing. */
  const same = <T,>(of: (winner: AwardGiven['winners'][number]) => T | null): T | null => {
    const [one = null, ...others] = new Set(winners.map(of));
    return others.length ? null : one;
  };
  const points = amount(value, 'point');
  switch (award) {
    case 'strongestRow': {
      const row = each ? null : same((w) => rowWorth(castles[w.seat], value));
      return row ? `${points}, ${row}` : `${points} in a row${each}`;
    }
    case 'bestCard': {
      const card = same((w) => w.card);
      return card === null ? `a card of ${points}${each}` : `${cardName(card)}, ${points}${each}`;
    }
    case 'fullestPurses':
      return `${value} gold on purses${each}`;
    case 'mostKeys':
      return `${amount(value, 'key')} left${each}`;
    case 'cheapest':
      return `paid only ${value} gold${each}`;
    case 'mostOfOneShield': {
      const shield = same((w) => w.shield);
      return `${value} ${shield ? SHIELD_NAME[shield] : 'equal'} ${noun(value, 'shield')}${each}`;
    }
  }
}
