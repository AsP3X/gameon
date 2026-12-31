// @vitest-environment jsdom
/* The table while something moves: what stands as it was until the motion has come to it, and that a
   press, another view, a hidden tab or leaving ends all of it at once. How it looks is for the eye. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Happening, View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { sample } from './fake';
import { MESSENGER } from './names';
import {
  all,
  atTable,
  button,
  DESK,
  draw,
  escape,
  fronts,
  one,
  PHONE,
  press,
  put,
  resize,
  says,
  send,
  SIZES,
  SMALL,
} from './onTable';
import type { Drawn } from './onTable';

/** What the browser was told to animate. */
interface Told {
  el: Element;
  frames: Record<string, unknown>[];
  timing: KeyframeAnimationOptions;
  cancelled: boolean;
}
let told: Told[];
let still: boolean;
let hidden: boolean;

atTable();
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
  });
  told = [];
  still = false;
  hidden = false;
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media.includes('reduce') && still }));
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  // jsdom lays nothing out and animates nothing: every element has a box, and its place in the page is its position.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const n = [...document.querySelectorAll('*')].indexOf(this);
    return new DOMRect(n, 2 * n, 100, 140);
  });
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element, frames: Record<string, unknown>[], timing: KeyframeAnimationOptions) {
      const one: Told = { el: this, frames, timing, cancelled: false };
      told.push(one);
      return { cancel: () => (one.cancelled = true) };
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));

/** What is under way: copies that fly, and animations that run. */
const flying = (): number => all('.ct-moves > *').length;
const running = (): number => told.filter((one) => !one.cancelled).length;

/** A card that comes from the pile. */
const NEW = 68;
/** Your fourth turn, and the view after somebody took the middle card of the Village row. */
function turn(seat: number, more: Happening[] = [], change?: (next: View) => void): [Drawn, Drawn] {
  const before = sample('turn-4'),
    after = sample('turn-4'),
    next = after.view,
    spot = seat ? { row: 1, col: 0 } : { row: 0, col: 1 };
  before.view.active = seat;
  before.view.turn = 8 + seat;
  next.turn = 9 + seat;
  next.active = (seat + 1) % 4;
  next.seats[seat]?.castle.push({ ...spot, card: null, purse: null, key: false });
  next.rows.village.cards.splice(1, 1);
  next.rows.village.cards.push(NEW);
  next.happened = [
    { t: 'take', seat, deck: 'village', slot: 1, up: false, card: null, ...spot, paid: 0 },
    ...more,
    { t: 'fill', deck: 'village', slot: 2, card: NEW },
  ];
  change?.(next);
  return [before, after];
}
const inRow = (side: 'near' | 'far'): string[] => fronts(one(`.ct-${side}`));
const names = (drawn: Drawn, deck: 'castle' | 'village' = 'village'): string[] =>
  drawn.view.rows[deck].cards.map(cardName);
const goldOf = (seat: number): string => says(one(`[data-seat="${seat}"] .ct-gold b`));

