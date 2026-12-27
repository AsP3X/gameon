/* A button that can also be held: half a second of a finger or a mouse button on it does the second
   thing instead of the first. A key that is held is one press, on every button, and a finger presses what
   was under it when it came down, also when the page has changed since. */
import { useEffect, useRef } from 'react';
import type { ComponentProps, DOMAttributes, MouseEvent, PointerEvent } from 'react';
import type { CardId } from '../protocol/generated/castle';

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

/** Where a finger or a mouse button came down. */
interface Down {
  /** The button there, and the card if it is one of the rows'. */
  button: Element | null;
  card: CardId | null;
  x: number;
  y: number;
  at: number;
}
const buttonOf = (target: EventTarget): Element | null => (target instanceof Element ? target.closest('button') : null);
const has = (el: Element | null, x: number, y: number): boolean => {
  if (!el?.isConnected) return false;
  const { left, right, top, bottom } = el.getBoundingClientRect();
  return x >= left && x <= right && y >= top && y <= bottom;
};

/** A click that comes at all has come this soon after the finger was lifted. */
const CLICK_MS = 100;

/**
 * The rows close up and change places by themselves, perhaps while a finger is on one of their cards. A
 * browser then presses whatever has come under the finger, or nothing. With these on the table it is the
 * card that was there (`onCard`, or `onHold` after as long as that takes), and never another button.
 */
export function useFinger(onCard: (id: CardId) => void, onHold: (id: CardId) => void): DOMAttributes<HTMLElement> {
  const down = useRef<Down | null>(null),
    late = useRef(0),
    does = useRef({ onCard, onHold });
  useEffect(() => void (does.current = { onCard, onHold }));
  useEffect(() => () => window.clearTimeout(late.current), []);
  const act = ({ card, at }: Down, now: number): void => {
    down.current = null;
    if (card === null) return;
    if (now - at < HOLD_MS) does.current.onCard(card);
    else does.current.onHold(card);
  };
  return {
    onPointerDownCapture: (e: PointerEvent) => {
      window.clearTimeout(late.current);
      down.current = null;
      if (!e.isPrimary || e.button !== 0) return;
      const button = buttonOf(e.target),
        card = button?.closest('.ct-rows') && button.getAttribute('data-card');
      down.current = { button, card: card ? Number(card) : null, x: e.clientX, y: e.clientY, at: e.timeStamp };
    },
    onPointerMoveCapture: (e: PointerEvent) => {
      const from = down.current;
      if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > SLIP) down.current = null;
    },
    onPointerCancelCapture: () => {
      down.current = null;
    },
    onPointerUpCapture: (e: PointerEvent) => {
      const from = down.current,
        now = e.timeStamp;
      if (!from || from.card === null || !e.isPrimary || has(from.button, e.clientX, e.clientY)) return;
      // The card is not under it any more. The click says so too, but where the button is gone none may come.
      late.current = window.setTimeout(() => act(from, now), CLICK_MS);
    },
    onClickCapture: (e: MouseEvent) => {
      const from = down.current;
      window.clearTimeout(late.current);
      down.current = null;
      // A click without a pointer comes from the keyboard.
      if (e.detail === 0 || !from || from.button === buttonOf(e.target)) return;
      e.stopPropagation();
      act(from, e.timeStamp);
    },
  };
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
