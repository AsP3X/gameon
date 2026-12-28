// @vitest-environment jsdom
/* The page's address and the legacy renderer's screens follow each other: a tap that goes to
   another screen moves the address, and an address that changes by itself (a reload, Back, Forward,
   a typed address) moves the renderer. Everything here is offline: no server is asked. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from './App';
import { memoryPlaces } from './router/places';
import type { MemoryPlaces } from './router/places';

let host: HTMLDivElement;
let root: Root | null = null;
let places: MemoryPlaces;

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
/** Open the page at an address, as a typed address or a link from somewhere else does. */
function open(at = '/skull-king'): void {
  places = memoryPlaces(at);
  load();
}
/** Load the page where the history stands: the first time, or again. */
function load(): void {
  root = createRoot(host);
  act(() => {
    root?.render(
      <StrictMode>
        <App places={places} />
      </StrictMode>,
    );
  });
}
function close(): void {
  act(() => root?.unmount());
  root = null;
}
function click(selector: string): void {
  const el = $(selector);
  if (!el) throw new Error(`Nothing to click: ${selector}`);
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}
/** Let the table go on by itself for a while: the bots bid, and with the first step the game is saved. */
const wait = (ms: number): void =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const back = (): void => act(() => places.back());
const forward = (): void => act(() => places.forward());
/** What the renderer shows: the heading of a screen that has one, or what it is. */
const screen = (): string =>
  $('.sk-home') ? 'home' : $('#app .game') ? 'table' : ($('#app h2')?.textContent ?? 'something else');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
});

