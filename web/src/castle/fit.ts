/* How a line of the table finds its room. Only the browser knows what fits, so it is asked: how much of a name
   is seen, and for a line about a player what it has to give way by, so that whoever it is about stays there. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  // Not `clientWidth`, a whole number: a third of a pixel too little is enough for "…".
  if (upTo(text, text.length) <= width + 0.05) return null;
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
 * empty: a gap before the words that follow. Here the box ends where "…" does.
 */
export function hug(el: HTMLElement): void {
  const seen = cut(el);
  if (!seen?.letters) return;
  // In sizes of its own letters, because the line can still be made smaller. A hair more than it takes, or
  // rounding would cost the last letter.
  el.style.width = `${(seen.width + 0.3) / parseFloat(getComputedStyle(el).fontSize)}em`;
  el.style.flexShrink = '0';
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
  /** Its letters stay as they are. In every other step they get smaller too. */
  asIs?: boolean;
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

/** Marks a line that takes two: it stands closer then, and so does what is above it. */
function count(line: HTMLElement): void {
  line.classList.remove('ct-two');
  const { lineHeight, paddingTop } = getComputedStyle(line);
  line.classList.toggle('ct-two', line.offsetHeight - parseFloat(paddingTop) > 1.5 * parseFloat(lineHeight));
}
/** Whether each name has its letters, no word sticks out, and what stands above the line finds room with it. */
function fits(line: HTMLElement, names: HTMLElement[], least: number): boolean {
  if (names.some((name) => (cut(name)?.letters ?? least) < least)) return false;
  // A name that is cut sticks out of its own box, and that is what it is cut for.
  const words = [line, ...line.children].filter((part) => !part.matches('[data-hugs]'));
  if (words.some((part) => part.scrollWidth > part.clientWidth)) return false;
  const box = line.closest('.ct-foot, .ct-last'),
    parts = [...(line.parentElement?.children ?? [])].map((part) => part.getBoundingClientRect());
  // Nothing is drawn: there is nothing to give way to.
  if (!box?.clientHeight) return true;
  const high = Math.max(...parts.map(({ bottom }) => bottom)) - Math.min(...parts.map(({ top }) => top));
  return high <= box.clientHeight - parseFloat(getComputedStyle(box).paddingTop) + 0.5;
}

/** Gives `line` its room. True if it needs `brief` for it, instead of its words `full`. */
function settle(line: HTMLElement, steps: Step[], full = '', brief?: string): boolean {
  const names = [...line.querySelectorAll<HTMLElement>('[data-hugs]')],
    text = line.querySelector('.ct-did')?.lastChild,
    words = brief !== undefined && text instanceof Text ? text : null,
    shown = words?.data ?? '';
  const holds = ({ asIs, by, briefly, least }: Step, letters: number): boolean => {
    if (briefly && !words) return false;
    for (const name of names) name.removeAttribute('style');
    line.style.fontSize = '';
    line.classList.remove('ct-two', ...STEPS.flatMap((step) => step.by));
    line.classList.add(...by);
    if (words) words.data = ` ${briefly ? brief : full}`;
    if (least) for (const name of names) shorten(name);
    const size = parseFloat(getComputedStyle(line).fontSize),
      small = letters > LEAST ? Math.max(SMALL, PART * size) : SMALL;
    if (steps !== ONE) count(line);
    if (fits(line, names, letters)) return true;
    for (let smaller = Math.ceil(size) - 1; !asIs && smaller >= small; smaller--) {
      line.style.fontSize = `${smaller}px`;
      if (steps !== ONE) count(line);
      if (fits(line, names, letters)) return true;
    }
    return false;
  };
  const step = steps.find((each) => holds(each, GUEST)) ?? steps.find((each) => holds(each, LEAST));
  for (const name of names) hug(name);
  // The words are React's, and it changes them itself.
  if (words) words.data = shown;
  return step?.briefly ?? false;
}

/** Settles the line that `line` is put on each time it is drawn, and when the window or its letters change. */
function useSettled<E extends HTMLElement>(line: RefObject<E | null>, settled: (line: E) => void): void {
  const now = useRef(settled);
  // Your clock comes and goes beside it, so it is asked each time.
  useLayoutEffect(() => {
    now.current = settled;
    if (line.current) settled(line.current);
  });
  useEffect(() => {
    let here = true;
    const again = (): void => {
      if (here && line.current) now.current(line.current);
    };
    // The letters can still be on their way.
    void document.fonts?.ready.then(again);
    window.addEventListener('resize', again);
    return () => {
      here = false;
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
  useSettled(line, (el) => setShort(settle(el, STEPS, full, brief)));
  return [line, short && brief !== undefined ? brief : full];
}
/** For a line that says who is next: it stays one line, and has no other words. */
export function useLine<E extends HTMLElement>(): RefObject<E | null> {
  const line = useRef<E>(null);
  useSettled(line, (el) => void settle(el, ONE));
  return line;
}
