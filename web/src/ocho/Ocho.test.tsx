// @vitest-environment jsdom
/* Ocho's pages against a stand-in for its server: what the page sends for each button, and what it
   draws from the lobby and the per-seat view it is pushed. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { GoContext } from '../gameon/Frame';
import type { Who } from '../gameon/Frame';
import { MockServer } from '../net/mock/server';
import type { Me } from '../protocol/generated';
import { Sound } from '../sound/sound';
import { OchoClient } from './client';
import { TableMotion } from './motion';
import { aLobby, aView, card, fakeOcho, theSeats } from './fake';
import type { FakeOcho } from './fake';
import { OchoPage, OchoRules } from './Ocho';
import type { Lobby, View } from './wire';

let host: HTMLDivElement;
let root: Root | null = null;
let fake: FakeOcho;
let ocho: OchoClient;
let who: Who;
let went: string[];
let play: MockInstance<typeof Sound.play>;
/** The sounds the page played, by name, in order. */
const sounds = (): unknown[] => play.mock.calls.map(([name, arg]) => (arg === undefined ? name : [name, arg]));

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const $$ = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
const texts = (selector: string): string[] => $$(selector).map((el) => el.textContent ?? '');
const settle = (): Promise<void> => act(() => vi.advanceTimersByTimeAsync(0).then(() => {}));
const button = (label: string): HTMLButtonElement => {
  const el = Array.from(document.querySelectorAll('button')).find(
    (b) =>
      b.textContent === label || b.getAttribute('aria-label') === label || b.querySelector('b')?.textContent === label,
  );
  if (!el) throw new Error(`No button says "${label}"`);
  return el;
};
/** A click on the dimmed table, outside the colour card. */
async function clickOutside(): Promise<void> {
  await act(async () => {
    $('.oc-namer-dim')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function press(label: string): Promise<void> {
  const el = button(label);
  if (el.disabled) throw new Error(`"${label}" is disabled`);
  await act(async () => {
    el.click();
    await vi.advanceTimersByTimeAsync(0);
  });
}
/** The frames the page sent after hello, without their ids. */
const sent = (): Record<string, unknown>[] =>
  fake.sent.filter((f) => f.t !== 'hello').map(({ id: _id, ...rest }) => rest);
async function push(frame: unknown): Promise<void> {
  await act(async () => {
    fake.push(frame);
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function answer(): Promise<void> {
  await act(async () => {
    fake.ok();
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function render(node: React.ReactNode): Promise<void> {
  root = createRoot(host);
  await act(async () => {
    root?.render(<GoContext value={(path) => went.push(path)}>{node}</GoContext>);
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle();
}
const page = (teams = false) => <OchoPage ocho={ocho} who={who} teams={teams} go={(path) => went.push(path)} />;
/** At the table: seated as Remy (seat 0) in a full, dealt lobby, with this view. */
async function atTable(view: View, players = 8, change: Partial<Lobby> = {}): Promise<void> {
  await render(page());
  await push({ t: 'ocho.lobby', lobby: aLobby({ started: true, ...change }, players, players) });
  await push(theSeats({}, null, players));
  await push({ t: 'ocho.view', view });
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('scrollTo', () => {});
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
  const guest = (await new MockServer().browser().rest('POST', '/auth/guest')).body as Me;
  who = { is: 'player', me: { ...guest, user: { ...guest.user, id: 'u0', name: 'Remy' } } };
  fake = fakeOcho();
  ocho = new OchoClient(fake.transport);
  went = [];
  play = vi.spyOn(Sound, 'play').mockImplementation(() => {});
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('sitting down at Ocho', () => {
  it('connects once there is a session, and opens a table with the settings, then readies the host', async () => {
    await render(page());
    expect(fake.opened).toBe(1);
    expect($('h1')?.textContent).toBe('Ocho');
    expect($('.oc-step-value')?.textContent).toBe('4');
    await press('One player more');
    await press('First to 500');
    await press('Start');
    expect(sent()).toEqual([{ t: 'ocho.create', players: 5, teams: false, match: 'to500' }]);
    await answer();
    expect(sent()[1]).toEqual({ t: 'ocho.ready', ready: true });
  });

  it('has no bots to pick: the host adds them at the table', async () => {
    await render(page(true));
    expect(texts('.oc-field h2')).toEqual(['Players', 'Table', 'Match']);
    await press('Start');
    expect(sent()).toEqual([{ t: 'ocho.create', players: 4, teams: true, match: 'to500' }]);
  });

  it('locks the count at four for teams, with the note about partners', async () => {
    await render(page(true));
    expect(button('Teams').getAttribute('aria-pressed')).toBe('true');
    expect(button('One player more').disabled).toBe(true);
    expect(button('One player fewer').disabled).toBe(true);
    expect($('.oc-step-caption')?.textContent).toBe('Teams is 2v2 · 4 players');
    expect($('.oc-note')?.textContent).toBe('Partners sit opposite and see each other’s cards.');
    await press('Start');
    expect(sent()).toEqual([{ t: 'ocho.create', players: 4, teams: true, match: 'to500' }]);
  });

  it("joins with a code, and says the server's refusal", async () => {
    await render(page());
    const input = document.querySelector<HTMLInputElement>('.oc-code-input');
    await act(async () => {
      if (input) Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'k7qx2p');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
    await press('Join');
    expect(sent()).toEqual([{ t: 'ocho.join', code: 'K7QX2P' }]);
    await act(async () => {
      fake.err('LOBBY_FULL', 'That table is full.');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect($('.alert')?.textContent).toBe('That table is full.');
  });
});

describe('the table waiting', () => {
  it('shows the code and who sat down, and lets the host deal only when every seat is filled and ready', async () => {
    await render(page());
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 2, 4) });
    expect($('.oc-code-value')?.textContent).toBe('K7QX2P');
    expect($('#oc-players')?.textContent).toBe('Players · 2 of 4');
    expect(texts('.oc-rows .oc-row-text b')).toEqual(['You', 'Ana', 'Open seat', 'Open seat']);
    expect(texts('.oc-rows .oc-row-text small')).toEqual(['Host', 'Player']);
    expect($('.oc-code .oc-muted')?.textContent).toBe(
      'Give this code to the others. They join from Ocho’s sit-down page.',
    );
    expect(button('Start').disabled).toBe(true);
    expect($('.oc-wait-side > p[role="status"]')?.textContent).toBe('Waiting for 2 more players');
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 4, 4) });
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent === 'Add a bot')).toBe(false);
    await press('Start');
    expect(sent()).toEqual([{ t: 'ocho.start' }]);
  });

  it('lets the host add a bot to an open seat, and remove it by its place in the list', async () => {
    await render(page());
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 2, 4) });
    expect($('.oc-panel .oc-field > p.oc-muted')?.textContent).toBe('Add a bot, or give them the code.');
    await press('Add a bot');
    expect(sent()).toEqual([{ t: 'ocho.addBot' }]);
    await answer();
    const lobby = aLobby({ players: 4, bots: 'normal' }, 2, 4);
    lobby.members = [...lobby.members, { user: 'b2', name: 'Nico', ready: true, bot: true }];
    await push({ t: 'ocho.lobby', lobby });
    expect(texts('.oc-rows .oc-row-text b')).toEqual(['You', 'Ana', 'Nico', 'Open seat']);
    expect(texts('.oc-rows .oc-row-text small')).toEqual(['Host', 'Player', 'Bot']);
    // A bot has no Ready pill: it is always ready.
    expect($$('.oc-rows .oc-row')[2]?.querySelector('.pill')).toBeNull();
    await press('Remove Nico');
    expect(sent()[1]).toEqual({ t: 'ocho.removeBot', index: 2 });
  });

  it('is a table without bots until the host picks a skill, and can be one again', async () => {
    await render(page());
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 1, 4) });
    const pressed = (): string[] =>
      $$('.oc-levels .oc-choice')
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.querySelector('b')?.textContent ?? '');
    expect(texts('.oc-levels .oc-choice')).toEqual([
      'No botsPeople only',
      'EasyMakes mistakes',
      'NormalSolid play',
      'HardReads the table',
    ]);
    expect(pressed()).toEqual(['No bots']);
    await press('No bots');
    expect(sent()).toEqual([]);
    await press('Hard');
    expect(sent()).toEqual([{ t: 'ocho.bots', bots: 'hard' }]);
    await answer();
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4, bots: 'hard' }, 1, 4) });
    expect(pressed()).toEqual(['Hard']);
    await press('No bots');
    expect(sent()[1]).toEqual({ t: 'ocho.bots', bots: null });
  });

  it('says before the deal what happens when a player drops out', async () => {
    await render(page());
    const line = (): string | undefined => $('.oc-drops')?.textContent ?? undefined;
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4 }, 2, 4) });
    expect(line()).toBe('If a player drops out, the match goes on without them. With one player left, it ends.');
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4, teams: true }, 2, 4) });
    expect(line()).toBe('If a player drops out, the match ends.');
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 4, teams: true, bots: 'easy' }, 2, 4) });
    expect(line()).toBe('If a player drops out, a bot plays on for them.');
    // A guest reads the same.
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 2, host: 'u1' }, 2, 2) });
    expect($('.oc-skill-text')?.textContent).toBe('No bots');
    expect(line()).toBe('If a player drops out, the match ends.');
  });

  it('shows a guest the skill as words, with no Add, Remove or Start', async () => {
    await render(page());
    const lobby = aLobby({ players: 4, host: 'u1', bots: 'hard' }, 2, 4);
    lobby.members = [...lobby.members, { user: 'b2', name: 'Luz', ready: true, bot: true }];
    await push({ t: 'ocho.lobby', lobby });
    expect($('.oc-skill-text')?.textContent).toBe('Hard · Reads the table');
    expect($$('.oc-levels')).toEqual([]);
    const labels = Array.from(document.querySelectorAll('button')).map(
      (b) => b.getAttribute('aria-label') ?? b.textContent,
    );
    expect(labels).not.toContain('Add a bot');
    expect(labels).not.toContain('Remove Luz');
    expect(labels).not.toContain('Start');
    expect(texts('p')).not.toContain('Add a bot, or give them the code.');
  });

  it('puts the team on each seat of a teams table, bots too', async () => {
    await render(page());
    const lobby = aLobby({ players: 4, teams: true, firstTo500: true, bots: 'normal' }, 4, 4);
    lobby.members = lobby.members.map((m, i) => ({ ...m, bot: i > 1 }));
    await push({ t: 'ocho.lobby', lobby });
    expect($('.oc-wait-head p')?.textContent).toBe('Teams · 4 players · First to 500');
    expect(texts('.oc-rows .oc-row-text small')).toEqual(['Host', 'Team 2', 'Bot · Team 1', 'Bot · Team 2']);
  });

  it('has no Start for a player who is not the host, only their own Ready', async () => {
    await render(page());
    await push({ t: 'ocho.lobby', lobby: aLobby({ players: 2, host: 'u1' }, 2, 2) });
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent === 'Start')).toBe(false);
    await press('Not ready');
    expect(sent()).toEqual([{ t: 'ocho.ready', ready: false }]);
  });
});

