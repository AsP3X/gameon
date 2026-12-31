/* What the tests of the table share: a table drawn from a sample in a window of a given size, and
   the few ways to look at it and to press something. Only tests import this. */
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, vi } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { TableInfo, View } from '../protocol/generated/castle';
import { prefs } from '../tableview/state';
import type { CastleClient } from './client';
import { sample } from './fake';
import { accepted, cutOff, following, momentOf, NOTHING, refused, sending } from './own';
import type { Own, Seen } from './own';
import { Table } from './Table';

export interface Drawn {
  view: View;
  table: TableInfo;
}
export type Size = [width: number, height: number];
export const PHONE: Size = [390, 844];
export const SMALL: Size = [360, 664];
export const DESK: Size = [1440, 900];
export const SIZES: Size[] = [PHONE, SMALL, DESK];

let root: Root;
let box: HTMLElement;
export const onLeave = vi.fn<() => void>();
export const onRules = vi.fn<() => void>();
export const send = vi.fn<CastleClient['send']>();

/** What the connection knows of your moves, as client.ts keeps it, and the view it last had. */
let own: Own;
let seen: Seen | null;
const MOVES = ['castle.key', 'castle.take', 'castle.choose', 'castle.unlock', 'castle.endTurn', 'castle.stow'];
const sends: CastleClient['send'] = (move) => {
  const at = seen && momentOf(seen.view);
  if (seen && MOVES.includes(move.t)) own = sending(own, seen.view);
  again();
  const answer = send(move);
  void answer.then((said) => {
    if (!at) return;
    own = (said.ok ? accepted : said.code === 'OFFLINE' ? cutOff : refused)(own, at);
    again();
  });
  return answer;
};
const again = (): void => {
  if (seen) put(<Table {...seen} send={sends} own={own} onLeave={onLeave} onRules={onRules} />);
};

/** To call once at the head of a test file: each test gets an empty page. */
export function atTable(): void {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    // jsdom has the dialog element without its modal methods: these do what the page relies on.
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
      this.querySelector('button')?.focus();
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      if (!this.open) return;
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    box = document.body.appendChild(document.createElement('div'));
    root = createRoot(box);
    onLeave.mockReset();
    onRules.mockReset();
    send.mockReset().mockResolvedValue({ ok: true });
    own = NOTHING;
    seen = null;
    prefs.muted = false;
  });
  afterEach(() => {
    act(() => root.unmount());
    box.remove();
    vi.unstubAllGlobals();
  });
}

/** Put something else on the page. */
export const put = (node: ReactNode): void => root.render(node);
export function draw({ view, table }: Drawn): void {
  if (seen?.view !== view) own = following(own, seen, { view, table });
  seen = { view, table };
  act(again);
}
/** Only the window changes its size. */
export function resize([width, height]: Size): void {
  window.innerWidth = width;
  window.innerHeight = height;
  act(() => void window.dispatchEvent(new Event('resize')));
}
/** The table of a sample, or of a view made from one, in a window of this size. */
export function show(which: string | Drawn, size: Size = PHONE): Drawn {
  resize(size);
  const drawn = typeof which === 'string' ? sample(which) : which;
  draw(drawn);
  return drawn;
}

export const all = (selector: string, from: ParentNode = box): HTMLElement[] => [
  ...from.querySelectorAll<HTMLElement>(selector),
];
export function one(selector: string, from: ParentNode = box): HTMLElement {
  const [found] = all(selector, from);
  if (!found) throw new Error(`Nothing is ${selector}`);
  return found;
}
export const says = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
/** A button by the start of what it reads, or of its label. */
export function button(text: string): HTMLButtonElement {
  const found = all('button').find((b) => says(b).startsWith(text) || b.getAttribute('aria-label')?.startsWith(text));
  if (!(found instanceof HTMLButtonElement)) throw new Error(`No button reads ${text}`);
  return found;
}
export const press = async (el: HTMLElement): Promise<void> => {
  await act(async () => {
    el.click();
    await Promise.resolve();
  });
};
export const key = (el: Element, name: string): void =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
export const escape = (el: Element): void => key(el, 'Escape');

/** A card's id by its slug, which no change of names touches. */
export const idOf = (slug: string): number => {
  const found = CARDS.find((c) => c.slug === slug);
  if (!found) throw new Error(`No card is called ${slug}`);
  return found.id;
};
/** The card fronts of a part of the page, by name, in order. */
export const fronts = (from: ParentNode): string[] =>
  all('.ca-front', from).map((c) => (c.getAttribute('aria-label') ?? '').split(',')[0] ?? '');
