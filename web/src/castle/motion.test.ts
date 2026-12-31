/* What moves after a move, in which order and for how long, and the rows as they stand until the motion
   has come to them. What the browser is told to do with it is tested on the table (Moving.test.tsx). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Happening } from '../protocol/generated/castle';
import { sample } from './fake';
import { scenes, standing } from './motion';
import type { Scene } from './motion';

/** Whether the player has asked for less motion. */
let still = false;
beforeEach(() => {
  still = false;
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media.includes('reduce') && still }));
});
afterEach(() => vi.unstubAllGlobals());

const take: Happening = {
  t: 'take',
  seat: 2,
  deck: 'village',
  slot: 1,
  up: true,
  card: 40,
  row: 1,
  col: 0,
  paid: 2,
};
const gain: Happening = { t: 'gain', seat: 2, gold: 3, keys: 0, whose: 2, from: [0, 1] };
const keys: Happening = { t: 'gain', seat: 0, gold: 0, keys: 1, whose: 2, from: [2] };
const purse: Happening = { t: 'purse', seat: 2, at: 0, gold: 2 };
const messenger: Happening = { t: 'messenger', to: 'castle' };
const fill: Happening = { t: 'fill', deck: 'village', slot: 2, card: 66 };
const times = (list: Scene[]): [string, number, number][] => list.map(({ t, at, ms }) => [t, at, ms]);

describe('the scenes of a move', () => {
  it('are the card, the gains, the walk and then the rows, one after the other', () => {
    const all = scenes([take, gain, keys, purse, messenger, fill]);
    expect(times(all)).toEqual([
      ['card', 0, 420],
      ['gains', 420, 300],
      ['messenger', 720, 400],
      ['rows', 1120, 300],
    ]);
    expect(all[0]).toMatchObject({ seat: 2, row: 1, col: 0, up: true });
    // From the cards that earned them, both at once.
    expect(all[1]).toMatchObject({ gains: [gain, keys] });
    expect(all[2]).toMatchObject({ to: 'castle' });
  });

  it('bring the keys home that are left on cards, from each of them', () => {
    const all = scenes([take, { t: 'keys', seat: 1, from: [0, 4] }]);
    expect(all[1]).toMatchObject({
      t: 'gains',
      gains: [{ t: 'gain', seat: 1, gold: 0, keys: 2, whose: 1, from: [0, 4] }],
    });
  });

  it('leave out what the move did not do, and wait for nothing', () => {
    expect(times(scenes([take, fill]))).toEqual([
      ['card', 0, 420],
      ['rows', 420, 300],
    ]);
    // The gold on a purse is a number on a card: nothing flies, and nothing waits for it.
    expect(times(scenes([take, purse, fill]))).toEqual(times(scenes([take, fill])));
    // A decision, and a key for the Messenger.
    expect(times(scenes([gain, fill]))).toEqual([
      ['gains', 0, 300],
      ['rows', 300, 300],
    ]);
    expect(times(scenes([{ t: 'key', seat: 1, use: 'move' }, messenger]))).toEqual([
      ['messenger', 0, 400],
      ['rows', 400, 300],
    ]);
    expect(times(scenes([{ t: 'closed', deck: 'castle' }]))).toEqual([['rows', 0, 300]]);
  });

  it('are none when no move was behind the view, and none at all with reduced motion', () => {
    expect(scenes([])).toEqual([]);
    still = true;
    expect(scenes([take, gain, messenger, fill])).toEqual([]);
  });
});

describe('the rows until the motion has come to them', () => {
  /** The rows of a sample, and the next view after `change`, with what it says happened. */
  function after(happened: Happening[], change: (rows: ReturnType<typeof sample>['view']['rows']) => void) {
    const before = sample('turn-4').view,
      next = structuredClone(before);
    change(next.rows);
    next.happened = happened;
    for (const h of happened) if (h.t === 'messenger') next.messenger = h.to;
    return { before, next };
  }

  it('are those of before, with a gap where the card lay', () => {
    const { before, next } = after([{ ...take, slot: 1 }, fill], (rows) => {
      rows.village.cards.splice(1, 1);
      rows.village.cards.push(66);
    });
    expect(standing(before, next)).toEqual({
      rows: before.rows,
      messenger: before.messenger,
      gone: before.rows.village.cards[1],
    });
  });

  it('keep his picture where it stood', () => {
    const { before, next } = after([{ t: 'key', seat: 0, use: 'move' }, messenger], () => undefined);
    expect(before.messenger).toBe('village');
    expect(standing(before, next)).toEqual({ rows: before.rows, messenger: 'village', gone: null });
  });

  it('are not kept when a view was missed: the steps do not lead from there to here', () => {
    const { before, next } = after([{ ...take, slot: 1 }, fill], (rows) => {
      rows.village.cards = [66, 67, 68];
    });
    expect(standing(before, next)).toBeNull();
    const quiet = after([], () => undefined);
    expect(standing(quiet.before, quiet.next)).toBeNull();
  });
});
