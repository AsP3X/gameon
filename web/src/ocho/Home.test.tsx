// @vitest-environment jsdom
/* Ocho's home and its table's address, on the whole page: the account server is the mock, and Ocho's own
   server is a stand-in the test speaks for (./fake.ts). What a player presses, what the page sends, and
   where it leads. The table itself is in Ocho.test.tsx. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from '../App';
import type { Backend } from '../net/api';
import { MockServer } from '../net/mock/server';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { memoryPlaces } from '../router/places';
import type { MemoryPlaces } from '../router/places';
import { BACKOFF_BASE_MS } from './client';
import { aLobby, aView, fakeOcho, theSeats } from './fake';
import type { FakeOcho } from './fake';
import type { Lobby, View } from './wire';

let host: HTMLDivElement;
let root: Root | null = null;
let places: MemoryPlaces;
let page: Backend;
let ocho: FakeOcho;
let myId = '';

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
const texts = (selector: string): (string | null)[] => all(selector).map((el) => el.textContent);
const settle = (ms = 0): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));
/** What says that, and is on screen: a part of a closed card is not. */
function control(label: string): HTMLButtonElement | HTMLAnchorElement {
  const el = Array.from(
    document.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('#gameon :is(button, a)'),
  ).find(
    (one) =>
      one.closest('[hidden]') === null &&
      [one.textContent, one.getAttribute('aria-label'), one.querySelector('b')?.textContent].includes(label),
  );
  if (!el) throw new Error(`Nothing says "${label}"`);
  return el;
}
const off = (label: string): boolean => control(label).matches(':disabled, [aria-disabled="true"]');
async function press(label: string): Promise<void> {
  const el = control(label);
  if (el.matches(':disabled')) throw new Error(`"${label}" is disabled`);
  if (el.closest('[inert]')) throw new Error(`"${label}" is behind something`);
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function type(selector: string, value: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement | HTMLSelectElement>(selector);
  const proto = field instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(field, value);
    field?.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
/** What the page asked the server for, without the greeting and the ids. */
const asked = (): Record<string, unknown>[] =>
  ocho.sent.filter(({ t }) => t !== 'hello' && t !== 'ping').map(({ id: _id, ...rest }) => rest);
const idOf = (t: string): unknown => ocho.sent.findLast((frame) => frame.t === t)?.id;
async function pushed(...frames: unknown[]): Promise<void> {
  await act(async () => {
    for (const frame of frames) ocho.push(frame);
    await vi.advanceTimersByTimeAsync(0);
  });
}
/** The server says yes to the last frame of that kind. */
const yes = (t: string): Promise<void> => pushed({ t: 'ok', re: idOf(t) });
const no = (t: string, code: string, message = ''): Promise<void> => pushed({ t: 'err', re: idOf(t), code, message });
/** The server's greeting: the player's table, if there is one, and the answer to the question after it. */
async function greeted(...frames: unknown[]): Promise<void> {
  await yes('hello');
  await pushed(...frames);
  await yes('ping');
}

async function openAt(at: string): Promise<void> {
  places = memoryPlaces(at);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <StrictMode>
        <App backend={page} places={places} ochoSocket={ocho.transport} />
      </StrictMode>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle();
}
/** A table of four with the player in it, and as many others. */
function lobby(change: Partial<Lobby> = {}, seated = 1): { t: string; lobby: Lobby } {
  const made = aLobby({ players: 4, host: myId, ...change }, seated, 4);
  return { t: 'ocho.lobby', lobby: { ...made, members: made.members.map((m, i) => (i ? m : { ...m, user: myId })) } };
}
/** A table of the player and three bots, dealt. */
function soloTable(view: Partial<View> = {}): unknown[] {
  const table = lobby({ started: true, bots: 'normal' }, 4);
  table.lobby.members = table.lobby.members.map((m, i) => ({ ...m, bot: i > 0 }));
  return [table, theSeats({}, null, 4), { t: 'ocho.view', view: aView(view, 4) }];
}
const jump = (): string | null => $('.gh-jump-text > span')?.textContent ?? null;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
  page = new MockServer().browser();
  myId = ((await page.rest('POST', '/auth/guest')).body as Me).user.id;
  ocho = fakeOcho();
});
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Ocho's home", () => {
  it('connects once, and starts nothing before the server has said whether there is a seat', async () => {
    await openAt(AT.ocho);
    expect(ocho.opened).toBe(1);
    expect($('h1')?.textContent).toBe('Ocho');
    expect(off('Start')).toBe(true);
    await yes('hello');
    expect(off('Start')).toBe(true);
    await yes('ping');
    expect(off('Start')).toBe(false);
    expect(jump()).toBeNull();
    expect(asked()).toEqual([]);
  });

  it('starts a hand against 3 Normal bots, and goes to the table', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Start');
    expect(asked()).toEqual([{ t: 'ocho.create', players: 4, teams: false, match: 'one', bots: 'normal' }]);
    // The seat is there before the game is: it is no way back into anything yet.
    await pushed(lobby({ bots: 'normal' }, 4));
    await yes('ocho.create');
    expect(jump()).toBeNull();
    expect(asked()[1]).toEqual({ t: 'ocho.ready', ready: true });
    await yes('ocho.ready');
    expect(asked()[2]).toEqual({ t: 'ocho.start' });
    expect(places.path()).toBe(AT.ocho);
    await pushed(...soloTable());
    await yes('ocho.start');
    expect(places.path()).toBe(AT.ochoTable);
    expect($('.oc-hand')).not.toBeNull();
  });

  it('starts what the player picks: how many bots, how good, and how long', async () => {
    await openAt(AT.ocho);
    await greeted();
    expect(texts('.gh-solo .gh-numbers button')).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    await press('7');
    const [skill, length] = all('.gh-solo select').map((_, i) => `.gh-picks > :nth-child(${i + 1}) select`);
    await type(skill ?? '', 'hard');
    await type(length ?? '', 'to500');
    await press('Start');
    expect(asked()).toEqual([{ t: 'ocho.create', players: 8, teams: false, match: 'to500', bots: 'hard' }]);
  });

  it('goes to the waiting room when the server seats the player and does not start', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Start');
    await pushed(lobby({ bots: 'normal' }, 4));
    await yes('ocho.create');
    await no('ocho.ready', 'INTERNAL');
    expect(asked().map(({ t }) => t)).toEqual(['ocho.create', 'ocho.ready']);
    expect(places.path()).toBe(AT.ochoTable);
    expect($('#oc-players')?.textContent).toBe('Players · 4 of 4');
  });

  it('says why a game was refused, on the card it was asked from', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Start');
    await no('ocho.create', 'VALIDATION', 'That table cannot be opened.');
    expect($('.gh-solo [role="alert"]')?.textContent).toBe('That table cannot be opened.');
    expect(places.path()).toBe(AT.ocho);
    expect(off('Start')).toBe(false);
  });

  it('offers the way back to its table, and to none that is over', async () => {
    await openAt(AT.ocho);
    await greeted(lobby({}, 2));
    expect($('.gh-jump h2')?.textContent).toBe('Jump back in');
    expect(jump()).toBe('Waiting to start · 2 of 4 seats');
    await pushed(...soloTable({ handNo: 2 }));
    expect(jump()).toBe('Solo · hand 2 · 3 bots');
    const mixed = lobby({ started: true }, 4);
    mixed.lobby.members = mixed.lobby.members.map((m, i) => ({ ...m, bot: i > 2 }));
    await pushed(mixed);
    expect(jump()).toBe('Online · hand 2 · 3 players and 1 bot');
    expect(places.path()).toBe(AT.ocho);
    await press('Continue');
    expect(places.path()).toBe(AT.ochoTable);
    await act(async () => places.back());
    await pushed({ t: 'ocho.view', view: aView({ phase: 'over', matchWinner: 0 }, 4) });
    expect(jump()).toBeNull();
  });

  it('asks before it gives up a seat, and gives up nothing when the player keeps it', async () => {
    await openAt(AT.ocho);
    await greeted(...soloTable());
    await press('Start');
    expect($('.gh-ask h2')?.textContent).toBe('End the game you have running?');
    expect(document.activeElement?.textContent).toBe('Keep it');
    expect($('.gh-home')?.hasAttribute('inert')).toBe(true);
    await press('Keep it');
    expect($('.gh-ask')).toBeNull();
    expect(asked()).toEqual([]);

    await press('Start');
    await press('End it');
    expect(asked()).toEqual([{ t: 'ocho.leave' }]);
    await yes('ocho.leave');
    expect(asked()[1]).toEqual({ t: 'ocho.create', players: 4, teams: false, match: 'one', bots: 'normal' });
  });

  it('says what it costs to leave the others', async () => {
    await openAt(AT.ocho);
    await greeted(lobby({ started: true }, 4), theSeats({}, null, 4), { t: 'ocho.view', view: aView({}, 4) });
    await press('Start');
    expect($('.gh-ask p')?.textContent).toBe('Give it up and you can’t come back to that match.');
    await press('Keep my seat');
    await pushed(lobby({ id: 'l2' }, 2));
    await press('Start');
    expect($('.gh-ask p')?.textContent).toBe('You can sit at one table at a time.');
    await press('Give up my seat');
    await yes('ocho.leave');
    await no('ocho.create', 'VALIDATION', 'No table.');
    expect($('.gh-solo [role="alert"]')?.textContent).toBe('No table. Your old seat is given up as well.');
  });

  it('lists the open tables with a free seat, and sits down at one', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Online');
    expect(asked()).toEqual([{ t: 'ocho.tables' }]);
    expect($('.gh-tables-wait')).not.toBeNull();
    const table = { id: 'l7', hostName: 'Anne', players: 4, seated: 1, teams: false, match: 'one' };
    await pushed({
      t: 'ocho.tables',
      tables: [
        table,
        { ...table, id: 'l8', hostName: 'Ben', seated: 4 },
        { ...table, id: 'l9', hostName: '<b>Cleo</b>', seated: 2, teams: true, match: 'to500' },
      ],
    });
    await yes('ocho.tables');
    expect(texts('.gh-tables .sk-way-text b')).toEqual(['Anne’s table', '<b>Cleo</b>’s table']);
    expect(texts('.gh-tables .sk-way-text > span')).toEqual([
      '1 of 4 seats · One hand',
      '2 of 4 seats · Teams · First to 500',
    ]);
    await press('Anne’s table');
    expect(asked()[1]).toEqual({ t: 'ocho.joinOpen', lobby: 'l7' });
    await pushed(lobby({ id: 'l7' }, 2));
    await yes('ocho.joinOpen');
    expect(asked()[2]).toEqual({ t: 'ocho.ready', ready: true });
    await yes('ocho.ready');
    // It is somebody else's table: they start it.
    expect(asked()).toHaveLength(3);
    expect(places.path()).toBe(AT.ochoTable);
  });

  it('reads the list again when a table is gone, and can when it did not come', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Online');
    await no('ocho.tables', 'INTERNAL');
    expect($('.gh-tables-note p')?.textContent).toBe('The open tables could not be loaded.');
    await press('Try again');
    await pushed({ t: 'ocho.tables', tables: [] });
    await yes('ocho.tables');
    expect($('.gh-tables-note')?.textContent).toMatch(/^No open tables right now\./);
    await type('.gh-code input', 'k7qx2p');
    await press('Join');
    expect(asked().at(-1)).toEqual({ t: 'ocho.join', code: 'K7QX2P' });
    await no('ocho.join', 'LOBBY_FULL');
    expect($('#gh-online [role="alert"]')?.textContent).toBe('That table is full.');
    expect(asked().at(-1)).toEqual({ t: 'ocho.tables' });
  });

  it('opens a table with its settings, for everybody or by code', async () => {
    await openAt(AT.ocho);
    await greeted();
    await press('Online');
    await press('6');
    await press('First to 500');
    await press('Private');
    await press('Open the table');
    expect(asked().at(-1)).toEqual({ t: 'ocho.create', players: 6, teams: false, match: 'to500', open: false });
    await pushed(lobby());
    await yes('ocho.create');
    await yes('ocho.ready');
    expect(asked().filter(({ t }) => t === 'ocho.start')).toEqual([]);
    expect(places.path()).toBe(AT.ochoTable);
  });

  it('has Teams picked at its own address: two against two, and no other number', async () => {
    await openAt(AT.ochoTeams);
    await greeted();
    expect($('#gh-online')?.hidden).toBe(false);
    expect(control('Teams').getAttribute('aria-pressed')).toBe('true');
    expect($('.gh-hint')?.textContent).toBe('Partners sit opposite and see each other’s cards.');
    const numbers = Array.from(document.querySelectorAll<HTMLButtonElement>('#gh-online .gh-numbers button'));
    expect(numbers.filter((b) => !b.disabled).map((b) => b.textContent)).toEqual(['4']);
    await press('Open the table');
    expect(asked().at(-1)).toEqual({ t: 'ocho.create', players: 4, teams: true, match: 'to500', open: true });
  });

  it('says so when the server cannot be reached, and tries again when it is asked to', async () => {
    await openAt(AT.ocho);
    await greeted();
    await act(async () => ocho.drop());
    expect($('.gh-down p')?.textContent).toBe('Ocho can’t be reached right now.');
    expect(document.querySelectorAll('.gh-ways > li > .sk-way[aria-disabled="true"]')).toHaveLength(2);
    expect(ocho.opened).toBe(1);
    await press('Try again');
    expect(ocho.opened).toBe(2);
    expect($('.gh-down')).toBeNull();
  });

  it('says that the seat was lost, until the player sits down again', async () => {
    await openAt(AT.ochoTable);
    await greeted(...soloTable());
    expect(places.path()).toBe(AT.ochoTable);
    await pushed({ t: 'ocho.lost' });
    expect(places.path()).toBe(AT.ocho);
    expect($('.gh-note')?.textContent).toMatch(/^You lost your seat\./);
    await pushed(lobby({ id: 'l2' }));
    expect($('.gh-note')).toBeNull();
  });
});