describe('the table', () => {
  it('orders the match rail by the server totals', async () => {
    await atTable(aView({ counts: [3, 4, 2, 5], scores: [10, 90, 40, 20] }), 4);
    expect(texts('.oc-match-rail li strong')).toEqual(['90', '40', '20', '10']);
    expect(texts('.oc-match-rail li small')).toEqual(['4 cards', '2 cards', '5 cards', '3 cards']);
  });

  it('draws the other seats by count only, the piles, the colour and the direction', async () => {
    await atTable(aView());
    expect(texts('.oc-seat-name')).toEqual(['Ana', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus']);
    expect($$('.oc-seat').map((s) => s.dataset.slot)).toEqual(['l2', 'l1', 't1', 't2', 't3', 'r1', 'r2']);
    expect(texts('.oc-count > span:last-child')[0]).toBe('8 cards');
    // Another seat's hand is never there: no face is drawn on any seat.
    expect($$('.oc-seat .oc-card:not(.back)')).toEqual([]);
    expect($('.oc-match')?.textContent).toBe('Yellow · 4');
    expect($('.oc-direction')?.textContent).toBe('Clockwise');
    expect($('.oc-pile figcaption')?.textContent).toBe('Draw · 41');
    expect($('.oc-stack')).toBeNull();
  });

  it('lights up only the cards the view lists, lifts one with a tap, and plays it with a second', async () => {
    await atTable(aView());
    const hand = $$('.oc-hand-card');
    expect(hand.map((b) => b.getAttribute('aria-label'))).toEqual(['Red 3', 'Yellow 7', 'Blue Skip', 'Ocho Wild']);
    expect(hand.map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, false, true, false]);
    // No buttons beside the hand, and the pile is not one while a card can be played.
    expect($('.oc-buttons')).toBeNull();
    expect($('.oc-pile-btn')).toBeNull();
    expect($('.oc-status')?.textContent).toBe('Match yellow or 4 · tap a card');
    await press('Yellow 7');
    expect(button('Yellow 7').getAttribute('aria-pressed')).toBe('true');
    expect($('.oc-status')?.textContent).toBe('Match yellow or 4 · tap Yellow 7 again to play');
    expect(sent()).toEqual([]);
    // A tap on another legal card moves the lift; it does not play.
    await press('Ocho Wild');
    expect(button('Yellow 7').getAttribute('aria-pressed')).toBe('false');
    expect(button('Ocho Wild').getAttribute('aria-pressed')).toBe('true');
    expect($('.oc-namer')).toBeNull();
    await press('Yellow 7');
    expect(sent()).toEqual([]);
    await press('Yellow 7');
    expect(sent()).toEqual([{ t: 'ocho.play', card: 11 }]);
    expect($('[data-oc="discard"] .oc-corner')?.textContent).toBe('7');
    expect($('[data-card="11"]')?.classList.contains('oc-away')).toBe(true);
  });

  it('flies a played card from its place in the hand, and the view that confirms it lets it land', async () => {
    // A browser that animates, with every hand card 100px further right by its id.
    const flights: { el: Element; anim: { cancel: () => void } }[] = [];
    Object.defineProperty(Element.prototype, 'animate', {
      configurable: true,
      value(this: Element) {
        const anim = { cancel: vi.fn(), finished: new Promise<void>(() => {}) };
        flights.push({ el: this, anim });
        return anim;
      },
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = Number(this.closest<HTMLElement>('[data-card]')?.dataset.card ?? 0);
      return new DOMRect(id * 100, 0, 50, 70);
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(50);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(70);
    try {
      await atTable(aView());
      const playFrom = vi.spyOn(TableMotion.prototype, 'playFrom');
      const cardPlays = (): number => play.mock.calls.filter(([name]) => name === 'cardPlay').length;
      flights.length = 0;
      await press('Yellow 7');
      await press('Yellow 7');
      expect(playFrom).toHaveBeenCalledTimes(1);
      expect(playFrom).toHaveBeenCalledWith({ x: 1100, y: 0, w: 50, h: 70 });
      const ghosts = (): typeof flights => flights.filter((f) => f.el.classList.contains('oc-ghost'));
      expect(ghosts()).toHaveLength(1);
      expect(ghosts()[0]?.el.isConnected).toBe(true);
      expect(cardPlays()).toBe(1);

      await answer();
      const counts = aView().counts.map((n, s) => (s === 0 ? n - 1 : n));
      await push({
        t: 'ocho.view',
        view: aView({
          hand: aView().hand.filter((c) => c.id !== 11),
          counts,
          top: card(11, 'yellow', { number: 7 }),
          symbol: { number: 7 },
          turn: 1,
          must: 'none',
          legal: [],
        }),
      });
      // The same card: no second flight, and the first one is still in the air.
      expect(ghosts()).toHaveLength(1);
      expect(ghosts()[0]?.anim.cancel).not.toHaveBeenCalled();
      expect(ghosts()[0]?.el.isConnected).toBe(true);
      expect(cardPlays()).toBe(1);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'animate');
    }
  });

  it('grows a wild into the colour card and sends the quadrant pressed with the card', async () => {
    await atTable(aView());
    await press('Ocho Wild');
    await press('Ocho Wild');
    expect($('[role="dialog"]')).toBeNull();
    const wheel = $('.oc-namer [role="group"]');
    expect(wheel?.getAttribute('aria-label')).toBe('Name a color');
    // The real wild, grown: its corner, its wheel and its eight; the quarters carry no words.
    expect($('.oc-namer-card .oc-corner')?.textContent).toBe('WILD');
    expect($('.oc-namer-card .oc-wheel .oc-namer-hub b')?.textContent).toBe('8');
    const slices = $$('.oc-namer .oc-slice');
    expect(slices.map((b) => b.getAttribute('aria-label'))).toEqual(['Red', 'Blue', 'Green', 'Yellow']);
    expect(texts('.oc-namer .oc-slice')).toEqual(['', '', '', '']);
    expect(texts('.oc-namer button').join('')).toBe('');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Red');
    expect($('.oc-status')?.textContent).toBe('You played Ocho Wild · name the next color');
    expect($('[data-card="13"]')?.classList.contains('oc-away')).toBe(true);
    expect(sent()).toEqual([]);
    await press('Green');
    expect(sent()).toEqual([{ t: 'ocho.play', card: 13, color: 'green' }]);
    expect($('.oc-namer')).toBeNull();
    expect($('[data-oc="discard"] .oc-corner')?.textContent).toBe('WILD');
    expect($('[data-card="13"]')?.classList.contains('oc-away')).toBe(true);
  });

  it('puts a wild back in the hand with a click outside it or Escape, and sends nothing', async () => {
    await atTable(aView());
    await press('Ocho Wild');
    await press('Ocho Wild');
    expect(Array.from(document.querySelectorAll('button')).some((b) => b.textContent === 'Back')).toBe(false);
    // The black middle is not a colour.
    await act(async () => {
      $('.oc-namer-hub')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect($('.oc-namer')).not.toBeNull();
    await clickOutside();
    expect($('.oc-namer')).toBeNull();
    expect($('[data-card="13"]')?.classList.contains('oc-away')).toBe(false);
    // Still lifted: the card came back, and a tap on it names its colour again.
    expect(button('Ocho Wild').getAttribute('aria-pressed')).toBe('true');
    await press('Ocho Wild');
    expect($('.oc-namer')).not.toBeNull();
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect($('.oc-namer')).toBeNull();
    expect(sent()).toEqual([]);
  });

  const justDrawn = (): View =>
    aView({
      phase: 'drawn',
      must: 'playDrawnOrKeep',
      legal: [14],
      hand: [...aView().hand, card(14, 'yellow', { number: 2 })],
    });

  it('draws one from the pile when nothing matches, and keeps the card just drawn', async () => {
    await atTable(aView({ legal: [] }));
    expect($('.oc-status')?.textContent).toBe('Nothing in your hand matches yellow or 4 · tap the pile to draw');
    expect($('.oc-pile-btn')?.closest('.oc-pile')?.querySelector('figcaption')?.textContent).toBe('Draw one');
    await press('Draw one');
    expect(sent()).toEqual([{ t: 'ocho.draw' }]);
    await answer();
    await push({ t: 'ocho.view', view: justDrawn() });
    expect($('.oc-pile-btn')).toBeNull();
    expect($('.oc-status')?.textContent).toBe('You drew Yellow 2 · tap it to play, or keep it');
    // Keep is the only button under the hand.
    expect(texts('.oc-buttons button')).toEqual(['Keep']);
    await press('Keep');
    expect(sent()[1]).toEqual({ t: 'ocho.keep' });
  });

  it('plays the card just drawn with one tap: it starts lifted', async () => {
    await atTable(justDrawn());
    expect(button('Yellow 2').getAttribute('aria-pressed')).toBe('true');
    expect($$('.oc-hand-card.oc-on').map((b) => b.getAttribute('aria-label'))).toEqual(['Yellow 2']);
    await press('Yellow 2');
    expect(sent()).toEqual([{ t: 'ocho.play', card: 14 }]);
  });

  it('shows an open stack, and takes it from the pile', async () => {
    await atTable(aView({ must: 'answerStack', stack: 6, legal: [] }));
    expect($('.oc-stack')?.textContent).toBe('+6 to draw');
    expect($('.oc-status')?.textContent).toBe('Nothing in your hand answers · tap the pile to take 6');
    expect($('.oc-buttons')).toBeNull();
    await press('Take 6');
    expect(sent()).toEqual([{ t: 'ocho.draw' }]);
  });

  it('answers a stack with a second tap, or takes it from the pile', async () => {
    await atTable(aView({ must: 'answerStack', stack: 2, legal: [13] }));
    expect($('.oc-status')?.textContent).toBe('Play Draw 2, Wild Draw 4 or Shield · or tap the pile to take 2');
    await press('Ocho Wild');
    expect($('.oc-status')?.textContent).toBe('Tap Ocho Wild again to play · or tap the pile to take 2');
    await press('Ocho Wild');
    expect($('.oc-namer')).not.toBeNull();
    // While the wild is large, the pile is not a button.
    expect($('.oc-pile-btn')).toBeNull();
    await clickOutside();
    await press('Take 2');
    expect(sent()).toEqual([{ t: 'ocho.draw' }]);
  });

  it('names the opening colour on the opening card, which can be put down and taken up again', async () => {
    await atTable(aView({ phase: 'chooseColor', must: 'chooseColor', top: card(30, null, 'wild'), symbol: 'color' }));
    expect($('.oc-namer [role="group"]')?.getAttribute('aria-label')).toBe('Name a color');
    expect($('.oc-status')?.textContent).toBe('Opening card: Ocho Wild · name the color');
    await clickOutside();
    expect($('.oc-namer')).toBeNull();
    expect(sent()).toEqual([]);
    await press('Name the color');
    await press('Blue');
    expect(sent()).toEqual([{ t: 'ocho.color', color: 'blue' }]);
  });

  it("waits on another seat's turn with nothing to press", async () => {
    await atTable(aView({ must: 'none', turn: 3, legal: [] }));
    expect($('.oc-status')?.textContent).toBe('Cleo to play');
    expect($$('.oc-hand-card').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect($('.oc-seat.oc-turn .oc-seat-name')?.textContent).toBe('Cleo');
  });

  it("puts X-Ray's cards on their seats, and nowhere else", async () => {
    await atTable(aView({ must: 'none', turn: 1, xray: [{ seat: 2, card: card(50, 'red', 'skip') }] }));
    const ben = $$('.oc-seat').find((s) => s.querySelector('.oc-seat-name')?.textContent === 'Ben');
    expect(ben?.querySelector('.oc-mini')?.textContent).toBe('SKIP');
    expect($$('.oc-mini')).toHaveLength(1);
    expect($('.oc-xray-note')?.textContent).toBe('X-Ray · one card from each hand. Only you see them.');
  });

  it('stacks the draw pile as thick as the pile is tall', async () => {
    await atTable(aView({ drawCount: 95 }));
    expect($$('.oc-stack-pile .oc-layer')).toHaveLength(9);
    await push({ t: 'ocho.view', view: aView({ drawCount: 41 }) });
    expect($$('.oc-stack-pile .oc-layer')).toHaveLength(4);
    await push({ t: 'ocho.view', view: aView({ drawCount: 0 }) });
    expect($('.oc-stack-pile .oc-card')).toBeNull();
    expect($('.oc-pile-empty')).not.toBeNull();
  });

  it('lifts the card just drawn that plays, and lets only the legal cards be tapped', async () => {
    await atTable(aView());
    expect($$('.oc-hand-card.oc-can').map((b) => b.getAttribute('aria-label'))).toEqual(['Yellow 7', 'Ocho Wild']);
    await push({ t: 'ocho.view', view: justDrawn() });
    expect($$('.oc-hand-card.oc-can').map((b) => b.getAttribute('aria-label'))).toEqual(['Yellow 2']);
    expect($$('.oc-hand-card.oc-on').map((b) => b.getAttribute('aria-label'))).toEqual(['Yellow 2']);
  });

  it("shows a partner's hand only when the server sent it", async () => {
    await atTable(aView({ counts: [4, 5, 3, 6], scores: [0, 0, 0, 0] }), 4);
    expect($('.oc-partner-hand')).toBeNull();
    await push({
      t: 'ocho.view',
      view: aView({
        counts: [4, 5, 3, 6],
        scores: [0, 0, 0, 0],
        partnerHand: [card(60, 'green', { number: 2 }), card(61, null, 'shield')],
      }),
    });
    expect($$('.oc-seat').map((s) => s.dataset.slot)).toEqual(['l1', 't2', 'r1']);
    const partner = $('.oc-partner-hand');
    expect(partner?.closest('.oc-seat')?.querySelector('.oc-seat-name')?.textContent).toBe('Ben');
    expect(texts('.oc-partner-hand .oc-mini')).toEqual(['2', 'SHLD']);
    expect(texts('.oc-you .pill')).toContain('Team with Ben');
  });

  it('deals with one sound, then plays your card once: the view of that card is silent', async () => {
    await atTable(aView());
    expect(sounds()).toEqual([['deal', 4], 'yourTurn']);
    play.mockClear();
    await press('Yellow 7');
    expect(sounds()).toEqual([]);
    await press('Yellow 7');
    expect(sounds()).toEqual([['cardPlay', 0]]);
    const top = card(11, 'yellow', { number: 7 });
    const after = aView({
      must: 'none',
      turn: 1,
      legal: [],
      top,
      hand: aView().hand.filter((c) => c.id !== 11),
      counts: [3, 8, 8, 8, 8, 8, 8, 8],
    });
    await push({ t: 'ocho.view', view: after });
    await answer();
    expect(sounds()).toEqual([['cardPlay', 0]]);
  });

  it('says no once when the server refuses the play', async () => {
    await atTable(aView());
    play.mockClear();
    await press('Yellow 7');
    await press('Yellow 7');
    await act(async () => {
      fake.err('ILLEGAL', 'That card does not play.');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(sounds()).toEqual([['cardPlay', 0], 'nope']);
  });

  it('plays a wild once with its colour, and naming the opening colour plays no card', async () => {
    await atTable(aView());
    play.mockClear();
    await press('Ocho Wild');
    await press('Ocho Wild');
    expect(sounds()).toEqual([]);
    await press('Green');
    expect(sounds()).toEqual([['cardPlay', 0]]);
    if (root) act(() => root?.unmount());
    play.mockClear();
    await atTable(aView({ phase: 'chooseColor', must: 'chooseColor', top: card(30, null, 'wild'), symbol: 'color' }));
    play.mockClear();
    await press('Blue');
    expect(sounds()).toEqual([]);
  });

  it('taps when the pile is tapped to draw, and the card drawn sounds once', async () => {
    await atTable(aView({ legal: [] }));
    play.mockClear();
    await press('Draw one');
    expect(sounds()).toEqual(['tap']);
    await answer();
    await push({
      t: 'ocho.view',
      view: aView({
        phase: 'drawn',
        must: 'playDrawnOrKeep',
        legal: [14],
        hand: [...aView().hand, card(14, 'yellow', { number: 2 })],
      }),
    });
    expect(sounds()).toEqual(['tap', ['cardPlay', 0]]);
  });
});

describe('who is there', () => {
  const theirs = (seat: number, change: Partial<View> = {}): View =>
    aView({ must: 'none', legal: [], turn: seat, ...change });
  const status = (): string | null => $('.oc-status')?.textContent ?? null;
  const dialog = (): HTMLElement | null => $('[role="alertdialog"]');
  const pass = (ms: number): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));

  it('marks the seats whose player is not simply there, and shows no cards on a seat that is gone', async () => {
    await atTable(aView());
    expect(texts('.oc-seat .presence')).toEqual([]);
    await push(theSeats({ 1: 'offline', 2: 'away', 3: 'out', 4: 'gone', 5: 'bot' }));
    expect(texts('.oc-seat .presence')).toEqual(['Offline', 'Away', 'Out', 'Gone']);
    expect(texts('.oc-seat.oc-gone .oc-seat-name')).toEqual(['Dev']);
    expect($('[data-seat="4"] .oc-count')).toBeNull();
    expect($('[data-seat="3"] .oc-count')).not.toBeNull();
    expect(texts('.oc-match-rail li small').filter((line) => line === 'Gone')).toHaveLength(1);
  });

  it('says what happens on the turn of a player who is not there', async () => {
    await atTable(theirs(1), 8, { bots: 'easy' });
    expect(status()).toBe('Ana to play');
    await push(theSeats({ 1: 'offline' }));
    expect(status()).toBe('Ana has lost the connection · their time runs on');
    await push(theSeats({ 1: 'away' }));
    expect(status()).toBe('Ana is away · a bot plays for them');
    await push(theSeats({ 1: 'out' }));
    expect(status()).toBe('Ana is out · a bot plays for them');
    await push(theSeats({ 1: 'bot' }));
    expect(status()).toBe('Ana to play');
    await push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    await push(theSeats({ 1: 'away' }));
    expect(status()).toBe('Ana is away · their turn is missed');
  });

  it('runs a ring round the seat the table waits for, and does not start it again for the same wait', async () => {
    await atTable(theirs(3));
    expect($('.ring')).toBeNull();
    await push(theSeats({}, { seat: 3, left: 20_000, of: 40_000 }));
    expect($$('.ring')).toHaveLength(1);
    const ring = $('[data-seat="3"] .ring');
    expect(ring?.style.getPropertyValue('--gone')).toBe('50');
    expect(ring?.style.getPropertyValue('--left')).toBe('20000ms');
    await pass(2000);
    await push(theSeats({ 5: 'offline' }, { seat: 3, left: 17_990, of: 40_000 }));
    expect($('[data-seat="3"] .ring')).toBe(ring);
    expect(ring?.style.getPropertyValue('--left')).toBe('20000ms');
    // They moved, and it is their turn once more.
    await push(theSeats({}, { seat: 3, left: 40_000, of: 40_000 }));
    expect($('[data-seat="3"] .ring')).not.toBe(ring);
    expect($('[data-seat="3"] .ring')?.style.getPropertyValue('--left')).toBe('40000ms');
  });

  it('counts your own last ten seconds in figures, and tells them once', async () => {
    await atTable(aView());
    await push(theSeats({}, { seat: 0, left: 12_000, of: 30_000 }));
    const pill = (): string | null => $('.oc-you .pill.gold')?.textContent ?? null,
      aloud = (): string | null => $('.oc-you [role="status"]')?.textContent ?? null;
    expect($('.oc-you .ring')).not.toBeNull();
    expect($$('.ring')).toHaveLength(1);
    await pass(1000);
    expect(pill()).toBe('Your turn');
    expect(aloud()).toBe('');
    await pass(1000);
    expect(pill()).toBe('Your turn · 10 s');
    expect(aloud()).toBe('10 seconds left');
    await pass(3000);
    expect(pill()).toBe('Your turn · 7 s');
    expect(aloud()).toBe('10 seconds left');
    await push(theSeats({}, { seat: 0, left: 30_000, of: 30_000 }));
    expect(pill()).toBe('Your turn');
    expect(aloud()).toBe('');
  });

  it('keeps the card you lifted when somebody else comes or goes', async () => {
    await atTable(aView());
    await press('Yellow 7');
    expect($$('.oc-hand-card.oc-on')).toHaveLength(1);
    await push(theSeats({ 2: 'offline' }, { seat: 0, left: 9000, of: 30_000 }));
    expect($$('.oc-hand-card.oc-on')).toHaveLength(1);
  });

  it('tells you that you are away, and takes your word that you are back', async () => {
    await atTable(theirs(1), 8, { bots: 'normal' });
    await push(theSeats({ 0: 'away' }));
    expect($('.oc-away-note p')?.textContent).toBe('You are away. A bot plays your turns.');
    await press('I’m back');
    expect(sent()).toEqual([{ t: 'ocho.back' }]);
    await answer();
    await push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    expect($('.oc-away-note p')?.textContent).toBe('You are away. Your turns are missed.');
    await push(theSeats());
    expect($('.oc-away-note')).toBeNull();
  });

  it('covers the table while there is no connection, and says what that costs', async () => {
    const text = (): string | null => $('#oc-ask-text')?.textContent ?? null;
    await atTable(aView(), 8, { bots: 'normal' });
    expect(dialog()).toBeNull();
    await act(async () => fake.drop());
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Connection lost');
    expect(text()).toBe(
      'Getting you back to the table. A bot plays for you when your time runs out. Miss two turns in a row and you lose your seat.',
    );
    expect($('.oc-table')?.closest('[inert]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Try now');
    await press('Try now');
    expect(fake.opened).toBe(2);
    expect(dialog()).toBeNull();
    expect($('.oc-table')?.closest('[inert]')).toBeNull();
    await push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    await act(async () => fake.drop());
    expect(text()).toBe(
      'Getting you back to the table. Your turn is missed when your time runs out, and you draw. Miss two turns in a row and you lose your seat.',
    );
  });

  it('says that a table of bots waits for you, and covers no match that is over', async () => {
    await atTable(aView({}, 3), 3, { bots: 'normal' });
    await push(theSeats({ 1: 'bot', 2: 'bot' }, null, 3));
    await act(async () => fake.drop());
    expect($('#oc-ask-text')?.textContent).toBe(
      'Getting you back to the table. It waits for you: no card is played while you are away.',
    );
    await press('Try now');
    await push({ t: 'ocho.view', view: aView({ phase: 'over', must: 'none', matchWinner: 1 }, 3) });
    await act(async () => fake.drop());
    expect(dialog()).toBeNull();
  });

  it('leaves a running match only after asking, and keeps the seat when you stay', async () => {
    await atTable(aView());
    await press('Menu');
    await press('Leave the match');
    expect($('.oc-menu')).toBeNull();
    expect(dialog()?.querySelector('h2')?.textContent).toBe('Leave the match?');
    expect($('.oc-table')?.closest('[inert]')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Stay at the table');
    await press('Stay at the table');
    expect(dialog()).toBeNull();
    await press('Menu');
    await press('Leave the match');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(dialog()).toBeNull();
    expect(sent()).toEqual([]);
    await press('Menu');
    await press('Leave the match');
    await press('Leave the match');
    expect(sent()).toEqual([{ t: 'ocho.leave' }]);
    await answer();
    expect(ocho.getState().lobby).toBeNull();
    expect($('.oc-sit')).not.toBeNull();
    expect(dialog()).toBeNull();
  });

  it('says what your leaving does to the match', async () => {
    const asked = async (players: number, change: Partial<Lobby>, seats: object): Promise<string | null> => {
      await push({ t: 'ocho.lobby', lobby: aLobby({ started: true, ...change }, players, players) });
      await push(seats);
      await push({ t: 'ocho.view', view: aView({}, players) });
      await press('Menu');
      await press('Leave the match');
      const text = $('#oc-ask-text')?.textContent ?? null;
      await press('Stay at the table');
      return text;
    };
    await render(page());
    expect(await asked(4, { bots: 'easy' }, theSeats({ 3: 'bot' }, null, 4))).toBe(
      'A bot plays your cards to the end of the match. You can’t come back to it.',
    );
    expect(await asked(4, { bots: 'easy' }, theSeats({ 1: 'bot', 2: 'out', 3: 'bot' }, null, 4))).toBe(
      'You are the only player at the table, so the match ends here.',
    );
    expect(await asked(4, {}, theSeats({}, null, 4))).toBe(
      'The others play on without you. You can’t come back to this match.',
    );
    expect(await asked(4, {}, theSeats({ 1: 'gone', 3: 'gone' }, null, 4))).toBe(
      'Then only Ben is left. The match ends, and nobody wins.',
    );
    expect(await asked(4, { teams: true }, theSeats({}, null, 4))).toBe(
      'A team can’t play on with one. The match ends for everybody, and nobody wins.',
    );
  });

  it('stays at the table when the server refuses to let you go, and says so', async () => {
    await atTable(aView());
    await press('Menu');
    await press('Leave the match');
    await press('Leave the match');
    await act(async () => {
      fake.err('INTERNAL', 'Something went wrong.');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(dialog()?.querySelector('.alert')?.textContent).toBe('Something went wrong.');
    expect(ocho.getState().view).not.toBeNull();
  });

  it('can be left between two hands, and is over without a question', async () => {
    const between = aView({ phase: 'between', must: 'none', hand: [], legal: [], handWinner: 1 });
    await atTable(between);
    await press('Menu');
    await press('Leave the match');
    expect(dialog()).not.toBeNull();
    // The match ends while the question is up: there is nothing left to ask.
    await push({ t: 'ocho.view', view: { ...between, phase: 'over', matchWinner: 1 } });
    expect(dialog()).toBeNull();
    await press('Menu');
    expect(texts('.oc-menu-item')).toEqual(['How to play', 'Games']);
  });

  it('tells you on the sit-down page that you lost your seat', async () => {
    await atTable(aView());
    await push({ t: 'ocho.lost' });
    expect($('.oc-sit')).not.toBeNull();
    expect($('.oc-lost')?.textContent).toBe(
      'You lost your seatYour connection was gone for two turns in a row. That match no longer waits for you.',
    );
    await push({ t: 'ocho.lobby', lobby: aLobby({ id: 'l2', players: 4 }, 1, 4) });
    expect($('.oc-lost')).toBeNull();
  });
});

describe('the match score', () => {
  const between = aView({
    phase: 'between',
    must: 'nextHand',
    hand: [],
    legal: [],
    counts: [0, 2, 3],
    scores: [77, 0, 120],
    handPoints: [77, 0, 0],
    handWinner: 0,
    handNo: 2,
    target: 500,
  });

  it('ranks the totals, says who went out, and deals the next hand', async () => {
    await atTable(between, 3);
    expect($('h1')?.textContent).toBe('Match score');
    expect($('.oc-score-meta p')?.textContent).toBe('You went out · 77 this hand');
    expect($('.oc-score-meta .pill')?.textContent).toBe('First to 500');
    expect(texts('.oc-score-rows .oc-row-text b')).toEqual(['Ben', 'You', 'Ana']);
    expect(texts('.oc-score-rows .oc-row-text small')).toEqual(['1st place', 'Went out · +77 this hand', '3rd place']);
    expect(texts('.oc-score-rows .oc-total')).toEqual(['120', '77', '0']);
    expect($('.oc-row.oc-lead .pill')?.textContent).toBe('Leader');
    await press('Next hand');
    expect(sent()).toEqual([{ t: 'ocho.next' }]);
  });

  it('waits for the one who has to deal, with their clock, and for nobody who is not there', async () => {
    const theirs = { ...between, must: 'none' as const, handWinner: 1, handPoints: [0, 77, 0] };
    await atTable(theirs, 3);
    await push(theSeats({}, { seat: 1, left: 20_000, of: 20_000 }, 3));
    expect($('.oc-score-actions')?.textContent).toBe('Waiting for Ana to deal the next hand');
    expect(texts('.oc-row:has(.ring) .oc-row-text b')).toEqual(['Ana']);
    await push(theSeats({ 1: 'offline' }, null, 3));
    expect($('.oc-score-actions')?.textContent).toBe('The next hand comes in a moment');
    expect($('.ring')).toBeNull();
    expect(texts('.oc-score-rows .oc-row-text small')).toEqual([
      '1st place',
      '2nd place',
      'Went out · +77 this hand · Offline',
    ]);
    // Ana does not deal any more: the next seat does.
    await push(theSeats({ 1: 'gone' }, { seat: 2, left: 20_000, of: 20_000 }, 3));
    expect($('.oc-score-actions')?.textContent).toBe('Waiting for Ben to deal the next hand');
  });

  it('says that the next hand is dealt without you when you have a clock', async () => {
    await atTable(between, 3);
    expect($('.oc-score-actions')?.textContent).toBe('Next hand');
    await push(theSeats({}, { seat: 0, left: 20_000, of: 20_000 }, 3));
    expect($('.oc-score-actions')?.textContent).toBe('Next handIt is dealt without you when your time is up.');
    expect(texts('.oc-row:has(.ring) .oc-row-text b')).toEqual(['You']);
  });

  it('sounds the sheet once for the hand: good when you went out', async () => {
    await atTable(between, 3);
    await push({ t: 'ocho.view', view: { ...between } });
    expect(sounds()).toEqual(['roundGood']);
    await press('Next hand');
    expect(sounds()).toEqual(['roundGood', 'tap']);
  });
});

describe('the match won', () => {
  const over = aView({
    phase: 'over',
    must: 'none',
    hand: [],
    legal: [],
    counts: [0, 2, 3],
    scores: [77, 0, 512],
    handPoints: [77, 0, 0],
    handWinner: 0,
    handNo: 6,
    target: 500,
    matchWinner: 2,
  });

  it('names the winner of the match, and goes back to the games giving up the seat', async () => {
    await atTable(over, 3);
    expect($('h1')?.textContent).toBe('Ben wins the match');
    expect(document.title).toBe('GameOn · Ocho · Match won');
    expect($('.oc-score-rows')).toBeNull();
    expect($('.oc-won-head .oc-score-meta p')?.textContent).toBe('You went out · 77 this hand');
    expect($('.oc-won-head .pill')?.textContent).toBe('First to 500');
    expect(texts('.oc-won-rows .oc-row-text b')).toEqual(['Ben', 'You', 'Ana']);
    expect(texts('.oc-won-rows .oc-row-text small')).toEqual(['1st place', '2nd place', '3rd place']);
    expect(texts('.oc-won-rows .oc-total')).toEqual(['512', '77', '0']);
    expect(texts('.oc-row.oc-lead .pill')).toEqual(['Winner']);
    expect(texts('.oc-won-rows .oc-lead .oc-row-text b')).toEqual(['Ben']);
    expect(texts('.oc-won button')).toEqual(['Back to games']);
    await press('Back to games');
    expect(sent()).toEqual([{ t: 'ocho.leave' }]);
    expect(went).toEqual(['/games']);
    expect(ocho.getState().view).toBeNull();
  });

  /** The lobby as the server pushes it once these players have left the result: their members are gone. */
  const without = (...gone: string[]): ReturnType<typeof aLobby> => {
    const lobby = aLobby({ started: true }, 3, 3);
    return { ...lobby, members: lobby.members.filter((m) => !gone.includes(m.name)) };
  };

  it('keeps every name on its seat when players leave the result, the winner too', async () => {
    await atTable(over, 3);
    await push({ t: 'ocho.lobby', lobby: without('Ana') });
    expect($('h1')?.textContent).toBe('Ben wins the match');
    expect(texts('.oc-won-rows .oc-row-text b')).toEqual(['Ben', 'You', 'Ana']);
    expect(texts('.oc-won-rows .avatar')).toEqual(['B', 'Y', 'A']);
    await push({ t: 'ocho.lobby', lobby: without('Ana', 'Ben') });
    expect($('h1')?.textContent).toBe('Ben wins the match');
    expect(texts('.oc-won-rows .oc-row-text b')).toEqual(['Ben', 'You', 'Ana']);
  });

  it('gives every seat its name when the page opens on a result somebody has left', async () => {
    await render(page());
    await push({ t: 'ocho.lobby', lobby: without('Ana') });
    await push(theSeats({}, null, 3));
    await push({ t: 'ocho.view', view: over });
    expect($('h1')?.textContent).toBe('Ben wins the match');
    expect(texts('.oc-won-rows .oc-row-text b')).toEqual(['Ben', 'You', 'Ana']);
  });

  it('says who is gone when the match could not go on, and gives nobody a place', async () => {
    const ended = { ...over, scores: [77, 0, 120], matchWinner: null, handWinner: null, handPoints: null };
    await atTable(ended, 3);
    await push(theSeats({ 1: 'gone' }, null, 3));
    expect($('h1')?.textContent).toBe('The match is over');
    expect($('.oc-won-why')?.textContent).toBe('Ana is gone, so nobody wins. The points stay as they were.');
    expect(texts('.oc-won-rows .oc-row')).toEqual(['BBen120', 'YYou77', 'AAnaGone0']);
    // What a match runs to says nothing about one that stopped.
    expect($('.oc-score-meta')).toBeNull();
    await push(theSeats({ 1: 'gone', 2: 'gone' }, null, 3));
    expect($('.oc-won-why')?.textContent).toBe('Ana and Ben are gone, so nobody wins. The points stay as they were.');
    await push(theSeats({ 1: 'gone', 2: 'gone', 3: 'gone' }, null, 4));
    expect($('.oc-won-why')?.textContent).toBe(
      'Ana, Ben and Cleo are gone, so nobody wins. The points stay as they were.',
    );
  });

  it('marks both partners when a team wins, and plays the fanfare once for you', async () => {
    const teams = { ...over, counts: [0, 2, 3, 4], scores: [300, 120, 230, 90], handPoints: [77, 0, 0, 0] };
    await render(page());
    await push({ t: 'ocho.lobby', lobby: aLobby({ started: true, teams: true }, 4, 4) });
    await push(theSeats({}, null, 4));
    await push({ t: 'ocho.view', view: teams });
    expect($('h1')?.textContent).toBe('Ben and You win the match');
    expect(texts('.oc-won-rows .oc-lead .oc-row-text b')).toEqual(['You', 'Ben']);
    await push({ t: 'ocho.view', view: { ...teams } });
    expect(sounds()).toEqual(['fanfare']);
  });

  it('plays the loss once when another seat wins, and says the match is over with no winner', async () => {
    await atTable(over, 3);
    await push({ t: 'ocho.view', view: { ...over } });
    expect(sounds()).toEqual(['roundBad']);
    await press('Back to games');
    expect(sounds()).toEqual(['roundBad', 'tap']);
    if (root) act(() => root?.unmount());
    play.mockClear();
    await atTable({ ...over, matchWinner: null }, 3);
    expect($('h1')?.textContent).toBe('The match is over');
    expect($$('.oc-row.oc-lead')).toEqual([]);
    expect(sounds()).toEqual([]);
  });
});

describe('how to play Ocho', () => {
  it('is the page in the drawing, with its two ways', async () => {
    await render(<OchoRules />);
    expect($('h1')?.textContent).toBe('How to play');
    expect(texts('.oc-rule h2')).toEqual(['A hand', 'A turn', 'The score', 'The clock', 'The specials']);
    expect(texts('.oc-specials b')).toEqual([
      'Skip',
      'Reverse',
      'Draw 2 and Wild Draw 4',
      'Shield',
      'X-Ray',
      'Dead Red',
      'Boo Blue',
    ]);
    expect($$('.oc-way').map((a) => a.getAttribute('href'))).toEqual(['/games/ocho', '/games/ocho/teams']);
  });
});
