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
 */
export function Leave({ send, onLeave, onStay }: LeaveProps) {
  const ids = useId(),
    keep = useRef<HTMLButtonElement>(null),
    [sending, setSending] = useState(false),
    [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);
  const giveUp = async (): Promise<void> => {
    Sound.play('tap');
    setSending(true);
    setRefused(null);
    const answer = await send({ t: 'castle.leave' });
    setSending(false);
    if (answer.ok) onLeave();
    else setRefused(answer.message);
  };
  return (
    <div
      className="ct-ask"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${ids}-title`}
      aria-describedby={`${ids}-text`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onStay();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onStay();
      }}
    >
      <div className="ct-ask-box">
        <button type="button" className="ct-icon" onClick={onStay}>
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
          onClick={() => {
            Sound.play('tap');
            onLeave();
          }}
        >
          Keep my seat
        </button>
        <button type="button" className="ct-give" disabled={sending} onClick={() => void giveUp()}>
          Give up my seat
        </button>
      </div>
    </div>
  );
}
