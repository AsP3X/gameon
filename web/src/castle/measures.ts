/* How large the table is drawn. The cards need their width in px (cards.tsx), so the sizes are worked
   out here from the window, and the stylesheet (castle-table.css) takes them from the table's style.

   The numbers are the frames': `Castle-Phone-Your-turn` at 390 by 844, `Castle-Small-Your-turn` at 360
   by 664 and `Castle-Table` at 1440 by 900. Each layout is a sum of fixed parts and of cards, and the
   cards get what the window leaves. */
import { useSyncExternalStore } from 'react';

export interface Sizes {
  /** Rows, castle and rivals side by side, from 1024 px. */
  wide: boolean;
  /** The small phone's arrangement: the row out of reach is one line, and everything is closer. */
  tight: boolean;
  /** How roomy a wide table is: 1 as drawn, 0 at its lowest and at its narrowest. */
  high: number;
  broad: number;
  /** The table's width, and the height it needs. */
  width: number;
  height: number;
  /** A card in the two rows; one on the draw piles beside them. */
  row: number;
  pile: number;
  /** A card in your castle. `four`: while four rows of spots show, or on a wide table four columns. */
  stood: number;
  four: number;
  /** A card in a rival's small castle; one in the sheet that shows it in full. */
  rival: number;
  sheet: number;
  /** The line under your points, in px: how wide it is, and how large its letters are. */
  under: { width: number; letters: number };
  /** And how many letters of a sum fit into it. */
  line: number;
  /** And into one that says what a picked card does. */
  words: number;
  /** And into one that says why an option gives its points: a gain, and a card to throw away. */
  gain: number;
  thrown: number;
  /** The room for options beside each other, in px. */
  field: number;
}

const between = (least: number, n: number, most: number): number => Math.min(most, Math.max(least, n));
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

/** Three cards of a rival's castle beside what they hold, and under each other below the title. */
const sheet = (vw: number, vh: number, most: number): number =>
  Math.floor(between(60, Math.min((vw - 138) / 3, (vh * 0.92 - 176) / 4.3), most));
/** Letters of this size in a line of this width, `wide` times as wide as high on average. */
const letters = (width: number, size: number, wide: number): number => Math.floor(width / (size * wide));
/** Measured in the browser. A sum has more digits and signs in it than a sentence. */
const SUM = 0.5,
  WORDS = 0.46;

/** Those of `n` options beside each other, in a field of this width. */
const options = (width: number, n: number, between: number, edges: number, size: number): number =>
  letters((width - (n - 1) * between) / n - edges, size, SUM);

/** How wide a card is of `cards` in one of `n` options beside each other: they are 2 px apart, and so far from its edge. */
export function cardIn({ field, wide: roomy }: Sizes, n: number, cards: number): number {
  const between = (n - 1) * (roomy ? 16 : 9);
  return Math.min(100, Math.floor(((field - between) / n - 4 - 2 * (cards + 1)) / cards));
}

/** The least a card in your castle shrinks to: below it the page scrolls. */
const LEAST = 50;

function phone(vw: number, vh: number): Sizes {
  // The margins beside the three cards, from 360 px, where they stand closer, to 390 px.
  const margins = (width: number): number => 75 + between(0, (width - 360) / 2, 15),
    fits = (width: number): number => Math.floor((width - margins(width)) / 3);
  /** Both rows in full: what is left for the castle's cards when a row's card is `row` wide. */
  const rest = (row: number): number => Math.floor((vh - 362.6 - 2 * row) / 4.2 + 0.01);
  // On more than a phone the cards of the rows grow with the height, in step with the castle's.
  const row = Math.min(fits(Math.min(vw, 560)), Math.max(100, Math.floor((vh - 362.6) / 4.814)));
  if (rest(row) >= LEAST) {
    const width = Math.min(vw, 3 * row + 90),
      // Four columns of them still have to fit beside each other.
      stood = Math.min(rest(row), Math.floor((width - 47) / 4));
    return {
      wide: false,
      tight: false,
      high: 1,
      broad: 1,
      width,
      height: 362.6 + 2 * row + 4.2 * stood,
      row,
      // The piles have the column beside the cards, which stays as it is.
      pile: Math.min(40, Math.round(row * 0.4)),
      stood,
      four: Math.floor((4.2 * stood + 1) / 5.6),
      rival: 8,
      sheet: sheet(vw, vh, 84),
      under: { width: width - 42, letters: 13 },
      line: letters(width - 42, 13, SUM),
      words: letters(width - 126, 15, WORDS),
      gain: options(width - 40, 2, 9, 16, 13),
      thrown: options(width - 40, 3, 9, 14, 12),
      field: width - 40,
    };
  }
  const small = Math.min(vw, 390),
    near = Math.min(fits(small), Math.max(95, Math.floor((vh - 321 - 4.2 * LEAST) / 1.4))),
    stood = between(LEAST, Math.floor((vh - 321 - 1.4 * near) / 4.2), 67);
  return {
    wide: false,
    tight: true,
    high: 0,
    broad: 0,
    width: small,
    height: 321 + 1.4 * near + 4.2 * stood,
    row: near,
    pile: Math.round(near * 0.38),
    stood,
    four: Math.floor((4.2 * stood - 1.4) / 5.6),
    rival: 8,
    sheet: sheet(vw, vh, 84),
    under: { width: small - 31, letters: 13 },
    // A sum leaves some of it free: the widest take a few px more than their letters tell.
    line: letters(small - 38, 13, SUM),
    words: letters(small - 118, 15, WORDS),
    gain: options(small - 36, 2, 9, 16, 13),
    thrown: options(small - 36, 3, 9, 14, 12),
    field: small - 36,
  };
}

