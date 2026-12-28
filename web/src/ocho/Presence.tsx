/* Who is at Ocho's table and whom it waits for: the ring of the clock, the tag of a seat whose player
   is not simply there, and the two boxes over the table, when the connection is lost and before a
   match is left.

   All of it is shown and nothing more. The server keeps the time, decides who has lost a seat, and
   says it with `ocho.seats` (docs/ocho-protocol.md, "The clock" and "A player who is gone"). */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { OchoClient, RunningClock } from './client';
import type { SeatInfo, SeatStatus } from './wire';

type RingStyle = CSSProperties & Record<`--${string}`, string | number>;
/** The ring is red for the last five seconds, as Skull King's is. */
const HURRY_MS = 5000;
/** From here on your own seconds are shown in figures. */
const FIGURES_MS = 10_000;

const leftOf = (clock: RunningClock): number => Math.max(0, clock.ends - performance.now());

/** What a tag says. A player who is there has none, and neither has a bot that sat there from the start. */
const TAG: Partial<Record<SeatStatus, string>> = { offline: 'Offline', away: 'Away', out: 'Out', gone: 'Gone' };
export const tagOf = (seat: SeatInfo | undefined): string | null => (seat && TAG[seat.status]) ?? null;

/** How `online.css` colours each tag. */
const TAG_CLASS: Partial<Record<SeatStatus, string>> = { offline: 'off', away: 'away', out: 'out', gone: 'out' };

function Circle({ clock }: { clock: RunningClock }) {
  // Read once: the browser runs the ring from there (`.ring` in online.css).
  const [{ style, hurry }] = useState(() => {
    const left = Math.round(leftOf(clock));
    const made: RingStyle = {
      '--gone': Math.max(0, Math.round((1 - left / clock.of) * 1000) / 10),
      '--left': `${left}ms`,
      '--calm': `${Math.max(0, left - HURRY_MS)}ms`,
      '--ticks': Math.max(1, Math.ceil(left / 1000)),
    };
    return { style: made, hurry: left <= HURRY_MS };
  });
  return (
    <svg className="ring" viewBox="0 0 50 50" style={style} aria-hidden="true">
      <circle className="ring-track" cx="25" cy="25" r="23" />
      <circle className={hurry ? 'ring-left hurry' : 'ring-left'} cx="25" cy="25" r="23" pathLength="100" />
    </svg>
  );
}

/** A seat's picture, with the ring round it while the table waits for that seat, and its tag. */
export function Face({
  seat,
  clock,
  info,
  children,
}: {
  seat: number;
  clock: RunningClock | null;
  /** Leave it out where the tag stands somewhere else. */
  info?: SeatInfo;
  children: ReactNode;
}) {
  const mine = clock?.seat === seat ? clock : null;
  const tag = tagOf(info);
  return (
    <span className={mine ? 'oc-face oc-timed' : 'oc-face'}>
      {children}
      {mine && <Circle key={mine.ends} clock={mine} />}
      {info && tag && <span className={`presence ${TAG_CLASS[info.status] ?? 'out'}`}>{tag}</span>}
    </span>
  );
}

/** Your own seconds, once there are ten or fewer. */
export function useLastSeconds(clock: RunningClock | null): number | null {
  const [seen, setSeen] = useState<{ clock: RunningClock; seconds: number } | null>(null);
  useEffect(() => {
    if (!clock) return;
    let timer: ReturnType<typeof setTimeout>;
    const count = (): void => {
      const left = leftOf(clock);
      if (left > FIGURES_MS) {
        timer = setTimeout(count, left - FIGURES_MS);
        return;
      }
      const seconds = Math.ceil(left / 1000);
      setSeen({ clock, seconds });
      if (seconds > 0) timer = setTimeout(count, left - (seconds - 1) * 1000);
    };
    // Not at once: a voice does not hear what was there when the page was drawn.
    timer = setTimeout(count, 0);
    return () => clearTimeout(timer);
  }, [clock]);
  return seen && seen.clock === clock ? seen.seconds : null;
}

