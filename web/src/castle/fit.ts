/* How a line of the table finds its room. Only the browser knows what fits, so it is asked: how much of a name
   is seen, and for a line about a player what it has to give way by, so that whoever it is about stays there. */
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** How wide "…" is where `el` would show it, in px. */
function dots(el: HTMLElement): number {
  const { fontWeight, fontSize, fontFamily } = getComputedStyle(el),
    pen = document.createElement('canvas').getContext('2d');
  if (!pen) return 0;
  pen.font = `${fontWeight} ${fontSize} ${fontFamily}`;
  return pen.measureText('…').width;
}
const LETTERS = new Intl.Segmenter();
/** Where each letter of a name ends. A letter is what is seen as one: with its accent, or a whole emoji. */
const ends = (name: string): number[] =>
  Array.from(LETTERS.segment(name), ({ index, segment }) => index + segment.length);
/** How wide a name is up to its place `end`, in px. */
function upTo(text: Text, end = 0): number {
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, end);
  return range.getBoundingClientRect().width;
}
/** What is seen of a name that is cut: so many letters, and how wide they are with "…". Null if it is whole. */
function cut(el: HTMLElement): { letters: number; width: number } | null {
  const text = el.firstChild;
  // Without any width nothing is drawn.
  if (!el.scrollWidth || !(text instanceof Text)) return null;
  const width = el.getBoundingClientRect().width;
  // Not `clientWidth`, a whole number: three hundredths of a pixel too little are enough for "…".
  if (upTo(text, text.length) <= width + 0.02) return null;
  const more = dots(el),
    places = ends(text.data);
  let fits = 0,
    over = places.length;
  while (over - fits > 1) {
    const half = (fits + over) >> 1;
    if (upTo(text, places[half - 1]) <= width - more) fits = half;
    else over = half;
  }
  // No space before the dots either.
  while (fits && /\s$/.test(text.data.slice(0, places[fits - 1]))) fits--;
  return { letters: fits, width: upTo(text, places[fits - 1]) + more };
}
/**
 * The browser cuts a name before the letter that finds no room, and leaves the rest of that letter's room
 * empty: a gap before the words that follow. Here the box ends where "…" does. True if it is cut.
 */
export function hug(el: HTMLElement): boolean {
  const seen = cut(el);
  if (!seen?.letters) return false;
  // In sizes of its own letters, because the line can still be made smaller. A hair more than it takes, or
  // rounding would cost the last letter.
  el.style.width = `${(seen.width + 0.3) / parseFloat(getComputedStyle(el).fontSize)}em`;
  el.style.flexShrink = '0';
  return true;
}

/** While a line can give way by anything else, a name in it keeps so many letters: "Guest 4877" has ten. */
const GUEST = 10;
/** And always so many. */
const LEAST = 3;
/** The smallest letters, in px. */
const SMALL = 12;
/** For more than that least they get no smaller than this part of what they were. */
const PART = 0.7;
interface Step {
  /** Its letters stay as they are. In the steps after that they get smaller too. */
  asIs?: boolean;
  /** Only the title above it gets smaller, by less than a pixel. */
  hardly?: boolean;
  /** The classes that give the line its room (castle-table.css). */
  by: string[];
  /** With its fewer words. */
  briefly?: boolean;
  /** With hardly more than three letters of a name. */
  least?: boolean;
}
/** What a line gives way by, one after the other. */
const STEPS: Step[] = [
  { by: [], asIs: true },
  // It leaves the middle of the foot, and has all the width left of your clock.
  { by: ['ct-aside'] },
  // Fewer words for the same.
  { by: ['ct-aside'], briefly: true },
  // The sentence goes on in a second line.
  { by: ['ct-aside', 'ct-wrap'] },
  { by: ['ct-aside', 'ct-wrap'], least: true },
];
/** For a notice, which has two lines anyway: before it leaves the middle of the foot the title gives way a little. */
const NOTICE: Step[] = [{ by: [], asIs: true }, { by: [], hardly: true }, ...STEPS.slice(1)];
/** For a line that stays one. */
const ONE: Step[] = [{ by: [], asIs: true }, { by: [] }];
/** Leaves a name four of its sizes, which is about five letters, or what its first three take if those are wide. */
function shorten(name: HTMLElement): void {
  const text = name.firstChild;
  if (!(text instanceof Text)) return;
  const three = upTo(text, ends(text.data).slice(0, LEAST).at(-1)) + dots(name) + 0.3,
    least = three / parseFloat(getComputedStyle(name).fontSize);
  name.style.maxWidth = `${Math.max(4, least)}em`;
}