afterEach(() => {
  if (root) close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('where the page opens', () => {
  it("opens the front door on GameOn's landing, and Games at its own address, with the renderer out of sight", () => {
    // The frame asks who the visitor is. Nobody answers here, and its pages are up all the same.
    vi.stubGlobal('fetch', () => Promise.reject(new Error('No server in this test')));
    open('/');
    expect($('#gameon h1')?.textContent).toBe('Game night, switched on.');
    expect($('#app')?.hidden).toBe(true);
    expect(places.entries()).toEqual({ paths: ['/'], at: 0 });
    close();
    open('/games');
    expect($('#gameon h1')?.textContent).toBe('Games');
    expect($('#app')?.hidden).toBe(true);
    expect(places.entries()).toEqual({ paths: ['/games'], at: 0 });
  });

  it("opens Skull King's home at its address: the page's own, with the renderer under it for its sheets", () => {
    open('/skull-king');
    expect(screen()).toBe('home');
    expect($('.sk-home h1')?.textContent).toBe('Skull King');
    // The renderer is there and draws no home screen of its own.
    expect($('#app')?.hidden).toBe(false);
    expect($('#app')?.hasAttribute('data-behind')).toBe(true);
    expect($('#app')?.innerHTML).toBe('');
    // No bar and no footer of the frame's other pages.
    expect($('.go-nav')).toBeNull();
    expect($('.go-foot')).toBeNull();
  });

  it("leads any address that is nobody's to Skull King's home", () => {
    for (const at of ['/nowhere', '/skull-king/', '/index.html']) {
      open(at);
      expect(screen()).toBe('home');
      expect(places.entries()).toEqual({ paths: ['/skull-king'], at: 0 });
      close();
    }
  });

  it('opens the screen its address names', () => {
    // Solo is set up on a page of its own, with the renderer out of the way under it.
    open('/skull-king/solo');
    expect($('.sk-solo h1')?.textContent).toBe('Solo game');
    expect($('#app')?.innerHTML).toBe('');
    expect(places.path()).toBe('/skull-king/solo');
    close();
    // One screen is the renderer's new-game screen.
    open('/skull-king/one-screen');
    expect(screen()).toBe('New game');
    expect(places.path()).toBe('/skull-king/one-screen');
    close();
    open('/skull-king/score');
    expect(screen()).toBe('Score a real game');
    expect(places.path()).toBe('/skull-king/score');
  });

  it("goes home from the table's address when no game is open or saved", () => {
    open('/skull-king/table');
    expect(screen()).toBe('home');
    expect(places.entries()).toEqual({ paths: ['/skull-king'], at: 0 });
  });
});

describe('a tap moves the address', () => {
  it("goes to the new-game screen and back, and Back is the browser's Back", () => {
    open();
    click('#gameon a[href="/skull-king/one-screen"]');
    expect(screen()).toBe('New game');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/one-screen'], at: 1 });
    click('[data-act="home"]');
    expect(screen()).toBe('home');
    // Not a third entry: the way back is the way the player came.
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/one-screen'], at: 0 });
  });

  it('puts the table in the place of the screen the game was set up on, and saves the game under its address', () => {
    open();
    click('#gameon a[href="/skull-king/one-screen"]');
    click('[data-act="start"]');
    expect(screen()).toBe('table');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/table'], at: 1 });

    // A reload at the table's address is the same game, once it has been saved: a bot has bid.
    wait(3000);
    const round = $('#app .g-top')?.textContent;
    close();
    load();
    expect(screen()).toBe('table');
    expect($('#app .g-top')?.textContent).toBe(round);
    expect(places.path()).toBe('/skull-king/table');

    // Leaving the table is the way back home, and the game waits there.
    click('#app .g-top [data-act="home"]');
    expect(screen()).toBe('home');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/table'], at: 0 });
    expect($('.gh-jump-go')).not.toBeNull();
    click('.gh-jump-go');
    expect(screen()).toBe('table');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/table'], at: 1 });
  });

  it('goes to the scoresheet and back', () => {
    open();
    click('#gameon a[href="/skull-king/score"]');
    expect(screen()).toBe('Score a real game');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/score'], at: 1 });
    click('[data-act="home"]');
    expect(screen()).toBe('home');
    expect(places.path()).toBe('/skull-king');
  });

  it('puts the home screen in the place of a screen that was opened by its address: there is no way back to go', () => {
    open('/skull-king/one-screen');
    click('[data-act="home"]');
    expect(screen()).toBe('home');
    expect(places.entries()).toEqual({ paths: ['/skull-king'], at: 0 });
  });
});

describe("the browser's Back and Forward move the screen", () => {
  it('goes back from the new-game screen to the home screen, and forward to it again', () => {
    open();
    click('#gameon a[href="/skull-king/one-screen"]');
    back();
    expect(screen()).toBe('home');
    expect(places.path()).toBe('/skull-king');
    forward();
    expect(screen()).toBe('New game');
    expect(places.path()).toBe('/skull-king/one-screen');
  });

  it('leaves an offline table by Back with the game saved, and sits back down at it by Forward', () => {
    open();
    click('#gameon a[href="/skull-king/one-screen"]');
    click('[data-act="start"]');
    wait(3000);
    back();
    expect(screen()).toBe('home');
    expect($('.gh-jump-go')).not.toBeNull();
    forward();
    expect(screen()).toBe('table');
    expect(places.entries()).toEqual({ paths: ['/skull-king', '/skull-king/table'], at: 1 });
  });

  it('keeps an unfinished scoresheet until confirmed and forgets only that game across reloads', () => {
    const key = 'skullking-tavern.tracker.v1';
    open('/skull-king/score');
    click('[data-act="trkStart"]');
    click('.bid-toggle');
    $('.bid-slider input')?.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true }));
    const saved = localStorage.getItem(key);
    expect(saved).toBeTruthy();
    const others = ['skullking-tavern.game.v2', 'skullking-tavern.stats.v1', 'ocho-test'];
    for (const k of others) localStorage.setItem(k, '{"record":1}');
    const cancel = '[data-act="trkCancel"]';
    expect($(cancel)).toBeNull();
    click('[aria-label="Save and leave"]');
    expect($('.gh-way-link b')?.textContent).toBe('Continue scoring');
    $(cancel)?.focus();
    click(cancel);
    expect(document.activeElement?.textContent).toBe('Keep scoring');
    click('.sheet button[data-act="closeSheet"]');
    expect(document.activeElement).toBe($(cancel));
    expect(localStorage.getItem(key)).toBe(saved);
    close();
    load();
    click('.gh-way-link a');
    expect($('.bid-value')?.textContent).toBe('1');
    click('[aria-label="Save and leave"]');
    click(cancel);
    click('[data-act="trkDiscard"]');
    expect(localStorage.getItem(key)).toBeNull();
    expect($('.gh-way-link b')?.textContent).toBe('Score a real game');
    expect($(cancel)).toBeNull();
    expect(document.activeElement).toBe($('.gh-way-link a'));
    for (const k of others) expect(localStorage.getItem(k)).toBe('{"record":1}');
    close();
    load();
    expect($(cancel)).toBeNull();
    click('.gh-way-link a');
    click('[data-act="trkStart"]');
    expect($('.bid-slider .on')).toBeNull();
  });

  it('protects an already finished scoresheet saved by another tab', () => {
    const key = 'skullking-tavern.tracker.v1';
    open('/skull-king/score');
    click('[data-act="trkStart"]');
    click('[aria-label="Save and leave"]');
    click('[data-act="trkCancel"]');
    const completed = JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), finished: true });
    localStorage.setItem(key, completed);
    click('[data-act="trkDiscard"]');
    expect(localStorage.getItem(key)).toBe(completed);
    expect($('#tk-title')?.textContent).toBe('Could not discard game');
  });

  it('goes from the scoresheet to the home screen and back to the same sheet', () => {
    open();
    click('#gameon a[href="/skull-king/score"]');
    click('[data-act="trkStart"]');
    const sheet = $('#app .bid-head')?.textContent;
    expect(sheet).toContain('Round 1 of 10');
    back();
    expect(screen()).toBe('home');
    forward();
    expect($('#app .bid-head')?.textContent).toBe(sheet);
    expect(places.path()).toBe('/skull-king/score');
  });
});
