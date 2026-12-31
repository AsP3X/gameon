// @vitest-environment jsdom
/* The castle game's home, its waiting room and its three addresses, on the whole page: the account
   server is the mock, and the game's own server is a fake the test speaks
   for (./fake.ts). What a player presses, what the page sends, and what it shows of the answers. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from '../App';
import type { Backend } from '../net/api';
import { MockServer } from '../net/mock/server';
import type { Me } from '../protocol/generated';
import type { Home, Lobby, OpenTable } from '../protocol/generated/castle';
import { memoryPlaces } from '../router/places';
import type { MemoryPlaces } from '../router/places';
import { BACKOFF_BASE_MS } from './client';
import { castleCode } from './code';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';
import { GAME, MESSENGER } from './names';

const reload = vi.hoisted(() => vi.fn());
vi.mock('../online/reload', () => ({ reloadPage: reload }));

const HOME = '/games/castle';
const TABLE = '/games/castle/table';
const RULES = '/games/castle/cards';

let host: HTMLDivElement;
let root: Root | null = null;
let places: MemoryPlaces;
let server: MockServer;
let page: Backend;
let castle: FakeCastle;
/** The page's account, once there is one. */
let myId = '';

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
const texts = (selector: string): (string | null)[] => all(selector).map((el) => el.textContent);
const settle = (ms = 0): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));
/** What is on screen: a part that is hidden, as a closed card's, is not. */
const shown = (el: HTMLElement): boolean => el.closest('[hidden]') === null;
function control(label: string, within = '#gameon'): HTMLElement {
  const el = all(`${within} :is(button, a)`).find(
    (one) => shown(one) && [one.textContent, one.getAttribute('aria-label')].includes(label),
  );
  if (!el) throw new Error(`Nothing says "${label}": ${texts(`${within} :is(button, a)`).join(' | ')}`);
  return el;
}
const has = (label: string): boolean =>
  all('#gameon :is(button, a)').some((el) => shown(el) && el.textContent === label);
const off = (label: string): boolean =>
  (control(label) as HTMLButtonElement).disabled || control(label).getAttribute('aria-disabled') === 'true';
