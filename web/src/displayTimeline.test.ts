import { describe, expect, it } from 'vite-plus/test';
import { rankMoves, timeline, place, ranks } from './displayTimeline';
import { publicBoard } from './tableview/display';
import { trkCreate } from './tableview/tracker';
import { prefs } from './tableview/state';
import type { DisplaySeat, DisplayBoard } from './protocol/generated';
describe('Spectator display', () => {
  it('keeps all tracker bids sealed and distinguishes unset and zero when the Kraken destroys the trick', () => {
    const t = trkCreate(['A', 'B', 'C'], { ...prefs.track, format: 'classic', kraken: true });
    const r = t.log[0];
    r.bids = [0, 0, 0];
    expect(publicBoard(t).seats.map((s) => s.bid)).toEqual([null, null, null]);
    t.phase = 'tricks';
    r.destroyed = 1;
    r.tricks = [0, null, null];
    expect(publicBoard(t).seats.map((s) => s.won)).toEqual([0, null, null]);
    r.tricks = [0, 0, 0];
    expect(publicBoard(t).seats[0].total).toEqual(0);
    expect(publicBoard(t, true).seats[0].total).toEqual(10);
    expect(r.done).toBe(false);
  });
  it('settles each displaced interval before the next focal player moves', () => {
    const seats = [150, 280, 180, 200].map((total, i): DisplaySeat => ({
      name: String(i),
      color: '#ff9600',
      bid: 1,
      won: 1,
      total,
      delta: total - (210 - i * 10),
      bonus: 0,
      streak: 0,
    }));
    const board: DisplayBoard = { seats, round: 5, rounds: 10, phase: 'result', dealer: 1, cards: 6, destroyed: 0 };
    expect(rankMoves(seats).map((x) => x.seat)).toEqual([1, 3, 2]);
    const start = 9600 + 1100;
    for (let i = 0; i < 3; i++) {
      const time = start + i * 1850;
      expect(timeline(board, time + 800).focus).toEqual([1, 3, 2][i]);
      expect(timeline(board, time + 1230).eased).toBe(1);
      expect(timeline(board, time + 1700).focus).toBe(-1);
      expect(timeline(board, time + 1849).move.to).toEqual(timeline(board, time + 1850).move?.from ?? ranks(seats));
    }
    seats[0].total = 280;
    expect(place(seats, 0)).toBe(1);
    expect(place(seats, 1)).toBe(1);
    expect(ranks(seats)).toEqual([0, 1, 3, 2]);
  });
});
