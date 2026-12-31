/* What is known of your own moves, view after view. How it reads on the page is in States.test.tsx. */
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Happening } from '../protocol/generated/castle';
import { arrived } from './clock';
import { sample } from './fake';
import { accepted, cutOff, endsTurn, following, momentOf, NOTHING, onItsWay, refused, sending } from './own';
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

describe('a padlock', () => {
  /** Your turn with these many padlocks to use, before your card or after it. */
  function locks(phase: 'turn' | 'padlock', left: number, happened: Happening[] = []): Seen {
    const { view, table } = sample('padlock-end');
    Object.assign(view, { phase, happened });
    view.padlocks.length = left;
    Object.assign(table, { deadline: { at: 65_000, now: 5000, lengthMs: 60_000 } });
    arrived(table);
    return { view, table };
  }
  const USED: Happening = { t: 'unlock', seat: 0, at: 1, beside: null };

  it('that you have used is no longer on its way with the view that has it, though the turn goes on', () => {
    const before = locks('turn', 3),
      after = locks('turn', 0, [USED]);
    expect(momentOf(before.view)).not.toBe(momentOf(after.view));
    expect(following(answered(before), before, after)).toEqual(NOTHING);
  });

  it('ends your turn or not: only the end of it is a moment of its own', () => {
    expect(endsTurn(locks('turn', 3).view)).toBe(false);
    expect(endsTurn(locks('padlock', 3).view)).toBe(true);
    expect(endsTurn({ ...locks('padlock', 0).view, active: 1 })).toBe(false);
  });

  it('left unused by the table when your time ran out is the table’s word, not yours', () => {
    const was = locks('padlock', 3),
      next = seen(21, 1, 60_000, [{ t: 'endTurn', seat: 0 }]);
    Object.assign(next.table, { id: was.table.id });
    expect(following(answered(was), was, next).forced).toBe(false);
    Object.assign(was.table, { deadline: { at: 5100, now: 5000, lengthMs: 30_000 } });
    arrived(was.table);
    expect(following(NOTHING, was, next).forced).toBe(true);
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

describe('where your last gold goes', () => {
  /** After the last turn: you and two others still have to say it. */
  function placing(left: number | null, seats: number[], happened: Happening[] = []): Seen {
    const { view, table } = sample('purses');
    Object.assign(view, { happened, active: seats[0], leftover: { seats, purses: null } });
    if (seats.includes(0)) view.leftover = { seats, purses: [{ at: 2, room: 3, gives: [{ at: 2, points: 2 }] }] };
    Object.assign(table, { deadline: left === null ? null : { at: 5000 + left, now: 5000, lengthMs: 30_000 } });
    arrived(table);
    return { view, table };
  }
  const STOW: Happening = { t: 'stow', seat: 0, gold: 3, left: 0 };

  it('is still on its way when another one was first, and is over with the view that has it', () => {
    const was = placing(20_000, [0, 1, 3]),
      other = placing(15_000, [0, 3], [{ t: 'stow', seat: 1, gold: 1, left: 0 }]);
    const after = following(sent(was), was, other);
    expect(onItsWay(after, other.view)).toBe(true);
    const own = placing(14_000, [3], [STOW]),
      done = following(accepted(after, momentOf(was.view)), other, own);
    expect(done).toEqual(NOTHING);
    expect(onItsWay(done, own.view)).toBe(false);
  });

  it('was said by the table when your time ran out, and not when somebody else’s did', () => {
    const late = placing(100, [0, 3]);
    expect(following(NOTHING, late, placing(null, [3], [STOW])).forced).toBe(true);
    expect(following(NOTHING, late, placing(null, [0], [{ ...STOW, seat: 3 }])).forced).toBe(false);
  });

  it('got lost with the connection only if the table still waits for it', () => {
    const was = placing(20_000, [0, 3]),
      cut = cutOff(sent(was), momentOf(was.view));
    expect(following(cut, was, was).lost).toBe(true);
    expect(following(cut, was, placing(10_000, [3])).lost).toBe(false);
  });
});
