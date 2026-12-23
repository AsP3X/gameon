import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { acceptFrame, rankMoves, timeline, place, ranks } from './displayTimeline';
import { publicBoard } from './tableview/display';
import { trkCreate, trkNewRecord } from './tableview/tracker';
import { prefs } from './tableview/state';
import type { DisplaySeat, DisplayBoard } from './protocol/generated';
describe('Spectator display', () => {
  it('only exposes settled score cells while the tracker sheet is open', () => {
    const t = trkCreate(['A', 'B', 'C'], { ...prefs.track, format: 'classic' });
    const row = t.log[0];
    row.bids = [1, 0, 0];
    row.tricks = [1, 0, 0];
    t.firstDealer = 2;
    expect(publicBoard(t, false, true).scoreboard).toEqual([]);
    t.phase = 'tricks';
    row.done = true;
    expect(publicBoard(t).scoreboard).toBeUndefined();
    expect(publicBoard(t, false, true).scoreboard).toEqual([
      {
        cards: 1,
        dealer: 2,
        cells: [
          { bid: 1, won: 1, points: 20, bonus: 0, wager: 0 },
          { bid: 0, won: 0, points: 10, bonus: 0, wager: 0 },
          { bid: 0, won: 0, points: 10, bonus: 0, wager: 0 },
        ],
      },
    ]);
    t.cur = 1;
    t.phase = 'bid';
    t.log.push(trkNewRecord(3, 2));
    const expected = JSON.parse(
      readFileSync(new URL('../../fixtures/protocol/display-scoreboard.json', import.meta.url), 'utf8'),
    );
    expect({ op: 'local', board: publicBoard(t, false, true) }).toEqual(expected);
    t.edit = 0;
    expect(publicBoard(t, false, true).scoreboard).toBeUndefined();
  });
  it('resumes without rewinding to an earlier player or reopening on delayed snapshots', () => {
    const board = publicBoard(trkCreate(['A', 'B', 'C'], prefs.track));
    const snapshot = { board, revision: 1, stale: false, reveal: { board, ageMs: 2100 } };
    const first = acceptFrame(undefined, snapshot, 0);
    const opened = { ...snapshot, revision: 2, board: { ...board, scoreboard: [] }, reveal: { board, ageMs: 2250 } };
    const pause = acceptFrame(first, opened, 600);
    const resume = acceptFrame(pause, { ...snapshot, revision: 3, reveal: { board, ageMs: 2400 } }, 8000);
    expect(8000 - resume.origin).toBe(2700);
    expect(acceptFrame(resume, opened, 9000)).toBe(resume);
    expect(acceptFrame(undefined, opened, 5000).origin).toBe(2750);
  });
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