function wide(vw: number, vh: number, seats: number): Sizes {
  const high = between(0, (vh - 720) / 180, 1),
    broad = between(0, (vw - 1024) / 416, 1),
    outside = mix(76, 108, high),
    room = Math.min(vh - outside, 1100),
    rowsHigh = mix(262, 332.8, high),
    castleHigh = mix(179, 220.8, high),
    // Beside the cards: the margins and gaps of the table, of the rows and of the castle, and the rivals.
    rivals = mix(172, 252, broad),
    beside = mix(44, 76, broad) + mix(42, 66, broad) + mix(36, 62, broad) + rivals,
    pile = mix(0.4, 84 / 164, broad),
    // What the height allows, and both smaller by the same share where the width does not.
    rowMost = (room - rowsHigh) / 2.8,
    stoodMost = (room - castleHigh) / 4.2,
    share = Math.min(1, (vw - beside) / ((3 + pile) * rowMost + 3 * stoodMost)),
    row = Math.max(100, Math.floor(rowMost * share + 0.01)),
    stood = Math.max(80, Math.floor(stoodMost * share + 0.01)),
    height = Math.max(room, rowsHigh + 2.8 * row, castleHigh + 4.2 * stood),
    others = Math.max(3, seats - 1),
    each = (height - 12 * (others - 1)) / others,
    under = { width: 3 * stood + 12 + mix(0, 6, broad), letters: mix(13, 15, broad) };
  return {
    wide: true,
    tight: false,
    high,
    broad,
    width: Math.min(vw, beside + (3 + pile) * row + 3 * stood),
    height: outside + height,
    row,
    pile: Math.round(row * pile),
    stood,
    // Four of them on the length of three, whichever way they lie.
    four: Math.floor((3 * stood - 6) / 4),
    rival: Math.floor(Math.min((each - 29.4) / 4.2, (rivals - mix(90, 114, broad)) / 3 + 0.01)),
    sheet: sheet(vw, vh, 118),
    under,
    line: letters(under.width, under.letters, SUM),
    words: letters((3 + pile) * row + mix(42, 66, broad) - mix(149, 163, broad), mix(14, 16, broad), WORDS),
    // The field has 16 to 40 px on either side.
    gain: options((3 + pile) * row + mix(10, -14, broad), 2, 16, 16, 15),
    thrown: options((3 + pile) * row + mix(10, -14, broad), 3, 16, 14, 14),
    field: (3 + pile) * row + mix(10, -14, broad),
  };
}

/** The sizes for a window of this width and height and a table of this many seats. */
export const measure = (vw: number, vh: number, seats: number): Sizes =>
  vw >= 1024 ? wide(vw, vh, seats) : phone(vw, vh);

const onResize = (changed: () => void): (() => void) => {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
};
/** The window as one string, so that the same size is the same value. */
const readWindow = (): string => {
  const style = getComputedStyle(document.documentElement),
    // The page keeps clear of a phone's notch and home bar with this padding (tavern.css).
    kept = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
  return `${window.innerWidth} ${window.innerHeight - kept}`;
};

/** The sizes for the window as it is now, and again whenever it changes. */
export function useSizes(seats: number): Sizes {
  const [vw = 0, vh = 0] = useSyncExternalStore(onResize, readWindow).split(' ').map(Number);
  return measure(vw, vh, seats);
}
