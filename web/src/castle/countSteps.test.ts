/* The finish as a line of steps. The parts are the server's; what the page adds is the running total,
   and it has to end where the server ends. */
import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CastleCount, View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { CASTLE_MS, countSteps, momentAt } from './countSteps';
import type { CountStep } from './countSteps';
import { sample } from './fake';

const over = (): View => sample('over').view;
const countOf = (view: View, seat: number): CastleCount => {
  const count = view.count?.castles[seat];
  if (!count) throw new Error(`Seat ${seat} has no count`);
  return count;
};
const idOf = (slug: string): number => {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card.id;
};
const cardAt = (view: View, step: CountStep): number | null | undefined =>
  typeof step.scores === 'number' ? view.seats[step.seat]?.castle[step.scores]?.card : undefined;
/** The step at which this card of a seat scores. */
function stepOf(view: View, slug: string, seat = view.you): CountStep {
  const step = countSteps(view).find((s) => s.seat === seat && cardAt(view, s) === idOf(slug));
  if (!step) throw new Error(`${slug} scores nowhere`);
  return step;
}

/**
 * Your castle made of these cards, in reading order (null lies face down), in which the first card
 * scores `points` from what it `counted`. The other cards score nothing.
 */
function staged(slugs: (string | null)[], points: number, counted: [number, number][] = [], keys = 0): View {
  const view = over();
  const seat = view.seats[view.you],
    count = countOf(view, view.you);
  if (!seat) throw new Error('No seat');
  seat.castle = slugs.map((slug, i) => {
    const card = slug === null ? null : idOf(slug);
    return {
      row: Math.floor(i / 3),
      col: i % 3,
      card,
      purse: card === null ? null : (CARDS[card]?.purse ?? null),
      key: false,
    };
  });
  count.cards = slugs.map((_, at) => ({
    at,
    points: at ? 0 : points,
    counted: at ? [] : counted.map(([place, gives]) => ({ at: place, points: gives })),
  }));
  count.keys = keys;
  count.gold = 0;
  count.total = points + keys;
  return view;
}
const rings = (view: View, slug: string): [number, number | string, number | null][] =>
  stepOf(view, slug).ringed.map((r) => [r.at, r.on, r.gives]);

describe('the steps of the count', () => {
  it('go through the castles from last place to first', () => {
    const view = over();
    const seats = countSteps(view).map((s) => s.seat);
    expect([...new Set(seats)]).toEqual([3, 2, 1, 0]);
    // One castle is finished before the next one begins.
    expect(seats).toEqual([...seats].sort((a, b) => b - a));
  });

  it('take in each castle its nine cards in reading order, then the keys', () => {
    const view = over(),
      steps = countSteps(view);
    for (const { seat } of view.seats.map((_, i) => ({ seat: i }))) {
      const castle = view.seats[seat]?.castle ?? [];
      const of = steps.filter((s) => s.seat === seat).map((s) => s.scores);
      expect([of[9], of.length]).toEqual(['keys', 10]);
      const places = of.slice(0, 9).map((at) => castle[at as number]);
      const read = [...places].sort((a, b) => (a?.row ?? 0) - (b?.row ?? 0) || (a?.col ?? 0) - (b?.col ?? 0));
      expect(places).toEqual(read);
    }
  });

  it('end at the total the server sent, for every castle', () => {
    const view = over(),
      steps = countSteps(view);
    const last = view.seats.map((_, seat) => steps.filter((s) => s.seat === seat).at(-1)?.total);
    expect(last).toEqual(view.count?.castles.map((c) => c.total));
    expect(last[view.you]).toBe(81);
  });

  it('never go down inside a castle, and begin each at nothing', () => {
    for (const [i, step] of countSteps(over()).entries()) {
      const before = countSteps(over())[i - 1];
      expect(step.total).toBeGreaterThanOrEqual(before?.seat === step.seat ? before.total : 0);
    }
  });

  it('are none while the game is still on', () => {
    expect(countSteps(sample('turn-4').view)).toEqual([]);
  });

  it("name the card, what it gave and why, with every shield's share", () => {
    const view = over(),
      step = stepOf(view, 'jester');
    expect(step.says).toBe(`8 from the ${cardName(idOf('jester'))}`);
    expect(step.why).toBe('2 for each of the 4 Nobility shields in its row and column');
    expect(step.total).toBe(50);
    // Two shields on the first card, each with a share of its own; the card counts itself too.
    expect(step.ringed).toEqual([
      { at: 8, on: 0, gives: 2 },
      { at: 8, on: 1, gives: 2 },
      { at: 1, on: 0, gives: 2 },
      { at: 5, on: 0, gives: 2 },
    ]);
  });

  it('ring shares that add up to what the card scored, for every card that counts others', () => {
    const view = over();
    let counting = 0;
    for (const step of countSteps(view)) {
      const card = countOf(view, step.seat).cards.find((c) => c.at === step.scores);
      if (!card?.counted.length) continue;
      counting++;
      expect(step.ringed.length).toBeGreaterThan(0);
      expect(step.ringed.reduce((n, r) => n + (r.gives ?? 0), 0)).toBe(card.points);
    }
    expect(counting).toBeGreaterThan(15);
  });

  it('count the keys last', () => {
    const keys = countSteps(over()).filter((s) => s.scores === 'keys');
    expect(keys.map((s) => s.says)).toEqual([3, 8, 2, 4].map((n) => `${n} from the keys`));
    expect(keys[0]?.why).toBe('1 for each of the 3 keys left');
    const [none, one] = [0, 1].map((n) => countSteps(staged(['duchess'], 8, [], n)).at(-1));
    expect([none?.says, none?.why]).toEqual(['0 from the keys', 'No keys are left']);
    expect([one?.says, one?.why]).toEqual(['1 from the keys', '1 for the one key left']);
  });
});

