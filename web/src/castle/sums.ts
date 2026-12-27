/* A number and the reason for it, in one line, and the words for a spot and for what it adds. Every
   number is the server's (`Outcome` in docs/castle-protocol.md): here is only how it is said. */
import type { Outcome, Part } from '../protocol/generated/castle';
import { theCard } from './countWhy';
import { cardName } from './names';

/** A place in a castle, counted from its first card. */
export interface Place {
  row: number;
  col: number;
}
/** The card you have picked, which way up, and the spot you have chosen for it. Only on your screen. */
export type Picked = { card: number; up: boolean; spot: Place | null } | null;

export const samePlace = (a: Place | null, b: Place | null): boolean =>
  a !== null && b !== null && a.row === b.row && a.col === b.col;

/** "+8", "0", "−4". */
export const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

const many = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`;
/** The same for a spot that is read aloud. */
export const addsWords = (n: number): string =>
  n > 0 ? `adds ${many(n, 'point')}` : n < 0 ? `takes ${many(-n, 'point')} away` : 'adds nothing';

/** One part of a sum: what it adds, what stands for it, and why another card changes. */
interface Term {
  points: number;
  says: string;
  why: string;
}
const reason = (spent: number | null): string =>
  spent ? ` (${Math.abs(spent)} gold ${spent > 0 ? 'spent' : 'gained'})` : '';
function term({ kind, card, points, spent }: Part): Term {
  const n = Math.abs(points);
  if (kind === 'card') return { points, says: `${cardName(card ?? -1)} ${n}`, why: '' };
  if (kind === 'keys') return { points, says: many(n, 'key'), why: '' };
  return { points, says: `${n} from ${theCard(card)}`, why: reason(spent) };
}
/** A reason that the next card has too is said once, behind the last of them. */
const once = (terms: Term[]): Term[] => terms.map((t, i) => (terms[i + 1]?.why === t.why ? { ...t, why: '' } : t));
const join = (terms: Term[]): string =>
  terms.map((t, i) => `${t.points < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''}${t.says}${t.why}`).join('');

/** The `n` biggest parts, in their order, and all others as one. */
function biggest(terms: Term[], n: number): Term[] {
  const named = new Set([...terms].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, n)),
    rest = terms.reduce((sum, t) => (named.has(t) ? sum : sum + t.points), 0);
  return [...terms.filter((t) => named.has(t)), { points: rest, says: `${Math.abs(rest)} from the rest`, why: '' }];
}

const DOWN = 'Face down, the card scores 0';

/**
 * What a spot's number is made of: "+8 = Monk 6 + 2 keys". A line longer than `limit` letters first
 * goes without its reasons, then names the two biggest parts and the rest.
 */
export function sumLine({ adds, parts }: Pick<Outcome, 'adds' | 'parts'>, limit = 60): string {
  const down = parts.some((p) => p.kind === 'down'),
    all = parts.filter((p) => p.kind !== 'down').map(term),
    bare = all.map((t) => ({ ...t, why: '' })),
    head = `${signed(adds)} = `;
  if (!all.length) return `${head}${DOWN}`;
  const full = join(once(all)),
    lines = [
      ...(down ? [`${full}. ${DOWN}`] : []),
      full,
      join(bare),
      ...(all.length > 2 ? [join(biggest(bare, 2))] : []),
      join(biggest(bare, 1)),
    ].map((line) => head + line);
  return lines.find((line) => line.length <= limit) ?? lines[lines.length - 1] ?? head;
}

const ROWS: Record<number, string[]> = { 3: ['Top', 'Middle', 'Bottom'], 4: ['Top', 'Upper', 'Lower', 'Bottom'] };
const COLS: Record<number, string[]> = {
  3: ['left', 'middle', 'right'],
  4: ['far left', 'left', 'right', 'far right'],
};

/** Where a spot is, in the rows and columns the castle is drawn in: "Bottom left". */
export function spotName(row: number, col: number, { rows, cols }: { rows: number[]; cols: number[] }): string {
  const high = ROWS[rows.length]?.[rows.indexOf(row)] ?? '',
    across = COLS[cols.length]?.[cols.indexOf(col)] ?? '';
  return high === 'Middle' && across === 'middle' ? high : `${high} ${across}`;
}

/** The arrow keys: how far each goes down and to the right. */
const ARROWS: Record<string, Place> = {
  ArrowUp: { row: -1, col: 0 },
  ArrowDown: { row: 1, col: 0 },
  ArrowLeft: { row: 0, col: -1 },
  ArrowRight: { row: 0, col: 1 },
};
/** The spot an arrow key leads to, or null: the nearest in its direction, straight ahead before aside. */
export function beside(spots: Place[], from: Place, key: string): Place | null {
  const way = ARROWS[key];
  if (!way) return null;
  let best: Place | null = null,
    least = Infinity;
  for (const { row, col } of spots) {
    const down = row - from.row,
      right = col - from.col,
      ahead = down * way.row + right * way.col,
      far = ahead + 2 * Math.abs(down * way.col + right * way.row);
    if (ahead > 0 && far < least) [best, least] = [{ row, col }, far];
  }
  return best;
}
