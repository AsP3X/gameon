/* The clock as a ring that empties: round the picture of another player while they have the move, and
   at the end of the foot while you do, with the last seconds in figures. The browser runs the ring
   (castle-table.css), as it does Skull King's; only the figures are counted here. */
import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { leftOf } from './clock';
import type { Deadline } from './clock';
import { amount } from './words';

type Style = CSSProperties & Record<`--${string}`, string | number>;
/** From here on the seconds are shown, and are told to who does not see the ring. */
export const LAST_MS = 15_000;

function Circle({ deadline }: { deadline: Deadline }) {
  // Read once: the browser runs it from there, and a later view of the same clock does not disturb it.
  const [style] = useState((): Style => {
    const left = leftOf(deadline);
    return {
      '--gone': Math.max(0, Math.round((1 - left / deadline.lengthMs) * 1000) / 10),
      '--left': `${Math.round(left)}ms`,
      '--ticks': Math.max(1, Math.ceil(left / 1000)),
      '--calm': `${Math.max(0, Math.round(left) - LAST_MS)}ms`,
    };
  });
  return (
    <svg className="ct-clock" viewBox="0 0 100 100" style={style} aria-hidden="true">
      <circle className="ct-ring-all" cx="50" cy="50" r="45.5" />
      <circle className="ct-ring-left" cx="50" cy="50" r="45.5" pathLength="100" />
    </svg>
  );
}
/** The server works the end out anew for every view, and it can lie a little beside the last. */
const SAME_MS = 1000;
/** The clock that runs already, as long as `deadline` is still the same one. */
function useClock(deadline: Deadline): Deadline {
  const [clock, setClock] = useState(deadline);
  if (clock.lengthMs === deadline.lengthMs && Math.abs(clock.at - deadline.at) < SAME_MS) return clock;
  setClock(deadline);
  return deadline;
}

/** The ring by itself. It fills what it stands in. */
export function Ring({ deadline }: { deadline: Deadline }) {
  const clock = useClock(deadline);
  return <Circle key={clock.at} deadline={clock} />;
}

function Counting({ deadline }: { deadline: Deadline }) {
  const [seconds, setSeconds] = useState<number | null>(null),
    [aloud, setAloud] = useState('');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const count = (): void => {
      const left = leftOf(deadline);
      if (left > LAST_MS) {
        timer = setTimeout(count, left - LAST_MS);
        return;
      }
      const now = Math.ceil(left / 1000);
      setSeconds(now);
      // Once, however often the figures change.
      setAloud((said) => said || (now ? `${amount(now, 'second')} left.` : ''));
      if (now) timer = setTimeout(count, left - (now - 1) * 1000);
    };
    // Not at once: a voice does not hear what was there when the page was drawn.
    timer = setTimeout(count, 0);
    return () => clearTimeout(timer);
  }, [deadline]);
  return (
    <>
      <span className="ct-seconds" aria-hidden="true">
        {seconds}
      </span>
      <span className="go-sr" role="status" data-aloud>
        {aloud}
      </span>
    </>
  );
}

/** Your own clock, for the end of the foot. */
export function OwnClock({ deadline }: { deadline: Deadline }) {
  const clock = useClock(deadline);
  return (
    <span className="ct-mine">
      <Ring deadline={clock} />
      <Counting key={clock.at} deadline={clock} />
    </span>
  );
}
