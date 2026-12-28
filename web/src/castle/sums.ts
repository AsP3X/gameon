/* A number and the reason for it, in one line, and the words for a spot and for what it adds. Every
   number is the server's (`Outcome` and `Option` in docs/castle-protocol.md): here is only how it is
   said. */
import type { Gain, Offer, Option, Outcome, Part, Placed, View } from '../protocol/generated/castle';
import { cardName, theCard } from './cardNames';
import { amount } from './words';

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

/** The same for a spot that is read aloud. `most`: as in `sumLine`. */
export function addsWords(n: number, most = false): string {
  if (n < 0) return `takes ${most ? 'at least ' : ''}${amount(-n, 'point')} away`;
  if (most) return `adds up to ${amount(n, 'point')}`;
  return n > 0 ? `adds ${amount(n, 'point')}` : 'adds nothing';
}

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
  if (kind === 'keys') return { points, says: amount(n, 'key'), why: '' };
  return { points, says: `${n} from ${theCard(card)}`, why: reason(spent) };
}
/** A reason that the next card has too is said once, behind the last of them. */
const once = (terms: Term[]): Term[] => terms.map((t, i) => (terms[i + 1]?.why === t.why ? { ...t, why: '' } : t));
const join = (terms: Term[]): string =>
  terms.map((t, i) => `${t.points < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''}${t.says}${t.why}`).join('');

/** Some of the parts, in their order, and all others as one. */
function only(terms: Term[], named: Term[]): Term[] {
  const rest = terms.reduce((sum, t) => (named.includes(t) ? sum : sum + t.points), 0);
  return [
    ...terms.filter((t) => named.includes(t)),
    { points: rest, says: `${Math.abs(rest)} from the rest`, why: '' },
  ];
}
/** The `n` biggest of them. */
const biggest = (terms: Term[], n: number): Term[] =>
  only(terms, [...terms].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, n));

/** A card that goes face down there, and all it adds are the points for its keys. */
export const fromKeys = ({ parts }: Pick<Outcome, 'parts'>): boolean =>
  parts.some((p) => p.kind === 'down') && parts.every((p) => p.kind === 'down' || p.kind === 'keys');

const DOWN = 'Face down, the card scores 0';

/**
 * What a spot's number is made of: "+8 = Monk 6 + 2 keys". A line longer than `limit` letters first
 * goes without its reasons, then names the two biggest parts and the rest, then one, and at last the
 * card itself, whose name is shorter than "from" another. `most`: the card leaves you a decision, and this
 * is the way with the most points: "Up to +12 = Barbarian 10 + 2 keys".
 */
export function sumLine({ adds, parts }: Pick<Outcome, 'adds' | 'parts'>, limit = 60, most = false): string {
  const down = parts.some((p) => p.kind === 'down'),
    all = parts.filter((p) => p.kind !== 'down').map(term),
    bare = all.map((t) => ({ ...t, why: '' })),
    head = `${most ? 'Up to ' : ''}${signed(adds)} = `;
  if (!all.length) return `${head}${DOWN}`;
  // That the keys are what counts is the whole reason: without it the card seems to score.
  if (down && all.length === 1 && fromKeys({ parts }))
    return `${head}${all[0]?.says}, 1 point${adds === 1 ? '' : ' each'}. The card scores 0`;
  const full = join(once(all)),
    lines = [
      ...(down ? [`${full}. ${DOWN}`] : []),
      full,
      join(bare),
      ...(all.length > 2 ? [join(biggest(bare, 2))] : []),
      join(biggest(bare, 1)),
      join(only(bare, bare.slice(0, 1))),
    ].map((line) => head + line);
  return lines.find((line) => line.length <= limit) ?? lines[lines.length - 1] ?? head;
}

/** What a choice changes on the cards of your castle, one by one: "Vicar 6 to 10". */
export const changeWords = (changes: Option['changes'], castle: Placed[]): string[] =>
  changes.map(({ at, before, after }) => `${cardName(castle[at]?.card ?? -1)} ${before} to ${after}`);

/**
 * The same in `most` lines of up to `letters` letters. The last line counts the cards that find no
 * room: "and 2 more cards". A single card stays whatever its length, since it may take two lines.
 */
export function few(words: string[], most: number, letters = Infinity): string[] {
  const fit = words.filter((w) => w.length <= letters);
  if (words.length < 2 || (words.length <= most && fit.length === words.length)) return words;
  const first = words.slice(0, most - 1),
    named = first.every((w) => w.length <= letters) ? first : [],
    rest = words.length - named.length;
  return [...named, named.length ? `and ${amount(rest, 'more card')}` : `${rest} cards change`];
}

const NOTHING: Gain = { gold: 0, keys: 0, purses: 0 };
/** What any card brings when it goes face down: what you would hold then, less what you hold now. */
export function downGives({ mine, seats, you }: View): Gain {
  const [then] = mine.down,
    now = seats[you];
  return then && now ? { gold: then.gold - now.gold, keys: then.keys - now.keys, purses: 0 } : NOTHING;
}

/** Whether the card leaves you something to decide once it is placed: its outcomes are those of the best way. */
export const decides = ({ now, upTo }: Offer): boolean => upTo !== null || now.length > 1;
/** Whether it depends on that how much gold, or how many keys, you will have. */
export const leavesOpen = ({ now, upTo }: Offer, of: 'gold' | 'keys'): boolean =>
  (upTo?.[of] ?? 0) > 0 || now.some((gain) => gain[of] !== now[0]?.[of]);

/** The cards of your castle that lose points on this spot, as `Offer.loses` has them for every spot. */
export const losesOn = ({ parts }: Outcome, { mine, seats, you }: View): Offer['loses'] =>
  parts.flatMap(({ kind, card, points }) => {
    const at = seats[you]?.castle.findIndex((c) => c.card === card) ?? -1,
      before = mine.cards.find((c) => c.at === at)?.points;
    return kind === 'other' && card !== null && points < 0 && before !== undefined
      ? [{ at, before, after: before + points }]
      : [];
  });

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
