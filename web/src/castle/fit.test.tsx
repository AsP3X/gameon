// @vitest-environment jsdom
/* How a line about a player finds room. The test page has no layout, so it gets a small one: a letter is half
   as wide as the line's letters are high, "…" is as wide as they are high, and words break at any letter. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useLine, useLines, useNotice } from './fit';
import { Name } from './Name';
import { CARD_NAME } from './names';

/** The letters of the line where nothing makes them smaller, in px, and how wide "…" is. */
let size: number;
const DOTS = 16;
/** What the line has beside your clock, and what is added when it leaves the middle. */
const MORE = 46;
let room: number;
let host: HTMLElement, root: Root;
/** How often the page was asked whether something finds room. */
let asked: number;

const lineOf = (el: Element): HTMLElement | null => el.closest<HTMLElement>('.ct-told, .ct-news');
/** "Your turn" has letters of 20 px, and is as high as they are. */
const titleSize = (): number => parseFloat(host.querySelector<HTMLElement>('.ct-now')?.style.fontSize || '20');
const sizeOf = (el: Element): number =>
  el.closest('.ct-now') ? titleSize() : parseFloat(lineOf(el)?.style.fontSize || `${size}`);
const letters = (el: Element): number => ((el.textContent ?? '').length * sizeOf(el)) / 2;
const has = (el: Element, name: string): boolean => lineOf(el)?.classList.contains(name) ?? false;
/** The line of a move once it has been told to, and a notice always. */
const runsOn = (el: Element): boolean => has(el, 'ct-wrap') || has(el, 'ct-news');
const roomOf = (el: Element): number => room + (has(el, 'ct-aside') ? MORE : 0);
/** In a line that runs on a name can have six tenths of it, or what it is left; else it has what the words leave. */
function nameWidth(el: Element): number {
  const words = letters(el.parentElement ?? el) - letters(el),
    left = parseFloat((el instanceof HTMLElement && el.style.maxWidth) || 'Infinity') * sizeOf(el),
    most = runsOn(el) ? Math.min(left, 0.6 * roomOf(el)) : roomOf(el) - words;
  return Math.max(0, Math.min(letters(el), most));
}
const wordsAndName = (el: Element, name: Element): number => letters(el) - letters(name) + nameWidth(name);
function linesOf(line: Element): number {
  const name = line.querySelector('bdi');
  return runsOn(line) && name ? Math.ceil(wordsAndName(line, name) / roomOf(line)) : 1;
}
const width = (el: Element): number =>
  el.matches('bdi') ? nameWidth(el) : el.matches('.ct-did') ? Math.min(letters(el), roomOf(el)) : roomOf(el);
function content(el: Element): number {
  const name = el.querySelector('bdi');
  if (el.matches('bdi')) return letters(el);
  return !name || runsOn(el) ? width(el) : Math.max(width(el), wordsAndName(el, name));
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  [room, size, asked] = [1000, 16, 0];
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  const on = (what: 'scrollWidth' | 'clientWidth' | 'offsetHeight' | 'clientHeight', of: (el: Element) => number) =>
    vi.spyOn(HTMLElement.prototype, what, 'get').mockImplementation(function (this: HTMLElement) {
      return of(this);
    });
  on('scrollWidth', (el) => {
    asked++;
    return content(el);
  });
  on('clientWidth', width);
  on('offsetHeight', (el) => linesOf(el) * sizeOf(el));
  on('clientHeight', () => 52);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // The line stands under "Your turn".
    const title = host.querySelector('.ct-now'),
      high = title ? titleSize() : 0,
      [top, bottom] = this === title ? [0, high] : [high, high + linesOf(this) * sizeOf(this)];
    return { width: width(this), top, bottom } as DOMRect;
  });
  Range.prototype.getBoundingClientRect = function (this: Range) {
    const el = this.startContainer.parentElement ?? host;
    return { width: ((this.endOffset - this.startOffset) * sizeOf(el)) / 2 } as DOMRect;
  };
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (el) => ({ fontSize: `${sizeOf(el)}px`, lineHeight: `${sizeOf(el)}px`, paddingTop: '0px' }) as CSSStyleDeclaration,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({ width: DOTS }),
  } as unknown as CanvasRenderingContext2D);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface Said {
  name: string;
  did: string;
  brief?: string;
  /** With ✕ at the beginning of the foot, and your clock at its end. */
  cross?: boolean;
  clock?: boolean;
}
function Line({ name, did, brief, cross, clock }: Said) {
  const [line, words] = useLines<HTMLParagraphElement>(did, brief),
    who = <Name hugs>{name}</Name>;
  return (
    <div className={cross ? 'ct-foot ct-placing' : 'ct-foot'}>
      {clock && <span className="ct-mine" />}
      <div>
        <p className="ct-now">Your turn</p>
        <p className="ct-told" ref={line}>
          <span className="ct-did">
            {who}
            {` ${words}`}
          </span>
        </p>
      </div>
    </div>
  );
}
const Notice = ({ name, did }: { name: string; did: string }) => (
  <div className="ct-foot">
    <div>
      <p className="ct-now">Your turn</p>
      <p className="ct-news" ref={useNotice()}>
        <Name hugs>{name}</Name> {did}
      </p>
    </div>
  </div>
);
/** What became of the line: its words, the size of its letters, and the classes that make room. */
function now(): [string, number, string] {
  const line = host.querySelector<HTMLElement>('.ct-told, .ct-news');
  if (!line) throw new Error('There is no line');
  return [line.textContent ?? '', sizeOf(line), [...line.classList].filter((c) => !/told|news/.test(c)).join(' ')];
}
function drawn(name: string, did: string, brief?: string): [string, number, string] {
  act(() => root.render(<Line name={name} did={did} brief={brief} />));
  return now();
}
/** The longest name of a card, and one of the shorter ones. */
const QUEEN = CARD_NAME['her-majesty-the-queen'],
  MONK = CARD_NAME.monk;
