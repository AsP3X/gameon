/* A button that can also be held: half a second of a finger or a mouse button on it does the second
   thing instead of the first. A key that is held is one press, on every button. */
import { useEffect, useRef } from 'react';
import type { ComponentProps } from 'react';

const HOLD_MS = 500;
/** So far a finger may slip, in px, before it is not a press any more but a swipe. */
const SLIP = 10;

/**
 * Held down, Enter presses the button it is on again and again, and also the next one the keyboard goes
 * to. A card would be explained and put away over and over, and a spot chosen and the card placed in
 * one. As long as this is used, only the first press counts, in the sheets above the table too.
 */
export function useOnePress(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Enter' && e.repeat && e.target instanceof HTMLButtonElement) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

type HoldProps = Omit<ComponentProps<'button'>, 'onClick' | 'type'> & { onPress: () => void; onHold: () => void };

export function Hold({ onPress, onHold, ...button }: HoldProps) {
  const waiting = useRef<{ timer: number; x: number; y: number } | null>(null),
    /** The hold has happened: the click that ends it is not a press. */
    held = useRef(false),
    touched = useRef(false);
  const stop = (): void => {
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    waiting.current = null;
  };
  useEffect(() => stop, []);
  return (
    <button
      {...button}
      type="button"
      onPointerDown={(e) => {
        stop();
        held.current = false;
        touched.current = e.pointerType !== 'mouse';
        if (!e.isPrimary || e.button !== 0) return;
        const timer = window.setTimeout(() => {
          waiting.current = null;
          held.current = true;
          onHold();
        }, HOLD_MS);
        waiting.current = { timer, x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        const from = waiting.current;
        if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP) stop();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      // A held finger asks the browser for its own menu too.
      onContextMenu={(e) => {
        if (touched.current) e.preventDefault();
      }}
      onClick={(e) => {
        // A click without a pointer comes from the keyboard.
        const ended = held.current && e.detail !== 0;
        held.current = false;
        if (!ended) onPress();
      }}
    />
  );
}
