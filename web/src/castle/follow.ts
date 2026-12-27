/* Where the table is higher than the window (a page that is zoomed, a low window), the page goes where
   the game goes on: to the question of a card that asks, and to the rows as your turn starts. Where that
   is in view already, as in every window the table is drawn for, nothing moves. */
import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** The lower edge of what is seen of the page. On a phone the foot stands over its end. */
const end = (page: Element): number =>
  page.querySelector('main > .ct-foot')?.getBoundingClientRect().top ?? window.innerHeight;

/**
 * `to` is what comes next, for as long as it does, and null while nothing of yours does. Each turn goes
 * there once, so that whoever scrolls on stays where they are, and not at all with `busy` as it starts:
 * with a card in hand you are looking for its spot, which is in your castle.
 */
export function useFollow(
  page: RefObject<Element | null>,
  to: 'choice' | 'rows' | null,
  turn: number,
  busy: boolean,
): void {
  const gone = useRef<string | null>(null);
  useLayoutEffect(() => {
    const next = to && `${to} ${turn}`,
      table = page.current,
      whole = table?.querySelector('.ct-rows');
    if (!next || next === gone.current || !table || !whole) return;
    gone.current = next;
    if (busy) return;
    const low = end(table),
      box = whole.getBoundingClientRect(),
      // Both rows do not fit: then the place of the one you take from. While the Messenger still walks,
      // the other row stands there, and yours comes into the same place.
      near = to === 'rows' && box.height > low ? table.querySelector('.ct-near') : null,
      { top, bottom } = near?.getBoundingClientRect() ?? box;
    if (top < 0 || bottom > low) (near ?? whole).scrollIntoView({ block: 'start' });
  });
}
