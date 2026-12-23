import type { DisplayBoard, DisplaySeat, DisplaySnapshot } from './protocol/generated';

export function ranks(rows: DisplaySeat[], previous = false) {
  const score = (i: number) => rows[i].total - (previous ? rows[i].delta : 0);
  return rows.map((_, i) => i).sort((a, b) => score(b) - score(a) || a - b);
}
export function place(rows: DisplaySeat[], seat: number) {
  return rows.filter((p) => p.total > rows[seat].total).length + 1;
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
    done: elapsed >= 1100 + moves.length * moveTime + 2300,
  };
}

export type Frame = { snapshot: DisplaySnapshot; origin: number; received: number };
/** Respect the server pause for late joins, but never repeat a part already shown
 * while a host sheet change was in flight. */
export function acceptFrame(prev: Frame | undefined, snapshot: DisplaySnapshot, received: number): Frame {
  if (prev && prev.snapshot.revision >= snapshot.revision) return prev;
  const age = snapshot.reveal?.ageMs ?? 0;
  const same = prev && snapshot.reveal && prev.snapshot.reveal?.board.round === snapshot.reveal.board.round;
  const shown = same ? (prev.snapshot.board.scoreboard ? prev.received : received) - prev.origin : 0;
  return { snapshot, received, origin: received - Math.max(shown, age) };
}
