// @vitest-environment jsdom
/* The homes of Skull King, Ocho and Castle Combo are one page: the same parts in the same order, saying the
   same words for the same thing. Each is opened on the whole page and compared with the others, so that a
   change to one of them alone is seen. What is a game's own is in the tests next to its home. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from '../App';
import { castleCode } from '../castle/code';
import { fakeCastle, sample } from '../castle/fake';
import type { FakeCastle } from '../castle/fake';
import type { Backend } from '../net/api';
import { MockServer } from '../net/mock/server';
import { aLobby, fakeOcho } from '../ocho/fake';
import type { FakeOcho } from '../ocho/fake';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import { memoryPlaces } from '../router/places';
import type { MemoryPlaces } from '../router/places';
import { stats } from '../tableview/state';
import { DOORS } from './doors';

const HOMES = [
  { game: 'sk', name: 'Skull King', at: AT.home },
  { game: 'ocho', name: 'Ocho', at: AT.ocho },
  { game: 'castle', name: 'Castle Combo', at: AT.castle },
] as const;

let host: HTMLDivElement;
let root: Root | null = null;
let places: MemoryPlaces;
let page: Backend;
let ocho: FakeOcho;
let castle: FakeCastle;
let me: Me;

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
const texts = (selector: string): (string | null)[] => all(selector).map((el) => el.textContent);
const settle = (ms = 0): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));
async function click(selector: string): Promise<void> {
  const el = $(selector);
  if (!el) throw new Error(`Nothing to click: ${selector}`);
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function openAt(at: string): Promise<void> {
  places = memoryPlaces(at);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <StrictMode>
        <App backend={page} places={places} ochoSocket={ocho.transport} castleSocket={castle.transport} />
      </StrictMode>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle();
}
/** Both games' servers greet the page and say that the player has no seat. */
async function greeted(): Promise<void> {
  await act(async () => {
    for (const server of [ocho, castle])
      for (const kind of ['hello', 'ping']) {
        const asked = server.sent.findLast((frame) => (frame as { t?: string }).t === kind) as
          | { id?: number }
          | undefined;
        if (asked) server.push({ t: 'ok', re: asked.id });
        await vi.advanceTimersByTimeAsync(0);
      }
  });
}
/** Every part of the page that all homes have, in order, with what they all say. */
const outline = (): string[] =>
  all('.gh-home :is(.gh-back, .gh-sound, .go-chip, h1, .gh-name p, h2, .gh-how li, .gh-rules, .gh-felt, .sk-way)').map(
    (el) => {
      if (el.matches('h2, .gh-back')) return el.textContent ?? '';
      if (el.matches('.sk-way')) return `way: ${el.querySelector('b')?.textContent ?? ''}`;
      return el.matches('h1') ? 'h1' : (/\b(?:gh|go)-[\w-]+/.exec(el.className)?.[0] ?? el.tagName.toLowerCase());
    },
  );

