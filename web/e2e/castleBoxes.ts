/* Where things are on Castle Combo's pages, for its script (castle.e2e.ts): the parts of a table and of
   the outline that stands while it loads, and the room there is on the home for what is pressed. */
import type { Locator, Page } from 'playwright-core';

/** A part of the table, where the outline draws it (Loading.tsx), and where the table has it. */
const PARTS = [
  ['the bar', '.cl-top', '.ct-top'],
  ['a rival', '.cl-rivals > i', '.ct-rival'],
  ['the rows', '.cl-rows', '.ct-rows'],
  // The outline has the Messenger at the Village row. On a small phone the other one is one line, whose parts are
  // as long as the cards' names.
  ['the Castle row', '.cl-far > i, .cl-line-far', '[data-row="castle"] .ct-card, .ct-far-line[data-row="castle"]'],
  ['the Village row', '.cl-line:not(.cl-far) > i', '[data-row="village"] .ct-card'],
  ['the piles', '.cl-pile', '.ct-rows .ct-backs'],
  ['the castle', '.cl-castle', '.ct-castle'],
  ['a spot', '.cl-grid > i', '.ct-castle .ct-spot'],
  ['the foot', '.cl-foot', '.ct-foot'],
] as const;

/** Left, top, right and bottom of every element of a part, in the order they are in. */
type Boxes = Record<string, number[][]>;

/** The boxes of the table, or of its outline. A part that is not there is an error: it would be like any other. */
export function boxesOf(page: Page, what: 'outline' | 'table'): Promise<Boxes> {
  const parts = PARTS.map(([part, outline, table]) => [part, what === 'outline' ? outline : table] as const);
  return page.evaluate(
    (parts) =>
      Object.fromEntries(
        parts.map(([part, selector]) => {
          const all = [...document.querySelectorAll(selector)];
          if (!all.length) throw new Error(`Nothing on the page is in ${selector}`);
          return [
            part,
            all.map((el) => {
              const { left, top, right, bottom } = el.getBoundingClientRect();
              return [left, top, right, bottom];
            }),
          ];
        }),
      ),
    parts,
  );
}

/** The parts of the outline that are not where the table has them, by more than `most` px at any edge. */
export function apart(outline: Boxes, table: Boxes, most: number): string[] {
  const says = (boxes: number[][]): string =>
    boxes.map((box) => box.map((n) => Math.round(n * 10) / 10).join(' ')).join(', ');
  return PARTS.flatMap(([part]) => {
    const drawn = outline[part] ?? [],
      real = table[part] ?? [],
      same =
        drawn.length === real.length &&
        drawn.every((box, i) => box.every((edge, k) => Math.abs(edge - (real[i]?.[k] ?? NaN)) <= most));
    return same ? [] : [`${part}: drawn at ${says(drawn)}, and it is at ${says(real)}`];
  });
}

/** What lies over the middle of something that is to be pressed, or null when nothing does. */
export function over(control: Locator): Promise<string | null> {
  return control.evaluate((el) => {
    el.scrollIntoView({ block: 'center' });
    const { left, top, width, height } = el.getBoundingClientRect(),
      hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return hit && el.contains(hit) ? null : (hit?.outerHTML.slice(0, 80) ?? 'It is out of the window');
  });
}

/**
 * How much room, in px, the longest word of a list has to the arrow behind it. The browser draws the word
 * by itself, where no element is, so it is measured with the list's own letters.
 */
export function toArrow(list: Locator): Promise<number> {
  return list.evaluate((el) => {
    const arrow = el.parentElement?.querySelector('.go-icon'),
      pen = document.createElement('canvas').getContext('2d');
    if (!(el instanceof HTMLSelectElement) || !arrow || !pen) throw new Error('There is no list with an arrow');
    const { font, textAlignLast, borderLeftWidth, paddingLeft, paddingRight } = getComputedStyle(el);
    pen.font = font;
    const word = Math.max(...Array.from(el.options, (option) => pen.measureText(option.text).width)),
      start = parseFloat(borderLeftWidth) + parseFloat(paddingLeft),
      free = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - word,
      from = el.getBoundingClientRect().left + start + (textAlignLast === 'center' ? free / 2 : 0);
    return arrow.getBoundingClientRect().left - (from + word);
  });
}
