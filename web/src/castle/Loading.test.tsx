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
import { GameCode, PATIENCE_MS } from './code';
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
/** What the tab says once it is known that there is such a game. */
const NAMED = `GameOn · ${GAME.name}`;

type Ask = () => Promise<typeof pages>;
const here: Ask = () => Promise.resolve(pages);
const gone: Ask = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'));

describe('the loader of the code', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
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

  const link = (href: string): HTMLLinkElement => {
    const el = document.createElement('link');
    el.rel = 'stylesheet';
    el.href = href;
    return el;
  };
  const inPage = (): HTMLLinkElement[] => Array.from(document.head.querySelectorAll('link'));
  const tell = (el: HTMLLinkElement | undefined, what: 'load' | 'error'): boolean | undefined =>
    el?.dispatchEvent(new Event(what));
  /** As the build's loader does it: the stylesheets go into the page the first time, and the code waits for them. */
  function built(...hrefs: string[]) {
    let first = true;
    return vi.fn<Ask>(async () => {
      if (first) {
        first = false;
        const links = hrefs.map(link);
        document.head.append(...links);
        await Promise.all(
          links.map(
            (el) =>
              new Promise((resolve, reject) => {
                el.addEventListener('load', resolve);
                el.addEventListener('error', () => reject(new Error(`Unable to preload CSS for ${el.href}`)));
              }),
          ),
        );
      }
      return pages;
    });
  }

  it('asks for a stylesheet that did not come once more, before the code, and for no other', async () => {
    const ask = built('/assets/good.css', '/assets/lost.css'),
      code = new GameCode(ask);
    const first = code.load();
    await vi.advanceTimersByTimeAsync(0);
    const [good, lost] = inPage();
    tell(good, 'load');
    tell(lost, 'error');
    expect(await first).toBe(false);

    const second = code.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(inPage().map((el) => el.getAttribute('href'))).toEqual(['/assets/good.css', '/assets/lost.css']);
    expect(inPage()[0]).toBe(good);
    expect(inPage()[1]).not.toBe(lost);
    // The page would stand there without its looks.
    expect(ask).toHaveBeenCalledOnce();
    tell(inPage()[1], 'error');
    expect(await second).toBe(false);
    expect(ask).toHaveBeenCalledOnce();

    const third = code.load();
    await vi.advanceTimersByTimeAsync(0);
    tell(inPage()[1], 'load');
    expect(await third).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('leaves every stylesheet alone that is not of the code, whatever became of it', async () => {
    // An extension's or a translator's: a page may not read it, and may not ask for it either.
    const foreign = link('https://translate.example/styles.css');
    Object.defineProperty(foreign, 'sheet', {
      value: {
        get cssRules() {
          throw new DOMException('Cannot access rules', 'SecurityError');
        },
      },
    });
    // The page's own, switched off by somebody.
    const own = link('/assets/main.css');
    document.head.append(foreign, own);
    const ask = vi.fn(gone),
      code = new GameCode(ask);
    expect(await code.load()).toBe(false);
    ask.mockImplementation(here);
    expect(await code.load()).toBe(true);
    expect(inPage()).toEqual([foreign, own]);
  });

  it('gives up after a while, and takes the code all the same when it comes later', async () => {
    let come: (code: typeof pages) => void = () => {};
    const ask = vi.fn<Ask>(() => new Promise((resolve) => (come = resolve))),
      code = new GameCode(ask),
      told = vi.fn(),
      said = vi.fn();
    code.subscribe(told);
    void code.load().then(said);
    await vi.advanceTimersByTimeAsync(PATIENCE_MS - 1);
    expect(said).not.toHaveBeenCalled();
    expect(code.hangs()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(said).toHaveBeenCalledExactlyOnceWith(false);
    expect(code.hangs()).toBe(true);
    expect(told).not.toHaveBeenCalled();
    come(pages);
    await vi.advanceTimersByTimeAsync(0);
    expect(code.getPages()).toBe(pages);
    expect(code.hangs()).toBe(false);
    expect(told).toHaveBeenCalledOnce();
    expect(await code.load()).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks anew after it gave up, and has the code once, whichever try brings it', async () => {
    let come: (code: typeof pages) => void = () => {};
    const ask = vi.fn<Ask>(() => new Promise((resolve) => (come = resolve))),
      code = new GameCode(ask),
      told = vi.fn();
    code.subscribe(told);
    void code.load();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    ask.mockImplementation(here);
    expect(await code.load()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    come({ ...pages });
    await vi.advanceTimersByTimeAsync(0);
    expect(code.getPages()).toBe(pages);
    expect(told).toHaveBeenCalledOnce();
  });

  it('goes on waiting for a stylesheet that is only slow, instead of beginning it again', async () => {
    const ask = built('/assets/slow.css'),
      code = new GameCode(ask);
    void code.load();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    const [slow] = inPage(),
      second = code.load();
    await vi.advanceTimersByTimeAsync(PATIENCE_MS / 2);
    expect(inPage()).toEqual([slow]);
    expect(ask).toHaveBeenCalledOnce();
    tell(slow, 'load');
    expect(await second).toBe(true);
  });

  it('puts a stylesheet in once when several tries were waiting for it', async () => {
    const code = new GameCode(built('/assets/late.css'));
    for (let i = 0; i < 3; i++) {
      void code.load();
      await vi.advanceTimersByTimeAsync(PATIENCE_MS);
    }
    const [late] = inPage();
    tell(late, 'error');
    await vi.advanceTimersByTimeAsync(0);
    expect(inPage()).toHaveLength(1);
    expect(inPage()[0]).not.toBe(late);
    tell(inPage()[0], 'load');
    await vi.advanceTimersByTimeAsync(0);
    expect(code.getPages()).toBe(pages);
    expect(code.hangs()).toBe(false);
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
  /** What its answers wait for. */
  let answers: Promise<void> | null;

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
        up
          ? Promise.resolve(answers).then(() => server.rest(method, path, body))
          : Promise.reject(new TypeError('Failed to fetch')),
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
      const asked = online.identify(false);
      if (!answers) await asked;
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
    answers = null;
    document.title = 'Skull King Tavern';
    reload.mockClear();
  });
  afterEach(() => {
    if (root) act(() => root?.unmount());
    root = null;
    castle.close();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is not named in the tab before it is known that there is such a game', async () => {
    let answer: () => void = () => {};
    answers = new Promise<void>((resolve) => (answer = resolve));
    // Its outline for a moment, then the notice that names nothing.
    await openAt(HOME);
    expect($('.cl-shapes')).not.toBeNull();
    expect(document.title).toBe('GameOn · Loading');
    await settle(60_000);
    expect($('.cl-notice h1')?.textContent).toBe('This page can’t be reached right now.');
    expect(document.title).toBe('GameOn · Not connected');
    ask.mockImplementation(gone);
    await act(async () => answer());
    await settle();
    expect($('.cl-notice h1')?.textContent).toBe(CANT);
    expect(document.title).toBe(NAMED);
    ask.mockImplementation(here);
    await settle(RETRY_MS);
    expect(document.title).toBe(NAMED);
    await press('Games');
    expect(document.title).toBe('GameOn · Games');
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
    await settle(PATIENCE_MS - 1);
    expect(ask).toHaveBeenCalledOnce();
    expect($(`.cl-shapes${shapes}[role=status]`)?.textContent).toBe('Loading');
    expect(document.title).toBe(NAMED);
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

  describe('when it hangs', () => {
    let come: (code: typeof pages) => void;
    beforeEach(async () => {
      ask.mockImplementation(() => new Promise((resolve) => (come = resolve)));
      await openAt(HOME);
      await settle(PATIENCE_MS);
    });

    it('the page says so, and shows the game when it comes after all', async () => {
      expect($('.cl-shapes')).toBeNull();
      expect($('.cl-notice h1')?.textContent).toBe(CANT);
      expect(document.title).toBe(NAMED);
      expect(document.activeElement).toBe(control('Try again'));
      await settle(RETRY_MS * 7);
      expect($('.cl-notice')).not.toBeNull();
      await act(async () => come(pages));
      expect($('.ch-play')).not.toBeNull();
      expect(document.activeElement).toBe($('h1'));
      expect(reload).not.toHaveBeenCalled();
    });

    it('a press asks anew at once', async () => {
      ask.mockImplementation(here);
      await press('Try again');
      expect(ask).toHaveBeenCalledTimes(2);
      expect($('.ch-play')).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
    });

    it('a press reloads the page at once when the server answers: a browser asks for such a file only once', async () => {
      await press('Try again');
      await settle();
      expect(reload).toHaveBeenCalledOnce();
    });

    it('a press reloads nothing while the server does not answer', async () => {
      up = false;
      await press('Try again');
      await settle(60_000);
      expect($('.cl-notice')).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
    });

    it.each(['the game', 'the player'])('a press takes no page away when %s was faster', async (who) => {
      let answer: () => void = () => {};
      answers = new Promise<void>((resolve) => (answer = resolve));
      await press('Try again');
      if (who === 'the game') await act(async () => come(pages));
      else await press('Games');
      await act(async () => answer());
      await settle();
      expect($(who === 'the game' ? '.ch-play' : '.go-games')).not.toBeNull();
      expect(reload).not.toHaveBeenCalled();
    });

    it('it is not waited for that long once more by whoever comes back', async () => {
      await press('Games');
      await press(`Play ${GAME.name}`);
      expect($('.cl-notice h1')?.textContent).toBe(CANT);
    });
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

    it('leads to the game’s page when it does not come, which says so and can be reloaded, and seats nobody', async () => {
      ask.mockImplementation(gone);
      await openGames();
      await press('Join');
      await settle();
      expect(places.path()).toBe(HOME);
      expect($('.cl-notice h1')?.textContent).toBe(CANT);
      expect(joins()).toEqual([]);
      expect(reload).not.toHaveBeenCalled();
      await press('Try again');
      await settle();
      expect(reload).toHaveBeenCalledOnce();
    });

    it('leads there as well when it hangs, without another wait', async () => {
      let come: (code: typeof pages) => void = () => {};
      ask.mockImplementation(() => new Promise((resolve) => (come = resolve)));
      await openGames();
      await press('Join');
      await settle(PATIENCE_MS);
      expect(places.path()).toBe(HOME);
      expect($('.cl-notice h1')?.textContent).toBe(CANT);
      // What comes now shows the game. The seat was asked for long ago, and nobody is put on it.
      await act(async () => come(pages));
      await settle();
      expect($('.ch-play')).not.toBeNull();
      expect(joins()).toEqual([]);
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