/** What a line and the title above it stand in. */
const BOX = '.ct-foot, .ct-last';
const sizeOf = (el: HTMLElement): number => parseFloat(getComputedStyle(el).fontSize);
const namesIn = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('[data-hugs]')];

/**
 * Marks a line that takes two: it stands closer then. So does what is above it, for which the foot has the mark.
 * Not `:has`: with that the browser would work out the styles of the whole page at each try (styles.test.ts).
 */
function count(line: HTMLElement): void {
  const foot = line.closest('.ct-foot');
  line.classList.remove('ct-two');
  const { lineHeight, paddingTop } = getComputedStyle(line),
    two = line.offsetHeight - parseFloat(paddingTop) > 1.5 * parseFloat(lineHeight);
  line.classList.toggle('ct-two', two);
  foot?.toggleAttribute('data-two', two);
}
/** Whether each name has its letters, and no word sticks out. */
function fitsAcross(line: HTMLElement, names: HTMLElement[], least: number): boolean {
  if (names.some((name) => (cut(name)?.letters ?? least) < least)) return false;
  // A name that is cut sticks out of its own box, and that is what it is cut for.
  const words = [line, ...line.children].filter((part) => !part.matches('[data-hugs]'));
  return words.every((part) => part.scrollWidth <= part.clientWidth);
}
/** Whether the line and what stands above it find room together. */
function fitsBelow(line: HTMLElement): boolean {
  const box = line.closest(BOX),
    parts = [...(line.parentElement?.children ?? [])].map((part) => part.getBoundingClientRect());
  // Nothing is drawn: there is nothing to give way to.
  if (!box?.clientHeight) return true;
  const high = Math.max(...parts.map(({ bottom }) => bottom)) - Math.min(...parts.map(({ top }) => top));
  return high <= box.clientHeight - parseFloat(getComputedStyle(box).paddingTop) + 0.5;
}
/**
 * The largest whole size from `least` on, and under `most`, at which it `holds`: null if there is none. What holds
 * at one size holds at every smaller one, so that few are tried.
 */
function largest(least: number, most: number, holds: (size: number) => boolean): number | null {
  let fits = Math.ceil(least),
    over = Math.ceil(most);
  if (!(fits < over) || !holds(fits)) return null;
  while (over - fits > 1) {
    const half = (fits + over) >> 1;
    if (holds(half)) fits = half;
    else over = half;
  }
  return fits;
}
/** The smallest letters for a line that has `size`, while its names keep so many letters. */
const smallest = (size: number, letters: number): number => (letters > LEAST ? Math.max(SMALL, PART * size) : SMALL);

/** Makes the title above a line as small as its name needs it to stay in one line, whatever stands below. */
function settleTitle(title: HTMLElement): void {
  const names = namesIn(title);
  for (const name of names) name.removeAttribute('style');
  const sized = (letters: number): string | null => {
    title.style.fontSize = '';
    if (fitsAcross(title, names, letters)) return '';
    const size = sizeOf(title),
      smaller = largest(smallest(size, letters), size, (each) => {
        title.style.fontSize = `${each}px`;
        return fitsAcross(title, names, letters);
      });
    return smaller === null ? null : `${smaller}px`;
  };
  title.style.fontSize = sized(GUEST) ?? sized(LEAST) ?? `${SMALL}px`;
  for (const name of names) hug(name);
}

