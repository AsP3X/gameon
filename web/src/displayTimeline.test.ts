import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';
import { awards, moments, acceptFrame, rankMoves, timeline, place, ranks } from './displayTimeline';
import { publicBoard } from './tableview/display';
import { trkCreate, trkNewRecord } from './tableview/tracker';
import { prefs } from './tableview/state';
import type { DisplaySeat, DisplayBoard } from './protocol/generated';
describe('Spectator display', () => {
  it('keeps the reveal through Next but drops obsolete points after a correction', () => {
    const t = trkCreate(['A', 'B', 'C'], { ...prefs.track, scoring: 'classic', format: 'classic' });
    t.phase = 'tricks';
    t.firstDealer = 2;
    const row = t.log[0];
    row.bids = [1, 0, 0];
    row.tricks = [1, 0, 0];
    const reveal = { board: publicBoard(t, true), ageMs: 200 };
    const scene = () =>
      moments(
        acceptFrame(
          undefined,
          {
            revision: 1,
            stale: false,
            board: publicBoard(t),
            reveal,
          },
          0,
        ),
        0,
      );
    expect(scene().sequence).toBeUndefined();
    row.done = true;
    t.cur++;
    t.log.push(trkNewRecord(3, 2));
    t.phase = 'bid';
    expect(scene().sequence).toBeDefined();
    row.tricks = [0, 1, 0];
    expect(scene().sequence).toBeUndefined();
    const board = publicBoard(t);
    expect(ranks(board.seats)).toEqual([2, 0, 1]);
    expect(board.dealer).toBe(0);
    expect(board.seats.map((s) => s.total)).toEqual([-10, -10, 10]);
  });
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

describe('Spectator moments', () => {
  const seats = [120, -240, -400, -100].map((total, i): DisplaySeat => ({
    total,
    name: String(i),
    color: '#ff9600',
    bid: 1,
    won: 1,
    delta: 20,
    bonus: 0,
    streak: 1,
    finalPlace: [4, 2, 3, 1][i],
  }));
  const board: DisplayBoard = { seats, phase: 'final', round: 5, rounds: 6, dealer: 0, cards: 1, destroyed: 0 };
  it('uses official places even when a forfeiting seat has the most points', () => {
    expect(ranks(seats)).toEqual([3, 1, 2, 0]);
    expect(place(seats, 0)).toBe(4);
    expect(place(seats, 3)).toBe(1);
    expect(rankMoves(seats).at(-1)?.to).toEqual([3, 1, 2, 0]);
    expect(awards(board, true)).toEqual([]);
    const sample = JSON.parse(
      readFileSync(new URL('../../fixtures/protocol/display-final.json', import.meta.url), 'utf8'),
    );
    expect(sample.snapshot.board.seats.map((p: DisplaySeat) => p.finalPlace)).toEqual([1, 2, 2]);
  });
  it('leaves first place empty when every seat forfeits, even with a clear score leader', () => {
    const rows = seats.map((seat) => ({ ...seat, finalPlace: 4 }));
    const order = ranks(rows);
    expect(order.map((i) => place(rows, i))).toEqual([4, 4, 4, 4]);
    expect(order.filter((i) => place(rows, i) === 1)).toEqual([]);
    expect(order.filter((i) => place(rows, i) <= 3)).toEqual([]);
  });
  it('reconstructs longest streak and comeback from checked history and suppresses tied awards', () => {
    const t = trkCreate(['A', 'B', 'C'], prefs.track);
    t.schedule = [1, 2, 3];
    t.cur = 2;
    t.phase = 'tricks';
    t.log = [1, 2, 3].map((n) => ({
      ...trkNewRecord(3, n),
      done: n !== 3,
      bids: [n, n !== 2 ? 1 : 0, 0],
      tricks: n === 1 ? [0, 1, 0] : [n, 0, 0],
    }));
    const b = publicBoard(t, true);
    expect(b.seats[0]).toMatchObject({ worstPlace: 3, longestStreak: 2 });
    expect(awards(b, true).map((a) => a.title)).toEqual(['Longest streak', 'Biggest comeback']);
    b.seats[2].longestStreak = 2;
    expect(awards(b, true).some((a) => a.title === 'Longest streak')).toBe(false);
  });
  it('resumes the final bidding clock, skips it in play, and does not replay on a late join', () => {
    const snap = {
      revision: 1,
      board: { ...board, phase: 'bidding' as const },
      reveal: null,
      stale: false,
      showdownAgeMs: 1800,
    };
    const at = acceptFrame(undefined, snap, 0);
    expect(moments(at, 100).showdown).toBe(true);
    const paused = acceptFrame(
      at,
      { ...snap, revision: 2, showdownAgeMs: 2000, board: { ...snap.board, scoreboard: [] } },
      200,
    );
    const resumed = acceptFrame(paused, { ...snap, revision: 3, showdownAgeMs: 2000 }, 18000);
    expect(moments(resumed, 18050).bidAge).toBe(2050);
    expect(moments(acceptFrame(undefined, { ...snap, showdownAgeMs: 10000 }, 0), 0).showdown).toBe(false);
    for (const phase of ['playing', 'provisional'] as const) {
      const active = acceptFrame(
        at,
        {
          ...snap,
          revision: 2,
          board: { ...board, phase },
          reveal: { board: { ...board, round: 4, phase: 'result' }, ageMs: 0 },
        },
        10,
      );
      for (let n = 0; n < 45000; n += 500)
        expect(moments(active, n)).toMatchObject({ showdown: false, highlight: false });
    }
  });
});