/** You missed two turns in a row with the page open. A word brings you back, and so does any move. */
export function AwayNote({ bots, busy, onBack }: { bots: boolean; busy: boolean; onBack: () => void }) {
  return (
    <div className="oc-away-note">
      <p role="status">{bots ? 'You are away. A bot plays your turns.' : 'You are away. Your turns are missed.'}</p>
      <button type="button" className="btn gold" disabled={busy} onClick={onBack}>
        I&rsquo;m back
      </button>
    </div>
  );
}

/** A question or a message over the table. What is behind it has to be inert. */
function Box({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div
      className="table-overlay"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="oc-ask-title"
      aria-describedby="oc-ask-text"
    >
      <div className="box">
        <h2 id="oc-ask-title">{title}</h2>
        <p id="oc-ask-text">{text}</p>
        {children}
      </div>
    </div>
  );
}

/** What the page knows of the match beside your own view of it. */
export interface Company {
  you: number;
  seats: SeatInfo[];
  /** The table has bots: one plays for whoever is gone. */
  bots: boolean;
  teams: boolean;
}

const LOSES = 'Miss two turns in a row and you lose your seat.';

/** The connection is gone while a match runs. What lies under it may be old. */
export function Lost({ company, onRetry }: { company: Company; onRetry: () => void }) {
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    action.current?.focus({ preventScroll: true });
  }, []);
  const { you, seats, bots } = company;
  // One person and otherwise bots since the deal: the server has no clock then, and plays nothing.
  const alone = seats.length > 0 && seats.every((seat, i) => i === you || seat.status === 'bot');
  const cost = alone
    ? 'It waits for you: no card is played while you are away.'
    : bots
      ? `A bot plays for you when your time runs out. ${LOSES}`
      : `Your turn is missed when your time runs out, and you draw. ${LOSES}`;
  return (
    <Box title="Connection lost" text={`Getting you back to the table. ${cost}`}>
      <button type="button" ref={action} className="btn ghost" onClick={onRetry}>
        Try now
      </button>
    </Box>
  );
}

/** What the match does without you. The server does it; the words are docs/ocho-protocol.md's "Leaving". */
function without({ you, seats, bots, teams }: Company): string {
  const others = seats.filter((seat, i) => i !== you && ['online', 'offline', 'away'].includes(seat.status));
  if (others.length === 0) return 'You are the only player at the table, so the match ends here.';
  if (bots) return 'A bot plays your cards to the end of the match. You can’t come back to it.';
  if (teams) return 'A team can’t play on with one. The match ends for everybody, and nobody wins.';
  if (others.length === 1) return `Then only ${others[0].name} is left. The match ends, and nobody wins.`;
  return 'The others play on without you. You can’t come back to this match.';
}

/**
 * The question before a match is given up. It takes the keyboard, on the answer that loses nothing,
 * and Escape is that answer. Once you are leaving there is no way back until the server has answered.
 */
export function LeaveMatch({ ocho, company, onStay }: { ocho: OchoClient; company: Company; onStay: () => void }) {
  const stay = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    stay.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    if (sending) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // Only the question goes: the colour card under it has Escape too.
      e.stopImmediatePropagation();
      onStay();
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, [sending, onStay]);
  const leave = async (): Promise<void> => {
    setSending(true);
    setRefused(null);
    const r = await ocho.send({ t: 'ocho.leave' });
    if (r.ok) {
      ocho.forget();
      return;
    }
    setSending(false);
    setRefused(r.message);
  };
  return (
    <Box title="Leave the match?" text={without(company)}>
      {refused && (
        <p className="alert" role="alert">
          {refused}
        </p>
      )}
      <button type="button" ref={stay} className="btn" aria-disabled={sending} onClick={() => !sending && onStay()}>
        Stay at the table
      </button>
      <button
        type="button"
        className="btn ghost oc-give-up"
        aria-disabled={sending}
        onClick={() => !sending && void leave()}
      >
        Leave the match
      </button>
    </Box>
  );
}