async function clickOn(el: HTMLElement): Promise<void> {
  if (el instanceof HTMLButtonElement && el.disabled) throw new Error(`"${el.textContent}" is disabled`);
  if (el.closest('[inert]')) throw new Error(`"${el.textContent}" is behind something`);
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
const press = (label: string, within?: string): Promise<void> => clickOn(control(label, within));
/** Open one of the two ways, by its name. */
async function way(name: 'Solo' | 'Online'): Promise<void> {
  const card = all('.sk-way').find((el) => el.querySelector('b')?.textContent === name);
  if (!card) throw new Error(`No way named ${name}`);
  await clickOn(card);
}
async function type(selector: string, value: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
  if (!field) throw new Error(`Nothing to set: ${selector}`);
  const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
/** Open the whole page at an address, as a typed address does. */
async function openAt(at: string): Promise<void> {
  places = memoryPlaces(at);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <StrictMode>
        <App backend={page} places={places} castleSocket={castle.transport} />
      </StrictMode>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle();
  const res = await page.rest('GET', '/me');
  if (res.status === 200) myId = (res.body as Me).user.id;
}

/* ---------- what the game's server says ---------- */

const pushed = (...frames: unknown[]): Promise<void> =>
  act(async () => {
    for (const frame of frames) castle.push(frame);
    await vi.advanceTimersByTimeAsync(0);
  });
const NEW: Home = { record: null, running: null };
/** The answer to `hello`: who you are here, then the seat you have, or that there is none. */
const greet = (home: Home = NEW, seat: unknown = { t: 'castle.lobby', lobby: null }): Promise<void> =>
  pushed({ t: 'ok', re: castle.sent.findLast((frame) => frame.t === 'hello')?.id }, { t: 'castle.home', home }, seat);
/** What the page sent, without the ids, from `hello` on. */
const sent = (): unknown[] =>
  castle.sent
    .slice(castle.sent.findLastIndex((frame) => frame.t === 'hello') + 1)
    .map((frame) => Object.fromEntries(Object.entries(frame).filter(([field]) => field !== 'id')));
/** The `id` of the page's last frame of a kind. */
function idOf(t: string): unknown {
  const frame = castle.sent.findLast((one) => one.t === t);
  if (!frame) throw new Error(`The page sent no ${t}`);
  return frame.id;
}
const accept = (t: string): Promise<void> => pushed({ t: 'ok', re: idOf(t) });
const refuse = (t: string, code: string, message: string): Promise<void> =>
  pushed({ t: 'err', re: idOf(t), code, message });
const list = (tables: OpenTable[]): Promise<void> =>
  pushed({ t: 'castle.tables', tables }, { t: 'ok', re: idOf('castle.tables') });

const person = (user: string, name: string, ready = true): Lobby['members'][number] => ({
  user,
  name,
  ready,
  bot: false,
});
const aBot = (name: string): Lobby['members'][number] => ({ user: '', name, ready: true, bot: true });
const lobby = (change: Partial<Lobby> = {}): { t: 'castle.lobby'; lobby: Lobby } => ({
  t: 'castle.lobby',
  lobby: {
    id: 'l1',
    code: 'QK7M2P',
    host: myId,
    seats: 4,
    open: true,
    level: 'normal',
    extra: false,
    members: [person(myId, 'Remy')],
    ...change,
  },
});
/** A sample as a frame. `id` makes it another table: the page remembers how far a game's count has got. */
const table = (name: string, id = `${name}-${tables}`) => {
  const { view, table } = sample(name);
  return { t: 'castle.view', view, table: { ...table, id } };
};
let tables = 0;
/** The same turn at a solo game: everybody but you is a bot. */
function soloTable(): object {
  const frame = table('turn-4');
  frame.table = {
    ...frame.table,
    solo: true,
    code: null,
    players: frame.table.players.map((player, seat) => ({ ...player, bot: seat !== frame.view.you })),
  };
  return frame;
}
const SOLO: Home = { record: null, running: { solo: true, turn: 4, bots: 3, people: 1 } };
const ONLINE: Home = { record: null, running: { solo: false, turn: 2, bots: 1, people: 3 } };

/** The game's code comes when it is first asked for. These tests are about what it shows, not about the wait
    for it, which has its own (Loading.test.tsx). */
beforeAll(async () => {
  expect(await castleCode.load()).toBe(true);
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  localStorage.clear();
  reload.mockClear();
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
  server = new MockServer();
  page = server.browser();
  castle = fakeCastle();
  myId = '';
  tables++;
});
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the castle game's home", () => {
  it('connects once there is a session, and says what the game is', async () => {
    await openAt(HOME);
    expect(castle.opened).toBe(1);
    expect($('h1')?.textContent).toBe(GAME.name);
    expect(document.title).toBe(`GameOn · ${GAME.name}`);
    expect($('.gh-name p')?.textContent).toBe(GAME.line);
    expect(texts('.gh-how li')).toEqual([
      `Take a card from the ${MESSENGER}’s row, and pay its price.`,
      'Set it beside a card you have. Its effect happens at once.',
      'After nine turns, every card in your castle scores.',
    ]);
    expect(control('Rules and all the cards').getAttribute('href')).toBe(RULES);
    expect(control('Games').getAttribute('href')).toBe('/games');
    // The server has not said whether there is a seat: nothing can be started yet.
    expect(off('Start')).toBe(true);
    await greet();
    expect(off('Start')).toBe(false);
  });

  it('starts a solo game with 3 Normal bots, or what the player picks', async () => {
    await openAt(HOME);
    await greet();
    expect(texts('.gh-solo .gh-numbers button')).toEqual(['1', '2', '3', '4']);
    expect(texts('.gh-solo .gh-numbers [aria-pressed=true]')).toEqual(['3']);
    expect(texts('.gh-pick:not(.gh-extra *) option')).toEqual(['Easy', 'Normal', 'Hard']);
    expect(document.querySelector<HTMLSelectElement>('.gh-pick select')?.value).toBe('normal');
    await press('Start');
    expect(sent()).toEqual([{ t: 'castle.solo', bots: 3, level: 'normal', extra: false }]);
    await refuse('castle.solo', 'RATE_LIMITED', 'Slow down a little.');
    expect($('.gh-solo [role=alert]')?.textContent).toBe('Slow down a little.');
    expect(places.path()).toBe(HOME);

    await press('1');
    await type('.gh-pick select', 'hard');
    await press('Start');
    expect(sent().at(-1)).toEqual({ t: 'castle.solo', bots: 1, level: 'hard', extra: false });
    // While it is asked, nothing is asked twice.
    expect(off('Start')).toBe(true);
    await accept('castle.solo');
    expect(places.entries()).toEqual({ paths: [HOME, TABLE], at: 1 });
  });

  it('leaves the extra cards out until they are turned on, for a solo game and for a table apart', async () => {
    const extra = (): HTMLSelectElement[] => [...document.querySelectorAll<HTMLSelectElement>('.gh-extra select')];
    await openAt(HOME);
    await greet();
    await way('Online');
    expect(extra().map((s) => s.value)).toEqual(['off', 'off']);
    expect(texts('.gh-extra .gh-pick-name')).toEqual(Array(2).fill('Extra cards 12 more, with padlocks'));
    expect(texts('.gh-extra option')).toEqual(['Off', 'On', 'Off', 'On']);
    await type('.gh-part .gh-extra select', 'on');
    expect(extra().map((s) => s.value)).toEqual(['off', 'on']);
    await press('Open the table');
    expect(sent().at(-1)).toEqual({ t: 'castle.open', seats: 4, open: true, extra: true });
    await refuse('castle.open', 'INTERNAL', 'Something went wrong.');
    await way('Solo');
    await press('Start');
    expect(sent().at(-1)).toEqual({ t: 'castle.solo', bots: 3, level: 'normal', extra: false });
    await refuse('castle.solo', 'INTERNAL', 'Something went wrong.');
    await type('.gh-solo .gh-extra select', 'on');
    await press('Start');
    expect(sent().at(-1)).toEqual({ t: 'castle.solo', bots: 3, level: 'normal', extra: true });
    // Nothing keeps it: the next visit begins without them again.
    expect(JSON.stringify(localStorage)).not.toMatch(/extra/i);
  });

  it('says how many bots on the button of a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: !query.includes('min-width'), media: query }));
    await openAt(HOME);
    await greet();
    expect(has('Start with 3 bots')).toBe(true);
    await press('1');
    expect(has('Start with 1 bot')).toBe(true);
  });

  it('opens one way at a time', async () => {
    await openAt(HOME);
    await greet();
    const states = (): (string | null)[] => all('.sk-way').map((el) => el.getAttribute('aria-expanded'));
    expect(states()).toEqual(['true', 'false']);
    await way('Online');
    expect(states()).toEqual(['false', 'true']);
    await way('Online');
    expect(states()).toEqual(['false', 'false']);
  });

  it('opens a table of 2 to 5 seats, open or private, and sits down ready', async () => {
    await openAt(HOME);
    await greet();
    await way('Online');
    expect(texts('.gh-part .gh-numbers button')).toEqual(['2', '3', '4', '5']);
    expect(texts('.oc-choice b')).toEqual(['Open', 'Private']);
    await press('Open the table');
    expect(sent().at(-1)).toEqual({ t: 'castle.open', seats: 4, open: true, extra: false });
    await refuse('castle.open', 'INTERNAL', 'Something went wrong.');
    await press('5');
    await clickOn(all('.oc-choice')[1]);
    await press('Open the table');
    expect(sent().at(-1)).toEqual({ t: 'castle.open', seats: 5, open: false, extra: false });
    await accept('castle.open');
    expect(sent().at(-1)).toEqual({ t: 'castle.ready', ready: true });
    expect(places.path()).toBe(TABLE);
  });

  it('lists the open tables that have a free seat, and joins one', async () => {
    await openAt(HOME);
    await greet();
    expect(sent()).toEqual([]);
    await way('Online');
    expect(sent()).toEqual([{ t: 'castle.tables' }]);
    expect($('.gh-tables-wait')).not.toBeNull();
    await list([
      { id: 't1', hostName: 'Calico', seats: 5, seated: 2, extra: false },
      { id: 't2', hostName: 'Full', seats: 3, seated: 3, extra: false },
      { id: 't3', hostName: '<img src=x onerror=alert(1)>', seats: 2, seated: 1, extra: true },
    ]);
    expect(texts('.gh-tables .sk-way-text b')).toEqual(['Calico’s table', '<img src=x onerror=alert(1)>’s table']);
    expect(texts('.gh-tables .sk-way-text > span')).toEqual(['2 of 5 seats', '1 of 2 seats · Extra cards']);
    expect($('.gh-tables img')).toBeNull();
    // Nothing a player typed is in an attribute.
    expect(all('#gameon *').some((el) => [...el.attributes].some((a) => a.value.includes('onerror')))).toBe(false);

    await clickOn(all('.gh-tables a')[0]);
    expect(sent().at(-1)).toEqual({ t: 'castle.joinOpen', table: 't1' });
    await accept('castle.joinOpen');
    expect(places.path()).toBe(TABLE);
  });

  it('keeps the direction of a host’s name to the name, whatever is in it', async () => {
    await openAt(HOME);
    await greet();
    await way('Online');
    await list([
      { id: 't1', hostName: '\u202eoclaC', seats: 5, seated: 2, extra: false },
      { id: 't2', hostName: '\u0623\u062d\u0645\u062f', seats: 2, seated: 1, extra: false },
    ]);
    expect(texts('.gh-tables .sk-way-text b')).toEqual(['oclaC’s table', '\u0623\u062d\u0645\u062f’s table']);
    expect(texts('.gh-tables .sk-way-text b > bdi')).toEqual(['oclaC', '\u0623\u062d\u0645\u062f']);
    // Back from another tab, they are there before the connection is, and cannot be followed.
    castle.hang = true;
    await pushed({ t: 'castle.superseded' });
    await press('Play here');
    await way('Online');
    expect(all('.gh-tables a')).toHaveLength(0);
    expect(texts('.gh-tables [aria-disabled=true] b')).toHaveLength(2);
  });

  it('says when nothing is open, when a table is gone or full, and when the list does not come', async () => {
    await openAt(HOME);
    await greet();
    await way('Online');
    await list([]);
    expect($('p.gh-tables-note')?.textContent).toBe('No open tables right now. Open one and others can sit down.');

    await type('.gh-code input', 'qk7m2p');
    await press('Join');
    expect(sent().at(-1)).toEqual({ t: 'castle.join', code: 'QK7M2P' });
    await refuse('castle.join', 'NOT_FOUND', 'No.');
    expect($('#gh-online [role=alert]')?.textContent).toBe('That table is gone.');
    // The list may have changed with it: it is read again.
    expect(sent().at(-1)).toEqual({ t: 'castle.tables' });
    await list([]);
    await press('Join');
    await refuse('castle.join', 'LOBBY_FULL', 'No.');
    expect($('#gh-online [role=alert]')?.textContent).toBe('That table is full.');

    await refuse('castle.tables', 'INTERNAL', 'No.');
    expect($('div.gh-tables-note p')?.textContent).toBe('The open tables could not be loaded.');
    await press('Try again');
    await list([{ id: 't1', hostName: 'Calico', seats: 5, seated: 2, extra: false }]);
    expect(texts('.gh-tables .sk-way-text b')).toEqual(['Calico’s table']);
    // A code is six letters or numbers.
    await type('.gh-code input', 'QK7M2');
    expect(off('Join')).toBe(true);
  });

  it('shows the record once there is one', async () => {
    await openAt(HOME);
    await greet();
    expect($('.gh-stats')).toBeNull();
    await pushed({ t: 'castle.home', home: { record: { games: 12, wins: 5, best: 81 }, running: null } });
    expect(all('.gh-stats dl > div').map((el) => Array.from(el.children, (part) => part.textContent))).toEqual([
      ['Games', '12'],
      ['Wins', '5'],
      ['Best castle', '81'],
    ]);
  });

  it('offers the way back into a game that runs, and into a waiting room', async () => {
    const line = (): string | null | undefined => $('.gh-jump-text > span')?.textContent;
    await openAt(HOME);
    // Before the server has said where the player sits, its `castle.home` is what is known.
    await pushed({ t: 'ok', re: idOf('hello') }, { t: 'castle.home', home: NEW });
    expect($('.gh-jump')).toBeNull();
    await pushed({ t: 'castle.home', home: SOLO });
    expect($('.gh-jump h2')?.textContent).toBe('Jump back in');
    expect(line()).toBe('Solo · turn 4 of 9 · 3 bots');
    await pushed({ t: 'castle.home', home: { record: null, running: { solo: true, turn: 9, bots: 1, people: 1 } } });
    expect(line()).toBe('Solo · turn 9 of 9 · 1 bot');
    await pushed({ t: 'castle.home', home: ONLINE });
    expect(line()).toBe('Online · turn 2 of 9 · 3 players and 1 bot');
    await pushed(lobby());
    expect(line()).toBe('Waiting to start · 1 of 4 seats');
    // The table itself is newer than the last word about it.
    await pushed(table('turn-4'));
    expect(line()).toBe('Online · turn 4 of 9 · 4 players');
    await pushed(soloTable());
    expect(line()).toBe('Solo · turn 4 of 9 · 3 bots');
    await press('Continue');
    expect(places.path()).toBe(TABLE);
    // A game that is over is nothing to jump back into.
    await act(async () => places.back());
    await pushed(table('over'), { t: 'castle.home', home: NEW });
    expect($('.gh-jump')).toBeNull();
  });

  it('offers no way back once there is no seat, whatever the last home said', async () => {
    await openAt(HOME);
    await greet(SOLO);
    expect($('.gh-play')).not.toBeNull();
    expect($('.gh-jump')).toBeNull();
  });

  it('asks before it ends the solo game that runs, and starts the new one after', async () => {
    await openAt(HOME);
    await greet(SOLO, soloTable());
    const start = control('Start');
    start.focus();
    await press('Start');
    expect(sent()).toEqual([]);
    const ask = $('[role=alertdialog]');
    expect(ask?.querySelector('h2')?.textContent).toBe('End the game you have running?');
    expect($('.gh-home')?.hasAttribute('inert')).toBe(true);
    // The answer that loses nothing has the keyboard, and Escape is it.
    expect(document.activeElement?.textContent).toBe('Keep it');
    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect($('[role=alertdialog]')).toBeNull();
    expect(document.activeElement).toBe(start);
    expect(sent()).toEqual([]);

    await press('Start');
    await press('End it', '[role=alertdialog]');
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    await accept('castle.leave');
    await pushed({ t: 'castle.lobby', lobby: null }, { t: 'castle.home', home: NEW });
    expect(sent()).toEqual([{ t: 'castle.leave' }, { t: 'castle.solo', bots: 3, level: 'normal', extra: false }]);
    expect(places.path()).toBe(HOME);
    await accept('castle.solo');
    expect(places.path()).toBe(TABLE);
    await pushed(table('first'));
    expect(places.path()).toBe(TABLE);
  });

  it('asks what becomes of an online seat before it takes another', async () => {
    await openAt(HOME);
    await greet(ONLINE, table('five'));
    await way('Online');
    await list([{ id: 't1', hostName: 'Calico', seats: 5, seated: 2, extra: false }]);
    const asked = (): (string | null)[] => texts('[role=alertdialog] button');
    await press('Open the table');
    expect(asked()).toEqual(['Keep my seat', 'Give up my seat']);
    await press('Keep my seat', '[role=alertdialog]');
    expect(sent()).toEqual([{ t: 'castle.tables' }]);

    await clickOn(all('.gh-tables a')[0]);
    expect(asked()).toEqual(['Keep my seat', 'Give up my seat']);
    await press('Give up my seat', '[role=alertdialog]');
    expect(sent().at(-1)).toEqual({ t: 'castle.leave' });
    await accept('castle.leave');
    expect(sent().at(-1)).toEqual({ t: 'castle.joinOpen', table: 't1' });
  });

  it('asks the same about a seat in a waiting room, and lists its own table to nobody', async () => {
    await openAt(HOME);
    await greet(NEW, lobby());
    await way('Online');
    await list([{ id: 'l1', hostName: 'Remy', seats: 4, seated: 1, extra: false }]);
    expect($('.gh-tables')).toBeNull();
    await type('.gh-code input', 'ABCDEF');
    await press('Join');
    expect(texts('[role=alertdialog] button')).toEqual(['Keep my seat', 'Give up my seat']);
    await press('Give up my seat', '[role=alertdialog]');
    // Refused because the seat was gone already: that is what was asked for.
    await refuse('castle.leave', 'NOT_SEATED', 'You are not at a table.');
    expect(sent().at(-1)).toEqual({ t: 'castle.join', code: 'ABCDEF' });
  });

  it('says that the old seat is gone too when the new one is refused', async () => {
    await openAt(HOME);
    await greet(NEW, lobby());
    await way('Online');
    await list([{ id: 't1', hostName: 'Calico', seats: 5, seated: 4, extra: false }]);
    await clickOn(all('.gh-tables a')[0]);
    await press('Give up my seat', '[role=alertdialog]');
    await accept('castle.leave');
    await pushed({ t: 'castle.lobby', lobby: null });
    await refuse('castle.joinOpen', 'LOBBY_FULL', 'No.');
    const said = (): string | null | undefined => $('#gh-online [role=alert]')?.textContent;
    expect(said()).toBe('That table is full. Your old seat is given up as well.');
    // Without a seat there is nothing more to say.
    await clickOn(all('.gh-tables a')[0]);
    await refuse('castle.joinOpen', 'LOBBY_FULL', 'No.');
    expect(said()).toBe('That table is full.');

    await pushed(soloTable());
    await press('Open the table');
    await press('End it', '[role=alertdialog]');
    await accept('castle.leave');
    await pushed({ t: 'castle.lobby', lobby: null });
    await refuse('castle.open', 'INTERNAL', 'Something went wrong.');
    expect(said()).toBe('Something went wrong. Your old game is ended as well.');
  });

  it('leads back to the table whose own code is typed, and leaves nothing', async () => {
    await openAt(HOME);
    await greet(NEW, lobby({ code: 'QK7M2P' }));
    await way('Online');
    await list([]);
    await type('.gh-code input', 'qk7m2p');
    await press('Join');
    expect($('[role=alertdialog]')).toBeNull();
    expect(sent()).toEqual([{ t: 'castle.tables' }]);
    expect(places.path()).toBe(TABLE);
    expect($('.ch-waiting')).not.toBeNull();
    // The same goes for the code of a game that runs.
    await act(async () => places.back());
    await pushed(table('five'));
    await way('Online');
    await type('.gh-code input', sample('five').table.code ?? '');
    await press('Join');
    expect(places.path()).toBe(TABLE);
    for (const frame of sent()) expect(frame).toEqual({ t: 'castle.tables' });
  });

  it('asks every time in the same box of its own: what loses nothing first, what gives up under it', async () => {
    const question = (): unknown => {
      const ask = $('[role=alertdialog]');
      return {
        box: ask?.className,
        // Under each other in the box, and not in a row that was made for shorter words.
        buttons: Array.from(ask?.querySelectorAll('.gh-ask-box > button') ?? [], (el) => [
          el.className,
          el.textContent,
        ]),
        borrowed: ask?.querySelectorAll('[class^=sk-], .btn').length,
        keyboard: document.activeElement?.className,
      };
    };
    const asks = (keep: string, give: string): unknown => ({
      box: 'gh-ask',
      buttons: [
        ['gh-ask-keep', keep],
        ['gh-ask-give', give],
      ],
      borrowed: 0,
      keyboard: 'gh-ask-keep',
    });
    await openAt(HOME);
    await greet(SOLO, soloTable());
    await press('Start');
    expect(question()).toEqual(asks('Keep it', 'End it'));
    await press('Keep it', '[role=alertdialog]');
    await pushed(table('five'));
    await press('Start');
    expect(question()).toEqual(asks('Keep my seat', 'Give up my seat'));
    await pushed(table('over'));
    expect(question()).toEqual(asks('Keep my seat', 'Give up my seat'));
    await pushed(lobby());
    expect(question()).toEqual(asks('Keep my seat', 'Give up my seat'));
    await pushed({ t: 'castle.lobby', lobby: null });
    expect(question()).toEqual(asks('Cancel', 'Go on'));
  });

  it('promises no bot for a game that ended while the question was up', async () => {
    await openAt(HOME);
    await greet(ONLINE, table('five'));
    await press('Start');
    const asks = (): string | null | undefined => $('[role=alertdialog]')?.textContent;
    expect(asks()).toContain('a bot plays on for you');
    await pushed(table('over'));
    expect(asks()).toContain('Your game is over');
    expect(asks()).not.toContain('bot');
    await press('Keep my seat', '[role=alertdialog]');
    // The seat itself can go as well: the host's table was closed.
    await pushed(lobby());
    await press('Start');
    expect(asks()).toContain('one table at a time');
    await pushed({ t: 'castle.lobby', lobby: null });
    expect(asks()).toContain('Your seat is gone');
    expect(asks()).not.toContain('bot');
    await press('Go on', '[role=alertdialog]');
    expect(sent()).toEqual([{ t: 'castle.solo', bots: 3, level: 'normal', extra: false }]);
  });

  it('keeps the keyboard on what was pressed while the server is asked, and asks once', async () => {
    await openAt(HOME);
    await greet(SOLO, soloTable());
    control('Start').focus();
    await press('Start');
    await press('End it', '[role=alertdialog]');
    const start = control('Start');
    expect(document.activeElement).toBe(start);
    expect(start.getAttribute('aria-disabled')).toBe('true');
    await press('Start');
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    await refuse('castle.leave', 'INTERNAL', 'Something went wrong.');
    expect(document.activeElement).toBe(start);
    expect(start.getAttribute('aria-disabled')).toBeNull();
  });

  it('lets nobody follow a table it knows from before it lost its server', async () => {
    const real = castle.transport;
    let stuck = false;
    castle.transport = () => (stuck ? new Promise(() => {}) : real());
    await openAt(HOME);
    await greet();
    await way('Online');
    await list([{ id: 't1', hostName: 'Calico', seats: 5, seated: 2, extra: false }]);
    expect(all('.gh-tables a')).toHaveLength(1);
    // Another tab took the seat, and this one asks for it back on a line that does not come up.
    await pushed({ t: 'castle.superseded' });
    stuck = true;
    await press('Play here');
    await way('Online');
    expect(texts('.gh-tables .sk-way-text b')).toEqual(['Calico’s table']);
    expect(all('.gh-tables a')).toHaveLength(0);
  });

  it('gives up the seat at a finished game without asking', async () => {
    await openAt(HOME);
    await greet(NEW, table('over'));
    await press('Start');
    expect($('[role=alertdialog]')).toBeNull();
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    // A leave that fails keeps the player where they are, and nothing is started on top of it.
    await refuse('castle.leave', 'INTERNAL', 'Something went wrong.');
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    expect($('.gh-solo [role=alert]')?.textContent).toBe('Something went wrong.');
  });

  it('says so when the server cannot be reached, and tries again when asked', async () => {
    castle.refuse = true;
    await openAt(HOME);
    expect($('.gh-down p')?.textContent).toBe(`${GAME.name} can’t be reached right now.`);
    expect(all('.sk-way').map((el) => el.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    expect(has('Start')).toBe(false);
    castle.refuse = false;
    await press('Try again');
    await greet();
    expect($('.gh-down')).toBeNull();
    expect(off('Start')).toBe(false);
  });

  it('takes nobody to a table they walked away from asking for', async () => {
    await openAt(HOME);
    await greet();
    await press('Start');
    await press('Games');
    await accept('castle.solo');
    expect(places.path()).toBe('/games');
  });
});

describe("the castle game's table address", () => {
  it('shows its shapes until the server has said what is there', async () => {
    await openAt(TABLE);
    expect($('.cl-shapes [aria-hidden]')).not.toBeNull();
    expect($('.cl-shapes')?.textContent).toBe('Loading');
    await pushed({ t: 'castle.home', home: NEW });
    expect($('.cl-shapes')).not.toBeNull();
    expect(places.path()).toBe(TABLE);
  });

  it('leads to the home without a seat', async () => {
    await openAt(TABLE);
    await greet();
    expect(places.entries()).toEqual({ paths: [HOME], at: 0 });
    expect($('h1')?.textContent).toBe(GAME.name);
    expect($('.gh-play')).not.toBeNull();
  });

  it('is the waiting room, the table or the finish, as the server says', async () => {
    await openAt(TABLE);
    await greet(NEW, lobby());
    expect($('.oc-code-value')?.textContent).toBe('QK7M2P');
    await pushed(table('first'));
    expect($('.ct-turn')?.textContent).toBe('Turn 1 of 9');
    await pushed(table('over'));
    expect($('h1')?.textContent).toBe('Counting Anne’s castle');
    await press('Skip the count');
    // Playing again is the waiting room, and a seat that is gone is the home.
    await pushed(lobby());
    expect($('.ch-waiting')).not.toBeNull();
    await pushed({ t: 'castle.lobby', lobby: null });
    expect(places.path()).toBe(HOME);
  });

  it('lets a count run to its end when somebody else plays again, and then leads to the waiting room', async () => {
    await openAt(TABLE);
    await greet(NEW, table('turn-4'));
    await pushed(table('over', 'again'));
    await settle(1000);
    await pushed(lobby());
    // The next word about the waiting room changes nothing about it.
    await pushed(lobby({ seats: 3 }));
    expect($('h1')?.textContent).toBe('Counting Anne’s castle');
    await settle(32_000);
    expect($('h1')?.textContent).toBe('You win by 9');
    expect(has('Play again')).toBe(false);
    await settle(60_000);
    expect($('.cw-page')).not.toBeNull();
    await press('To the waiting room');
    expect($('.ch-waiting')).not.toBeNull();
    expect($('.oc-wait-head p')?.textContent).toBe('3 players · Open table');
    expect(sent()).toEqual([]);
  });

  it('has the way to the waiting room also after a count that is skipped, and gives the seat up on Leave', async () => {
    await openAt(TABLE);
    await greet(NEW, table('turn-4'));
    await pushed(table('over', 'skipped'));
    await pushed(lobby());
    await press('Skip the count');
    expect(has('To the waiting room')).toBe(true);
    await press('Leave');
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    expect(places.path()).toBe(HOME);
  });

  it('goes to the next game or to the waiting room when the player looks elsewhere at the count', async () => {
    await openAt(HOME);
    await greet(NEW, table('turn-4'));
    await press('Continue');
    await pushed(table('over', 'elsewhere'));
    await pushed(lobby());
    await act(async () => places.back());
    expect($('.gh-jump-text > span')?.textContent).toBe('Waiting to start · 1 of 4 seats');
    await press('Continue');
    expect($('.ch-waiting')).not.toBeNull();
    // A game that starts is the table, whatever was to be seen of the last one.
    await pushed(table('over', 'once more'));
    await pushed(lobby());
    await pushed(table('first'));
    expect($('.ct-turn')?.textContent).toBe('Turn 1 of 9');
  });

  it('goes on with a count that the player left for the rules, also when another view comes meanwhile', async () => {
    await openAt(TABLE);
    await greet(NEW, table('turn-4'));
    await press('Rules and all the cards');
    await pushed(table('over', 'rules'));
    await settle(9000);
    const later = table('over', 'rules');
    later.view.happened = [];
    await pushed(later);
    await act(async () => places.back());
    await settle(20);
    expect($('h1')?.textContent).toBe('Counting Morgan’s castle');
  });

  it('leaves the table and keeps the seat, and gives the seat up at the finish', async () => {
    await openAt(HOME);
    await greet(NEW, table('turn-4'));
    await press('Continue');
    await press('Leave the table');
    await press('Keep my seat');
    expect(places.path()).toBe(HOME);
    expect(sent()).toEqual([]);
    await press('Continue');
    await pushed(table('over'));
    await press('Skip the count');
    await press('Leave');
    expect(places.path()).toBe(HOME);
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
  });

  it('says so when the server cannot be reached', async () => {
    castle.refuse = true;
    await openAt(TABLE);
    expect($('h1')?.textContent).toBe(`${GAME.name} can’t be reached right now.`);
    castle.refuse = false;
    await press('Try again');
    await greet(NEW, table('first'));
    expect($('.ct-turn')?.textContent).toBe('Turn 1 of 9');
  });

  it('stays quiet when another tab plays, until it is asked for the seat', async () => {
    await openAt(TABLE);
    await greet(NEW, table('first'));
    await pushed({ t: 'castle.superseded' });
    // Over the table, which stays.
    expect($('[role=alertdialog] h2')?.textContent).toBe('Playing in another tab');
    expect($('.ct-turn')?.closest('[inert]')).not.toBeNull();
    await settle(60_000);
    expect(castle.opened).toBe(1);
    await press('Play here');
    await settle();
    expect(castle.opened).toBe(2);
    await greet(NEW, table('first'));
    expect($('.ct-turn')?.textContent).toBe('Turn 1 of 9');
  });

  it('asks an old page to reload', async () => {
    await openAt(HOME);
    await pushed({ t: 'err', re: 1, code: 'PROTOCOL_UNSUPPORTED', message: 'Reload' });
    await press('Reload to update');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('opens the rules from the home, with the way back to it', async () => {
    await openAt(HOME);
    await greet();
    await press('Rules and all the cards');
    expect(places.path()).toBe(RULES);
    await press('Back');
    expect(places.entries()).toEqual({ paths: [HOME, RULES], at: 0 });
  });
});

describe('the waiting room', () => {
  const rows = (): string[][] =>
    all('.oc-rows > li').map((row) =>
      Array.from(row.querySelectorAll('b, small, .pill, .oc-remove'), (el) => el.textContent ?? ''),
    );

  it('lets the host fill the seats with bots, set one skill and start', async () => {
    await openAt(TABLE);
    await greet(NEW, lobby({ seats: 3 }));
    expect($('.oc-wait-head p')?.textContent).toBe('3 players · Open table');
    expect($('#ch-players')?.textContent).toBe('Players · 1 of 3');
    expect(rows()).toEqual([['You', 'Host', 'Ready'], ['Open seat'], ['Open seat']]);
    expect($('.oc-code-value')?.textContent).toBe('QK7M2P');
    expect(off('Start')).toBe(true);

    await press('Add a bot');
    expect(sent()).toEqual([{ t: 'castle.addBot' }]);
    // One wish at a time.
    expect(off('Add a bot')).toBe(true);
    await accept('castle.addBot');
    await pushed(lobby({ seats: 3, members: [person(myId, 'Remy'), aBot('Morgan')] }));
    expect(rows()[1]).toEqual(['Morgan', 'Bot', 'Remove Morgan']);
    expect($('.oc-wait-side [role=status]')?.textContent).toBe('Waiting for 1 more player');

    await clickOn(all('.oc-choice')[2]);
    expect(sent().at(-1)).toEqual({ t: 'castle.bots', level: 'hard' });
    await accept('castle.bots');
    await pushed(lobby({ seats: 3, level: 'hard', members: [person(myId, 'Remy'), aBot('Morgan')] }));
    expect(texts('.oc-choice[aria-pressed=true] b')).toEqual(['Hard', 'Off']);
    await press('Remove Morgan');
    expect(sent().at(-1)).toEqual({ t: 'castle.removeBot', index: 1 });
    await refuse('castle.removeBot', 'INTERNAL', 'Something went wrong.');
    expect($('.oc-wait-side [role=alert]')?.textContent).toBe('Something went wrong.');

    // Full, and one of them is not ready.
    const full = [person(myId, 'Remy'), aBot('Morgan'), person('u2', 'Calico', false)];
    await pushed(lobby({ seats: 3, members: full }));
    expect($('.oc-wait-side [role=alert]')).toBeNull();
    expect(has('Add a bot')).toBe(false);
    expect(off('Start')).toBe(true);
    await pushed(lobby({ seats: 3, members: [full[0], full[1], person('u2', 'Calico')] }));
    expect($('.oc-wait-side [role=status]')?.textContent).toBe('Everyone is ready');
    await press('Start');
    expect(sent().at(-1)).toEqual({ t: 'castle.start' });
  });

  it('has the extra cards only when the host turns them on, and says so to everyone', async () => {
    const choice = (name: string): HTMLElement =>
      all('[aria-labelledby=ch-wait-extra] .oc-choice').find((b) => b.querySelector('b')?.textContent === name) ?? host;
    await openAt(TABLE);
    await greet(NEW, lobby());
    expect($('#ch-wait-extra')?.textContent).toBe('Extra cards');
    expect(choice('Off').getAttribute('aria-pressed')).toBe('true');
    // What it is already is not asked for again.
    await clickOn(choice('Off'));
    expect(sent()).toEqual([]);
    await clickOn(choice('On'));
    expect(sent()).toEqual([{ t: 'castle.extra', extra: true }]);
    // The server's word counts, not the press.
    expect(choice('On').getAttribute('aria-pressed')).toBe('false');
    await accept('castle.extra');
    await pushed(lobby({ extra: true }));
    expect(choice('On').getAttribute('aria-pressed')).toBe('true');
    expect($('.oc-wait-head p')?.textContent).toBe('4 players · Open table · Extra cards');
    // Somebody else's table: words, and nothing to press.
    await pushed(lobby({ extra: true, host: 'u2', members: [person('u2', 'Calico'), person(myId, 'Remy')] }));
    expect(all('[aria-labelledby=ch-wait-extra]')).toEqual([]);
    expect(texts('.oc-skill-text')).toEqual(['On · 12 more, with padlocks']);
    await pushed(lobby({ host: 'u2', members: [person('u2', 'Calico'), person(myId, 'Remy')] }));
    expect(texts('.oc-skill-text')).toEqual(['Off · The 78 cards']);
  });

  it("shows a guest the table and leaves the host's buttons out", async () => {
    await openAt(TABLE);
    const members = [person('u1', 'Calico'), aBot('Morgan'), person(myId, 'Remy', false)];
    await greet(NEW, lobby({ host: 'u1', open: false, level: 'easy', members }));
    expect($('.oc-wait-head p')?.textContent).toBe('4 players · Private table');
    expect(rows()).toEqual([
      ['Calico', 'Host', 'Ready'],
      ['Morgan', 'Bot'],
      ['You', 'Player', 'Not ready'],
      ['Open seat'],
    ]);
    for (const label of ['Add a bot', 'Start']) expect(has(label)).toBe(false);
    expect($('.oc-skill-text')?.textContent).toBe('Easy · Makes mistakes');
    await press('Ready');
    expect(sent()).toEqual([{ t: 'castle.ready', ready: true }]);
  });

  it('keeps names as text, and gives up the seat when asked', async () => {
    await openAt(TABLE);
    const bad = '"><img src=x onerror=alert(1)>';
    await greet(NEW, lobby({ members: [person(myId, 'Remy'), person('u2', bad), aBot(bad)] }));
    expect(rows()[1]?.[0]).toBe(bad);
    expect($('#gameon .oc-rows img')).toBeNull();
    expect(all('#gameon *').some((el) => [...el.attributes].some((a) => a.value.includes('onerror')))).toBe(false);
    await press('Leave the table');
    expect(sent()).toEqual([{ t: 'castle.leave' }]);
    await accept('castle.leave');
    await pushed({ t: 'castle.lobby', lobby: null }, { t: 'castle.home', home: NEW });
    expect(places.path()).toBe(HOME);
  });

  it('keeps the seat on the way back to the home, and says when the connection is lost', async () => {
    await openAt(TABLE);
    await greet(NEW, lobby());
    await act(async () => castle.drop());
    expect($('.go-banner')?.textContent).toBe('Not connected. Trying again…');
    expect(off('Add a bot')).toBe(true);
    await settle(BACKOFF_BASE_MS);
    await greet(NEW, lobby());
    expect($('.go-banner')).toBeNull();
    await press(GAME.name);
    expect(places.path()).toBe(HOME);
    expect(sent()).toEqual([]);
    expect($('.gh-jump')).not.toBeNull();
  });
});

describe('another account', () => {
  it('sees nothing of the last one, also after another tab took the seat', async () => {
    await page.rest('POST', '/auth/guest');
    await page.rest('POST', '/auth/register', { username: 'remy', password: 'pass-word-1' });
    await openAt(HOME);
    const last = myId;
    await greet({ record: { games: 12, wins: 5, best: 81 }, running: null }, table('turn-4'));
    expect($('.gh-stats')).not.toBeNull();
    await pushed({ t: 'castle.superseded' });
    expect($('h1')?.textContent).toBe('Playing in another tab');

    // Signing out is done on the profile, in the same page.
    await press('Games');
    await clickOn(all('#gameon a').find((el) => el.getAttribute('href') === '/profile') ?? host);
    await press('Sign out');
    await settle();
    // Nobody is here: no socket is made for them.
    expect(castle.opened).toBe(1);

    await act(async () => places.back());
    await act(async () => places.back());
    await settle();
    expect(places.path()).toBe(HOME);
    expect(((await page.rest('GET', '/me')).body as Me).user.id).not.toBe(last);
    expect($('h1')?.textContent).toBe(GAME.name);
    expect(castle.opened).toBe(2);
    expect($('.gh-stats')).toBeNull();
    expect($('.gh-jump')).toBeNull();
    expect(off('Start')).toBe(true);
    // A late word to the last account is not heard.
    await act(async () => castle.push({ t: 'castle.lobby', lobby: lobby().lobby }, 0));
    expect($('.gh-jump')).toBeNull();
    await greet();
    expect(off('Start')).toBe(false);
  });
});
