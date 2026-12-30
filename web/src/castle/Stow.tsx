/* After the last turn: gold you still hold goes on your purses only when you say so. The panel stands
   where a card's choice does (Choice.tsx), so your castle stays in view. You tap a purse there and 1 gold
   lies on it, or you take one of the two ways that need no counting: as much as fits, or none.

   Nothing is placed beforehand. What each gold is worth is the server's (`leftover.purses`), and until
   you confirm it is only on your screen. */
import { useState } from 'react';
import type { Leftover, View } from '../protocol/generated/castle';
import type { Purses } from './Castle';
import { Leads, Signs } from './Choice';
import type { Sizes } from './measures';
import { changeWords, few } from './sums';

type Room = NonNullable<Leftover['purses']>[number];
type Changes = { at: number; before: number; after: number }[];

export interface Stowing {
  /** How much is to lie on each card more than now, by its place. Null until you have done something. */
  gold: number[] | null;
  /** As much as fits, in the order the purses were placed. */
  all: number[];
  /** What you hold now. */
  held: number;
  purses: Purses;
  /** What you would hold, and your points, with the gold where you have put it. */
  after: { gold: number; points: number } | undefined;
  choose: (gold: number[]) => void;
}

/** Nine cards, and nothing on any of them. */
const NONE: number[] = Array<number>(9).fill(0);
const sum = (gold: number[]): number => gold.reduce((a, b) => a + b, 0);
const same = (a: number[], b: number[]): boolean => a.every((n, at) => n === b[at]);

/** As much as fits. */
function filled(rooms: Room[], held: number): number[] {
  const gold = [...NONE];
  let left = held;
  for (const { at, room } of rooms) {
    gold[at] = Math.min(room, left);
    left -= gold[at] ?? 0;
  }
  return gold;
}

/** What that does to your cards, each once, in the order of the castle. */
function changesOf(gold: number[], rooms: Room[], { mine }: View): Changes {
  const more = new Map<number, number>();
  for (const { at, gives } of rooms)
    for (const to of gives) more.set(to.at, (more.get(to.at) ?? 0) + to.points * (gold[at] ?? 0));
  return mine.cards.flatMap(({ at, points }) => {
    const plus = more.get(at) ?? 0;
    return plus ? [{ at, before: points, after: points + plus }] : [];
  });
}
const pointsOf = (changes: Changes, { mine }: View): number =>
  changes.reduce((all, { before, after }) => all + after - before, mine.points);

/** Your gold while it is yours to place. Null while there is nothing to decide. */
export function useStow(view: View, busy: boolean): Stowing | null {
  const [gold, setGold] = useState<number[] | null>(null),
    rooms = view.leftover?.purses,
    you = view.seats[view.you];
  if (!rooms || !you) {
    // It is decided, or another game: the next time begins with nothing.
    if (gold) setGold(null);
    return null;
  }
  const held = you.gold,
    lies = gold ?? NONE,
    changes = changesOf(lies, rooms, view);
  const choose = (to: number[] | null): void => {
    if (!busy) setGold(to);
  };
  /** One more on it. When it is full, or you have none left, what you put there comes back. */
  const tap = (at: number): void => {
    const here = lies[at] ?? 0,
      room = rooms.find((r) => r.at === at)?.room ?? 0,
      next = lies.with(at, here < room && sum(lies) < held ? here + 1 : 0);
    choose(sum(next) ? next : null);
  };
  return {
    gold,
    all: filled(rooms, held),
    held,
    purses: {
      open: rooms.map((r) => r.at),
      chosen: rooms.map((r) => r.at).filter((at) => lies[at]),
      onTap: tap,
      shown: (at) => ({
        purse: (you.castle[at]?.purse ?? 0) + (lies[at] ?? 0),
        points: changes.find((c) => c.at === at)?.after,
      }),
    },
    after: gold ? { gold: held - sum(gold), points: pointsOf(changes, view) } : undefined,
    choose,
  };
}

export function Stow(p: {
  view: View;
  sizes: Sizes;
  stowing: Stowing;
  busy: boolean;
  onStow: (gold: number[]) => void;
}) {
  const { view, sizes, stowing, busy } = p,
    { gold, all, held, choose } = stowing,
    from = view.mine.points,
    fits = sum(all),
    castle = view.seats[view.you]?.castle ?? [],
    changes = changesOf(all, view.leftover?.purses ?? [], view),
    words = changeWords(changes, castle),
    bags = castle.filter((c) => c.purse !== null).length === 1 ? 'purse' : 'purses',
    put = gold && sum(gold),
    whole = fits === held ? (held === 1 ? 'Your last one' : 'All you have left') : `All that fits, of your ${held}`,
    kept = ['It scores nothing', 'It only breaks a tie'];
  return (
    <section className="ct-rows ct-worded ct-choice ct-stow">
      <h2 tabIndex={-1} data-rest>
        Where does your gold go?
      </h2>
      <p className="ct-ask-for">Tap a purse in your castle to put 1 gold on it</p>
      <div className="ct-options">
        <button
          type="button"
          className="ct-option"
          aria-pressed={gold !== null && same(gold, all)}
          onClick={() => choose(all)}
        >
          <Signs purses={fits} />{' '}
          <span className="ct-stays" aria-hidden="true">
            {[whole, ...few(words, 2, sizes.gain)].map((line) => (
              <span key={line}>{line} </span>
            ))}
          </span>
          <span className="go-sr">
            Put {fits} gold on your {bags}. {whole}. {words.join(', ')}.{' '}
          </span>
          <Leads from={from} to={pointsOf(changes, view)} />
        </button>
        <button type="button" className="ct-option" aria-pressed={put === 0} onClick={() => choose(NONE)}>
          <span className="ct-brings" aria-hidden="true">
            Keep it
          </span>{' '}
          <span className="ct-stays" aria-hidden="true">
            {kept.map((line) => (
              <span key={line}>{line} </span>
            ))}
          </span>
          <span className="go-sr">Keep all your gold. {kept.join('. ')}. </span>
          <Leads from={from} to={from} />
        </button>
      </div>
      <button
        type="button"
        className="ct-main"
        disabled={!gold || busy}
        onClick={() => {
          if (gold) p.onStow(gold);
        }}
      >
        {put === null ? 'Choose one' : put ? `Put ${put} gold on your ${bags}` : `Keep your ${held} gold`}
      </button>
    </section>
  );
}