beforeAll(async () => {
  expect(await castleCode.load()).toBe(true);
});
beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
  page = new MockServer().browser();
  me = (await page.rest('POST', '/auth/guest')).body as Me;
  ocho = fakeOcho();
  castle = fakeCastle();
  Object.assign(stats, { games: 0, wins: 0, made: 0, bids: 0, best: null, streak: 0, lastDay: null });
});
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the home of every game', () => {
  it('is there for each game that GameOn has', () => {
    expect(DOORS.map(({ name }) => name)).toEqual(HOMES.map(({ name }) => name));
  });

  it.each(HOMES)('has the same parts in the same order at $name', async ({ game, name, at }) => {
    await openAt(at);
    await greeted();
    // The scoresheet for a real pack of cards is Skull King's own.
    const own = game === 'sk' ? ['way: Score a real game'] : [];
    expect(outline()).toEqual([
      'Games',
      'gh-sound',
      'go-chip',
      'h1',
      'p',
      'How to play',
      'li',
      'li',
      'li',
      'gh-rules',
      'gh-felt',
      'Play',
      'way: Solo',
      'way: Online',
      ...own,
    ]);
    expect($('h1')?.textContent).toBe(name);
    expect(document.title).toBe(`GameOn · ${name}`);
    expect($('.gh-home')?.dataset.game).toBe(game);
    expect($('.gh-back')?.getAttribute('href')).toBe(AT.games);
    expect($('.gh-sound')?.getAttribute('aria-label')).toBe('Sound settings');
    expect($('.go-chip')?.getAttribute('href')).toBe(AT.profile);
    // The game's cards are a picture of it, and are not read out.
    expect($('.gh-felt > [aria-hidden="true"]')).not.toBeNull();
  });

  it.each(HOMES)('opens on Solo at $name, and holds one open card at a time', async ({ at }) => {
    await openAt(at);
    await greeted();
    const open = (): (string | null)[] =>
      all('.gh-ways > li > button.sk-way').map((card) => card.getAttribute('aria-expanded'));
    const shown = (): boolean[] => ['#gh-solo', '#gh-online'].map((id) => $(id)?.hidden === false);
    expect([open(), shown()]).toEqual([
      ['true', 'false'],
      [true, false],
    ]);
    await click('[aria-controls="gh-online"]');
    expect([open(), shown()]).toEqual([
      ['false', 'true'],
      [false, true],
    ]);
    await click('[aria-controls="gh-online"]');
    expect([open(), shown()]).toEqual([
      ['false', 'false'],
      [false, false],
    ]);
  });

  it.each(HOMES)('opens the sound settings over the page at $name', async ({ at }) => {
    await openAt(at);
    await greeted();
    await click('.gh-sound');
    expect($('#app .sheet')?.getAttribute('aria-label')).toBe('Sound settings');
    expect($('.gh-home')?.closest('[inert]') ?? $('.gh-home[inert]')).not.toBeNull();
    await click('#app .sheet [data-act="closeSheet"]');
    await settle(1000);
    expect($('.gh-home')?.closest('[inert]')).toBeNull();
  });

  it.each(HOMES)('says the same way that $name can’t be reached', async ({ game, name, at }) => {
    if (game === 'sk') page = { ...page, rest: () => Promise.reject(new Error('No network')) };
    await openAt(at);
    if (game !== 'sk') {
      await greeted();
      await act(async () => (game === 'ocho' ? ocho : castle).drop());
    }
    const works = game === 'sk' ? ' Solo still works.' : '';
    expect($('.gh-down')?.getAttribute('role')).toBe('alert');
    expect($('.gh-down p')?.textContent).toBe(`${name} can’t be reached right now.${works}`);
    expect(texts('.gh-down button')).toEqual(['Try again']);
    // What needs the server is there, and cannot be opened.
    const shut = all('.gh-ways > li > .sk-way[aria-disabled="true"] b').map((el) => el.textContent);
    expect(shut).toEqual(game === 'sk' ? ['Online'] : ['Solo', 'Online']);
  });

  it('has the way back into a game in the same row at all three', async () => {
    const row = (): (string | null | undefined)[] => [
      $('.gh-jump h2')?.textContent,
      $('.gh-jump .gh-jump-go')?.textContent,
      $('.gh-jump')?.previousElementSibling?.className,
    ];
    const rest = page.rest;
    const active = { kind: 'game', id: 'g1', table: 'solo', bots: 3, round: 4, rounds: 10 } as const;
    page = {
      ...page,
      rest: (method, path, ...body) =>
        path === '/me' ? Promise.resolve({ status: 200, body: { ...me, active } }) : rest(method, path, ...body),
    };
    const found: Record<string, unknown> = {};
    await openAt(AT.home);
    found.sk = [...row(), $('.gh-jump-text > span')?.textContent];
    act(() => root?.unmount());
    await openAt(AT.ocho);
    await greeted();
    await act(async () => ocho.push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 2, 4) }));
    found.ocho = [...row(), $('.gh-jump-text > span')?.textContent];
    act(() => root?.unmount());
    await openAt(AT.castle);
    await greeted();
    await act(async () => castle.push({ t: 'castle.view', ...sample('turn-4') }));
    found.castle = row();
    const same = ['Jump back in', 'Continue', 'gh-name'];
    expect(found).toEqual({
      sk: [...same, 'Solo · round 4 of 10 · 3 bots'],
      ocho: [...same, 'Waiting to start · 2 of 4 seats'],
      castle: same,
    });
  });

  it('has the stats in one box, with the games played and won first', async () => {
    localStorage.setItem('skullking-tavern.stats.v1', JSON.stringify({ games: 5, wins: 2, made: 9, bids: 20 }));
    await openAt(AT.home);
    expect($('.gh-stats h2')?.textContent).toBe('Your stats');
    expect(texts('.gh-stats dt').slice(0, 2)).toEqual(['Games', 'Wins']);
    act(() => root?.unmount());
    await openAt(AT.castle);
    await greeted();
    await act(async () =>
      castle.push({ t: 'castle.home', home: { record: { games: 12, wins: 5, best: 81 }, running: null } }),
    );
    expect($('.gh-stats h2')?.textContent).toBe('Your stats');
    expect(texts('.gh-stats dt').slice(0, 2)).toEqual(['Games', 'Wins']);
  });

  it('is left for the library by the same link, from one game to the next', async () => {
    await openAt(AT.games);
    for (const { name, at } of HOMES) {
      await click(`a.go-lib-play[href="${at}"]`);
      expect(places.path()).toBe(at);
      expect($('h1')?.textContent).toBe(name);
      await click('.gh-back');
      expect(places.path()).toBe(AT.games);
    }
  });
});
