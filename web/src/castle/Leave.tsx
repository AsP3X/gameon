/* The question before you leave a game others play in: keep the seat, or give it up. Nobody is asked
   about a solo game; it waits for you. */
import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from '../gameon/icons';
import { Sound } from '../sound/sound';
import type { CastleClient } from './client';

export interface LeaveProps {
  send: CastleClient['send'];
  /** Go home. The seat is kept, or already given up. */
  onLeave: () => void;
  /** Back to the table. */
  onStay: () => void;
}

/**
 * It takes the keyboard while it is up, on the answer that loses nothing. Escape and a press beside
 * it go back to the table. The table behind it has to be inert.
 *
 * Once the seat is being given up there is no way back until the server has answered: the buttons are
 * marked as off, but they stay where the keyboard is.
 */
export function Leave({ send, onLeave, onStay }: LeaveProps) {
  const ids = useId(),
    keep = useRef<HTMLButtonElement>(null),
    [sending, setSending] = useState(false),
    [refused, setRefused] = useState<string | null>(null),
    here = useRef(false);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  // The answer can come when the page is somewhere else already. It takes nobody away from there.
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  // On the page, not on the box: a press on the words leaves the keyboard on nothing.
  useEffect(() => {
    if (sending) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onStay();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sending, onStay]);
  /** What a press does, unless an answer is awaited. */
  const free = (act: () => void) => (): void => {
    if (!sending) act();
  };
  const giveUp = async (): Promise<void> => {
    Sound.play('tap');
    setSending(true);
    setRefused(null);
    const answer = await send({ t: 'castle.leave' });
    if (!here.current) return;
    setSending(false);
    if (answer.ok) onLeave();
    else setRefused(answer.message);
  };
  return (
    <div
      className="ct-ask"
      role="alertdialog"
      aria-modal="true"
      aria-busy={sending}
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      onClick={(e) => {
        if (e.target === e.currentTarget && !sending) onStay();
      }}
    >
      <div className="ct-ask-box">
        <button type="button" className="ct-icon" aria-disabled={sending} onClick={free(onStay)}>
          <Icon name="x" />
          <span className="go-sr">Back to the table</span>
        </button>
        <h2 id={`${ids}-title`}>Leave the table?</h2>
        <p id={`${ids}-text`}>
          Keep your seat and you can come back; your clock runs on. Give it up and a bot plays on for you, and you get
          no result.
        </p>
        {refused !== null && <p role="alert">{refused}</p>}
        <button
          type="button"
          className="ct-main"
          ref={keep}
          aria-disabled={sending}
          onClick={free(() => {
            Sound.play('tap');
            onLeave();
          })}
        >
          Keep my seat
        </button>
        <button type="button" className="ct-give" aria-disabled={sending} onClick={free(() => void giveUp())}>
          Give up my seat
        </button>
      </div>
    </div>
  );
}
