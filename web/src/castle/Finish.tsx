/* The end of a game: the count, and then the result. One clock drives it, the time since the count
   began (countSteps.ts), and everything on screen follows from that one number. Skipping sets it to
   the end; a hidden page finds on return how far it has got; and leaving the page stops nothing that
   could come back, because nothing is waiting for a later step. */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Sound } from '../sound/sound';
import { confetti } from '../tableview';
import type { CastleClient, CastleState } from './client';
import { Count } from './Count';
import { STILL, useMedia } from './Counted';
import { CASTLE_MS, countSteps, momentAt } from './countSteps';
import type { CountStep } from './countSteps';
import { Result } from './Result';

/**
 * The last game that ended here. It is kept beside the component: whoever looks elsewhere and comes back
 * is further along, not at the start.
 */
interface Ended {
  game: string;
  /** When the count began, on the page's clock; -Infinity once it was skipped, or where there was none. */
  from: number;
  /** The player saw it end, and the end of the count has not been marked yet. */
  unmarked: boolean;
}
let last: Ended | null = null;

function ended(view: View, table: TableInfo): Ended {
  // Not the view: another one may follow, when somebody leaves. The count is the game's, once.
  const game = `${table.id} ${JSON.stringify(view.count)}`;
  if (last?.game === game) return last;
  // Only the move that ended the game has something behind it. Without one the player comes back to a
  // game that was over before, and has the result.
  const live = view.happened.length > 0;
  last = { game, from: live ? performance.now() : -Infinity, unmarked: live };
  return last;
}

interface Ending {
  view: View;
  table: TableInfo;
  /** The table waits for its next game already. The way on to the waiting room, when the player wants it. */
  onWaiting?: () => void;
}

/**
 * The game that is over, for as long as its end is to be seen: until the server says anything else about
 * the seat. But when another player wants to play again, everybody is sent the waiting room at once: who
 * is still at the count (`up`) sees it to the end, and goes on from the result.
 */
export function useEnding({ view, table, lobby }: CastleState, up: boolean): Ending | null {
  const [kept, setKept] = useState<{ view: View; table: TableInfo; waits: boolean } | null>(null);
  let now = kept;
  if (view && table) {
    // Its count begins now, also when the player looks at the rules.
    if (view.phase === 'over') ended(view, table);
    if (view.phase !== 'over') now = null;
    else if (kept?.view !== view) now = { view, table, waits: false };
  } else if (!lobby || !up) now = null;
  else if (kept && !kept.waits)
    now =
      performance.now() - ended(kept.view, kept.table).from < CASTLE_MS * (kept.view.count?.order.length ?? 0)
        ? { ...kept, waits: true }
        : null;
  if (now !== kept) setKept(now);
  if (!now) return null;
  return { view: now.view, table: now.table, onWaiting: now.waits ? () => setKept(null) : undefined };
}

/** What a step of the count sounds like. The sums themselves are silent. */
function soundOf(step: CountStep | undefined, before: CountStep | undefined): void {
  if (!step) return;
  const gave = step.total - (before?.seat === step.seat ? before.total : 0);
  if (step.scores === 'purses') {
    if (step.ringed.length) Sound.play('coins');
  } else if (step.scores === 'keys') {
    if (gave) Sound.play('key');
  } else if (step.scores === 'castle') Sound.play('chime');
  else if (gave) Sound.play('tick', Math.min(9, Math.ceil(gave / 2)));
}

export interface FinishProps extends Ending {
  send: CastleClient['send'];
  /** There is no connection for now. */
  offline?: boolean;
  onLeave: () => void;
}

export function Finish({ view, table, send, offline = false, onLeave, onWaiting }: FinishProps) {
  const still = useMedia(STILL);
  const [game] = useState(() => ended(view, table));
  // The view the game ended with. Another one may follow it: the count is the same.
  const [first] = useState(view);
  const [from, setFrom] = useState(game.from);
  const steps = useMemo(() => countSteps(first, still), [first, still]);
  const [now, setNow] = useState(() => momentAt(steps, performance.now() - from));
  const over = now.at >= steps.length;

  useEffect(() => {
    if (over) return;
    let frame = 0;
    const draw = (): void => {
      const next = momentAt(steps, performance.now() - from);
      // Most frames change nothing: the same moment is the same picture.
      setNow((last) => (last.at === next.at && last.shown === next.shown ? last : next));
      if (next.at < steps.length) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [steps, from, over]);

  // Every step sounds when it is on screen, by the same clock. One that is passed over never is.
  const heard = useRef(-1);
  useEffect(() => {
    if (heard.current === now.at) return;
    heard.current = now.at;
    if (now.at < steps.length) soundOf(steps[now.at], steps[now.at - 1]);
  }, [now.at, steps]);

  // The winner is celebrated on everybody's page, as at Skull King.
  useEffect(() => {
    if (!over || !game.unmarked) return;
    game.unmarked = false;
    Sound.play('fanfare');
    if (!still) confetti();
  }, [over, still, game]);

  if (over)
    return (
      <Result
        view={view}
        table={table}
        send={send}
        live={game.unmarked}
        offline={offline}
        onLeave={onLeave}
        onWaiting={onWaiting}
      />
    );
  return (
    <Count
      view={first}
      table={table}
      steps={steps}
      at={now.at}
      shown={now.shown}
      onSkip={() => {
        game.from = -Infinity;
        setFrom(-Infinity);
        setNow(momentAt(steps, Infinity));
      }}
    />
  );
}
