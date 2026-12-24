import { Rules, type TableView } from '../game';
import type { DisplayBoard, DisplaySeat, TableColor, DisplayRequest, DisplayReply } from '../protocol/generated';
import type { TrackerState } from './state';
import { dealerAt } from './dealer';

export const shareButton =
  '<button class="icon-btn share-display" data-act="shareDisplay" aria-label="Share display"><svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="3"/><path d="M8 21h8M12 17v4M12 13V7m-3 3 3-3 3 3"/></svg></button>';

const colors: readonly TableColor[] = [
  '#1cb0f6',
  '#ff9600',
  '#ce82ff',
  '#ff4b4b',
  '#58cc02',
  '#e5a400',
  '#2b70c9',
  '#ff5fbf',
];
export function publicBoard(source: TrackerState | TableView, checked = false, mirror = false): DisplayBoard {
  const tracker = 'cur' in source ? source : null;
  const view = 'round' in source ? source : null;
  const round = tracker?.cur ?? view?.round ?? 0;
  const record = source.log[round];
  const sealed = tracker ? tracker.phase === 'bid' : view?.phase === 'bidding' || record.bids.some((b) => b == null);
  const result = record.done || checked;
  const rounds = tracker?.schedule.length ?? view?.rounds ?? source.log.length;
  const phase = result
    ? round + 1 === rounds
      ? 'final'
      : 'result'
    : sealed
      ? 'bidding'
      : tracker
        ? 'provisional'
        : 'playing';
  const scored = source.log.slice(0, round + (result ? 1 : 0));
  // Compute final awards from the confirmed log, never from how long a TV was connected.
  const running = source.seats.map(() => 0);
  const worst = running.slice();
  if (phase === 'final') {
    for (const row of scored.slice(0, -1)) {
      if (!row.done) break;
      running.forEach((_, i) => {
        running[i] += Rules.scoreSeat(source.cfg, row, i)?.total ?? 0;
      });
      running.forEach((score, i) => {
        worst[i] = Math.max(worst[i], 1 + running.filter((n) => n > score).length);
      });
    }
  }
  const complete =
    phase === 'final' && scored.length === rounds && scored.every((row) => row.done || (row === record && checked));
  const seats = source.seats.map((s, i): DisplaySeat => {
    let total = 0,
      delta = 0,
      bonus = 0,
      longestStreak = 0,
      streak = 0;
    for (const row of scored) {
      const score = Rules.scoreSeat(source.cfg, row, i);
      if (!score) continue;
      total += score.total;
      streak = score.hit ? streak + 1 : 0;
      longestStreak = Math.max(longestStreak, streak);
      if (row === record) {
        delta = score.total;
        bonus = score.bonus;
      }
    }
    return {
      name: s.name,
      color: colors.find((c) => c === s.color.toLowerCase()) ?? colors[i % colors.length],
      bid: sealed ? null : record.bids[i],
      won: sealed ? null : tracker || result ? record.tricks[i] : (view?.won[i] ?? null),
      total,
      delta,
      bonus,
      streak,
      ...(complete && { longestStreak, ...(worst[i] && { worstPlace: worst[i] }) }),
    };
  });
  // The sheet contains only settled rounds. Never serialize a tracker record or an edit in progress.
  const scoreboard =
    tracker &&
    mirror &&
    (tracker.edit === null || tracker.draft) &&
    tracker.log.every((row) => !row.done || tracker.seats.every((_, i) => row.bids[i] != null && row.tricks[i] != null))
      ? tracker.log
          .filter((r) => r.done)
          .map((row, r) => ({
            cards: row.cards,
            dealer: dealerAt(tracker, r),
            cells: tracker.seats.map((_, i) => {
              const score = Rules.scoreSeat(tracker.cfg, row, i);
              return {
                bid: row.bids[i]!,
                won: row.tricks[i]!,
                points: score!.total,
                bonus: score!.bonus,
                wager: score!.wager,
              };
            }),
          }))
      : undefined;
  return {
    ...(scoreboard && { scoreboard }),
    round,
    rounds,
    phase,
    cards: record.cards,
    dealer: tracker ? dealerAt(tracker, round) : (view?.dealer ?? 0),
    destroyed: sealed ? 0 : record.destroyed,
    seats,
  };
}

export class DisplayError extends Error {
  constructor(readonly status: number) {
    super('Display unavailable');
  }
}
export async function displayRequest(request: DisplayRequest): Promise<DisplayReply> {
  const result = await fetch('/api/v1/lobbies/display', {
    method: 'POST',
    credentials: request.op === 'open' ? 'same-origin' : 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(6000),
    keepalive: request.op === 'revoke',
  });
  if (!result.ok) throw new DisplayError(result.status);
  return result.json() as Promise<DisplayReply>;
}