describe('what is ringed', () => {
  it('is each kind of shield once, where it was first seen', () => {
    // Two of the same on the first card are one kind.
    expect(
      rings(
        staged(['architect', 'queen-mother', 'monk'], 8, [
          [0, 2],
          [1, 2],
          [2, 4],
        ]),
        'architect',
      ),
    ).toEqual([
      [0, 0, 2],
      [1, 0, 2],
      [2, 0, 2],
      [2, 1, 2],
    ]);
  });

  it('is the whole card when cards are counted', () => {
    expect(
      rings(
        staged(['chaplain', 'farmer', 'monk'], 4, [
          [1, 2],
          [2, 2],
        ]),
        'chaplain',
      ),
    ).toEqual([
      [1, 'card', 2],
      [2, 'card', 2],
    ]);
    expect(rings(staged(['carpenter', null], 8, [[1, 8]]), 'carpenter')).toEqual([[1, 'card', 8]]);
  });

  it('is every shield a set needs, with the points on the card that completes it', () => {
    // One set of Faith and Crafts: the second hammer is left over.
    expect(
      rings(
        staged(['glassblower', 'potter', 'nun'], 4, [
          [0, 0],
          [2, 4],
        ]),
        'glassblower',
      ),
    ).toEqual([
      [0, 0, null],
      [2, 0, 4],
    ]);
    // Two sets, both completed by one card with two shields: its points stand there once.
    const two = staged(['nun', 'vicar', 'potter', 'glassblower'], 0);
    countOf(two, two.you).cards[3] = {
      at: 3,
      points: 8,
      counted: [
        { at: 0, points: 0 },
        { at: 1, points: 0 },
        { at: 2, points: 8 },
      ],
    };
    expect(rings(two, 'glassblower')).toEqual([
      [0, 0, null],
      [1, 0, null],
      [2, 0, 8],
      [2, 1, null],
    ]);
  });

  it('is only the three shields that make three of a kind', () => {
    const view = staged(['general', 'captain', 'spy', 'officer'], 6, [
      [0, 0],
      [1, 6],
    ]);
    expect(rings(view, 'general')).toEqual([
      [0, 0, null],
      [1, 0, 6],
      [1, 1, null],
    ]);
  });

  it('is both cards of a pair, and all three Village cards', () => {
    expect(
      rings(
        staged(['judge', 'monk'], 3, [
          [0, 0],
          [1, 3],
        ]),
        'judge',
      ),
    ).toEqual([
      [0, 'card', null],
      [1, 'card', 3],
    ]);
    expect(
      rings(
        staged(['brigand', 'monk', 'vicar'], 7, [
          [0, 0],
          [1, 0],
          [2, 7],
        ]),
        'brigand',
      ),
    ).toEqual([
      [0, 'card', null],
      [1, 'card', null],
      [2, 'card', 7],
    ]);
  });

  it('is the purse when gold on purses is counted', () => {
    expect(rings(staged(['banker', 'vicar'], 5, [[1, 5]]), 'banker')).toEqual([[1, 'purse', 5]]);
  });

  it('is the shield a card had to have beside it, with all of the points', () => {
    expect(rings(staged(['relic-guard', 'knight', 'monk'], 5, [[2, 5]]), 'relic-guard')).toEqual([[2, 0, 5]]);
    expect(rings(staged(['relic-guard', 'knight'], 0), 'relic-guard')).toEqual([]);
  });

  it('is nothing when a place, a missing shield or the own purse scores', () => {
    for (const slug of ['philosopher', 'farmer', 'vicar']) expect(stepOf(over(), slug).ringed).toEqual([]);
  });
});

