import { describe, expect, it } from 'vite-plus/test';
import type { View } from '../protocol/generated/castle';
import { sample } from './fake';
import { othersOf, yourTurn } from './turns';

/** A view at this turn, with `active` to move, at a table of `seats`. */
const at = (turn: number, active: number, you: number, seats = 4): View => {
  const { view } = sample('turn-4'),
    [seat] = view.seats;
  if (!seat) throw new Error('No seat');
  return { ...view, turn, active, you, turns: 9 * seats, seats: Array.from({ length: seats }, () => seat) };
};

describe('your turns', () => {
  it('are counted by the one you are at, or the next', () => {
    expect(yourTurn(at(12, 0, 0))).toEqual({ number: 4, of: 9, away: 0 });
    expect(yourTurn(at(11, 3, 0))).toEqual({ number: 4, of: 9, away: 1 });
    expect(yourTurn(at(13, 1, 0))).toEqual({ number: 5, of: 9, away: 3 });
    expect(yourTurn(at(0, 0, 0))).toEqual({ number: 1, of: 9, away: 0 });
    expect(yourTurn(at(0, 0, 3))).toEqual({ number: 1, of: 9, away: 3 });
    expect(yourTurn(at(8, 0, 1, 2))).toEqual({ number: 5, of: 9, away: 1 });
  });

  it('are over after your last, and the number stays', () => {
    expect(yourTurn(at(32, 0, 0))).toEqual({ number: 9, of: 9, away: 0 });
    expect(yourTurn(at(33, 1, 0))).toEqual({ number: 9, of: 9, away: null });
    expect(yourTurn(at(35, 3, 0))).toEqual({ number: 9, of: 9, away: null });
    expect(yourTurn(at(33, 1, 3))).toEqual({ number: 9, of: 9, away: 2 });
  });
});

describe('the others', () => {
  it('stand in the order they play in, from the one after you', () => {
    expect(othersOf(at(0, 0, 0))).toEqual([1, 2, 3]);
    expect(othersOf(at(0, 0, 2))).toEqual([3, 0, 1]);
    expect(othersOf(at(0, 0, 4, 5))).toEqual([0, 1, 2, 3]);
  });
});
