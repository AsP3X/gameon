/* What the player sees when the server cannot be heard (docs/castle-protocol.md, "Close codes"): at the
   table a box over it, in the words and the look of Skull King's (src/online/TableOverlay.tsx), and on
   the pages around it a page of its own (CastlePage.tsx). What lies under the box may be old, so it takes
   no input until the server has said what is so. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from '../gameon/Frame';
import { reloadPage } from '../online/reload';
import { AT } from '../router/addresses';
import { Sound } from '../sound/sound';
import type { CastleClient, CastleLink, CastleState } from './client';

interface Words {
  title: string;
  text: string;
  action: string;
}
/** After these two nothing is tried again before the player has done something. */
export const HALT: Record<'superseded' | 'unsupported', Words> = {
  superseded: {
    title: 'Playing in another tab',
    text: 'This player is connected from another tab or device. Only one can play at a time.',
    action: 'Play here',
  },
  unsupported: {
    title: 'This page is out of date',
    text: 'It is older than the server. Reload to update.',
    action: 'Reload to update',
  },
};
/** The server moves for whoever is out of time, and the seat stays theirs until the game ends, with them or
    after ten minutes without anybody. A solo game has no clock. */
const lost = (solo: boolean): Words => ({
  title: 'Connection lost',
  text: solo
    ? 'Your game is saved on the server and waits for you.'
    : 'Getting you back to the table. When your time runs out, the table plays for you. Your seat is kept while the game runs.',
  action: 'Try now',
});

/** How long something may take before the page says that it is at it. */
const SLOW_MS = 500;
/** Whether `on` has held for that long. */
function useSlow(on: boolean): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [on]);
  return slow;
}

/** What the player can do about the connection now. */
function act(castle: CastleClient, link: CastleLink): void {
  if (link === 'unsupported') reloadPage();
  else castle.retry();
}

/**
 * The box over the table while `state` has no connection. What it lies over has to be inert. It takes the
 * keyboard, and gives it back to what had it before.
 */
export function Cover({ castle, state, solo }: { castle: CastleClient; state: CastleState; solo: boolean }) {
  const { link, failed } = state,
    // "Play here" connects, and until that is done it is still the other tab's seat.
    [taken, setTaken] = useState(link === 'superseded'),
    { title, text, action } =
      link === 'unsupported'
        ? HALT.unsupported
        : link === 'superseded' || (taken && link === 'connecting')
          ? HALT.superseded
          : lost(solo),
    button = useRef<HTMLButtonElement>(null);
  /** The attempt the player asked for, by how many had failed before it. */
  const [asked, setAsked] = useState<number | null>(null),
    slow = useSlow(asked === failed);
  if (link !== 'connecting' && taken !== (link === 'superseded')) setTaken(!taken);
  // Before the browser takes the keyboard off what has just become inert, and back once it is so no more.
  const before = useRef<Element | null>(null);
  useLayoutEffect(() => {
    before.current ??= document.activeElement;
    button.current?.focus({ preventScroll: true });
  }, []);
  useEffect(
    () => () => {
      const had = before.current,
        back = had instanceof HTMLElement && had !== document.body && had.isConnected ? had : null;
      (back ?? document.querySelector<HTMLElement>('.ct-table [data-rest]'))?.focus({ preventScroll: true });
    },
    [],
  );
  return (
    <div
      className="ct-ask ct-cover"
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      aria-describedby="ct-cover"
    >
      <div className="ct-ask-box">
        <h2>{title}</h2>
        <p id="ct-cover">{text}</p>
        <button
          type="button"
          className="ct-main"
          ref={button}
          aria-busy={slow}
          onClick={() => {
            Sound.play('tap');
            setAsked(failed);
            act(castle, link);
          }}
        >
          {slow && <span className="ct-spin" aria-hidden="true" />}
          {slow ? 'Trying…' : action}
        </button>
      </div>
    </div>
  );
}

/** What the home says to somebody who is there because something of theirs is gone. */
export type Note = 'freed' | 'signedOut' | 'guestEnded';
const NOTE: Record<Note, string> = {
  // A waiting room's seat, or one at a game that ended meanwhile. Waiting rooms are not stored: after a
  // restart of the server they are gone, and it looks the same here.
  freed: 'Your seat is gone. You were away too long, or the table was closed.',
  signedOut: 'You were signed out. Sign in to go on.',
  guestEnded: 'Your guest session has ended, so you start anew.',
};
export function HomeNote({ note }: { note: Note }) {
  const box = useRef<HTMLDivElement>(null);
  // On the way back to the home the browser scrolls it to where it was left, once it is drawn.
  useEffect(() => {
    // jsdom draws nothing, so it has no such method.
    const frame = requestAnimationFrame(() => box.current?.scrollIntoView?.({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={box} className="ch-note" role="status">
      <p>{NOTE[note]}</p>{' '}
      {note === 'signedOut' && (
        <Link to={AT.signIn} className="btn ghost">
          Sign in
        </Link>
      )}
    </div>
  );
}

/** After this many failed attempts in a row, and then again each time so many more have failed. */
const ASK_AT = 3,
  ASK_EVERY = 4;
/**
 * A browser doesn't say why the server let nobody in, and it may be that nobody is signed in here any
 * more. `ask` finds out who is, now and then: when it is somebody else, the connection starts over as them.
 */
export function useWhoAgain({ failed }: CastleState, ask: () => void): void {
  const latest = useRef(ask);
  useEffect(() => {
    latest.current = ask;
  }, [ask]);
  useEffect(() => {
    if (failed >= ASK_AT && (failed - ASK_AT) % ASK_EVERY === 0) latest.current();
  }, [failed]);
}

/** A device that wakes up, or is in another network, can hold a connection that is dead: then it is asked. */
export function useAwake(castle: CastleClient): void {
  useEffect(() => {
    const seen = (): void => {
        if (!document.hidden) castle.check();
      },
      online = (): void => castle.check();
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('online', online);
    return () => {
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener('online', online);
    };
  }, [castle]);
}
