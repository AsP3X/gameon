// @vitest-environment jsdom
/* The castle game's code is loaded when somebody opens the game or is about to, and not before: when it
   is asked for, what the page shows until it is here, and what a player can do when it does not come.
   The code itself is a promise the test keeps or breaks. */
import { act, StrictMode, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { existsSync } from 'node:fs';
// The browser's own, which jsdom puts in its place, names no file.
import { URL as FileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { CASTLE_FAN } from '../gameon/art';
import { GameOn } from '../gameon/GameOn';
import { Api } from '../net/api';
import type { RestResponse } from '../net/api';
import { MockServer } from '../net/mock/server';
import { Online } from '../net/online';
import { SocketClient } from '../net/socket';
import { OchoClient } from '../ocho/client';
import { fakeOcho } from '../ocho/fake';
import type { FakeOcho } from '../ocho/fake';
import { CARDS } from '../protocol/generated/castle';
import { isFrame, routeOf } from '../router/addresses';
import { memoryPlaces } from '../router/places';
import type { MemoryPlaces } from '../router/places';
import { createRouter } from '../router/router';
import { CastleClient } from './client';
import { GameCode } from './code';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';
import { GAME } from './names';
import * as pages from './pages';

const reload = vi.hoisted(() => vi.fn());
vi.mock('../online/reload', () => ({ reloadPage: reload }));

/** The page's own wait before it asks for the code again. */
const RETRY_MS = 5000;
const HOME = '/games/castle';
const TABLE = '/games/castle/table';
const CANT = `${GAME.name} can’t be reached right now.`;

type Ask = () => Promise<typeof pages>;
const here: Ask = () => Promise.resolve(pages);
const gone: Ask = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));