describe('a move on the table', () => {
  it('leaves the rows as they were, with a gap, until the card has landed and the gains are in', () => {
    const [before, after] = turn(1, [{ t: 'gain', seat: 1, gold: 6, keys: 2, whose: 1, from: [] }]);
    resize(PHONE);
    draw(before);
    expect(told).toEqual([]);
    const [left, , right] = names(before);
    draw(after);
    expect(inRow('near')).toEqual([left, right]);
    expect(all('.ct-near .ct-cards > *').map((el) => el.classList.contains('ct-gone'))).toEqual([false, true, false]);
    // Everything else is the new view's already.
    expect(says(one('.ct-now'))).toContain('Morgan');
    expect(flying()).toBeGreaterThan(0);
    pass(719);
    expect(inRow('near')).toEqual([left, right]);
    pass(1);
    expect(inRow('near')).toEqual(names(after));
    pass(400);
    expect(flying()).toBe(0);
    expect(running()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('turns a card placed face down to the back it has in a castle, not to the one of its draw pile', () => {
    const [before, after] = turn(1);
    resize(DESK);
    draw(before);
    draw(after);
    expect(all('.ct-moves .ca-down')).toHaveLength(1);
    expect(all('.ct-moves :is(.ca-pile, .ca-sash, .ca-down.ca-castle, .ca-down.ca-village)')).toHaveLength(0);
  });

  it('does not take the gap for a card, whatever its number', () => {
    const wrong = vi.spyOn(console, 'error').mockImplementation(() => undefined),
      [before, after] = turn(1);
    // The first cards of all have the numbers of the three places.
    for (const drawn of [before, after]) {
      const { cards } = drawn.view.rows.village;
      cards.splice(0, cards.length, ...(drawn === before ? [1, 0, 2] : [1, 2, NEW]));
    }
    resize(PHONE);
    draw(before);
    draw(after);
    expect(inRow('near')).toHaveLength(2);
    pass(2000);
    expect(inRow('near')).toEqual(names(after));
    expect(wrong).not.toHaveBeenCalled();
  });

  it('counts gold, keys and points once the rows move, and not before', () => {
    const [before, after] = turn(1, [{ t: 'gain', seat: 0, gold: 4, keys: 0, whose: 1, from: [0] }], (next) => {
      const you = next.seats[0];
      if (you) you.gold += 4;
      next.mine.points += 3;
      const calico = next.seats[1];
      if (calico) calico.gold -= 5;
    });
    resize(PHONE);
    draw(before);
    const mine = (): number[] => [Number(says(one('.ct-held .ct-gold b'))), Number(says(one('.ct-points b')))],
      [gold = 0, points = 0] = mine(),
      theirs = Number(goldOf(1));
    draw(after);
    pass(700);
    expect(mine()).toEqual([gold, points]);
    expect(Number(goldOf(1))).toBe(theirs);
    pass(100);
    expect(mine()[0]).toBeGreaterThan(gold);
    pass(400);
    expect(mine()).toEqual([gold + 4, points + 3]);
    expect(Number(goldOf(1))).toBe(theirs - 5);
  });

  it('walks to the other row before that is the one in reach, and neither row leaves its place', () => {
    const [before, after] = turn(1, [{ t: 'messenger', to: 'castle' }], (next) => (next.messenger = 'castle'));
    resize(PHONE);
    draw(before);
    draw(after);
    const walk = told.find((one) => one.el.classList.contains('ct-messenger'));
    expect(walk?.timing).toMatchObject({ delay: 420, duration: 400 });
    pass(819);
    expect(inRow('near')).toHaveLength(2);
    expect(says(one('.ct-near h2'))).toBe('Village row');
    pass(1);
    expect(says(one('.ct-near h2'))).toBe('Castle row');
    expect(inRow('near')).toEqual(names(after, 'castle'));
  });

  it.each(SIZES)('finds the Castle row above the Village row wherever he is (%i by %i)', async (...size) => {
    const order = (): (string | undefined)[] => all('.ct-rows [data-row]').map((row) => row.dataset.row);
    for (const messenger of ['village', 'castle'] as const) {
      const drawn = sample('turn-4');
      drawn.view.messenger = messenger;
      for (const offer of drawn.view.mine.offers) offer.reach = drawn.view.rows[messenger].cards.includes(offer.card);
      resize(size);
      draw(drawn);
      expect(order()).toEqual(['castle', 'village']);
      expect(one('.ct-near').dataset.row).toBe(messenger);
      expect(all('.ct-messenger, .ct-lit').map((el) => el.closest<HTMLElement>('[data-row]')?.dataset.row)).toEqual([
        messenger,
        messenger,
      ]);
      // On a phone what a picked card says stands in the place of the other row, on a small one on top.
      await press(one('.ct-near [data-card]'));
      const parts = all('.ct-rows > :is([data-row], .ct-words)').map((el) => el.dataset.row ?? 'words');
      expect(parts).toEqual(
        size[0] === DESK[0]
          ? ['castle', 'village', 'words']
          : size[0] === PHONE[0] && messenger === 'castle'
            ? ['castle', 'words']
            : ['words', messenger],
      );
      escape(document.body);
    }
  });

  it('takes the light with him, which slides over once he is there', () => {
    const [before, after] = turn(1, [{ t: 'messenger', to: 'castle' }], (next) => (next.messenger = 'castle'));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return new DOMRect(0, this.closest('[data-row="castle"]') ? 100 : 400, 300, 150);
    });
    resize(DESK);
    draw(before);
    draw(after);
    const light = (): Told | undefined => told.find((one) => one.el.classList.contains('ct-lit'));
    pass(819);
    expect(light()).toBeUndefined();
    pass(1);
    expect(light()?.frames[0]?.transform).toBe('translate(0px, 300px) scale(1)');
    // Nor does any card of either row, but the new one that comes from its pile.
    const slid = told.filter((one) => one.el.matches('.ct-rows :is([data-card], [data-pile], [data-head])'));
    expect(slid.map((one) => one.el.getAttribute('data-card'))).toEqual([String(NEW)]);
  });

  it('is named at the foot, too, only where he stands', () => {
    // Your first turn, on which you are told where to take a card.
    const [before, after] = turn(3, [{ t: 'messenger', to: 'castle' }], (next) => {
      next.messenger = 'castle';
      next.turn = 0;
    });
    const says_ = (): string[] => [says(one('.ct-foot .ct-next')), says(one('.ct-near .ct-head'))];
    resize(PHONE);
    draw(before);
    draw(after);
    pass(819);
    expect(says_()).toEqual(['Tap a card in the Village row', `Village row The ${MESSENGER} is here`]);
    pass(1);
    expect(says_()).toEqual(['Tap a card in the Castle row', `Castle row ${MESSENGER} is here: take a card`]);
    // With reduced motion he is there at once.
    act(() => put(null));
    still = true;
    draw(before);
    draw(after);
    expect(says_()[0]).toBe('Tap a card in the Castle row');
  });

  it('has the page go to the row you take from once he is there, where both do not fit into the window', () => {
    const [before, after] = turn(3, [{ t: 'messenger', to: 'castle' }], (next) => {
        next.messenger = 'castle';
        next.turn = 12;
      }),
      went: (string | undefined)[] = [],
      places: [string, number, number][] = [
        ['[data-row="castle"]', -85, 161],
        ['[data-row="village"]', 126, 196],
        ['.ct-rows', -124, 612],
        ['.ct-foot', 401, 64],
      ];
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const [, top, height] = places.find(([part]) => this.matches(part)) ?? ['', 0, 0];
      return new DOMRect(0, top, 300, height);
    });
    // jsdom has no scrolling at all.
    Element.prototype.scrollIntoView = function (this: Element) {
      went.push(this.getAttribute('data-row') ?? this.className);
    };
    resize([720, 450]);
    draw(before);
    draw(after);
    pass(819);
    expect(went).toEqual([]);
    pass(1);
    expect(went).toEqual(['castle']);
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('moves with transforms and opacity only', () => {
    const [before, after] = turn(
      1,
      [
        { t: 'gain', seat: 1, gold: 6, keys: 2, whose: 1, from: [] },
        { t: 'messenger', to: 'castle' },
      ],
      (next) => (next.messenger = 'castle'),
    );
    resize(PHONE);
    draw(before);
    draw(after);
    pass(1120);
    pass(500);
    expect(told.length).toBeGreaterThan(8);
    const animated = new Set(told.flatMap((one) => one.frames.flatMap((frame) => Object.keys(frame))));
    animated.delete('offset');
    expect([...animated].sort()).toEqual(['opacity', 'transform']);
  });

  it('leaves the keyboard on its card when that comes to the other row, moving or not', () => {
    for (const quiet of [false, true]) {
      const [before, after] = turn(1, [{ t: 'messenger', to: 'castle' }], (next) => (next.messenger = 'castle'));
      act(() => put(null));
      still = quiet;
      resize(PHONE);
      draw(before);
      const card = one('.ct-near [data-card]'),
        id = card.dataset.card;
      act(() => card.focus());
      draw(after);
      pass(2000);
      expect(one('.ct-far [data-card]').dataset.card).toBe(id);
      expect(document.activeElement).toBe(one('.ct-far [data-card]'));
    }
  });

  it('leaves the keyboard on what comes next once your card is placed, and not on what flies', async () => {
    const [before, after] = turn(0, [], (next) => {
      next.mine.offers = next.mine.offers.filter((o) => next.rows.village.cards.includes(o.card));
    });
    resize(PHONE);
    draw(before);
    await press(all('.ct-near [data-card]')[1] ?? one('body'));
    await press(all('.ct-put')[1] ?? one('body'));
    one('.ct-foot .ct-main').focus();
    await press(one('.ct-foot .ct-main'));
    draw(after);
    expect(flying()).toBe(1);
    expect(document.activeElement).toBe(one('.ct-foot'));
    pass(2000);
    expect(document.activeElement).toBe(one('.ct-foot'));
  });

  it('is over at once when a card is pressed, and the card you press is the one you get', async () => {
    const [before, after] = turn(3);
    resize(PHONE);
    draw(before);
    const [left = '', , right = ''] = names(before);
    draw(after);
    const cards = all('.ct-near [data-card]');
    expect(fronts(one('.ct-near'))).toEqual([left, right]);
    await press(cards[1] ?? one('body'));
    expect(says(one('.ct-words h3'))).toBe(right);
    expect(inRow('near')).toEqual(names(after));
    expect(flying()).toBe(0);
    expect(running()).toBe(0);
    pass(3000);
    expect(running()).toBe(0);
  });

  it('is over at once when another view comes, which then moves by itself', () => {
    const [before, after] = turn(1),
      third = structuredClone(after);
    third.view.happened = [];
    resize(PHONE);
    draw(before);
    draw(after);
    pass(200);
    draw(third);
    expect(inRow('near')).toEqual(names(after));
    expect(flying()).toBe(0);
    expect(running()).toBe(0);
    // Only what is said aloud comes a moment later.
    pass(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not move at all with reduced motion, in a hidden tab, or after a view that was missed', () => {
    const quiet = (set: () => void, change?: (after: Drawn) => void): void => {
      const [before, after] = turn(1);
      change?.(after);
      act(() => put(null));
      draw(before);
      set();
      draw(after);
      expect(inRow('near')).toEqual(names(after));
      expect(told).toEqual([]);
      still = hidden = false;
    };
    resize(PHONE);
    quiet(() => (still = true));
    quiet(() => (hidden = true));
    quiet(
      () => undefined,
      ({ view }) => (view.rows.village.cards = [70, 71, 72]),
    );
  });

  it('is over when the tab is hidden, and when the table goes', () => {
    const [before, after] = turn(1);
    resize(PHONE);
    draw(before);
    draw(after);
    pass(100);
    hidden = true;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(running()).toBe(0);
    expect(flying()).toBe(0);
    expect(inRow('near')).toEqual(names(after));
    hidden = false;
    pass(2000);
    expect(running()).toBe(0);

    act(() => put(null));
    draw(before);
    pass(200);
    draw(after);
    expect(running()).toBeGreaterThan(0);
    act(() => put(null));
    expect(running()).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reads every box before it writes anything', () => {
    const [before, after] = turn(1, [{ t: 'gain', seat: 1, gold: 6, keys: 2, whose: 1, from: [0, 1] }], (next) => {
      const calico = next.seats[1];
      if (calico) calico.gold += 6;
    });
    resize(PHONE);
    draw(before);
    // What React does to the page comes first. Then: r for a box that is read, w for a copy or an animation.
    let order = '';
    const spied = (name: 'getBoundingClientRect' | 'append' | 'animate', sign: string): void => {
      const now = Element.prototype[name],
        real = ((vi.isMockFunction(now) && now.getMockImplementation()) || now) as (...args: unknown[]) => unknown;
      vi.spyOn(Element.prototype, name).mockImplementation(function (this: Element, ...args: unknown[]) {
        order += sign;
        return real.apply(this, args) as never;
      });
    };
    spied('getBoundingClientRect', 'r');
    spied('append', 'w');
    spied('animate', 'w');
    draw(after);
    expect(flying()).toBe(5);
    expect(order).toMatch(/^r+w+$/);
  });

  it('shows gold and keys only once the card has landed, and next to each other', () => {
    const [before, after] = turn(1, [{ t: 'gain', seat: 1, gold: 6, keys: 2, whose: 1, from: [] }]);
    resize(PHONE);
    draw(before);
    draw(after);
    /** The copy with this sign: how it is seen until it starts, and where its middle is then. */
    const start = (sign: string): { seen: unknown; soon: unknown; x: number } => {
      const flight = one(`.ct-moves > :has(> ${sign})`),
        [first, second] = told.find((x) => x.el === flight)?.frames ?? [],
        dx = Number(/^translate\((-?[\d.]+)px/.exec(String(first?.transform))?.[1]);
      return {
        seen: first?.opacity,
        soon: second?.opacity,
        x: parseFloat(flight.style.left) + parseFloat(flight.style.width) / 2 + dx,
      };
    };
    const coin = start('.ca-coin'),
      key = start('.ca-key');
    expect([coin.seen, coin.soon, key.seen, key.soon]).toEqual([0, 1, 0, 1]);
    // Signs of 100 that start half as large again.
    expect(key.x - coin.x).toBe(150);
    // The card itself is there from the start.
    expect(told.find((x) => x.el === one('.ct-moves > :has(> .ct-card)'))?.frames[0]?.opacity).toBe(1);
  });

  it('flies your card to its spot also when it asks you something and the rows make room for that', () => {
    const [before, after] = turn(0, [], (next) => {
      const asking = sample('choice-banker').view;
      next.turn = 8;
      next.active = 0;
      next.phase = 'choice';
      next.rows.village.cards.pop();
      next.happened = [{ t: 'take', seat: 0, deck: 'village', slot: 1, up: true, card: 34, row: 0, col: 1, paid: 2 }];
      next.choice = asking.choice;
    });
    resize(PHONE);
    draw(before);
    draw(after);
    expect(all('.ct-choice')).toHaveLength(1);
    expect(flying()).toBe(1);
    pass(2000);
    expect(flying()).toBe(0);
  });
});

describe('one move after another', () => {
  const X = [100, 210, 320],
    PILE = new DOMRect(0, 300, 60, 84),
    MOVE = /translate\(([-\d.]+)px, ([-\d.]+)px\)(?: scale\(([-\d.]+)\))?/;

  /** As in a browser: a card lies in its place in the row, and has the transform of what animates it. */
  function boxOf(this: Element): DOMRect {
    if (this.matches('.ct-table')) return new DOMRect(0, 0, 390, 844);
    if (this.matches('.ct-backs')) return PILE;
    if (!this.matches('.ct-rows .ct-cards > *')) return new DOMRect(5, 5, 40, 56);
    const x = X[[...(this.parentElement?.children ?? [])].indexOf(this)] ?? 0,
      box = new DOMRect(x, this.closest('.ct-near') ? 300 : 100, 100, 140),
      slides = told.findLast((one) => one.el === this && !one.cancelled),
      [, dx, dy, scale = 1] = (MOVE.exec(String(slides?.frames[0]?.transform)) ?? []).map(Number);
    if (dx === undefined || dy === undefined) return box;
    // Its first frame, for as long as it runs: nothing on this page may ask in between.
    const [w, h] = [box.width * scale, box.height * scale];
    return new DOMRect(box.x + dx + (box.width - w) / 2, box.y + dy + (box.height - h) / 2, w, h);
  }
  beforeEach(() => void vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(boxOf));

  /** The view after `seat` took the card at `slot` of the row in reach, and `card` came from the pile. */
  function took({ view, table }: Drawn, slot: number, card: number): Drawn {
    const next = structuredClone(view),
      seat = view.active,
      { cards } = next.rows.village;
    next.turn++;
    next.active = (seat + 1) % 4;
    next.seats[seat]?.castle.push({ row: 2, col: 0, card: null, purse: null, key: false });
    cards.splice(slot, 1);
    cards.push(card);
    next.happened = [
      { t: 'take', seat, deck: 'village', slot, up: false, card: null, row: 2, col: 0, paid: 0 },
      { t: 'fill', deck: 'village', slot: 2, card },
    ];
    return { view: next, table };
  }
  const first = (): Drawn => {
    const drawn = sample('turn-4');
    drawn.view.active = 1;
    drawn.view.turn = 9;
    return drawn;
  };
  /** Where the middle of the card that flies is at first, and how wide it is there. */
  function starts(): number[] {
    const flight = one('.ct-flight'),
      [, dx = 0, dy = 0] = (MOVE.exec(String(told.find((t) => t.el === flight)?.frames[0]?.transform)) ?? []).map(
        Number,
      ),
      { left, top, width, height } = flight.style;
    return [
      parseFloat(left) + parseFloat(width) / 2 + dx,
      parseFloat(top) + parseFloat(height) / 2 + dy,
      parseFloat(width),
    ];
  }

  it.each([0, 1, 2])('starts from where the card at place %i lies, after the rows have moved', (slot) => {
    const one = first(),
      two = took(one, 0, NEW);
    resize(PHONE);
    draw(one);
    draw(two);
    // React draws the rows when the first of these is over, as it would in a browser.
    pass(420);
    pass(2580);
    expect(running()).toBe(0);
    draw(took(two, slot, 70));
    expect(starts()).toEqual([(X[slot] ?? 0) + 50, 370, 100]);
  });

  it('does so too when the next view comes while the rows still move', () => {
    const one = first(),
      two = took(one, 0, NEW);
    resize(PHONE);
    draw(one);
    draw(two);
    pass(420);
    pass(100);
    expect(running()).toBeGreaterThan(0);
    draw(took(two, 2, 70));
    expect(starts()).toEqual([370, 370, 100]);
  });

  it('starts from the gap when the next view comes before the rows have moved', () => {
    const one = first(),
      two = took(one, 0, NEW);
    resize(PHONE);
    draw(one);
    draw(two);
    pass(200);
    // The card lay at place 1 when it was last drawn. By now it is at place 0, and so is the gap.
    draw(took(two, 0, 70));
    expect(all('.ct-near .ct-cards > *').map((el) => el.classList.contains('ct-gone'))).toEqual([true, false, false]);
    expect(starts()).toEqual([150, 370, 100]);
  });
});

describe('a finger on a card while the rows change', () => {
  /** What a browser tells of a finger at a place. It has the button's box, 100 by 140, to be in. */
  const at = (type: string, el: Element, x: number, y: number, timeStamp = 0): void => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 });
    Object.defineProperties(event, {
      isPrimary: { value: true },
      pointerType: { value: 'touch' },
      timeStamp: { value: timeStamp },
    });
    act(() => void el.dispatchEvent(event));
  };
  const middle = (el: Element): [x: number, y: number] => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return [x + width / 2, y + height / 2];
  };
  const card = (side: 'near' | 'far', n: number): HTMLElement => {
    const found = all(`.ct-${side} [data-card]`)[n];
    if (!found) throw new Error('No such card');
    return found;
  };
  /**
   * It comes down on a card of the row in reach just before he has arrived at the other one, on your turn.
   * On a small phone that row then becomes one line, and the card another button.
   */
  function down(size = SMALL): { id: string; name: string; x: number; y: number } {
    const [before, after] = turn(3, [{ t: 'messenger', to: 'castle' }], (next) => {
      next.messenger = 'castle';
      next.turn = 12;
    });
    resize(size);
    draw(before);
    draw(after);
    pass(800);
    const el = card('near', 0),
      [x, y] = middle(el);
    at('pointerdown', el, x, y);
    return { id: el.dataset.card ?? '', name: fronts(el)[0] ?? '', x, y };
  }
  const explained = (): string | undefined => all('dialog h2').map(says)[0];

  it('presses the card it came down on, and not the one that is there when it is lifted', () => {
    const { id, name, x, y } = down();
    pass(20);
    const other = card('near', 0);
    expect(other.dataset.card).not.toBe(id);
    at('pointerup', other, x, y, 80);
    at('click', other, x, y, 80);
    // Out of reach now, so it can only be read about.
    expect(explained()).toBe(name);
    expect(all('.ct-picked')).toEqual([]);
    // Once.
    act(() => button('Close').click());
    pass(1000);
    expect(explained()).toBeUndefined();
  });

  it('does so too when only the click finds another card there', () => {
    const { name, x, y } = down();
    at('pointerup', card('near', 0), x, y, 10);
    pass(20);
    expect(explained()).toBeUndefined();
    at('click', card('near', 0), x, y, 20);
    expect(explained()).toBe(name);
  });

  it('does so too when no click comes, because the button is gone', () => {
    const { name, x, y } = down();
    pass(20);
    at('pointerup', one('.ct-near'), x, y, 80);
    expect(explained()).toBeUndefined();
    pass(100);
    expect(explained()).toBe(name);
  });

  it('does so too, and once, when the button is still there and has moved away from under it', () => {
    const { id, name, x, y } = down(PHONE),
      el = one(`[data-card="${id}"]`);
    pass(20);
    // Its row has folded up below the other one. It is the same button, and a browser tells it of the finger.
    expect(one(`.ct-far [data-card="${id}"]`)).toBe(el);
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 500, 100, 140));
    at('pointerup', el, x, y, 80);
    expect(explained()).toBeUndefined();
    pass(100);
    expect(explained()).toBe(name);
    act(() => button('Close').click());
    pass(1000);
    expect(explained()).toBeUndefined();
  });

  it('presses no key that has come under it', () => {
    const [before, after] = turn(3, [], (next) => (next.turn = 12));
    before.view.happened = [{ t: 'key', seat: 2, use: 'cards' }];
    resize(PHONE);
    draw(before);
    const line = one('.ct-last'),
      [x, y] = middle(line);
    at('pointerdown', line, x, y);
    draw(after);
    const key = all('.ct-keyed button')[1] ?? line;
    at('pointerup', key, x, y);
    at('click', key, x, y);
    expect(send).not.toHaveBeenCalled();
    // The next one is meant.
    at('pointerdown', key, x, y);
    at('pointerup', key, x, y);
    at('click', key, x, y);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('is no press when it slips, or when the page scrolls under it', () => {
    for (const type of ['pointermove', 'pointercancel']) {
      const { x, y } = down();
      at(type, card('near', 0), x, y + 20);
      pass(20);
      at('pointerup', card('near', 0), x, y + 20);
      expect(explained()).toBeUndefined();
      act(() => put(null));
    }
  });

  it('is one press on a card that stays where it is', () => {
    const drawn = sample('turn-4');
    resize(PHONE);
    draw(drawn);
    const el = card('near', 1),
      [x, y] = middle(el);
    for (const type of ['pointerdown', 'pointerup', 'click']) at(type, el, x, y);
    expect(says(one('.ct-words h3'))).toBe(names(drawn)[1]);
    expect(explained()).toBeUndefined();
  });
});
