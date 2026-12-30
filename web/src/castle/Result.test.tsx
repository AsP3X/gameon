// @vitest-environment jsdom
/* The finish in the page: the count on its clock, then the winning screen with the places and the
   achievements, and from there each castle. How it looks is compared with the frames by eye; here is
   what happens when, and what is sent. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { AwardGiven, TableInfo, View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import type { CastleResult } from './client';
import { sample } from './fake';
import { Finish } from './Finish';
import { Sound } from '../sound/sound';
import type { Intent } from './wire';

const { confetti } = vi.hoisted(() => ({ confetti: vi.fn() }));
vi.mock('../tableview', () => ({ confetti }));

let host: HTMLDivElement;
let root: Root;
let sent: Intent[];
let answer: (result: CastleResult) => void;
let left: number;
/** Each test is another table: the page remembers how far the count of a game has got. */
let tables = 0;
/** What the browser answers: whether the window is wide, and whether motion is unwelcome. */
let wide: boolean, still: boolean;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
  });
  wide = true;
  still = false;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ media: query, matches: query.includes('motion') ? still : wide }));
  confetti.mockClear();
  sent = [];
  tables++;
  left = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const send = (intent: Intent): Promise<CastleResult> => {
  sent.push(intent);
  return new Promise((resolve) => (answer = resolve));
};
type Game = { view: View; table: TableInfo };
const over = (change?: (game: Game) => void): Game => {
  const game = sample('over');
  game.table.id = `t${tables}`;
  change?.(game);
  return game;
};
const page = ({ view, table }: Game) => <Finish view={view} table={table} send={send} onLeave={() => left++} />;
const draw = (game: Game): void => act(() => root.render(page(game)));
const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
/** What is still to happen by itself, once jsdom has told the page of the focus on its title. */
const waiting = (): number => {
  pass(1);
  return vi.getTimerCount();
};
const $ = (selector: string): HTMLElement | null => host.querySelector<HTMLElement>(selector);
const $$ = (selector: string): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>(selector));
const text = (selector: string): string | undefined => $(selector)?.textContent ?? undefined;
const texts = (selector: string): string[] => $$(selector).map((el) => el.textContent ?? '');
const button = (label: string): HTMLButtonElement => {
  const found = $$('button').find((b) => b.textContent === label);
  if (!found) throw new Error(`No button says "${label}"`);
  return found as HTMLButtonElement;
};
const press = async (label: string): Promise<void> => {
  await act(async () => {
    button(label).click();
    await Promise.resolve();
  });
};
const settle = async (result: CastleResult): Promise<void> => {
  await act(async () => {
    answer(result);
    await Promise.resolve();
  });
};
/** The game as this page finds it after a reload: the same, but no move is behind the view. */
const reloaded = (change?: (game: Game) => void): Game =>
  over((game) => {
    game.view.happened = [];
    change?.(game);
  });
const player = (seat: number): HTMLButtonElement => {
  const found = $$('button[data-seat]').find((b) => b.dataset.seat === String(seat));
  if (!found) throw new Error(`No player ${seat}`);
  return found as HTMLButtonElement;
};
/** From the winning screen to the castle of seat `seat`, and there to another one. */
const look = (seat: number): void => act(() => player(seat).click());
/** Make seat `seat` end with this many points, on this place. */
const place = ({ view }: Game, places: Record<number, [total: number, place: number]>): void => {
  const count = view.count;
  if (!count) throw new Error('No count');
  for (const castle of count.castles) [castle.total, castle.place] = places[castle.seat] ?? [0, 9];
  count.order = [...count.castles].sort((a, b) => b.place - a.place).map((c) => c.seat);
};
const award = (given: Partial<AwardGiven> & { seats?: number[] }): AwardGiven => ({
  award: given.award ?? 'mostKeys',
  value: given.value ?? 6,
  winners: given.winners ?? (given.seats ?? [0]).map((seat) => ({ seat, card: null, shield: null })),
});