describe('the loader of the code', () => {
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('asks once, however many want it, and has it from then on', async () => {
    const ask = vi.fn(here),
      code = new GameCode(ask),
      told = vi.fn();
    code.subscribe(told);
    expect(code.getPages()).toBeNull();
    expect(await Promise.all([code.load(), code.load()])).toEqual([true, true]);
    expect(await code.load()).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
    expect(code.getPages()).toBe(pages);
    expect(told).toHaveBeenCalledOnce();
  });

  it('says when it did not come, and asks again the next time', async () => {
    const ask = vi.fn(gone),
      code = new GameCode(ask);
    expect(await code.load()).toBe(false);
    expect(code.getPages()).toBeNull();
    ask.mockImplementation(here);
    expect(await code.load()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('asks for a stylesheet that did not come once more, before the code, and for no other', async () => {
    const link = (href: string): HTMLLinkElement => {
      const el = document.createElement('link');
      el.rel = 'stylesheet';
      el.href = href;
      return el;
    };
    const good = link('/assets/good.css'),
      lost = link('/assets/lost.css'),
      empty = link('/assets/empty.css');
    const sheetOf = (el: HTMLLinkElement, rules: number | null): void => {
      Object.defineProperty(el, 'sheet', { value: rules === null ? null : { cssRules: { length: rules } } });
    };
    sheetOf(good, 3);
    sheetOf(lost, null);
    // What Chromium leaves of a stylesheet that was not found.
    sheetOf(empty, 0);
    document.head.append(good, lost, empty);
    const ask = vi.fn(here),
      done = new GameCode(ask).load();
    const links = Array.from(document.head.querySelectorAll('link'));
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      '/assets/good.css',
      '/assets/lost.css',
      '/assets/empty.css',
    ]);
    expect(links.map((el) => [good, lost, empty].includes(el))).toEqual([true, false, false]);
    expect(ask).not.toHaveBeenCalled();
    for (const el of links.slice(1)) el.dispatchEvent(new Event('load'));
    expect(await done).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });

  it('has not come while a stylesheet of it is missing: the page would stand there without its looks', async () => {
    const lost = document.createElement('link');
    lost.rel = 'stylesheet';
    lost.href = '/assets/lost.css';
    document.head.append(lost);
    const ask = vi.fn(here),
      done = new GameCode(ask).load();
    document.head.querySelector('link')?.dispatchEvent(new Event('error'));
    expect(await done).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});

describe('the page and the code of the castle game', () => {
  let host: HTMLDivElement;
  let root: Root | null = null;
  let places: MemoryPlaces;
  let castleServer: FakeCastle;
  let ochoServer: FakeOcho;
  let castle: CastleClient;
  let code: GameCode;
  let ask: ReturnType<typeof vi.fn<Ask>>;
  /** Whether the account server has the game switched on, and whether it answers at all. */
  let on: boolean;
  let up: boolean;

  const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
  const settle = (ms = 0): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));
  function control(label: string): HTMLElement {
    const el = Array.from(document.querySelectorAll<HTMLElement>('#gameon :is(button, a)')).find(
      (one) => one.textContent === label,
    );
    if (!el) throw new Error(`Nothing says "${label}"`);
    return el;
  }
  async function press(label: string): Promise<void> {
    await act(async () => {
      control(label).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
  }
  /** The mouse comes to it, as React hears of it. */
  const hover = (el: Element | null | undefined): Promise<void> =>
    act(async () => {
      el?.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
  const says = (...frames: unknown[]): Promise<void> =>
    act(async () => {
      for (const frame of frames) castleServer.push(frame);
      await vi.advanceTimersByTimeAsync(0);
    });
  const NO_SEAT = [
    { t: 'castle.home', home: { record: null, running: null } },
    { t: 'castle.lobby', lobby: null },
  ];

  function Frame({ online, ocho }: { online: Online; ocho: OchoClient }) {
    const state = useSyncExternalStore(online.subscribe, online.getState);
    const [router] = useState(() => createRouter(places));
    const route = routeOf(useSyncExternalStore(router.subscribe, router.getPath));
    if (!isFrame(route)) return <p id="left"></p>;
    return (
      <GameOn
        online={online}
        state={state}
        route={route}
        go={router.go}
        up={router.up}
        back={router.back}
        onJoin={() => {}}
        ocho={ocho}
        castle={castle}
        code={code}
      />
    );
  }
  async function openAt(at: string): Promise<void> {
    places = memoryPlaces(at);
    const server = new MockServer({ castle: on }).browser();
    const online = new Online(
      new SocketClient({ transport: () => new Promise(() => {}), build: 'test' }),
      new Api((method, path, body): Promise<RestResponse> =>
        up ? server.rest(method, path, body) : Promise.reject(new TypeError('Failed to fetch')),
      ),
    );
    const ocho = new OchoClient(ochoServer.transport);
    root = createRoot(host);
    await act(async () => {
      root?.render(
        <StrictMode>
          <Frame online={online} ocho={ocho} />
        </StrictMode>,
      );
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await online.identify(false);
    });
    await settle();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal('scrollTo', () => {});
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
    localStorage.clear();
    document.body.innerHTML = '<div id="root"></div>';
    host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
    castleServer = fakeCastle();
    ochoServer = fakeOcho();
    castle = new CastleClient(castleServer.transport);
    ask = vi.fn<Ask>(here);
    code = new GameCode(ask);
    on = true;
    up = true;
    reload.mockClear();
  });
  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    castle.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each(['/', '/games', HOME, TABLE, '/games/castle/cards'])(
    'switched off, nothing at %s asks for it',
    async (at) => {
      on = false;
      await openAt(at);
      for (const el of document.querySelectorAll('#gameon *')) await hover(el);
      if (at === '/games') {
        await press('Look for open games');
        for (const el of document.querySelectorAll('dialog *')) await hover(el);
      }
      await settle(60_000);
      if (at.startsWith(HOME)) expect($('#left')).not.toBeNull();
      expect(ask).not.toHaveBeenCalled();
      expect(castleServer.opened).toBe(0);
    },
  );

  it('switched on, looking at the landing, at Games and at the open games does not ask for it', async () => {
    await openAt('/');
    expect(control(`Play ${GAME.name}`)).not.toBeNull();
    await press('Games');
    await press('Look for open games');
    await settle(10_000);
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    [HOME, '.cl-home'],
    [TABLE, '.cl-table'],
  ])('at %s its own shapes stand there until it comes', async (at, shapes) => {
    let come: (code: typeof pages) => void = () => {};
    ask.mockImplementation(() => new Promise((resolve) => (come = resolve)));
    await openAt(at);
    await settle(60_000);
    expect(ask).toHaveBeenCalledOnce();
    expect($(`.cl-shapes${shapes}[role=status]`)?.textContent).toBe('Loading');
    // Nothing in them is anything to a reader but that word.
    expect($(`${shapes} > .cl-in`)?.getAttribute('aria-hidden')).toBe('true');
    // Nobody is seated or connected before there is a page to show it.
    expect(castleServer.opened).toBe(0);
    await act(async () => come(pages));
    await settle();
    expect(castleServer.opened).toBe(1);
    await says({ t: 'castle.home', home: { record: null, running: null } }, { t: 'castle.view', ...sample('turn-4') });
    expect($('.cl-shapes')).toBeNull();
    expect($(at === HOME ? '.ch-play' : '.ct-table')).not.toBeNull();
    expect(places.path()).toBe(at);
  });

  it('is there at once the second time', async () => {
    await openAt(HOME);
    await says(...NO_SEAT);
    expect($('.ch-play')).not.toBeNull();
    await press('Games');
    // In the very step that opens the page: no shapes between the two.
    act(() => control(`Play ${GAME.name}`).click());
    expect($('.ch-play')).not.toBeNull();
    expect(ask).toHaveBeenCalledOnce();
  });

  it.each([HOME, TABLE])('at %s says so when it does not come, and goes on asking', async (at) => {
    ask.mockImplementation(gone);
    await openAt(at);
    expect($('.cl-notice h1')?.textContent).toBe(CANT);
    expect($('.cl-notice')?.closest('.cl-page')?.querySelector('a')?.getAttribute('href')).toBe('/games');
    expect($('.cl-shapes')).toBeNull();
    expect(document.activeElement).toBe(control('Try again'));
    await settle(RETRY_MS * 3);
    expect(ask).toHaveBeenCalledTimes(4);
    expect($('.cl-notice')).not.toBeNull();
    ask.mockImplementation(here);
    await settle(RETRY_MS);
    expect($('.cl-notice')).toBeNull();
    expect($(at === HOME ? '.ch-play' : '.cl-shapes')).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('comes at a press too, before the page would have asked', async () => {
    ask.mockImplementation(gone);
    await openAt(HOME);
    ask.mockImplementation(here);
    await press('Try again');
    expect($('.ch-play')).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('is not reloaded for while there is no network', async () => {
    ask.mockImplementation(gone);
    await openAt(HOME);
    up = false;
    await press('Try again');
    await settle();
    expect($('.cl-notice')).not.toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('is gone after an update: a press reloads the page, and the page never does by itself', async () => {
    ask.mockImplementation(gone);
    await openAt(HOME);
    await settle(RETRY_MS * 20);
    expect(reload).not.toHaveBeenCalled();
    await press('Try again');
    await settle();
    expect(reload).toHaveBeenCalledOnce();
    await settle(RETRY_MS * 20);
    expect(reload).toHaveBeenCalledOnce();
  });

  it.each(['/', '/games'])('comes ahead of a player who is about to open the game from %s', async (at) => {
    await openAt(at);
    const card = control(`Play ${GAME.name}`).closest('li');
    await hover(control('Play Ocho').closest('li'));
    expect(ask).not.toHaveBeenCalled();
    await hover(card);
    expect(ask).toHaveBeenCalledOnce();
  });

  it('comes ahead of the keyboard as well, and when its code form is picked', async () => {
    await openAt('/games');
    act(() => control(`Play ${GAME.name}`).focus());
    await settle();
    expect(ask).toHaveBeenCalledOnce();
    act(() => root?.unmount());
    code = new GameCode(ask);
    await openAt('/');
    expect(ask).toHaveBeenCalledOnce();
    await press(GAME.name);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  describe('at the open games', () => {
    const table = { id: 'c1', hostName: 'Calico', seats: 5, seated: 2 };
    const openGames = async (): Promise<void> => {
      await openAt('/games');
      await press('Look for open games');
      await settle();
      await says(
        ...NO_SEAT,
        { t: 'castle.tables', tables: [table] },
        {
          t: 'ok',
          re: castleServer.sent.findLast((frame) => frame.t === 'castle.tables')?.id,
        },
      );
    };
    const joins = (): unknown[] => castleServer.sent.filter((frame) => frame.t === 'castle.joinOpen');

    it('is there before a seat is asked for, so nobody sits at a table their page cannot show', async () => {
      let come: (code: typeof pages) => void = () => {};
      ask.mockImplementation(() => new Promise((resolve) => (come = resolve)));
      await openGames();
      await press('Join');
      await press('Join');
      expect(ask).toHaveBeenCalledOnce();
      expect(joins()).toEqual([]);
      expect(control('Join').getAttribute('aria-disabled')).toBe('true');
      await act(async () => come(pages));
      await settle();
      expect(joins()).toHaveLength(1);
      await says({ t: 'ok', re: castleServer.sent.findLast((frame) => frame.t === 'castle.joinOpen')?.id });
      expect(places.path()).toBe(TABLE);
    });

    it('says when it does not come, and seats nobody', async () => {
      ask.mockImplementation(gone);
      await openGames();
      await press('Join');
      expect($('.go-tables-refused')?.textContent).toBe(CANT);
      expect(control('Join').getAttribute('aria-disabled')).toBeNull();
      expect(joins()).toEqual([]);
      ask.mockImplementation(here);
      await press('Join');
      expect(joins()).toHaveLength(1);
    });

    it('seats nobody who closed them meanwhile', async () => {
      let come: (code: typeof pages) => void = () => {};
      ask.mockImplementation(() => new Promise((resolve) => (come = resolve)));
      await openGames();
      await press('Join');
      await act(async () => $('dialog .go-sheet-close')?.click());
      await act(async () => come(pages));
      await settle();
      expect(joins()).toEqual([]);
      expect(places.path()).toBe('/games');
    });
  });
});

describe("the shelf's picture of the game", () => {
  it('is three pictures of cards that are in the game, under the names they have there', () => {
    for (const { id, slug, deck } of CASTLE_FAN) {
      expect(CARDS[id]).toMatchObject({ id, slug, deck });
      expect(existsSync(new FileURL(`../../public/cards/castle/fan-${slug}.webp`, import.meta.url)), slug).toBe(true);
    }
  });
});