describe("the address of Ocho's table", () => {
  it('leads to the home without a seat', async () => {
    await openAt(AT.ochoTable);
    expect($('h1')).toBeNull();
    await greeted();
    expect(places.path()).toBe(AT.ocho);
    expect($('.gh-note')).toBeNull();
    // Nobody lands at the empty table again by Back.
    expect(places.entries().paths).toEqual([AT.ocho]);
  });

  it('shows the seat there is, waiting or at the cards, and the home is one step up', async () => {
    await openAt(AT.ochoTable);
    await greeted(lobby({}, 2));
    expect($('#oc-players')?.textContent).toBe('Players · 2 of 4');
    expect($('.gh-back')?.textContent).toBe('Ocho');
    await press('Ocho');
    expect(places.path()).toBe(AT.ocho);
    expect(jump()).toBe('Waiting to start · 2 of 4 seats');
    // The table starts while they look around: the home stays, and says how to get there.
    await pushed(...soloTable());
    expect(places.path()).toBe(AT.ocho);
    await press('Continue');
    expect($('.oc-hand')).not.toBeNull();
  });

  it('goes home when the player leaves the waiting room', async () => {
    await openAt(AT.ochoTable);
    await greeted(lobby({}, 2));
    await press('Leave the table');
    expect(asked()).toEqual([{ t: 'ocho.leave' }]);
    await yes('ocho.leave');
    expect(places.path()).toBe(AT.ocho);
    // They gave it up themselves: there is nothing to tell.
    expect($('.gh-note')).toBeNull();
  });

  it('keeps the waiting room without a connection, with nothing to press, and says when it is gone after', async () => {
    await openAt(AT.ochoTable);
    await greeted(lobby({}, 2));
    await act(async () => ocho.drop());
    expect($('.oc-banner')?.textContent).toBe('Not connected. Trying again…');
    expect(off('Leave the table')).toBe(true);
    await settle(BACKOFF_BASE_MS * 2);
    expect(ocho.opened).toBe(2);
    await greeted();
    expect(places.path()).toBe(AT.ocho);
    expect($('.gh-note')?.textContent).toBe('Your seat is gone. You were away too long, or the table was closed.');
  });

  it('says so when the server cannot be reached and there is no table to show', async () => {
    await openAt(AT.ochoTable);
    await act(async () => ocho.drop());
    expect($('.gh-notice h1')?.textContent).toBe('Ocho can’t be reached right now.');
    await press('Try again');
    expect(ocho.opened).toBe(2);
  });
});