describe('the line of why', () => {
  const why = (slug: string, points: number): string => stepOf(staged([slug], points), slug).why;

  it('says how many were counted, and where', () => {
    expect(why('professor', 6)).toBe('3 for each of the 2 Scholarship shields in its row');
    expect(why('nun', 3)).toBe('3 for the one Faith shield in its column');
    expect(why('pilgrim', 12)).toBe('4 for each of the 3 kinds of shield in its row');
    expect(why('his-holiness', 12)).toBe('6 for each of the 2 kinds of shield missing from your castle');
    expect(why('patron', 25)).toBe('5 for each of the 5 cards with a printed price of 5 or more in your castle');
    expect(why('chancellor', 2)).toBe('2 for the one Castle card in your castle');
    expect(why('mercenary', 14)).toBe('7 for each of the 2 sets of Faith, Military and Peasantry');
    expect(why('judge', 12)).toBe('3 for each of the 4 pairs of a Castle and a Village card');
    // The extra cards.
    expect(why('relic-guard', 5)).toBe('There is a Faith shield in its row');
    expect(why('relic-guard', 0)).toBe('There is no Faith shield in its row');
    expect(why('seal-cutter', 5)).toBe('There is a Scholarship shield in its column');
    expect(why('bell-ringer', 8)).toBe('There is no card with a discount in your castle');
    expect(why('tax-collector', 0)).toBe('There is a card with a purse in your castle');
    expect(why('village-elder', 12)).toBe('There is no face-down card in your castle');
    expect(why('village-elder', 0)).toBe('There is a face-down card in your castle');
    expect(why('grand-archivist', 12)).toBe('3 for each of the 4 different printed prices in your castle');
    expect(why('night-watchman', 8)).toBe('4 for each of the 2 cards with a padlock in your castle');
    expect(why('ambassador', 9)).toBe('1 for each of the 9 gold of the printed prices in its row');
    expect(why('general', 12)).toBe('6 for each of the 2 times there are three shields of the same kind');
    expect(why('brigand', 7)).toBe('7 for the one time there are three Village cards');
    expect(why('vicar', 10)).toBe('2 for each of the 5 gold on its purse');
    expect(why('banker', 7)).toBe('1 for each of the 7 gold on your purses');
    expect(why('locksmith', 4)).toBe('1 for each of the 4 keys left');
  });

  it('says what had to be so when nothing is counted', () => {
    expect(why('farmer', 7)).toBe('7 points if it lies in the bottom row');
    expect(why('philosopher', 10)).toBe('There is no Military shield in your castle');
    expect(why('carpenter', 8)).toBe('There is a face-down card in your castle');
  });

  it('says why a card scores nothing', () => {
    expect(why('nun', 0)).toBe('No Faith shield in its column');
    expect(why('his-holiness', 0)).toBe('No kind of shield is missing from your castle');
    expect(why('farmer', 0)).toBe('7 points only if it lies in the bottom row');
    expect(why('philosopher', 0)).toBe('There is a Military shield in your castle');
    expect(why('carpenter', 0)).toBe('There is no face-down card in your castle');
    expect(why('mercenary', 0)).toBe('No full set of Faith, Military and Peasantry');
    expect(why('general', 0)).toBe('No three shields of the same kind');
    expect(why('vicar', 0)).toBe('No gold on its purse');
    expect(why('locksmith', 0)).toBe('No keys are left');
  });

  it('is there for a card face down', () => {
    const view = staged([null, 'monk'], 0);
    const step = countSteps(view).find((s) => s.seat === view.you && s.scores === 0);
    expect(step?.says).toBe('0 from a face-down card');
    expect(step?.why).toBe('Face down, a card scores nothing');
  });

  it('calls only your own castle yours', () => {
    const view = over();
    expect(stepOf(view, 'patron', 1).why).toBe(
      '5 for each of the 5 cards with a printed price of 5 or more in the castle',
    );
    expect(countSteps(view).filter((s) => s.seat !== view.you && /\byour?\b/.test(`${s.says} ${s.why}`))).toEqual([]);
  });

  it('gives no article to a card that is called by a title', () => {
    for (const slug of ['his-majesty', 'his-holiness', 'her-majesty-the-queen'])
      expect(stepOf(staged([slug], 0), slug).says).toBe(`0 from ${cardName(idOf(slug))}`);
  });

  it('is one short line for each of the 90 cards, whatever it scores', () => {
    for (const { slug } of CARDS)
      for (const points of [0, 1, 3]) {
        const card = CARDS[idOf(slug)],
          each = card && 'points' in card.score ? card.score.points : card?.score.kind === 'purse' ? 2 : 1;
        const line = why(slug, points * each);
        expect(line, slug).toMatch(/^[A-Z0-9].{10,85}[a-z0-9]$/);
        expect(line, slug).not.toMatch(/undefined|NaN|null|\b1 \w+s\b/);
      }
  });
});