describe('the count', () => {
  it('starts with the first card of the last castle', () => {
    draw(over());
    pass(50);
    expect(text('h1')).toBe('Counting Anne’s castle');
    expect(text('.cc-of')).toBe('One of nine cards');
    expect($$('.cc-dash.cc-on')).toHaveLength(1);
  });

  it('outlines the card that scores, rings what it counts with the shares, and dims the rest', () => {
    draw(over());
    const jester = CARDS.findIndex((c) => c.slug === 'jester');
    let guard = 0;
    while (text('.cc-says') !== `8 from the ${cardName(jester)}` && guard++ < 400) pass(100);
    pass(320);
    expect(text('h1')).toBe('Counting your castle');
    expect(text('.cc-total')).toBe('50');
    expect(text('.cc-why')).toBe('2 for each of the 4 Nobility shields in its row and column');
    expect(text('.cc-of')).toBe('Six of nine cards');
    expect($$('.cc-dash.cc-on')).toHaveLength(6);
    expect($$('.ca-picked')).toHaveLength(1);
    expect($$('.cc-cell')[5]?.querySelector('.ca-picked')).not.toBeNull();
    expect(texts('.cc-share')).toEqual(['+2', '+2', '+2', '+2']);
    // Row one is counted and dim, row two is what this is about, row three is still to come.
    const cells = $$('.cc-cell').map((c) =>
      c.matches('.cc-behind') ? 'behind' : c.matches('.cc-ahead') ? 'ahead' : 'lit',
    );
    expect(cells).toEqual([...Array(3).fill('behind'), ...Array(3).fill('lit'), ...Array(3).fill('ahead')]);
    expect(texts('.ca-worth')).toEqual(['6', '10', '10', '4', '12', '8']);
    const [monk, farmer, shepherd] = ['monk', 'farmer', 'shepherd'].map((s) =>
      cardName(CARDS.findIndex((c) => c.slug === s)),
    );
    expect(text('.cc-next')).toBe(`The ${monk}, the ${farmer}, the ${shepherd} and your keys are still to come`);
  });

  it("moves every player's bar with the running total, and says who is not counted yet", () => {
    draw(over());
    pass(7990);
    const bar = (seat: number): string => $(`.cc-players [data-seat="${seat}"] .cc-bar i`)?.style.width ?? '';
    const score = (seat: number): string | undefined => text(`.cc-players [data-seat="${seat}"] .cc-score`);
    expect(score(3)).toBe('35');
    expect(parseFloat(bar(3))).toBeCloseTo((35 / 90) * 100, 1);
    expect(score(0)).toBe('–not counted yet');
    expect(bar(0)).toBe('0%');
    pass(8000);
    // The first castle keeps what it was counted at while the next one is.
    expect([score(3), score(2)]).toEqual(['35', '46']);
    pass(8000);
    expect([score(3), score(2), score(1)]).toEqual(['35', '46', '72']);
  });

  it('keeps the players in the order of play, you last, so that nobody sees the places early', () => {
    draw(over());
    pass(50);
    expect($$('.cc-players [data-seat]').map((el) => el.dataset.seat)).toEqual(['1', '2', '3', '0']);
  });

  it('says at the keys how many castles are still to come', () => {
    draw(over());
    const seen: (string | undefined)[] = [];
    for (let castle = 0; castle < 4; castle++) {
      pass(7990);
      seen.push(text('.cc-next'));
      pass(10);
    }
    expect(seen).toEqual([
      'Three castles are still to come',
      'Two castles are still to come',
      'One castle is still to come',
      'That was the last castle',
    ]);
  });

  it('takes 8 seconds a castle and then shows the result by itself', () => {
    draw(over());
    pass(31_900);
    expect(text('h1')).toBe('Counting your castle');
    pass(200);
    expect(text('h1')).toBe('You win by 9');
    // Nothing goes on after it.
    expect(waiting()).toBe(0);
  });

  it('is where it would have been after a while in which nothing was drawn', () => {
    draw(over());
    pass(100);
    // A hidden tab gets no frames: only the time goes on.
    const now = performance.now();
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now + 17_000);
    pass(20);
    expect(text('h1')).toBe('Counting Calico’s castle');
    clock.mockRestore();
  });

  it('is skipped on this page only: nothing is sent', async () => {
    draw(over());
    pass(3000);
    await press('Skip the count');
    expect(text('h1')).toBe('You win by 9');
    expect(sent).toEqual([]);
    expect(waiting()).toBe(0);
  });

  it('is not shown to somebody who comes back to a finished game', () => {
    draw(reloaded());
    expect(text('h1')).toBe('You win by 9');
    expect(waiting()).toBe(0);
  });

  it('goes on where it was when the same game is shown again, and never starts over', async () => {
    const game = over();
    draw(game);
    pass(9000);
    act(() => root.render(null));
    pass(8000);
    draw(game);
    pass(20);
    expect(text('h1')).toBe('Counting Calico’s castle');
    await press('Skip the count');
    act(() => root.render(null));
    draw(game);
    expect(text('h1')).toBe('You win by 9');
  });

  it('goes on when the server sends the finished game once more', () => {
    draw(over());
    pass(9000);
    expect(text('h1')).toBe('Counting Morgan’s castle');
    // Somebody left: the same finish, and no move behind it.
    draw(reloaded());
    pass(100);
    expect(text('h1')).toBe('Counting Morgan’s castle');
  });

  it('leaves nothing running when the page is left', () => {
    draw(over());
    pass(500);
    act(() => root.render(null));
    expect(waiting()).toBe(0);
  });

  it('is one step for each castle with reduced motion, all of it counted and nothing dimmed', () => {
    still = true;
    draw(over());
    const seen: string[] = [];
    for (let ms = 0; ms < 32_000; ms += 500) {
      const now = `${text('h1')}: ${text('.cc-total')}`;
      if (seen.at(-1) !== now) seen.push(now);
      expect($$('.cc-behind, .cc-ahead, .ca-picked, .cc-share')).toHaveLength(0);
      pass(500);
    }
    expect(seen).toEqual([
      'Counting Anne’s castle: 35',
      'Counting Morgan’s castle: 46',
      'Counting Calico’s castle: 72',
      'Counting your castle: 81',
    ]);
    pass(100);
    expect(text('h1')).toBe('You win by 9');
    expect(confetti).not.toHaveBeenCalled();
  });

  it('says each castle aloud once, when it is counted', () => {
    draw(over());
    pass(3000);
    expect(text('[role=status]')).toBe('');
    pass(4900);
    pass(100);
    expect(text('[role=status]')).toBe('Anne: 35 points');
    pass(2000);
    expect(text('[role=status]')).toBe('Anne: 35 points');
  });

  it('says the first castle too with reduced motion, where it is counted when the page is drawn', () => {
    still = true;
    draw(over());
    const region = $('[role=status]');
    // A voice does not read what was there before it: the words come after the region.
    expect(region?.textContent).toBe('');
    pass(100);
    expect($('[role=status]')).toBe(region);
    expect(region?.textContent).toBe('Anne: 35 points');
  });

  it('tells how many cards that lie face down are still to come, and names each card once', () => {
    const toCome = (cards: (string | null)[]): string | undefined => {
      act(() => root.render(null));
      tables++;
      draw(
        over(({ view }) => {
          const last = view.count?.order[0] ?? 0,
            counted = view.count?.castles[last];
          counted?.cards.slice(-3).forEach(({ at }, i) => {
            const placed = view.seats[last]?.castle[at],
              slug = cards[i];
            if (placed) placed.card = slug ? CARDS.findIndex((c) => c.slug === slug) : null;
          });
        }),
      );
      let guard = 0;
      while (text('.cc-of') !== 'Six of nine cards' && guard++ < 400) pass(50);
      return text('.cc-next');
    };
    const [monk, farmer] = ['monk', 'farmer'].map((s) => cardName(CARDS.findIndex((c) => c.slug === s)));
    expect(toCome([null, null, null])).toBe('Three face-down cards and the keys are still to come');
    expect(toCome([null, 'monk', null])).toBe(`Two face-down cards, the ${monk} and the keys are still to come`);
    expect(toCome(['monk', null, 'farmer'])).toBe(
      `The ${monk}, a face-down card, the ${farmer} and the keys are still to come`,
    );
  });

  it('keeps a hostile name as text, and out of every attribute', () => {
    const name = '<img src=x onerror=alert(1)>';
    draw(
      over(({ table }) => {
        const anne = table.players[3];
        if (anne) anne.name = name;
      }),
    );
    pass(50);
    expect(text('h1')).toBe(`Counting ${name}’s castle`);
    expect($('img[src="x"]')).toBeNull();
    const attributes = $$('*').flatMap((el) => Array.from(el.attributes, (a) => a.value));
    expect(attributes.filter((value) => value.includes('onerror'))).toEqual([]);
  });
});

