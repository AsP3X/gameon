/* The end of a game: the count, and then the result. One clock drives it, the time since the count
   began (countSteps.ts), and everything on screen follows from that one number. Skipping sets it to
   the end; a hidden page finds on return how far it has got; and leaving the page stops nothing that
   could come back, because nothing is waiting for a later step. */
import { useEffect, useMemo, useState } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { confetti } from '../tableview';
import type { CastleClient } from './client';
import { Count } from './Count';
import { STILL, useMedia } from './Counted';
import { countSteps, momentAt } from './countSteps';
import { Result } from './Result';

/**
 * When the count of a finished game began, on the page's clock; -Infinity once it was skipped. It is
 * kept beside the component: whoever looks elsewhere and comes back is further along, not at the start.
 */
const began = new WeakMap<View, number>();
/** The games a winner has been cheered for. */
const cheered = new WeakSet<View>();

function start(view: View): number {
  // Only the move that ended the game has something behind it. Without one the player comes back to
  // a game that was over before, and has the result.
  const at = began.get(view) ?? (view.happened.length ? performance.now() : -Infinity);
  began.set(view, at);
  return at;
}

export function Finish(p: { view: View; table: TableInfo; send: CastleClient['send']; onLeave: () => void }) {
  const { view, table, send, onLeave } = p;
  const still = useMedia(STILL);
  // The view the game ended with. Another one may follow it, when somebody leaves: the count is the same.
  const [ended] = useState(view);
  const [live] = useState(() => view.happened.length > 0);
  const [from, setFrom] = useState(() => start(view));
  const steps = useMemo(() => countSteps(ended, still), [ended, still]);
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

  const won = ended.count?.castles[ended.you]?.place === 1;
  useEffect(() => {
    if (!over || !live || !won || still || cheered.has(ended)) return;
    cheered.add(ended);
    confetti();
  }, [over, live, won, still, ended]);

  if (over) return <Result view={view} table={table} send={send} onLeave={onLeave} />;
  return (
    <Count
      view={ended}
      table={table}
      steps={steps}
      at={now.at}
      shown={now.shown}
      onSkip={() => {
        began.set(ended, -Infinity);
        setFrom(-Infinity);
        setNow(momentAt(steps, Infinity));
      }}
    />
  );
}
