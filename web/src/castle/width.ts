import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/**
 * How large the page draws an element, in px to a fraction, and again whenever that changes: a playing
 * card is drawn for a width in px, so whoever draws it has to know the room. `before` is the element's
 * width until it is measured, and where nothing can be.
 */
export function useSize<E extends HTMLElement>(
  before: number,
): [RefObject<E | null>, { width: number; height: number }] {
  const element = useRef<E>(null);
  const [size, setSize] = useState({ width: before, height: 0 });
  useLayoutEffect(() => {
    const el = element.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = (): void => {
      const { width, height } = el.getBoundingClientRect();
      setSize((was) => (was.width === width && was.height === height ? was : { width, height }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [element, size];
}