describe('the sounds of the count', () => {
  let spy: MockInstance;
  const play = (): unknown[][] => spy.mock.calls;
  beforeEach(() => {
    spy = vi.spyOn(Sound, 'play').mockImplementation(() => undefined);
  });
  afterEach(() => void vi.restoreAllMocks());

  it('are one for each step that gives something, and the win at the end', () => {
    draw(over());
    // Frame by frame: a step that is passed over makes no sound.
    for (let i = 0; i < 79; i++) pass(100);
    const names = play().map(([name]) => name);
    // The cards that score, and the keys. No gold moves in the count.
    expect(names.at(-1)).toBe('key');
    expect(names.length).toBeGreaterThan(3);
    expect(names.slice(0, -1).every((name) => name === 'tick')).toBe(true);
    pass(25_000);
    expect(play().filter(([name]) => name === 'fanfare')).toHaveLength(1);
    expect(play().at(-1)).toEqual(['fanfare']);
  });

  it('are the same at the end for who has not won: it is the winner who is celebrated', async () => {
    draw(over((game) => place(game, { 0: [60, 4], 1: [70, 3], 2: [90, 1], 3: [80, 2] })));
    spy.mockClear();
    await press('Skip the count');
    expect(play()).toEqual([['fanfare']]);
  });

  it('are only that of the end when the count is skipped', async () => {
    draw(over());
    pass(100);
    spy.mockClear();
    await press('Skip the count');
    pass(1000);
    expect(play()).toEqual([['fanfare']]);
  });

  it('are none for somebody who comes back to a game that was over', () => {
    draw(reloaded());
    pass(1000);
    expect(play()).toEqual([]);
  });
});

