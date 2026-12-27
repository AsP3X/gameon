// @vitest-environment jsdom
/* How a name is cut. The test page has no layout, so its letters are 10 px wide and "…" is 12. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Name, Names, TileName } from './Name';
import { plain } from './words';
import type { ReactNode } from 'react';

let host: HTMLElement;
let root: Root;
/** How wide a name's box can be, in px. */
let room = 1000;
const width = (el: Element): number => 10 * (el.textContent ?? '').length;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  room = 1000;
  host = document.body.appendChild(document.createElement('div'));
  host.innerHTML = '<style>bdi { font-size: 10px }</style><p></p>';
  root = createRoot(host.querySelector('p') ?? host);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return width(this);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return Math.min(width(this), room);
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { width: Math.min(width(this), room) } as DOMRect;
  });
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return { width: 10 * (this.endOffset - this.startOffset) } as DOMRect;
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({ width: 12 }),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const draw = (node: ReactNode): void => act(() => root.render(node));
const names = (): HTMLElement[] => [...host.querySelectorAll('bdi')];
const wide = (at = 0): number => parseFloat(names()[at]?.style.width ?? '');

describe("a player's name", () => {
  it('stands by itself, whichever way it is written, and is text that turns nothing', () => {
    draw(<Name>{'\u202e<b>evil</b>\u2066'}</Name>);
    const [name] = names();
    expect(name?.getAttribute('dir')).toBe('auto');
    expect(name?.textContent).toBe('<b>evil</b>');
    expect(name?.children).toHaveLength(0);
  });

  it('ends where its dots do when it is cut, so that no gap stands before what follows', () => {
    room = 87;
    draw(<Name hugs>Maximiliane</Name>);
    // Seven letters and the dots: 82 of the 87 px. The whole name is still there to be read.
    expect(wide()).toBeCloseTo(8.23);
    expect(names()[0]?.textContent).toBe('Maximiliane');
    // No space before the dots.
    draw(<Name hugs>Maximi liane</Name>);
    expect(wide()).toBeCloseTo(7.23);
  });

  it('is cut between two letters, never within one, however many signs that is made of', () => {
    // A family of five signs, eight places long: 80 px each here.
    room = 200;
    draw(<Name hugs>{'\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'.repeat(4)}</Name>);
    expect(wide()).toBeCloseTo(17.23);
  });

  it('has the width it needs where there is room, also when there was none before', () => {
    room = 87;
    draw(<Name hugs>Maximiliane</Name>);
    room = 1000;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(names()[0]?.getAttribute('style')).toBeNull();
    room = 87;
    draw(<Name hugs>Anne</Name>);
    expect(names()[0]?.getAttribute('style')).toBeNull();
  });

  it('is cut by itself in a list, where "You" stays whole', () => {
    room = 87;
    draw(<Names of={['You', 'Maximiliane', 'Anne']} you="You" className="cc-name" />);
    expect(host.querySelector('p')?.textContent).toBe('You, Maximiliane and Anne');
    expect(names().map((name) => name.textContent)).toEqual(['Maximiliane', 'Anne']);
    expect(wide(0)).toBeCloseTo(8.23);
    expect(wide(1)).toBeNaN();
  });

  it('marks a line in which one is cut, when all of them are measured', () => {
    // With the mark a line is as wide as what is in it (castle-count.css): a name that is measured then is whole.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { width: this.closest('[data-cut]') ? width(this) : Math.min(width(this), room) } as DOMRect;
    });
    const line = host.querySelector('p');
    room = 87;
    draw(<Names of={['Maximiliane', 'Bartholomew']} you="You" className="cc-name" />);
    expect([wide(0), wide(1)]).toEqual([expect.closeTo(8.23), expect.closeTo(8.23)]);
    expect(line?.hasAttribute('data-cut')).toBe(true);
    draw(<Names of={['Anne', 'Morgan']} you="You" className="cc-name" />);
    expect([wide(0), wide(1)]).toEqual([NaN, NaN]);
    expect(line?.hasAttribute('data-cut')).toBe(false);
  });

  it('turns nothing in a sentence either', () => {
    expect(plain('\u202eevil\u2066 \u0623\u062d\u0645\u062f\u200f')).toBe('evil \u0623\u062d\u0645\u062f');
  });
});

describe("a guest's name in a tile", () => {
  const tile = (name: string, ...others: string[]): void =>
    draw(
      <TileName className="ct-name" among={[name, ...others]}>
        {name}
      </TileName>,
    );
  /** What is seen of it; all of it is read aloud. */
  const seen = (): string => {
    const [name] = names(),
      gone = name?.classList.contains('ct-cut') ? (name.querySelector('.ct-guest')?.textContent ?? '') : '';
    return (name?.textContent ?? '').slice(gone.length);
  };

  it('is its number where the whole does not fit', () => {
    room = 60;
    tile('Guest 4877', 'Guest 4805');
    expect(seen()).toBe('4877');
    expect(names()[0]?.textContent).toBe('Guest 4877');
    // With room again it is whole.
    room = 1000;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(seen()).toBe('Guest 4877');
  });

  it('is never what another player is called', () => {
    room = 60;
    tile('Guest 4877', '4877');
    expect(seen()).toBe('Guest 4877');
    tile('Guest 4877', '\u200b4877 ');
    expect(seen()).toBe('Guest 4877');
  });

  it('is only that: any other name stays as it is', () => {
    room = 60;
    for (const name of ['Guest Anne', 'guest 4877', 'Guest 48 77', 'Guest', 'Maximiliane']) {
      tile(name);
      expect(seen()).toBe(name);
    }
  });
});
