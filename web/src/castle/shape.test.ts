import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { Placed } from '../protocol/generated/castle';
import { sample } from './fake';
import { purseFill, shape } from './shape';

/** A castle of face-down cards at these places, each `[row, col]`. */
const castle = (...places: [number, number][]): Placed[] =>
  places.map(([row, col]) => ({ row, col, card: null, purse: null }));

describe('the rows and columns a castle is drawn in', () => {
  it('are three by three round the first card until a side is three long', () => {
    const three = { rows: [-1, 0, 1], cols: [-1, 0, 1] };
    expect(shape([], false)).toEqual(three);
    expect(shape(castle([0, 0]), false)).toEqual(three);
    expect(shape(castle([0, 0], [0, 1], [-1, 0]), false)).toEqual(three);
  });

  it('go from the first to the last card on a side that is three long', () => {
    expect(shape(castle([0, 0], [1, 0], [2, 0]), false)).toEqual({ rows: [0, 1, 2], cols: [-1, 0, 1] });
    expect(shape(castle([0, 0], [-1, 0], [-2, 0], [0, -1], [0, -2]), false)).toEqual({
      rows: [-2, -1, 0],
      cols: [-2, -1, 0],
    });
    expect(shape(castle([0, 0], [0, -1], [0, 1]), false)).toEqual({ rows: [-1, 0, 1], cols: [-1, 0, 1] });
  });

  it('show one more on either side while a spot is chosen, and never one that cannot be used', () => {
    expect(shape([], true)).toEqual({ rows: [-1, 0, 1], cols: [-1, 0, 1] });
    expect(shape(castle([0, 0]), true)).toEqual({ rows: [-1, 0, 1], cols: [-1, 0, 1] });
    // Two wide: four to choose from. Two high the same.
    expect(shape(castle([0, 0], [0, 1]), true)).toEqual({ rows: [-1, 0, 1], cols: [-1, 0, 1, 2] });
    expect(shape(castle([0, 0], [0, -1]), true)).toEqual({ rows: [-1, 0, 1], cols: [-2, -1, 0, 1] });
    expect(shape(castle([0, 0], [1, 0]), true)).toEqual({ rows: [-1, 0, 1, 2], cols: [-1, 0, 1] });
    expect(shape(castle([0, 0], [0, 1], [1, 0], [1, 1]), true)).toEqual({ rows: [-1, 0, 1, 2], cols: [-1, 0, 1, 2] });
    // Three wide is as wide as it gets.
    expect(shape(castle([0, 0], [0, 1], [0, 2]), true)).toEqual({ rows: [-1, 0, 1], cols: [0, 1, 2] });
  });

  it('do not depend on the order the cards were placed in', () => {
    expect(shape(castle([-1, 0], [1, 0], [0, 0]), true)).toEqual({ rows: [-1, 0, 1], cols: [-1, 0, 1] });
  });

  it.each([
    'first',
    'turn-4',
    'turn-5',
    'planning',
    'five',
    'closed-row',
    'choice-banker',
    'choice-gravedigger',
    'choice-steward',
    'over',
  ])('hold every spot and every card of the sample %s', (name) => {
    const { view } = sample(name),
      mine = view.seats[view.you]?.castle ?? [],
      { rows, cols } = shape(mine, true),
      spots = [...view.mine.down, ...view.mine.offers.flatMap((o) => o.spots)];
    expect(spots.filter((s) => !rows.includes(s.row) || !cols.includes(s.col))).toEqual([]);
    for (const { castle: cards } of view.seats) {
      const still = shape(cards, false);
      expect(cards.filter((c) => !still.rows.includes(c.row) || !still.cols.includes(c.col))).toEqual([]);
      expect([still.rows.length, still.cols.length]).toEqual([3, 3]);
    }
  });
});

describe('how full a purse counts', () => {
  it('is half the points the server gives its card, two for each gold', () => {
    expect([0, 2, 10].map(purseFill)).toEqual([0, 1, 5]);
  });

  it('is never less than what lies on it, nor more than it holds, in any sample', () => {
    let seen = 0;
    for (const name of ['turn-4', 'turn-5', 'five', 'closed-row', 'choice-banker', 'choice-steward', 'over']) {
      const { view } = sample(name);
      view.seats[view.you]?.castle.forEach((placed, at) => {
        const card = placed.card === null ? undefined : CARDS[placed.card],
          points = view.mine.cards.find((c) => c.at === at)?.points;
        if (!card || card.purse === null || points === undefined) return;
        expect(purseFill(points)).toBeGreaterThanOrEqual(placed.purse ?? 0);
        expect(purseFill(points)).toBeLessThanOrEqual(card.purse);
        seen++;
      });
    }
    expect(seen).toBeGreaterThan(3);
  });

  it('holds for every card with a purse: none scores in another way', () => {
    expect(CARDS.filter((c) => c.purse !== null).map((c) => c.score.kind)).toEqual(Array(11).fill('purse'));
  });
});