describe('the winning screen', () => {
  const rows = (): string[] => $$('.cw-places button').map((b) => b.dataset.seat ?? '');

  it('has the winner under a crown, with the points and by how much', () => {
    draw(reloaded());
    expect(texts('.cw-champion .avatar')).toEqual(['Y']);
    expect($$('.cw-champion .cw-crown')).toHaveLength(1);
    expect(text('.cw-realm')).toBe('Ruler of the realm');
    expect(text('h1')).toBe('You win by 9');
    expect(text('.cw-points')).toBe('81 points');
  });

  it('has everybody who shares the win there', () => {
    draw(reloaded((game) => place(game, { 0: [80, 1], 1: [80, 1], 2: [70, 3], 3: [60, 4] })));
    expect(texts('.cw-champion .avatar')).toEqual(['Y', 'C']);
    expect($$('.cw-champion .cw-crown')).toHaveLength(2);
    expect(text('.cw-realm')).toBe('Rulers of the realm');
    expect(text('h1')).toBe('You and Calico share the win');
    expect(texts('.cw-place')).toEqual(['Place 1', 'Place 1', 'Place 3', 'Place 4']);
  });

  it.each([
    [{ 0: [60, 4], 1: [70, 3], 2: [90, 1], 3: [80, 2] }, 'Morgan wins by 10'],
    [{ 0: [81, 1], 1: [80, 2], 2: [46, 3], 3: [35, 4] }, 'You win by 1'],
    [{ 0: [81, 1], 1: [81, 2], 2: [46, 3], 3: [35, 4] }, 'You win with more gold'],
    [{ 0: [40, 4], 1: [81, 1], 2: [81, 2], 3: [50, 3] }, 'Calico wins with more gold'],
    [{ 0: [40, 3], 1: [81, 1], 2: [81, 1], 3: [30, 4] }, 'Calico and Morgan share the win'],
    [{ 0: [81, 1], 1: [81, 1], 2: [81, 1], 3: [30, 4] }, 'You and 2 others share the win'],
    [{ 0: [10, 4], 1: [81, 1], 2: [81, 1], 3: [81, 1] }, '3 players share the win'],
  ] as [Record<number, [number, number]>, string][])('says who won: %j', (places, title) => {
    draw(reloaded((game) => place(game, places)));
    expect(text('h1')).toBe(title);
  });

  it('is a scoreboard: from first to last, with what the points are made of, on a phone as well', () => {
    for (wide of [true, false]) {
      draw(reloaded());
      expect(rows()).toEqual(['0', '1', '2', '3']);
      expect(texts('.cw-place')).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4']);
      expect(texts('.cw-who')).toEqual(['You', 'Calico', 'Morgan', 'Anne']);
      expect(texts('.cw-made')).toEqual([
        'Cards 77 + keys 4',
        'Cards 70 + keys 2',
        'Cards 38 + keys 8',
        'Cards 32 + keys 3',
      ]);
      expect(texts('.cw-score')).toEqual(['81 points', '72 points', '46 points', '35 points']);
      // You find yourself in it.
      expect($$('.cw-you').map((row) => row.dataset.seat)).toEqual(['0']);
      act(() => root.render(null));
    }
  });

  it('shows the gold that decided between equal points, and only there', () => {
    draw(
      reloaded((game) => {
        place(game, { 0: [81, 2], 1: [81, 1], 2: [46, 3], 3: [35, 4] });
      }),
    );
    expect($$('.cw-places button').map((b) => b.querySelector('.cw-gold')?.textContent ?? '')).toEqual([
      '10 gold left',
      '0 gold left',
      '',
      '',
    ]);
  });

  it('gives every achievement of the game, on a phone as well', () => {
    const all = ['strongestRow', 'bestCard', 'fullestPurses', 'mostKeys', 'cheapest', 'mostOfOneShield'] as const;
    for (wide of [true, false]) {
      draw(
        reloaded(({ view }) => {
          if (view.count) view.count.awards = all.map((a) => award({ award: a }));
        }),
      );
      expect(texts('.cw-tile .cw-what')).toEqual([
        'Grand hall',
        'Guest of honor',
        'Treasurer',
        'Key keeper',
        'Bargain hunter',
        'Banner bearer',
      ]);
      expect($$('.cw-tile .cw-badge svg')).toHaveLength(6);
      act(() => root.render(null));
    }
  });

  it('says for each of them who won it and with what', () => {
    const says = (given: AwardGiven): string[] => {
      draw(
        reloaded(({ view }) => {
          if (view.count) view.count.awards = [given];
        }),
      );
      return ['.cw-what', '.cw-by', '.cw-with'].map((s) => text(`.cw-tile ${s}`) ?? '');
    };
    expect(says(award({ award: 'strongestRow', value: 33, seats: [1] }))).toEqual([
      'Grand hall',
      'Calico',
      '33 points, bottom row',
    ]);
    const bee = CARDS.findIndex((c) => c.slug === 'beekeeper');
    expect(says(award({ award: 'bestCard', value: 18, winners: [{ seat: 2, card: bee, shield: null }] }))).toEqual([
      'Guest of honor',
      'Morgan',
      `${cardName(bee)}, 18 points`,
    ]);
    expect(says(award({ award: 'fullestPurses', value: 7 }))).toEqual(['Treasurer', 'You', '7 gold on purses']);
    expect(says(award({ award: 'mostKeys', value: 1 }))).toEqual(['Key keeper', 'You', '1 key left']);
    expect(says(award({ award: 'cheapest', value: 19, seats: [3] }))).toEqual([
      'Bargain hunter',
      'Anne',
      'paid only 19 gold',
    ]);
    expect(
      says(award({ award: 'mostOfOneShield', value: 5, winners: [{ seat: 0, card: null, shield: 'nobility' }] })),
    ).toEqual(['Banner bearer', 'You', '5 Nobility shields']);
  });

  it('says of two who are equal what each of them has', () => {
    const says = (given: Parameters<typeof award>[0]): string[] => {
      draw(
        reloaded(({ view }) => {
          if (view.count) view.count.awards = [award(given)];
        }),
      );
      return ['.cw-by', '.cw-with'].map((s) => text(`.cw-tile ${s}`) ?? '');
    };
    const [bee, other] = [CARDS.findIndex((c) => c.slug === 'beekeeper'), CARDS.findIndex((c) => c.slug === 'monk')];
    const seats = [1, 2],
      with2 = (one: Partial<AwardGiven['winners'][number]>, two = one): AwardGiven['winners'] => [
        { seat: 1, card: null, shield: null, ...one },
        { seat: 2, card: null, shield: null, ...two },
      ];
    expect(says({ award: 'mostKeys', value: 6, seats: [0, 3] })).toEqual(['You and Anne', '6 keys left each']);
    expect(says({ award: 'strongestRow', value: 33, seats }).at(-1)).toBe('33 points in a row each');
    expect(says({ award: 'fullestPurses', value: 11, seats }).at(-1)).toBe('11 gold on purses each');
    expect(says({ award: 'cheapest', value: 9, seats }).at(-1)).toBe('paid only 9 gold each');
    expect(says({ award: 'bestCard', value: 18, winners: with2({ card: bee }) }).at(-1)).toBe(
      `${cardName(bee)}, 18 points each`,
    );
    // You come first, wherever you sit.
    expect(
      (() => {
        draw(
          reloaded(({ view }) => {
            view.you = 2;
            if (view.count) view.count.awards = [award({ award: 'mostKeys', value: 6, seats: [1, 2] })];
          }),
        );
        return [text('.cw-by'), (look(2), text('.cc-award b'))];
      })(),
    ).toEqual(['You and Calico', 'You and Calico']);
    act(() => root.render(null));
    // Beside two names there is no room for two cards, nor for two kinds of shield.
    expect(says({ award: 'bestCard', value: 18, winners: with2({ card: bee }, { card: other }) }).at(-1)).toBe(
      'a card of 18 points each',
    );
    const banners = with2({ shield: 'faith' }, { shield: 'crafts' });
    expect(says({ award: 'mostOfOneShield', value: 4, winners: banners }).at(-1)).toBe('4 equal shields each');
  });

  it('has no place for achievements when there is none', () => {
    draw(
      reloaded(({ view }) => {
        if (view.count) view.count.awards = [];
      }),
    );
    expect($('.cw-tiles')).toBeNull();
  });

  it('comes in step by step after the count, and stands at once for who comes back', async () => {
    const game = over();
    draw(game);
    await press('Skip the count');
    expect($('.cw-live')).not.toBeNull();
    // Whatever else is drawn does not stop it.
    draw(game);
    expect($('.cw-live')).not.toBeNull();
    look(2);
    await press('Scoreboard');
    expect(text('h1')).toBe('You win by 9');
    expect($('.cw-live')).toBeNull();
    draw(reloaded());
    expect($('.cw-live')).toBeNull();
  });

  it('rings for each achievement when it turns up, and for nothing in it', async () => {
    const spy = vi.spyOn(Sound, 'play').mockImplementation(() => undefined);
    draw(over());
    await press('Skip the count');
    spy.mockClear();
    const [, second] = $$('.cw-tile');
    // React listens for the old name where a browser has no AnimationEvent, as jsdom.
    const starts = (el: Element | null | undefined): void =>
      act(() => void el?.dispatchEvent(new Event('webkitAnimationStart', { bubbles: true })));
    starts(second);
    expect(spy.mock.calls).toEqual([['chime', 1]]);
    starts(second?.querySelector('.cw-badge'));
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('leads to the castle of any player and back', async () => {
    draw(reloaded());
    look(2);
    expect(text('h2')).toBe('Morgan’s castle');
    expect(text('.cc-made')).toBe('Cards 38 + Keys 8 = 46');
    await press('Scoreboard');
    expect($('.cc-made')).toBeNull();
    expect(rows()).toEqual(['0', '1', '2', '3']);
    expect(sent).toEqual([]);
  });

  it('says that there is no connection, and asks for nothing meanwhile', () => {
    const { view, table } = reloaded();
    act(() => root.render(<Finish view={view} table={table} send={send} offline onLeave={() => undefined} />));
    expect(text('.cc-refused')).toBe('Not connected. Trying again…');
    expect(button('Play again').disabled).toBe(true);
  });

  it('sends castle.again once, and says why when it is refused', async () => {
    draw(reloaded());
    await press('Play again');
    expect(sent).toEqual([{ t: 'castle.again' }]);
    expect(button('Play again').disabled).toBe(true);
    // Nor from the castles, while the first one is on its way.
    look(0);
    expect(button('Play again').disabled).toBe(true);
    await settle({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    expect(text('[role=alert]')).toBe('Not connected. Trying again…');
    expect(button('Play again').disabled).toBe(false);
    expect(left).toBe(0);
  });

  it('hands leaving to the page, which gives the seat up: nothing is sent twice', async () => {
    draw(reloaded());
    await press('Leave');
    expect(left).toBe(1);
    expect(sent).toEqual([]);
  });

  it('lets you leave while playing again is on its way', async () => {
    draw(reloaded());
    await press('Play again');
    await press('Leave');
    expect(left).toBe(1);
  });

  it('keeps a hostile name as text, and out of every attribute', () => {
    const name = '<img src=x onerror=alert(1)>';
    draw(
      reloaded((game) => {
        const calico = game.table.players[1];
        if (calico) calico.name = name;
      }),
    );
    expect($('img[src=x]')).toBeNull();
    expect(texts('.cw-who')).toContain(name);
    for (const el of $$('*')) for (const { value } of el.attributes) expect(value).not.toContain('onerror');
  });
});

describe('a castle of the result', () => {
  const rows = (): string[] => $$('.cc-players button').map((b) => b.dataset.seat ?? '');

  it('stands beside the places, from first to last on a wide screen, with a crown on the first', () => {
    draw(reloaded());
    look(0);
    expect(rows()).toEqual(['0', '1', '2', '3']);
    expect(texts('.cc-place')).toEqual(['Place 1', 'Place 2', 'Place 3', 'Place 4']);
    expect(player(0).querySelector('.cc-crown')).not.toBeNull();
    expect($$('.cc-players .cc-crown')).toHaveLength(1);
  });

  it('stands under them on a phone, from last to first', () => {
    wide = false;
    draw(reloaded());
    look(0);
    expect(rows()).toEqual(['3', '2', '1', '0']);
  });

  it('is that of the player who was picked, and any other when that one is picked', () => {
    draw(reloaded());
    look(0);
    expect(text('h2')).toBe('Your castle');
    expect(player(0).getAttribute('aria-pressed')).toBe('true');
    expect(texts('.ca-worth')).toEqual(['6', '10', '10', '4', '12', '8', '8', '7', '12']);
    expect(text('.cc-made')).toBe('Cards 77 + Keys 4 = 81');
    look(2);
    expect(text('h2')).toBe('Morgan’s castle');
    expect(player(0).getAttribute('aria-pressed')).toBe('false');
    expect(player(2).getAttribute('aria-pressed')).toBe('true');
    // Two of the nine lie face down or score nothing; the face-down one has no badge.
    expect($$('.cc-cell .ca-down')).toHaveLength(1);
    expect(text('.cc-made')).toBe('Cards 38 + Keys 8 = 46');
    // The result is still the result.
    expect(text('h1')).toBe('You win by 9');
  });

  it('shows the gold that decided between equal points', () => {
    draw(reloaded((game) => place(game, { 0: [81, 2], 1: [81, 1], 2: [46, 3], 3: [35, 4] })));
    look(0);
    expect(texts('.cc-gold')).toEqual(['10 gold left', '0 gold left']);
  });

  it('tells who listens that a card lies face down and gives nothing', () => {
    draw(reloaded());
    look(2);
    const down = $$('.cc-cell').find((cell) => cell.querySelector('.ca-down'));
    expect(down?.textContent).toBe('A face-down card, 0 points');
    look(0);
    expect(texts('.cc-cell .cc-sr')).toEqual([]);
  });

  it('shows on each purse the gold that lies there', () => {
    draw(reloaded());
    look(0);
    expect(texts('.ca-stood .ca-scroll').filter((t) => t.includes(' of '))).toEqual(['5 of 5', '2 of 5']);
  });

  it('has the achievements of its player: up to four on a wide screen and two on a phone', () => {
    const game = reloaded(({ view }) => {
      if (view.count)
        view.count.awards = [
          award({ award: 'strongestRow', seats: [1] }),
          award({ award: 'bestCard', winners: [{ seat: 0, card: 51, shield: null }] }),
          award({ award: 'fullestPurses' }),
          award({ award: 'mostKeys', seats: [0, 1] }),
          award({ award: 'cheapest' }),
          award({ award: 'mostOfOneShield' }),
        ];
    });
    draw(game);
    look(0);
    expect(texts('.cc-award small')).toEqual(['Guest of honor', 'Treasurer', 'Key keeper', 'Bargain hunter']);
    look(1);
    expect(texts('.cc-award small')).toEqual(['Grand hall', 'Key keeper']);
    expect(texts('.cc-award b')).toEqual(['Calico', 'You and Calico']);
    // Nothing for who has none.
    look(2);
    expect($('.cc-awards')).toBeNull();
    wide = false;
    act(() => root.unmount());
    root = createRoot(host);
    draw(game);
    look(0);
    expect(texts('.cc-award small')).toEqual(['Guest of honor', 'Treasurer']);
  });

  it('is not fooled by somebody who calls themself You', () => {
    draw(
      reloaded((game) => {
        const morgan = game.table.players[2];
        if (morgan) morgan.name = 'You';
        place(game, { 0: [60, 4], 1: [70, 3], 2: [90, 1], 3: [80, 2] });
      }),
    );
    expect(text('h1')).toBe('You wins by 10');
    look(2);
    expect(text('h2')).toBe('You’s castle');
  });

  it('can be left for the next game at once', async () => {
    draw(reloaded());
    look(1);
    await press('Play again');
    expect(sent).toEqual([{ t: 'castle.again' }]);
  });
});

describe('the confetti', () => {
  const finish = (game: Game): void => {
    act(() => root.render(<StrictMode>{page(game)}</StrictMode>));
    pass(41_000);
  };

  it('falls once, when the count is over', () => {
    const game = over();
    finish(game);
    expect(confetti).toHaveBeenCalledTimes(1);
    // Not again for another look at a castle, nor for coming back.
    look(2);
    act(() => root.render(null));
    draw(game);
    expect(confetti).toHaveBeenCalledTimes(1);
  });

  it('falls for a shared win, and for one that was skipped to', async () => {
    draw(over((game) => place(game, { 0: [80, 1], 1: [80, 1], 2: [70, 3], 3: [60, 4] })));
    await press('Skip the count');
    expect(confetti).toHaveBeenCalledTimes(1);
  });

  it('falls for whoever has won, as at Skull King: also on the pages of the others', () => {
    finish(over((game) => place(game, { 0: [60, 4], 1: [70, 3], 2: [90, 1], 3: [80, 2] })));
    expect(confetti).toHaveBeenCalledTimes(1);
  });

  it('does not fall after a reload, nor where motion is unwelcome', () => {
    finish(reloaded());
    act(() => root.render(null));
    still = true;
    tables++;
    finish(over());
    expect(text('h1')).toBe('You win by 9');
    expect(confetti).not.toHaveBeenCalled();
  });
});
