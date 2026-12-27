/* Sitting down at the castle game. The open games of the frame (src/gameon/Games.tsx) do it as the
   game's own home does, so this is no part of the code that is loaded with the game (pages.ts). The
   question it asks is: its look is in castle-home.css, and whoever shows it has the game's styles first. */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import type { Go } from '../gameon/Frame';
import { AT } from '../router/addresses';
import { Sound } from '../sound/sound';
import type { CastleClient, CastleState } from './client';
import type { Intent } from './wire';

/** What kind of seat this account has: at a game that runs, at one that is over, at a table that waits, or none. */
type Seat = 'solo' | 'online' | 'waiting' | 'over' | null;

function seatOf({ seated, home, lobby, view, table }: CastleState): Seat {
  // Newer than the last `castle.home`, which may still speak of a game that ran.
  if (seated === false) return null;
  if (view && table) return view.phase === 'over' ? 'over' : table.solo ? 'solo' : 'online';
  if (lobby) return 'waiting';
  return home?.running ? (home.running.solo ? 'solo' : 'online') : null;
}

/**
 * The question before a seat is given up. It takes the keyboard while it is up, on the answer that
 * loses nothing, and Escape is that answer. The page behind it has to be inert. It looks like the
 * table's own question (Leave.tsx), in the colours of the page's theme.
 */
export function SeatAsk(props: {
  title: string;
  text: string;
  keep: string;
  give: string;
  onKeep: () => void;
  onGive: () => void;
}) {
  const ids = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="ch-ask"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // A dialog this one stands in would close too.
        e.preventDefault();
        e.stopPropagation();
        props.onKeep();
      }}
    >
      <div className="ch-ask-box">
        <h2 id={`${ids}-title`}>{props.title}</h2>
        <p id={`${ids}-text`}>{props.text}</p>
        <button
          type="button"
          ref={keep}
          className="ch-ask-keep"
          onClick={() => {
            Sound.play('tap');
            props.onKeep();
          }}
        >
          {props.keep}
        </button>
        <button
          type="button"
          className="ch-ask-give"
          onClick={() => {
            Sound.play('tap');
            props.onGive();
          }}
        >
          {props.give}
        </button>
      </div>
    </div>
  );
}

const REFUSED: Record<string, string> = { NOT_FOUND: 'That table is gone.', LOBBY_FULL: 'That table is full.' };

/** Said after a refusal, when the old seat went before it: the player has neither now. */
const LOST: Record<NonNullable<Seat>, string> = {
  solo: ' Your old game is ended as well.',
  online: ' Your old seat is given up as well.',
  waiting: ' Your old seat is given up as well.',
  over: '',
};

export interface Sitting {
  /** Ask for a seat. When there is one already, the player is asked first what becomes of it. */
  take: (intent: Intent) => void;
  /** The server is being asked. What was pressed keeps the keyboard, so it is `aria-disabled` then. */
  busy: boolean;
  /** Why the last wish was refused. `gone` when its table went or filled up: a list that had it is old. */
  refused: { intent: Intent; text: string; gone: boolean } | null;
  /** Drop the refusal, and the question that was not answered: the player keeps the seat. */
  forget: () => void;
  /** The question, while it is up. What it stands over has to be inert. */
  ask: ReactNode;
}

/**
 * Sitting down at the castle game, from its home or from the open games: one account has one seat, so
 * the one there is has to be given up first, and not without a word. With the seat the page goes to
 * the table's address.
 */
export function useSitting(castle: CastleClient, go: Go): Sitting {
  const state = useSyncExternalStore(castle.subscribe, castle.getState),
    seat = seatOf(state);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Sitting['refused']>(null);
  /** The wish that waits for the player's answer about the seat they have. */
  const [asking, setAsking] = useState<Intent | null>(null);

  // Nothing follows a player who went to another page while the server was asked.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // The keyboard goes back to what was pressed when the question has its answer.
  const pressed = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (asking) return;
    pressed.current?.focus({ preventScroll: true });
    pressed.current = null;
  }, [asking]);

  /** `giveUp` is the seat that goes first, if there is one. */
  const sit = async (intent: Intent, giveUp: Seat): Promise<void> => {
    setBusy(true);
    setRefused(null);
    const left = giveUp !== null ? await castle.send({ t: 'castle.leave' }) : null;
    // A seat that is gone already is as good as given up.
    const r = left && !left.ok && left.code !== 'NOT_SEATED' ? left : await castle.send(intent);
    // Whoever opens a table or sits down at one is ready to play, as at Ocho.
    if (r.ok && intent.t !== 'castle.solo') void castle.send({ t: 'castle.ready', ready: true });
    setBusy(false);
    if (!r.ok) {
      const why = REFUSED[r.code] ?? r.message;
      setRefused({
        intent,
        text: left?.ok && giveUp !== null ? why + LOST[giveUp] : why,
        gone: Object.hasOwn(REFUSED, r.code),
      });
    } else if (here.current) go(AT.castleTable);
  };
  const take = (intent: Intent): void => {
    // Until the server has said whether there is a seat, nothing can be asked about it.
    if (busy || state.link !== 'online' || state.seated === null) return;
    Sound.play('tap');
    // The code of the table the player sits at leads back to it. Nothing is left for that.
    const own = seat === 'waiting' ? state.lobby?.code : seat === 'online' ? state.table?.code : null;
    if (intent.t === 'castle.join' && intent.code === own) {
      go(AT.castleTable);
      return;
    }
    // A game that is over has nothing left to lose: its seat is given up without a word.
    if (seat === null || seat === 'over') {
      void sit(intent, seat);
      return;
    }
    pressed.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking(intent);
  };

  const answer = {
    onKeep: () => setAsking(null),
    onGive: () => {
      setAsking(null);
      if (asking) void sit(asking, seat);
    },
  };
  const ask = !asking ? null : seat === 'solo' ? (
    <SeatAsk
      title="End the game you have running?"
      text="It ends without a result."
      keep="Keep it"
      give="End it"
      {...answer}
    />
  ) : seat === null ? (
    // It went while the question was up: there is nothing left to give for the new one.
    <SeatAsk
      title="Your seat is gone"
      text="You have nothing to give up any more."
      keep="Cancel"
      give="Go on"
      {...answer}
    />
  ) : seat === 'over' ? (
    <SeatAsk
      title="Your game is over"
      text="It ended just now. Give up your seat and you leave its result behind."
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  ) : (
    <SeatAsk
      title="You have a seat at a table"
      text={
        seat === 'waiting'
          ? 'You can sit at one table at a time.'
          : 'Give it up and a bot plays on for you, and you get no result.'
      }
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  );
  const forget = (): void => {
    setRefused(null);
    setAsking(null);
  };
  return { take, busy, refused, forget, ask };
}