describe('the clock of the count', () => {
  it('gives every castle 8 seconds in all', () => {
    const view = over(),
      steps = countSteps(view);
    expect(CASTLE_MS).toBe(8000);
    expect(steps.filter((s) => s.scores === 'keys').map((s) => s.ends)).toEqual([8000, 16000, 24000, 32000]);
    expect(steps.every((s, i) => s.ends > (steps[i - 1]?.ends ?? 0))).toBe(true);
  });

  it('stays longer with a card that rings others than with one that scores nothing', () => {
    const steps = countSteps(over());
    const lasts = (step: CountStep): number => step.ends - (steps[steps.indexOf(step) - 1]?.ends ?? 0);
    const mine = steps.filter((s) => s.seat === 2 && typeof s.scores === 'number');
    const ringing = mine.filter((s) => s.ringed.length).map(lasts),
      idle = mine.filter((s) => s.says.startsWith('0 ')).map(lasts);
    expect(Math.min(...ringing)).toBeGreaterThan(Math.max(...idle));
  });

  it('knows for every moment which step it is, and where it ends', () => {
    const steps = countSteps(over());
    expect(momentAt(steps, 0).at).toBe(0);
    expect(momentAt(steps, -5).at).toBe(0);
    steps.forEach((step, i) => {
      expect(momentAt(steps, step.ends - 1)).toEqual({ at: i, shown: step.total });
      expect(momentAt(steps, step.ends).at).toBe(i + 1);
    });
    // Skipped, or looked at again long afterwards.
    expect(momentAt(steps, Infinity).at).toBe(steps.length);
  });

  it('counts the total up at the start of a step, from where the last one ended', () => {
    const steps = countSteps(over()),
      i = steps.findIndex((s) => s.seat === 0 && s.scores === 5),
      from = steps[i - 1]?.ends ?? 0;
    const shown = [0, 60, 120, 200, 300, 400].map((ms) => momentAt(steps, from + ms).shown);
    expect(shown[0]).toBe(42);
    expect(shown).toEqual([...shown].sort((a, b) => a - b));
    expect(shown.slice(-2)).toEqual([50, 50]);
    // The next castle begins at nothing, not at the total of the last.
    expect(momentAt(steps, 8000).shown).toBe(0);
  });

  it('has one step for each castle with reduced motion, at the same times', () => {
    const view = over(),
      still = countSteps(view, true);
    expect(still.map((s) => [s.seat, s.scores, s.total, s.ends])).toEqual([
      [3, 'castle', 35, 8000],
      [2, 'castle', 46, 16000],
      [1, 'castle', 72, 24000],
      [0, 'castle', 81, 32000],
    ]);
    expect(still.at(-1)?.says).toBe('Cards 77 + keys 4');
    expect(still.every((s) => s.ringed.length === 0)).toBe(true);
    // Nothing counts up: the total is there at once.
    expect(momentAt(still, 24_001)).toEqual({ at: 3, shown: 81 });
  });
});
