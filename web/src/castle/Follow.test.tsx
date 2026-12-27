// @vitest-environment jsdom
/* A window that is lower than the table, as in a page zoomed to 200 %: the page goes where the game goes on. */
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { all, atTable, DESK, draw, escape, one, PHONE, press, show } from './onTable';
import type { Size } from './onTable';
import { sample } from './fake';

const LOW: Size = [720, 450];

/** Where the browser has drawn the parts of the table, from the window's upper edge. */
let drawn: Record<string, [top: number, bottom: number]>;
const went: string[] = [];

atTable();
beforeEach(() => {
  went.length = 0;
  drawn = {};
  const of = (el: Element): string | undefined => Object.keys(drawn).find((part) => el.matches(part));
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [top, bottom] = drawn[of(this) ?? ''] ?? [0, 0];
    return new DOMRect(0, top, 300, bottom - top);
  });
  vi.stubGlobal(
    'DOMRect',
    class {
      constructor(
        readonly left: number,
        readonly top: number,
        readonly width: number,
        readonly height: number,
      ) {}
      get right(): number {
        return this.left + this.width;
      }
      get bottom(): number {
        return this.top + this.height;
      }
    },
  );
  // jsdom has no scrolling at all.
  Element.prototype.scrollIntoView = function (this: Element) {
    went.push(of(this) ?? this.className);
  };
});

describe('where the table is higher than the window', () => {
  /** Scrolled down to the castle, with the foot over the last 49 px. */
  const below = (): void => {
    drawn = { '.ct-near': [-85, 76], '.ct-rows': [-124, 128], '.ct-foot': [401, 465] };
  };

  it('a decision opens in view', () => {
    show('asking', LOW);
    went.length = 0;
    drawn = { '.ct-rows': [-170, 128], '.ct-foot': [401, 465] };
    draw(sample('choice-banker'));
    expect(went).toEqual(['.ct-rows']);
    expect(all('.ct-choice.ct-rows')).toHaveLength(1);
  });

  it('your next turn starts with the rows in view, and only starts so', () => {
    show('planning', LOW);
    below();
    draw(sample('planning'));
    expect(went).toEqual([]);
    const yours = sample('turn-4');
    draw(yours);
    expect(went).toEqual(['.ct-rows']);
    // The same turn once more, after a key: whoever has scrolled since stays there.
    const later = structuredClone(yours);
    later.view.keyUses = [];
    draw(later);
    expect(went).toHaveLength(1);
    // The others have moved at once, and it is your turn again.
    const next = structuredClone(yours);
    next.view.turn += next.view.seats.length;
    draw(next);
    expect(went).toHaveLength(2);
  });

  it('shows the row you take from where both do not fit', () => {
    show('planning', LOW);
    drawn = { '.ct-near': [126, 322], '.ct-rows': [-54, 488], '.ct-foot': [401, 465] };
    draw(sample('turn-4'));
    expect(went).toEqual([]);
    drawn['.ct-near'] = [-85, 76];
    const next = structuredClone(sample('turn-4'));
    next.view.turn += next.view.seats.length;
    draw(next);
    expect(went).toEqual(['.ct-near']);
  });

  it('leaves alone whoever has a card picked and looks for its spot', async () => {
    show('planning', LOW);
    const card = all('.ct-rows [data-card]').at(-1);
    if (card) await press(card);
    expect(all('.ct-picked')).toHaveLength(1);
    below();
    draw(sample('turn-4'));
    // Not either when the card is put back later: only the start of a turn goes there.
    escape(document.body);
    expect(all('.ct-picked')).toEqual([]);
    expect(went).toEqual([]);
  });

  it('nothing moves where they are in view', () => {
    for (const [size, foot] of [
      [PHONE, 780],
      [DESK, 844],
    ] as const) {
      show('planning', size);
      drawn = { '.ct-near': [195, 370], '.ct-rows': [84, 780], '.ct-foot': [foot, foot + 56] };
      draw(sample('turn-4'));
      draw(sample('choice-banker'));
    }
    expect(one('.ct-table')).toBeDefined();
    expect(went).toEqual([]);
  });
});
