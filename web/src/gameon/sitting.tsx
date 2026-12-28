/* Sitting down at a game that has a home of its own (GameHome.tsx). One account has one seat at each game, so
   the one there is has to be given up before another is taken, and not without a word: the question is the same
   at every game. What a seat is, how it is asked for and how it is left are the game's: src/ocho/sitting.ts and
   src/castle/sitting.ts. */
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Sound } from '../sound/sound';
import type { SoundName } from '../sound/sound';
import type { Go } from './Frame';

/**
 * What kind of seat this account has: at a game against bots alone, at one with others, at one that is over,
 * at a table that waits, or none.
 */
export type Seat = 'solo' | 'online' | 'waiting' | 'over' | null;

/** What a game's server answers. */
export type Answer = { ok: true } | { ok: false; code: string; message: string };

export interface AskProps {
  title: string;
  text: string;
  keep: string;
  give: string;
  /** What is heard when something is given up. */
  sound?: SoundName;
  onKeep: () => void;
  onGive: () => void;
}

/**
 * The question before something is given up: a seat, or a game saved on this device. It takes the keyboard
 * while it is up, on the answer that loses nothing, and Escape is that answer. The page behind it has to be
 * inert.
 */
export function Ask(props: AskProps) {
  const ids = useId();
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      className="gh-ask"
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
      <div className="gh-ask-box">
        <h2 id={`${ids}-title`}>{props.title}</h2>
        <p id={`${ids}-text`}>{props.text}</p>
        <button
          type="button"
          ref={keep}
          className="gh-ask-keep"
          onClick={() => {
            Sound.play('tap');
            props.onKeep();
          }}
        >
          {props.keep}
        </button>
        <button
          type="button"
          className="gh-ask-give"
          onClick={() => {
            Sound.play(props.sound ?? 'tap');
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

/** A game's seats, as its server has them. `Wish` is what can be asked for: a game, a table, a code. */
export interface Seats<Wish> {
  /** The seat this account has now. */
  seat: Seat;
  /** The server is there, and has said whether there is a seat: before that nothing can be asked about it. */
  known: boolean;
  leave: () => Promise<Answer>;
  take: (wish: Wish) => Promise<Answer>;
  /** The wish is for the very table the player sits at: it leads back there, and nothing is left for it. */
  isOwn: (wish: Wish) => boolean;
  /** The address of the game's table. */
  table: string;
  /** What it costs to give up a seat at a game that runs with others. */
  cost: string;
}

export interface Sitting<Wish> {
  /** Ask for a seat. When there is one already, the player is asked first what becomes of it. */
  take: (wish: Wish) => void;
  /** The server is being asked. What was pressed keeps the keyboard, so it is `aria-disabled` then. */
  busy: boolean;
  /** Why the last wish was refused. `gone` when its table went or filled up: a list that had it is old. */
  refused: { wish: Wish; text: string; gone: boolean } | null;
  /** Drop the refusal, and the question that was not answered: the player keeps the seat. */
  forget: () => void;
  /** The question, while it is up. What it stands over has to be inert. */
  ask: ReactNode;
}

/** Sitting down, from a game's home or from the open games. With the seat the page goes to the table's address. */
export function useSeats<Wish>({ seat, known, leave, take: takeSeat, isOwn, table, cost }: Seats<Wish>, go: Go) {
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<Sitting<Wish>['refused']>(null);
  /** The wish that waits for the player's answer about the seat they have. */
  const [asking, setAsking] = useState<{ wish: Wish } | null>(null);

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
  const sit = async (wish: Wish, giveUp: Seat): Promise<void> => {
    setBusy(true);
    setRefused(null);
    const left = giveUp !== null ? await leave() : null;
    // A seat that is gone already is as good as given up.
    const r = left && !left.ok && left.code !== 'NOT_SEATED' ? left : await takeSeat(wish);
    setBusy(false);
    if (!r.ok) {
      const why = REFUSED[r.code] ?? r.message;
      setRefused({
        wish,
        text: left?.ok && giveUp !== null ? why + LOST[giveUp] : why,
        gone: Object.hasOwn(REFUSED, r.code),
      });
    } else if (here.current) go(table);
  };
  const take = (wish: Wish): void => {
    if (busy || !known) return;
    Sound.play('tap');
    if (isOwn(wish)) {
      go(table);
      return;
    }
    // A game that is over has nothing left to lose: its seat is given up without a word.
    if (seat === null || seat === 'over') {
      void sit(wish, seat);
      return;
    }
    pressed.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setAsking({ wish });
  };

  const answer = {
    onKeep: () => setAsking(null),
    onGive: () => {
      setAsking(null);
      if (asking) void sit(asking.wish, seat);
    },
  };
  const ask = !asking ? null : seat === 'solo' ? (
    <Ask
      title="End the game you have running?"
      text="It ends without a result."
      keep="Keep it"
      give="End it"
      {...answer}
    />
  ) : seat === null ? (
    // It went while the question was up: there is nothing left to give for the new one.
    <Ask
      title="Your seat is gone"
      text="You have nothing to give up any more."
      keep="Cancel"
      give="Go on"
      {...answer}
    />
  ) : seat === 'over' ? (
    <Ask
      title="Your game is over"
      text="It ended just now. Give up your seat and you leave its result behind."
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  ) : (
    <Ask
      title="You have a seat at a table"
      text={seat === 'waiting' ? 'You can sit at one table at a time.' : cost}
      keep="Keep my seat"
      give="Give up my seat"
      {...answer}
    />
  );
  const forget = (): void => {
    setRefused(null);
    setAsking(null);
  };
  return { take, busy, refused, forget, ask } satisfies Sitting<Wish>;
}
