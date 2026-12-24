import type { DisplayBoard, DisplaySeat, DisplaySnapshot } from './protocol/generated';

export function ranks(rows: DisplaySeat[], previous = false) {
  const score = (i: number) => rows[i].total - (previous ? rows[i].delta : 0);
  if (!previous && rows.every((s) => s.finalPlace != null))
    return rows.map((_, i) => i).sort((a, b) => place(rows, a) - place(rows, b) || a - b);
  return rows.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b);
}
export function place(rows: DisplaySeat[], seat: number) {
  return rows[seat].finalPlace ?? rows.filter((p) => p.total > rows[seat].total).length + 1;
}
// Insertion order keeps the placed prefix fixed. Only the displaced interval moves with the focal row.
export function rankMoves(rows: DisplaySeat[]) {
  const prior = ranks(rows, true),
    target = ranks(rows);
  const moves: { from: number[]; to: number[]; seat: number }[] = [];
  const current = prior.slice();
  target.forEach((seat, at) => {
    const index = current.indexOf(seat);
    if (index === at) return;
    const from = current.slice();
    current.splice(index, 1);
    current.splice(at, 0, seat);
    moves.push({ from, to: current.slice(), seat });
  });
  return moves;
}
export const seatTime = (count: number) => (count <= 4 ? 2400 : count <= 6 ? 1900 : 1600);
export const moveTime = 1850;
export const ramp = (x: number, duration: number) => Math.min(1, Math.max(0, x / duration));
export function timeline(board: DisplayBoard, age: number) {
  const duration = seatTime(board.seats.length);
  const seat = Math.floor(age / duration);
  const elapsed = age - board.seats.length * duration;
  const moves = rankMoves(board.seats);
  const index = Math.floor((elapsed - 1100) / moveTime);
  const move = moves[index];
  const at = elapsed - 1100 - index * moveTime;
  const progress = ramp(at - 370, 850);
  const eased = progress * progress * (3 - 2 * progress);
  return {
    seat,
    ms: age % duration,
    elapsed,
    move,
    focus: move && at < 1560 ? move.seat : -1,
    eased,
    after: elapsed - (1100 + moves.length * moveTime + 2300),
    done: elapsed >= 1100 + moves.length * moveTime + 2300,
  };
}

export type Frame = { snapshot: DisplaySnapshot; origin: number; received: number; bidding?: number };
/** Respect the server pause for late joins, but never repeat a part already shown
 * while a host sheet change was in flight. */
export function acceptFrame(prev: Frame | undefined, snapshot: DisplaySnapshot, received: number): Frame {
  if (prev && prev.snapshot.revision >= snapshot.revision) return prev;
  const age = snapshot.reveal?.ageMs ?? 0;
  const same = prev && snapshot.reveal && prev.snapshot.reveal?.board.round === snapshot.reveal.board.round;
  const shown = same ? (prev.snapshot.board.scoreboard ? prev.received : received) - prev.origin : 0;
  const previousBid =
    prev?.bidding != null && prev.snapshot.board.round === snapshot.board.round
      ? (prev.snapshot.board.scoreboard ? prev.received : received) - prev.bidding
      : 0;
  const bidding = snapshot.showdownAgeMs == null ? undefined : received - Math.max(previousBid, snapshot.showdownAgeMs);
  return { snapshot, received, origin: received - Math.max(shown, age), bidding };
}

export type Award = { seat: number; title: string; value: string; detail: string };
const ordinal = (n: number) => n + (['', 'st', 'nd', 'rd'][n] ?? 'th');
// Suppress ambiguous superlatives instead of breaking award ties by seat order.
export function awards(board: DisplayBoard, match = false) {
  const rows = board.seats,
    list: Award[] = [];
  const unique = (values: (number | undefined)[], min: number, add: (seat: number, n: number) => void) => {
    if (values.some((v) => v == null)) return;
    const peak = Math.max(...values.map((v) => v ?? 0));
    if (peak >= min && values.lastIndexOf(peak) === values.indexOf(peak)) add(values.indexOf(peak), peak);
  };
  const prior = rows.map((s) =>
    match ? s.worstPlace : 1 + rows.filter((p) => p.total - p.delta > s.total - s.delta).length,
  );
  const comeback = () =>
    unique(
      prior.map((p, i) => (p == null ? undefined : p - place(rows, i))),
      1,
      (seat, n) => {
        list.push({
          seat,
          title: 'Biggest comeback',
          value: 'Up ' + n + (n === 1 ? ' place' : ' places'),
          detail: ordinal(prior[seat] ?? 0) + ' to ' + ordinal(place(rows, seat)),
        });
      },
    );
  if (match) {
    unique(
      rows.map((s) => s.longestStreak),
      2,
      (seat, n) => list.push({ seat, title: 'Longest streak', value: n + ' exact bids', detail: 'In a row' }),
    );
    comeback();
  } else {
    comeback();
    const best = rows
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => p.bid != null && p.bid === p.won)
      .sort((a, b) => b.p.streak - a.p.streak || b.p.delta - a.p.delta)[0];
    if (best)
      list.push({
        seat: best.i,
        title: 'Perfect bid',
        value: best.p.bid + ' bid, ' + best.p.won + ' won',
        detail: best.p.streak > 1 ? best.p.streak + ' in a row' : 'Round ' + (board.round + 1),
      });
    unique(
      rows.map((p) => p.bonus),
      1,
      (seat, n) => list.push({ seat, title: 'Highest bonus', value: '+' + n + ' points', detail: 'On top of the bid' }),
    );
  }
  return list;
}

export const highlightMs = 2800,
  showdownMs = 7200;
export function moments(frame: Frame, now: number) {
  const { board, reveal: frozen } = frame.snapshot;
  // Next keeps the previous reveal alive. A saved correction can invalidate its
  // standings, and Fix something can withdraw the current result altogether.
  const withdrawn = board.phase === 'provisional' || board.phase === 'bidding';
  const reveal =
    frozen &&
    (frozen.board.round === board.round
      ? !withdrawn
      : frozen.board.round + 1 === board.round &&
        board.seats.every((s, i) => s.total - s.delta === frozen.board.seats[i]?.total))
      ? frozen
      : undefined;
  const age = Math.max(0, now - frame.origin);
  const sequence = reveal && timeline(reveal.board, age);
  const active = board.phase === 'playing' || board.phase === 'provisional';
  const cards = reveal && reveal.board.round + 1 < reveal.board.rounds ? awards(reveal.board) : [];
  const after = sequence?.after ?? Infinity;
  const highlight = !active && after >= 0 && after < cards.length * highlightMs;
  // If the previous standings ran into bidding, start only while bids remain sealed.
  const bidAge = Math.min(frame.bidding == null ? -1 : now - frame.bidding, after - cards.length * highlightMs);
  const showdown =
    board.phase === 'bidding' &&
    board.rounds > 1 &&
    board.round + 1 === board.rounds &&
    bidAge >= 0 &&
    bidAge < showdownMs;
  const ceremony = board.phase === 'final' && after >= 0;
  const ticking = (!!sequence && !sequence.done) || highlight || showdown || (ceremony && after < 10600);
  return { sequence, cards, after, highlight, showdown, bidAge, ceremony, ticking };
}
