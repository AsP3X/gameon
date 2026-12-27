/* What is known of your own moves, view after view. How it reads on the page is in States.test.tsx. */
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Happening } from '../protocol/generated/castle';
import { arrived } from './clock';
import { sample } from './fake';
import { accepted, cutOff, following, momentOf, NOTHING, refused, sending } from './own';
import type { Own, Seen } from './own';

beforeEach(() => {
  vi.spyOn(performance, 'now').mockReturnValue(1000);
});

const TAKE: Happening = {
  t: 'take',
  seat: 0,
  deck: 'village',
  slot: 0,
  up: false,
  card: null,
  row: 0,
  col: 1,
  paid: 0,
};
const KEY: Happening = { t: 'key', seat: 0, use: 'cards' };
/** A view of the table `id`: whose turn, and which, what is left on the clock, and what happened. */
function seen(turn: number, active: number, left: number | null, happened: Happening[] = [], id = 'one'): Seen {
  const { view, table } = sample('turn-4');
  Object.assign(view, { turn, active, happened });
  Object.assign(table, {
    id,
    solo: false,
    deadline: left === null ? null : { at: 5000 + left, now: 5000, lengthMs: 60_000 },
  });
  arrived(table);
  return { view, table };
}
const yours = seen(12, 0, 60_000),
  late = seen(12, 0, 100),
  theirs = seen(13, 1, 60_000, [TAKE]);
const sent = (from: Seen): Own => sending(NOTHING, from.view),
  answered = (from: Seen): Own => accepted(sent(from), momentOf(from.view));

describe('a move of yours in a view', () => {
  it('is yours once the server has said ok, and the server’s as long as it has not', () => {
    for (const from of [yours, late]) {
      expect(following(answered(from), from, theirs)).toEqual(NOTHING);
      expect(following(sent(from), from, theirs)).toEqual({ ...sent(from), forced: true });
    }
    // The answer to the one that came too late settles it, and changes nothing about the truth.
    const after = following(sent(late), late, theirs);
    expect(refused(after, momentOf(late.view))).toEqual({ ...NOTHING, forced: true });
  });

  it('is nobody’s time that ran out where there was no clock', () => {
    const still = seen(12, 0, null);
    expect(following(sent(still), still, theirs).forced).toBe(false);
  });

  it('is yours when the server spent a key for you, and then took your card after all', () => {
    const key = seen(12, 0, null, [KEY]);
    key.view.keyUses = [];
    const covered = following(sent(late), late, key);
    expect(covered.forced).toBe(true);
    // Your card is still on its way, also now that the turn has another moment.
    expect(following(accepted(covered, momentOf(late.view)), key, theirs)).toEqual(NOTHING);
  });
});

describe('a move that got lost', () => {
  const lost = following(cutOff(sent(yours), momentOf(yours.view)), yours, yours);

  it('stays lost in every view of the same moment, until you make one', () => {
    expect(lost).toEqual({ ...NOTHING, lost: true });
    const again = following(lost, yours, seen(12, 0, 50_000));
    expect(again.lost).toBe(true);
    expect(sending(again, yours.view).lost).toBe(false);
    expect(following(again, yours, theirs).lost).toBe(false);
    const key = seen(12, 0, 40_000, [KEY]);
    key.view.keyUses = [];
    expect(following(again, yours, key).lost).toBe(false);
  });
});

describe('another game', () => {
  const forced: Own = { ...NOTHING, forced: true };

  it('at another table has nothing of the last one, also at the same turn', () => {
    // The same with the same table, so that it is the table that makes the difference.
    expect(following(forced, theirs, seen(13, 1, 60_000)).forced).toBe(true);
    expect(following(forced, theirs, seen(13, 1, 60_000, [], 'two'))).toEqual(NOTHING);
    const unsure = cutOff(sent(yours), momentOf(yours.view));
    expect(following(unsure, yours, seen(12, 0, 60_000)).lost).toBe(true);
    expect(following(unsure, yours, seen(12, 0, 60_000, [], 'two'))).toEqual(NOTHING);
    expect(following(sent(yours), yours, seen(12, 0, 60_000)).sent).toBe(momentOf(yours.view));
    expect(following(sent(yours), yours, seen(12, 0, 60_000, [], 'two'))).toEqual(NOTHING);
  });

  it('at the same table has nothing of the last one: its turns begin anew', () => {
    const other: Happening = { ...KEY, seat: 1 };
    expect(following(forced, theirs, seen(14, 2, 60_000, [other])).forced).toBe(true);
    expect(following(forced, theirs, seen(2, 2, 60_000, [other]))).toEqual(NOTHING);
    expect(following(sent(yours), yours, seen(1, 1, 60_000, [other]))).toEqual(NOTHING);
  });

  it('has nothing of the last one when no view was there before', () => {
    expect(following(forced, null, seen(13, 1, 60_000))).toEqual(NOTHING);
  });
});