const FACE_DOWN = ['placed a card face down.', 'played face down.'] as const;
/** The whole width left of the clock has room for so many letters of `size` px, and a half one more. */
const makeRoom = (count: number, size: number): void => void (room = ((count + 0.5) * size) / 2 - MORE);

describe('a line about a player', () => {
  it('is as it is where there is room', () => {
    expect(drawn('Anne', ...FACE_DOWN)).toEqual(['Anne placed a card face down.', 16, '']);
  });

  it('first takes all the width left of your clock', () => {
    makeRoom(29, 16);
    expect(drawn('Anne', ...FACE_DOWN)).toEqual(['Anne placed a card face down.', 16, 'ct-aside']);
  });

  it('then has smaller letters, as large as they can be and never under 12 px', () => {
    makeRoom(29, 14);
    expect(drawn('Anne', ...FACE_DOWN)).toEqual(['Anne placed a card face down.', 14, 'ct-aside']);
    makeRoom(29, 12);
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(now()).toEqual(['Anne placed a card face down.', 12, 'ct-aside']);
  });

  it('then says the same in fewer words, whose letters can be larger again', () => {
    makeRoom(22, 13);
    expect(drawn('Anne', ...FACE_DOWN)).toEqual(['Anne played face down.', 13, 'ct-aside']);
  });

  it('then goes on in a second line', () => {
    // Twice 123 px: its 32 letters have 256 at 16 px, and 240 at 15.
    makeRoom(20, 12);
    expect(drawn('Anne', `took ${QUEEN}.`)).toEqual([`Anne took ${QUEEN}.`, 15, 'ct-aside ct-wrap ct-two']);
  });

  it("has all of a guest's name before it has larger letters", () => {
    // At 16 px there would be room for "Gue…".
    makeRoom(35, 13);
    expect(drawn('Guest 4877', ...FACE_DOWN)).toEqual(['Guest 4877 placed a card face down.', 13, 'ct-aside']);
    expect(host.querySelector('bdi')?.getAttribute('style')).toBeNull();
  });

  it('cuts a name to three letters where nothing else is left, and never further', () => {
    // Two lines of 24 letters: with ten of the name the sentence would need a third.
    makeRoom(24, 12);
    const [, size, classes] = drawn('Maximilian-Alexa', 'brought new cards, and the last one is gone.');
    expect([size, classes]).toEqual([12, 'ct-aside ct-wrap ct-two']);
    // In sizes of its own letters, "…" is one wide and a letter a half.
    expect(parseFloat(host.querySelector('bdi')?.style.width ?? '')).toBeGreaterThan(1 + 3 / 2);
  });

  it('is no smaller in a notice whose name is cut, as long as that keeps ten letters', () => {
    // Six tenths of 200 px hold 13 letters of 16 px and "…".
    room = 200;
    act(() => root.render(<Notice name={'W'.repeat(24)} did={`took the ${MONK}.`} />));
    expect(now().slice(1)).toEqual([16, 'ct-two']);
    expect(parseFloat(host.querySelector('bdi')?.style.width ?? '')).toBeGreaterThan(1 + 10 / 2);
  });

  it('that stays one line has smaller letters only, but no title in small print', () => {
    const Title = ({ name }: { name: string }) => (
      <div className="ct-foot">
        <p className="ct-told" ref={useLine()}>
          <Name hugs>{name}</Name> is choosing
        </p>
      </div>
    );
    const title = (name: string): [string, number, string] => {
      act(() => root.render(<Title key={`${name} ${room}`} name={name} />));
      return now();
    };
    // 22 letters of 13 px, and half a one.
    room = 146;
    expect(title('Guest 4877')).toEqual(['Guest 4877 is choosing', 13, '']);
    // All of the name would be there at 14 px, which is too small beside what it was. Three letters are at 19.
    [size, room] = [22, 160];
    expect(title('Guest 4877')).toEqual(['Guest 4877 is choosing', 19, '']);
  });

  it('is asked once for the same, however often the table is drawn', () => {
    makeRoom(22, 13);
    const said = { name: 'Anne', did: FACE_DOWN[0], brief: FACE_DOWN[1] },
      draw = (more: Partial<Said> = {}): number => {
        const before = asked;
        act(() => root.render(<Line {...said} {...more} />));
        return asked - before;
      };
    expect(draw()).toBeGreaterThan(0);
    const settled = now();
    expect([draw(), draw(), draw()]).toEqual([0, 0, 0]);
    expect(now()).toEqual(settled);
    // What it depends on: the clock, the cross, the words, the name, and how wide it is.
    expect(draw({ clock: true })).toBeGreaterThan(0);
    expect(draw({ clock: true })).toBe(0);
    expect(draw({ clock: true, cross: true })).toBeGreaterThan(0);
    expect(draw()).toBeGreaterThan(0);
    expect(draw({ name: 'Morgan' })).toBeGreaterThan(0);
    expect(draw({ did: `took the ${MONK}.`, brief: undefined })).toBeGreaterThan(0);
    expect(draw()).toBeGreaterThan(0);
    room = 1000;
    expect(draw()).toBeGreaterThan(0);
    expect(now()).toEqual(['Anne placed a card face down.', 16, '']);
  });

  it('keeps the mark of its two lines where the page runs every effect twice', () => {
    makeRoom(20, 12);
    act(() =>
      root.render(
        <StrictMode>
          <Line name="Anne" did={`took ${QUEEN}.`} />
        </StrictMode>,
      ),
    );
    expect(now()[2]).toBe('ct-aside ct-wrap ct-two');
    expect(host.querySelector('.ct-foot')?.hasAttribute('data-two')).toBe(true);
    act(() => root.render(<div className="ct-foot" />));
    expect(host.querySelector('[data-two]')).toBeNull();
  });

  it('gives way to the title above it, and that to the line only where nothing else helps', () => {
    const notice = (letters: number, long = 30): [number, number] => {
      size = letters;
      act(() => root.render(<Notice key={`${letters} ${long}`} name="Anne" did={'x'.repeat(long)} />));
      return [titleSize(), now()[1]];
    };
    // Two lines: the foot has 52 px for them and the title.
    room = 200;
    expect(notice(16)).toEqual([20, 16]);
    expect(notice(19)).toEqual([20, 16]);
    // Three lines even of the smallest letters: the title has what they leave.
    expect(notice(19, 90)).toEqual([16, 12]);
    // Nothing is left of that after another window.
    room = 1000;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect([titleSize(), now()[1]]).toEqual([20, 19]);
  });

  it('stays in the middle as a notice where a title that is a hair smaller is enough for it', () => {
    // Two lines of it leave 19 px and a little more.
    [room, size] = [200, 16.5];
    act(() => root.render(<Notice name="Anne" did={'x'.repeat(30)} />));
    expect([titleSize(), ...now().slice(1)]).toEqual([19, 16.5, 'ct-two']);
  });

  it('never has larger letters than the title above it, whose name can need smaller ones', () => {
    const Both = ({ name }: { name: string }) => (
      <div className="ct-foot">
        <div>
          <p className="ct-now">
            <Name hugs>{name}</Name> is choosing
          </p>
          <p className="ct-told" ref={useLine()}>
            Then you
          </p>
        </div>
      </div>
    );
    const sizes = (name: string): [number, number] => {
      act(() => root.render(<Both name={name} />));
      return [titleSize(), now()[1]];
    };
    [room, size] = [200, 19];
    expect(sizes('Anne')).toEqual([20, 19]);
    // Ten letters of the name, "…" and the words after it take 200 px at 16 px.
    expect(sizes('Maximilian-Alexa')).toEqual([16, 16]);
    expect(sizes('Anne')).toEqual([20, 19]);
  });

  it('counts a name as cut as soon as the page would paint "…"', () => {
    const Title = () => (
      <div className="ct-foot">
        <p className="ct-told" ref={useLine()}>
          <Name hugs>Guest 4877</Name> is choosing
        </p>
      </div>
    );
    // Its 22 letters take 176 px.
    room = 175.97;
    act(() => root.render(<Title />));
    expect(now()).toEqual(['Guest 4877 is choosing', 15, '']);
  });

  it('is asked again when the window has changed, and has nothing left of what it gave way by', () => {
    makeRoom(22, 13);
    drawn('Anne', ...FACE_DOWN);
    room = 1000;
    act(() => void window.dispatchEvent(new Event('resize')));
    expect(now()).toEqual(['Anne placed a card face down.', 16, '']);
  });

  it('has the words of the next move', () => {
    makeRoom(22, 13);
    drawn('Anne', ...FACE_DOWN);
    expect(drawn('Anne', `took the ${MONK}.`)[0]).toBe(`Anne took the ${MONK}.`);
    expect(drawn('Anne', ...FACE_DOWN)[0]).toBe('Anne played face down.');
  });
});