/** Gives `line` its room, and the title above it what is left. True if it needs `brief`, instead of its words `full`. */
function settle(line: HTMLElement, steps: Step[], full = '', brief?: string): boolean {
  const names = namesIn(line),
    above = line.previousElementSibling,
    title = above instanceof HTMLElement && above.matches('.ct-now') ? above : null,
    text = line.querySelector('.ct-did')?.lastChild,
    words = brief !== undefined && text instanceof Text ? text : null;
  const clear = (): void => {
    for (const name of names) name.removeAttribute('style');
    line.style.fontSize = '';
    line.classList.remove('ct-two', ...STEPS.flatMap((step) => step.by));
    line.closest('.ct-foot')?.removeAttribute('data-two');
  };
  clear();
  if (title) settleTitle(title);
  const titled = title?.style.fontSize ?? '';

  /** `yields`: with the line as small as it can be, the title gets smaller too, but never smaller than the line. */
  const holds = ({ asIs, hardly, by, briefly, least }: Step, letters: number, yields: boolean): boolean => {
    if ((briefly && !words) || (yields && (asIs || hardly)) || ((yields || hardly) && !title)) return false;
    clear();
    if (title) title.style.fontSize = titled;
    line.classList.add(...by);
    if (words) words.data = ` ${briefly ? brief : full}`;
    if (least) for (const name of names) shorten(name);
    const size = sizeOf(line),
      small = smallest(size, letters);
    const fits = (smaller?: number): boolean => {
      if (smaller !== undefined) line.style.fontSize = `${smaller}px`;
      count(line);
      if (title && sizeOf(line) > sizeOf(title)) return false;
      return fitsAcross(line, names, letters) && fitsBelow(line);
    };
    // The last size that was tried need not be the one that fits.
    if (title && (yields || hardly)) {
      const under = hardly ? undefined : Math.ceil(small);
      if (fits(under)) return true;
      const most = sizeOf(title),
        titleFits = (smaller: number): boolean => {
          title.style.fontSize = `${smaller}px`;
          return fits(under);
        },
        smaller = largest(hardly ? most - 1 : small, most, titleFits);
      return smaller !== null && titleFits(smaller);
    }
    if (fits()) return true;
    const smaller = asIs ? null : largest(small, size, fits);
    return smaller !== null && fits(smaller);
  };
  const find = (letters: number, yields = false): Step | undefined =>
    steps.find((step) => holds(step, letters, yields));
  const step = find(GUEST) ?? find(GUEST, true) ?? find(LEAST) ?? find(LEAST, true);
  for (const name of names) hug(name);
  // The words stay as they are now: they are what React is told to show.
  return step?.briefly ?? false;
}

/** Whether the line of this name finds its room as a whole, with all that is in it. */
export const isSettled = (name: HTMLElement): boolean => name.closest(BOX) !== null;

/**
 * Settles the line that `line` is put on when something has changed that it depends on: its `words`, what stands
 * beside it and above it, its room, and the letters. The table is drawn far more often than that, also while
 * cards move, and each time it is settled the page waits for it.
 */
function useSettled<E extends HTMLElement>(line: RefObject<E | null>, words: string, settled: (line: E) => void): void {
  const now = useRef(settled),
    seen = useRef('');
  useLayoutEffect(() => {
    now.current = settled;
    const el = line.current;
    if (!el) return;
    const about = (): string => {
      const box = el.closest(BOX),
        table = el.closest('.ct-table');
      return JSON.stringify([
        words,
        el.parentElement?.textContent,
        el.parentElement?.clientWidth,
        box?.clientHeight,
        box?.className,
        // Your clock comes and goes beside it.
        box?.querySelector('.ct-mine') !== null,
        // How large everything is drawn (measures.ts).
        table?.className,
        table?.getAttribute('style'),
      ]);
    };
    if (about() === seen.current) return;
    settled(el);
    seen.current = about();
  });
  useLayoutEffect(() => {
    const foot = line.current?.closest('.ct-foot'),
      again = (): void => {
        if (line.current) now.current(line.current);
      };
    // Letters can still be on their way, also those of a script that only this name is written in.
    document.fonts?.addEventListener('loadingdone', again);
    window.addEventListener('resize', again);
    return () => {
      seen.current = '';
      foot?.removeAttribute('data-two');
      document.fonts?.removeEventListener('loadingdone', again);
      window.removeEventListener('resize', again);
    };
  }, [line]);
}
/**
 * For a line about a move. Gives what it is put on, and which words to show: `full`, or `brief` where
 * there is one and only that finds room.
 */
export function useLines<E extends HTMLElement>(full = '', brief?: string): [RefObject<E | null>, string] {
  const line = useRef<E>(null),
    [short, setShort] = useState(false);
  useSettled(line, `${full} ${brief ?? ''}`, (el) => setShort(settle(el, STEPS, full, brief)));
  return [line, short && brief !== undefined ? brief : full];
}
/** For a notice: it is as large as the line that it stands in for, and has no other words. */
export function useNotice<E extends HTMLElement>(): RefObject<E | null> {
  const line = useRef<E>(null);
  useSettled(line, '', (el) => void settle(el, NOTICE));
  return line;
}
/** For a line that says who is next: it stays one line, and has no other words. */
export function useLine<E extends HTMLElement>(): RefObject<E | null> {
  const line = useRef<E>(null);
  useSettled(line, '', (el) => void settle(el, ONE));
  return line;
}
