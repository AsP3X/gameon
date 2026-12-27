/* The count at the end of the game, as one line of steps in time: castle after castle from last
   place to first, and in each the leftover gold, nine cards in reading order and the keys.

   Every number comes from the server (docs/castle-protocol.md, "The count"). The page adds up only
   the running total, and which of a card's shields its share belongs to follows from the card's rule.

   `momentAt` says what is on screen at any time after the start. There is no other clock: a count
   that is skipped, or a page that was hidden meanwhile, is only further along the same line. */
import type { CastleCount, Placed, Shield, View } from '../protocol/generated/castle';
import { theCard } from './cardNames';
import { cardOf, whyCard, whyKeys } from './countWhy';

/** How long one castle takes, however its nine cards score. */
export const CASTLE_MS = 8000;
/** How long the total takes to count up at the start of a step. */
export const COUNT_UP_MS = 300;

/** Something that is counted now, and what it gave: `null` where another one of a set has the points. */
export interface Ring {
  /** The card's place in the castle. */
  at: number;
  /** Which of its shields, or the whole card, or its purse. */
  on: number | 'card' | 'purse';
  gives: number | null;
}
export interface CountStep {
  seat: number;
  /** The place of the card that scores, or what else does. `castle`: all of it at once (reduced motion). */
  scores: number | 'purses' | 'keys' | 'castle';
  ringed: Ring[];
  /** The castle's points after this step. */
  total: number;
  /** "8 from the Jester". */
  says: string;
  why: string;
  /** When the step is over, in ms from the start of the count. */
  ends: number;
}

type Counted = CastleCount['cards'][number];

/** Every shield that a card may have ringed, in reading order: its place, its number and its kind. */
const shieldsOf = (counted: Counted['counted'], castle: Placed[]): { at: number; on: number; kind: Shield }[] =>
  counted.flatMap(({ at }) => (cardOf(castle[at]?.card)?.shields ?? []).map((kind, on) => ({ at, on, kind })));

/** What `card` counted, each thing with its share. */
function ringed(card: Counted, castle: Placed[]): Ring[] {
  const score = cardOf(castle[card.at]?.card)?.score;
  if (!score || card.counted.length === 0) return [];
  const whole = (on: 'card' | 'purse'): Ring[] =>
    card.counted.map(({ at, points }) => ({ at, on, gives: points || null }));
  const all = shieldsOf(card.counted, castle);
  const giver = (at: number): number => card.counted.find((c) => c.at === at)?.points ?? 0;

  if (score.kind === 'allPurses') return whole('purse');
  if (score.kind === 'per' && (score.tally.kind === 'shields' || score.tally.kind === 'types')) {
    const { tally } = score;
    const hit = all.filter((s, i) =>
      tally.kind === 'shields' ? tally.of.includes(s.kind) : all.findIndex((t) => t.kind === s.kind) === i,
    );
    // The server's share of a card, told apart by its shields.
    return hit.map(({ at, on }) => ({ at, on, gives: giver(at) / hit.filter((s) => s.at === at).length }));
  }
  if (score.kind === 'set' || (score.kind === 'three' && !score.village)) {
    // A set needs one of each kind, three of a kind the first three, six or nine of it. The others are left over.
    const sets = card.points / score.points;
    const needed = (kind: Shield): number =>
      score.kind === 'set'
        ? score.of.includes(kind)
          ? sets
          : 0
        : Math.floor(all.filter((s) => s.kind === kind).length / 3) * 3;
    const hit = all.filter((s, i) => all.slice(0, i).filter((t) => t.kind === s.kind).length < needed(s.kind));
    // The card that completes it has the points, and they stand on it once.
    return hit.map(({ at, on }, i) => ({ at, on, gives: (hit[i - 1]?.at !== at && giver(at)) || null }));
  }
  return whole('card');
}

/** How long a step stays, against the others in its castle: longest where there is most to look at. */
const weight = (step: Omit<CountStep, 'ends'>, points: number): number => (step.ringed.length ? 4 : points ? 3 : 2);

function purses(count: CastleCount): Omit<CountStep, 'ends'> {
  const { seat, moved, gold } = count,
    ran = moved.length > 0;
  return {
    seat,
    scores: 'purses',
    ringed: moved.map((m) => ({ at: m.at, on: 'purse', gives: m.gold })),
    total: 0,
    says: ran ? 'Leftover gold fills the purses' : 'No gold for the purses',
    why: ran
      ? gold
        ? `${gold} gold finds no room and scores nothing`
        : 'Each purse takes what it has room for'
      : gold
        ? `${gold} gold stays outside a purse and scores nothing`
        : 'None is left over',
  };
}

function castleSteps(count: CastleCount, castle: Placed[], yours: boolean, starts: number): CountStep[] {
  const { seat } = count;
  let total = 0;
  const steps = [{ step: purses(count), points: count.moved.length }];
  for (const card of count.cards) {
    const info = cardOf(castle[card.at]?.card);
    total += card.points;
    steps.push({
      points: card.points,
      step: {
        seat,
        scores: card.at,
        ringed: ringed(card, castle),
        total,
        says: `${card.points} from ${theCard(info?.id ?? null)}`,
        why: info ? whyCard(info, card.points, yours) : 'Face down, a card scores nothing',
      },
    });
  }
  total += count.keys;
  steps.push({
    points: count.keys,
    step: { seat, scores: 'keys', ringed: [], total, says: `${count.keys} from the keys`, why: whyKeys(count.keys) },
  });

  const weights = steps.map(({ step, points }) => weight(step, points)),
    all = weights.reduce((a, b) => a + b, 0);
  let gone = 0;
  return steps.map(({ step }, i) => {
    gone += weights[i] ?? 0;
    return { ...step, ends: starts + Math.round((CASTLE_MS * gone) / all) };
  });
}

/**
 * The whole count of a game that is over; none while it is still on. With `still`, which is reduced
 * motion, each castle is one step that shows it counted, for as long as its steps would have taken.
 */
export function countSteps(view: View, still = false): CountStep[] {
  const { count } = view;
  if (!count) return [];
  return count.order.flatMap((seat, i) => {
    const castle = count.castles[seat],
      placed = view.seats[seat]?.castle;
    if (!castle || !placed) return [];
    const steps = castleSteps(castle, placed, seat === view.you, i * CASTLE_MS);
    const keys = steps.at(-1);
    if (!still || !keys) return steps;
    return [
      {
        ...keys,
        scores: 'castle' as const,
        says: `Cards ${steps.at(-2)?.total ?? 0} + keys ${castle.keys}`,
        why: 'Each card shows what it scored',
      },
    ];
  });
}

/** What is on screen: the step, by its number, and how far the total has counted up. */
export interface Moment {
  /** `steps.length` once the count is over. */
  at: number;
  shown: number;
}

/** The moment `ms` after the start of the count. */
export function momentAt(steps: CountStep[], ms: number): Moment {
  const at = steps.findIndex((s) => ms < s.ends),
    step = steps[at];
  if (!step) return { at: steps.length, shown: 0 };
  if (step.scores === 'castle') return { at, shown: step.total };
  const before = steps[at - 1],
    from = before?.seat === step.seat ? before.total : 0,
    part = Math.min(1, Math.max(0, (ms - (before?.ends ?? 0)) / COUNT_UP_MS));
  // Quick at first and slow at the end, as Skull King's counters are.
  return { at, shown: Math.round(from + (step.total - from) * (1 - (1 - part) ** 3)) };
}
