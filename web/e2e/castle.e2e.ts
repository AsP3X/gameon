/* Whole games of Castle Combo in a real browser, against the real servers (e2e/README.md says how to
   start them):

   1. the home on a wide window, from 1000 px on: nothing lies over what a solo game is set up with, and
      with the mouse it starts at 1024 by 768 with four bots of the skill that was picked;
   2. the outline of a table while the game's code and the server's first word are on the way: at four
      sizes each part of it stands where the table has it;
   3. a solo game against four bots on the smallest phone, by tapping only: nine turns with a key
      and a card face down among them, the last gold put on a purse, the count as it comes, the result,
      and the record on the home;
   4. a solo game on a phone with the extra cards turned on: a padlock is used before a card and after one,
      a turn ends without, and the points under a castle still add up;
   5. five browsers at one table, three wide windows and two phones: a table opened, joined by its
      code, made ready and started, and nine turns each. On the way
        - the host turns the extra cards on in the waiting room and off again, and everybody reads it,
        - player 2 cheats from "the console" and is refused, and nobody sees a thing,
        - player 3 loses the network on turn 4 and comes back to the same castle,
        - player 1 opens a second tab, and the first keeps quiet.
      In the end all five pages have the same points and places, and the table plays once more.

   `castle-server` runs with CASTLE_FAST=1: a turn has 3 seconds and a choice 1.5. In solo there is no
   clock. What is expected on screen is the page's own words, so a check that is `soft` still fails the
   run; it only lets the game go on, since the clock does so too. */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { GAME, MESSENGER } from '../src/castle/names';
import { AT } from '../src/router/addresses';
import { apart, boxesOf, over, toArrow } from './castleBoxes';
import { CastlePlayer, until } from './castlePlayer';
import type { Device, Lies } from './castlePlayer';
import { openStage } from './stage';
import type { Stage } from './stage';

const TURNS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** A turn's length with CASTLE_FAST=1 (`Waits::fast`, server/crates/castle-server/src/clock.rs). */
const FAST_TURN_MS = 3000;
/** Far more than the hands need for a card: on the machine this was written on, 1.4 s at the most. */
const SLOW_TURN_MS = 2500;
const shots = process.env.SKT_E2E_SHOTS;

let stage: Stage;
const contexts = new Set<CastlePlayer>();

beforeAll(async () => {
  stage = await openStage({ castle: true });
  console.info(`${GAME.name} against the servers, page at ${stage.url}`);
});
afterAll(async () => {
  await Promise.all([...contexts].map((p) => p.context.close().catch(() => {})));
  await stage?.close();
});

const join = async (name: string, device: Device): Promise<CastlePlayer> => {
  const player = await CastlePlayer.join(stage.browser, name, stage.url, device);
  contexts.add(player);
  return player;
};
/** Every page as it stood when a test failed. */
afterEach(async ({ task }) => {
  if (task.result?.state !== 'fail') return;
  for (const p of contexts)
    if (!p.page.isClosed())
      await picture(p, `failed-${task.name.slice(0, 24).replace(/\W+/g, '-')}-${p.name.replace(' ', '-')}`);
});
const picture = async (p: CastlePlayer, name: string): Promise<void> => {
  if (shots) await p.page.screenshot({ path: `${shots}/castle-${name}.png` });
};
/** Whether it is on screen by then. The answer is for `expect`: nothing is thrown here. */
const appears = (what: ReturnType<CastlePlayer['button']>, ms = 5000): Promise<boolean> =>
  what.waitFor({ timeout: ms }).then(
    () => true,
    () => false,
  );
const pathOf = (p: CastlePlayer): string => new URL(p.page.url()).pathname;
const errorsOf = (players: CastlePlayer[]): string[] => players.flatMap((p) => p.errors);
const heading = (p: CastlePlayer, name: string | RegExp) => p.page.getByRole('heading', { name });
const skip = (p: CastlePlayer) => p.button('Skip the count');
/** The count is over and the places are there. */
const result = (p: CastlePlayer) => p.page.getByRole('list', { name: 'Places' });

/** The background says which theme a page is in: light or dark. */
const theme = (p: CastlePlayer): Promise<string> =>
  p.page.evaluate(() => {
    const [r = 0, g = 0, b = 0] = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number);
    return r + g + b > 382 ? 'light' : 'dark';
  });

/** How many bots a solo game is played against: the button of the home for that number. */
const botsButton = (p: CastlePlayer, bots: number) =>
  p.page.getByRole('group', { name: 'Bots' }).getByRole('button', { name: String(bots), exact: true });

describe('the home on a wide window', () => {
  let wide: CastlePlayer;
  const skill = () => wide.page.getByRole('combobox', { name: 'Bot skill' }),
    start = () => wide.button('Start', { exact: true });

  it('has nothing over what sets up a solo game, and the word of the skill clear of its arrow', async () => {
    wide = await join('Wide', { width: 1024, height: 768, theme: 'light' });
    await expect.poll(() => start().isEnabled()).toBe(true);
    // The word is as wide as its letters are, and those can still be on their way.
    await wide.page.evaluate(() => document.fonts.ready.then(() => undefined));
    const controls = [
      ...[1, 2, 3, 4].map((n) => [`the button for ${n}`, botsButton(wide, n)] as const),
      ['the skill', skill()] as const,
      ['Start', start()] as const,
    ];
    // From where the page has two halves, which are narrowest there, to the size it is drawn at. From 1360
    // the bots and their skill share a line: that is where the skill has the least room.
    for (const width of [1000, 1100, 1200, 1300, 1360, 1440]) {
      await wide.page.setViewportSize({ width, height: 768 });
      for (const [name, control] of controls)
        expect.soft(await over(control), `what is over ${name} at ${width} px`).toBeNull();
      expect.soft(await toArrow(skill()), `room behind the skill's word at ${width} px`).toBeGreaterThan(0);
    }
  });

  it('starts a solo game at 1024 by 768 with the bots and the skill that were clicked', async () => {
    await wide.page.setViewportSize({ width: 1024, height: 768 });
    await wide.tap(botsButton(wide, 4));
    expect(await botsButton(wide, 4).getAttribute('aria-pressed')).toBe('true');
    // The click opens the browser's own list. That is no part of the page, so the keys go on in it.
    await wide.tap(skill());
    await wide.page.keyboard.press('ArrowDown');
    await wide.page.keyboard.press('Enter');
    await expect.poll(() => skill().inputValue()).toBe('hard');
    await wide.tap(start());
    await wide.page.locator('.ct-table').waitFor();
    expect(pathOf(wide)).toBe(AT.castleTable);
    expect(wide.sent.filter((f) => f.t === 'castle.solo')).toMatchObject([{ bots: 4, level: 'hard' }]);
    expect(wide.table.players.filter((player) => player.bot)).toHaveLength(4);
    await picture(wide, 'solo-wide');
    expect(wide.errors).toEqual([]);
    await wide.context.close();
  });
});

describe('the outline of a table that is still loading', () => {
  /** What nobody sees, in px. The outline has the table's sizes in it once more: whoever moves one moves both. */
  const MOST = 1;

  it.each([
    [360, 664],
    [390, 844],
    [1024, 768],
    [1440, 900],
  ])('stands where the table will be at %i by %i', async (width, height) => {
    const p = await join(`Loading ${width}`, { width, height, theme: 'light' });
    // The outline is that of a table of four, whoever sits there.
    await p.tap(botsButton(p, 3));
    await p.tap(p.button(/^Start/));
    await p.arrives(1);
    // The outline has the Messenger where a game starts, and a bot before you can have sent him away.
    if (p.view.messenger === 'castle') {
      await p.tap(p.button(`Move ${MESSENGER}`));
      await until(() => p.view.messenger === 'village', 'the Messenger is back at the Village row');
    }

    const word = p.keepsBack(),
      code = await p.keepsCodeBack();
    await p.page.reload({ waitUntil: 'commit' });
    // At first a wait shows nothing. The outline comes when it goes on.
    const outline = p.page.locator('.cl-table');
    await until(() => outline.evaluate((el) => getComputedStyle(el).opacity === '1'), 'the outline is seen');
    const first = await boxesOf(p.page, 'outline'),
      heard = p.received.length;
    await picture(p, `outline-${width}`);

    // The game's page is here now, and its styles, and has asked the server. It draws the outline too.
    code();
    await until(() => p.received.length > heard, 'the server answers the page');
    const second = await boxesOf(p.page, 'outline');

    word();
    const table = await until(async () => {
      if (!(await p.page.locator('.ct-table').count()) || !(await p.atRest())) return null;
      return boxesOf(p.page, 'table');
    }, 'the table is at rest');
    await picture(p, `outline-${width}-table`);
    expect(apart(first, table, MOST), 'before the code of the game is here').toEqual([]);
    expect(apart(second, table, MOST), 'before the first word of the server').toEqual([]);
    expect(p.errors).toEqual([]);
    await p.context.close();
  });
});

describe('a solo game against four bots, on a phone of 360 by 664', () => {
  let solo: CastlePlayer;
  let mine: { place: number; points: number } | undefined;

  it('starts from the home and is played to its last card by tapping', async () => {
    solo = await join('Solo', { width: 360, height: 664, theme: 'light' });
    expect(await theme(solo)).toBe('light');
    // Nobody has played here yet: there is no record.
    expect(await heading(solo, 'Your stats').count()).toBe(0);
    await solo.tap(botsButton(solo, 4));
    await solo.tap(solo.button('Start with 4 bots'));
    await solo.page.locator('.ct-table').waitFor();
    expect(pathOf(solo)).toBe(AT.castleTable);
    expect(solo.table.players.filter((player) => player.bot)).toHaveLength(4);

    for (const n of TURNS) {
      // Face down on turn 9 gives 6 gold, so that a purse is what the game ends with.
      const down = n === 4 || n === 9,
        key = n === 2 ? 'cards' : n === 5 ? 'move' : undefined,
        how = { key, down, watch: true, purse: !down } as const;
      expect(await solo.turn(n, how), `turn ${n}`).toBe('played');
      if (n === 4) await picture(solo, 'solo-turn-4');
      const lies = n < 9 ? await solo.castle() : [];
      if (n < 9) expect(lies, `the castle after turn ${n}`).toHaveLength(n);
      if (n >= 4 && n < 9) expect(lies.some(({ card }) => card === 'a face-down card')).toBe(true);
    }
    expect(solo.accepted('castle.take')).toBe(9);
    // No gold is on a purse that nobody put there: the page asks, and 1 gold goes where it was tapped.
    const stowed = await solo.stow(() => picture(solo, 'solo-last-gold'));
    if (stowed) {
      expect(stowed.lies[1]).toBe(stowed.lies[0] + 1);
      expect(stowed.held[1]).toBe(stowed.held[0] - 1);
    } else console.info('No card with a purse could be had: run it once more to see one filled.');
    // What it is here to show: a key was spent, and a card went face down.
    expect(solo.accepted('castle.key')).toBeGreaterThan(0);
    expect(solo.sent.some((s) => s.t === 'castle.take' && !s.up)).toBe(true);
    // The server never had to say no: the page offers only what can be done.
    expect(solo.framesOf('err')).toEqual([]);
    expect(solo.errors).toEqual([]);
  });

  it('had the main button in the window on every turn, and nothing to scroll', () => {
    const { fits } = solo;
    for (const n of TURNS) {
      const seen = fits.filter((f) => f.turn === n).map((f) => f.at);
      expect(seen, `turn ${n}`).toEqual(expect.arrayContaining(['before a card', 'a card and a spot']));
    }
    // Whatever the server asked was looked at as it opened, with its button off, and once more with it on.
    expect(fits.filter((f) => f.at === 'a choice opens')).toHaveLength(solo.asked.length);
    expect(fits.filter((f) => f.at === 'a choice')).toHaveLength(solo.asked.length);
    expect(fits.filter((f) => f.at !== 'before a card' && !f.inside)).toEqual([]);
    expect(fits.filter((f) => f.scrolls.length > 0)).toEqual([]);
    // A phone's browser makes room for what is too wide by showing the page smaller.
    expect([...new Set(fits.map((f) => f.window))]).toEqual(['360x664']);
  });

  it('counts all five castles and shows the result', async () => {
    await heading(solo, /^Counting /).waitFor();
    await picture(solo, 'solo-count');
    // Nobody skips it: 8 seconds for each castle, and then the result by itself.
    const counted = new Set<string>();
    await until(
      async () => {
        const title = heading(solo, /^Counting /);
        if (await title.count()) counted.add((await title.textContent({ timeout: 1000 }).catch(() => null)) ?? '');
        return (await result(solo).count()) > 0;
      },
      'the count ends in the result',
      60_000,
    );
    counted.delete('');
    expect(counted.size).toBe(5);
    await picture(solo, 'solo-result');

    const places = await solo.places();
    expect(places).toHaveLength(5);
    mine = places.find((p) => p.you);
    expect(places.filter((p) => p.you)).toHaveLength(1);
    // The best castle is first, and the page's title agrees about who that is.
    const best = Math.max(...places.map((p) => p.points));
    const winners = places.filter((p) => p.place === 1);
    expect(winners.length).toBeGreaterThan(0);
    expect(winners.every((p) => p.points === best)).toBe(true);
    expect(places.every((p) => p.place >= 1 && p.place <= 5)).toBe(true);
    expect((await solo.page.getByRole('heading', { level: 1 }).textContent())?.startsWith('You')).toBe(
      mine?.place === 1,
    );
    // As after Skull King's games there are achievements, each with its winner.
    const tiles = solo.page.locator('.cw-tile');
    expect(await tiles.count()).toBeGreaterThan(0);
    expect(await tiles.locator('.cw-by').allTextContents()).not.toContain('');

    // From your row to your castle: the line under it adds up to your points.
    await solo.tap(solo.page.locator('.cw-you'));
    const made = ((await solo.page.locator('.cc-made').textContent()) ?? '').match(/\d+/g)?.map(Number) ?? [];
    expect(made).toHaveLength(3);
    expect([made[0] + made[1], made[2]]).toEqual([mine?.points, mine?.points]);
    await picture(solo, 'solo-result-castle');
    await solo.tap(solo.button('Scoreboard'));
    expect(await solo.places()).toEqual(places);
    expect(solo.errors).toEqual([]);
  });

  it('is in the record on the home', async () => {
    await solo.tap(solo.button('Leave'));
    await heading(solo, 'Your stats').waitFor();
    expect(pathOf(solo)).toBe(AT.castle);
    const record = async (): Promise<string[]> =>
      (await solo.page.locator('.gh-stats dl > div').allTextContents()).map((s) => s.trim());
    const now = ['Games1', `Wins${mine?.place === 1 ? 1 : 0}`, `Best castle${mine?.points}`];
    await expect.poll(record).toEqual(now);
    // Not only on the page that played it: the server says so again after a reload.
    await solo.page.reload();
    await expect.poll(record).toEqual(now);
    // The game is over: there is nothing to jump back into.
    expect(await heading(solo, 'Jump back in').count()).toBe(0);
    await picture(solo, 'solo-record');
    expect(solo.errors).toEqual([]);
    await solo.context.close();
  });
});

describe('a solo game with the extra cards, on a phone of 390 by 844', () => {
  it('has them once they are turned on, and is played to its last card with their padlocks', async () => {
    const solo = await join('Extra', { width: 390, height: 844, theme: 'dark', still: true }),
      extra = solo.page.getByRole('combobox', { name: 'Extra cards' });
    // Nobody has them who did not ask for them.
    expect(await extra.inputValue()).toBe('off');
    await extra.selectOption({ label: 'On' });
    await solo.tap(botsButton(solo, 2));
    await solo.tap(solo.button('Start with 2 bots'));
    await solo.page.locator('.ct-table').waitFor();
    expect(solo.view.extra).toBe(true);

    /** What the padlock was used for: before a card, or once one was placed. */
    const uses: string[] = [];
    for (const n of TURNS) {
      await solo.arrives(n);
      const used = solo.accepted('castle.unlock'),
        ended = solo.accepted('castle.endTurn'),
        // Every third turn ends without: those keys stay where they are.
        lock = n % 3 === 0 ? undefined : n % 3 === 1 ? 'after' : 'before',
        key = solo.keyForLock(),
        keys = solo.view.padlocks.length;
      expect(await solo.turn(n, { lock, key, watch: true }), `turn ${n}`).toBe('played');
      if (solo.accepted('castle.unlock') > used) uses.push(`turn ${n}, ${lock}`);
      // One padlock a turn, and never one that nobody asked for.
      expect(solo.accepted('castle.unlock') - used).toBeLessThanOrEqual(lock ? 1 : 0);
      if (lock === 'before' && keys) expect(solo.accepted('castle.unlock') - used, `turn ${n}`).toBe(1);
      if (solo.accepted('castle.endTurn') > ended) uses.push(`turn ${n}, ended without`);
      if (n === 5) await picture(solo, 'extra-turn-5');
    }
    console.info(`Padlocks: ${uses.join('; ') || 'no card with one could be had: run it once more to see one used'}`);
    await solo.stow();
    await until(() => solo.view.phase === 'over', 'the game ends', 15_000);
    // No key stays on a card: what was not used has gone home.
    expect(solo.view.seats.flatMap((seat) => seat.castle).filter((c) => c.key)).toEqual([]);
    expect(solo.fits.filter((f) => f.inside === false || f.scrolls.length > 0)).toEqual([]);

    await skip(solo).click();
    await result(solo).waitFor();
    const mine = (await solo.places()).find((p) => p.you);
    await solo.tap(solo.page.locator('.cw-you'));
    const made = ((await solo.page.locator('.cc-made').textContent()) ?? '').match(/\d+/g)?.map(Number) ?? [];
    expect([made[0] + made[1], made[2]]).toEqual([mine?.points, mine?.points]);
    await picture(solo, 'extra-result-castle');
    expect(solo.framesOf('err')).toEqual([]);
    expect(solo.errors).toEqual([]);
    await solo.context.close();
  });
});

describe('five browsers at one table', () => {
  const wide: Device = { width: 1440, height: 900, theme: 'dark' },
    phone: Device = { width: 390, height: 844, theme: 'dark' };
  let players: CastlePlayer[] = [];
  /** Every turn that a player did not play to its end, and why. */
  const taken: string[] = [];
  /** The one that is let go on purpose. With any other, the page is at fault, or this machine is too slow. */
  const LET_GO = ['Player 3, turn 4'];
  /** All pages that play: the players' own, and the second tab. */
  const pages: CastlePlayer[] = [];
  /** How often the server asked somebody something in the game of five. */
  let questions = 0;
  /**
   * The cards that took nearly all of a turn, by whose they were: a page that takes no input for so long
   * is at fault, also when it was just in time. Not the two turns that have the cheating in them.
   */
  const slow = (): string[] => {
    const cheating = [players[1], players[3]].map((p) => p?.spent.find((s) => s.turn === 2));
    return pages.flatMap((p) =>
      p.spent
        .filter((s) => !(s.take <= SLOW_TURN_MS) && !cheating.includes(s))
        .map((s) => `${p.name}, turn ${s.turn}: ${s.take} ms`),
    );
  };
  /** Everybody's names as the others read them. */
  let names: string[] = [];

  /** Player `p` plays these turns, one after the other as they come. */
  const plays = async (p: CastlePlayer, turns: number[]): Promise<void> => {
    for (const n of turns) {
      const went = await p.turn(n);
      if (went !== 'played') taken.push(`${p.name}, turn ${n}: ${went}`);
    }
  };
  const all = (turns: number[], but: CastlePlayer[] = []): Promise<unknown> =>
    Promise.all(players.filter((p) => !but.includes(p)).map((p) => plays(p, turns)));
  const player = (n: number): CastlePlayer => {
    const p = players[n - 1];
    if (!p) throw new Error(`Player ${n} is not at the table`);
    return p;
  };
  const inTheRoom = (p: CastlePlayer, people: number) => heading(p, `Players · ${people} of 5`);
  // How close it was. Of a turn's 3 seconds and a choice's 1.5, what was used up when the server said `ok`.
  afterAll(() => {
    const most = (ms: number[]): string => `${Math.max(0, ...ms)} ms`,
      slowest = (p: CastlePlayer): string => {
        const [s] = [...p.spent].sort((a, b) => b.take - a.take);
        return s ? `${p.name} ${s.take} ms (turn ${s.turn})` : `${p.name} none`;
      },
      of = (p: CastlePlayer | undefined): string => `${p?.name} ${p?.spent.find((s) => s.turn === 2)?.take} ms`;
    console.info(
      [
        `Slowest card: ${pages.map(slowest).join(', ')}`,
        `Slowest choice of ${pages.flatMap((p) => p.asked).length}: ${most(pages.flatMap((p) => p.spent).flatMap((s) => s.choices))}`,
        `With the cheating in it: ${of(players[1])}, ${of(players[3])}`,
        `Not played by the player: ${taken.join('; ') || 'none'}`,
      ].join('\n'),
    );
  });

  it('open a table, join it by its code, get ready and start', async () => {
    players = await Promise.all([
      join('Player 1', wide),
      join('Player 2', wide),
      join('Player 3', wide),
      // A phone of somebody who has asked for less motion, and one of somebody who has not.
      join('Player 4', phone),
      join('Player 5', { ...phone, still: true }),
    ]);
    pages.push(...players);
    const [host, ...guests] = players;
    expect(await Promise.all(players.map(theme))).toEqual(Array(5).fill('dark'));

    await host.tap(host.button(/^Online/));
    await host.tap(host.page.getByRole('group', { name: 'Seats' }).getByRole('button', { name: '5', exact: true }));
    await host.tap(host.button(/^Private/));
    await host.tap(host.button('Open the table'));
    await inTheRoom(host, 1).waitFor();
    const code = (await host.page.locator('.oc-code-value').textContent()) ?? '';
    expect(code).toMatch(/^[A-Z0-9]{6}$/);

    // One after the other: who sits where is the same on every page then.
    for (const [i, p] of guests.entries()) {
      await p.tap(p.button(/^Online/));
      await p.page.getByRole('textbox', { name: 'Join with a code' }).fill(code.toLowerCase());
      await p.tap(p.button('Join', { exact: true }));
      await inTheRoom(p, i + 2).waitFor();
      expect(pathOf(p)).toBe(AT.castleTable);
      expect(await p.page.locator('.oc-code-value').textContent()).toBe(code);
    }
    await inTheRoom(host, 5).waitFor();
    const start = host.button('Start', { exact: true });
    expect(await player(2).button('Start', { exact: true }).count()).toBe(0);

    // Whoever sits down is ready. One who takes that back keeps everybody waiting.
    await expect.poll(() => start.isEnabled()).toBe(true);
    await player(4).tap(player(4).button('Not ready', { exact: true }));
    await expect.poll(() => start.isEnabled()).toBe(false);
    await player(4).tap(player(4).button('Ready', { exact: true }));
    await expect.poll(() => start.isEnabled()).toBe(true);
    // The extra cards are off, and the host's to turn on. The others read what the host has chosen.
    const extra = (on: 'On' | 'Off') =>
      host.page.getByRole('group', { name: 'Extra cards' }).getByRole('button', { name: on });
    const read = (says: string): Promise<boolean[]> =>
      Promise.all(guests.map((p) => appears(p.page.getByText(says, { exact: true }))));
    expect(await player(2).page.getByRole('group', { name: 'Extra cards' }).count()).toBe(0);
    expect(await read('Off')).toEqual([true, true, true, true]);
    await host.tap(extra('On'));
    expect(await read('On')).toEqual([true, true, true, true]);
    await picture(host, 'waiting-room');
    await picture(player(4), 'waiting-room-guest');
    await host.tap(extra('Off'));
    expect(await read('Off')).toEqual([true, true, true, true]);
    await expect.poll(() => start.isEnabled()).toBe(true);

    await host.tap(start);
    await Promise.all(players.map((p) => p.page.locator('.ct-table').waitFor()));
    names = players.map((p) => p.table.players[p.view.you]?.name ?? '');
    expect(new Set(names).size).toBe(5);
    expect(host.table.players.filter((other) => other.bot || other.away)).toEqual([]);
    const length = host.table.deadline?.lengthMs;
    expect(length, 'the length of a turn: castle-server has to run with CASTLE_FAST=1').toBe(FAST_TURN_MS);
  });

  it('refuse a cheater, and nobody else sees a change', async () => {
    const cheat = player(2);
    // All of it fits into two turns of 3 seconds, together with playing them. So nobody waits for a card
    // to land here: everybody asks for less motion, and the table stands as soon as the view is there.
    await Promise.all(players.map((p) => p.still(true)));
    await all([1]);

    /** Sends each of these while the table waits for `mover`. Every page shows the same before and after. */
    const refused = async (mover: CastlePlayer, frames: () => [code: string, frame: object][]): Promise<void> => {
      await mover.arrives(2);
      const { turn } = cheat.view;
      // Every page has heard of the last move, and shows it.
      await until(() => players.every((p) => p.view.turn === turn), 'every page has the same turn', 1000);
      const before = await until(
        async () => {
          const pages = await Promise.all(players.map((p) => p.atRest()));
          return pages.every((page) => page !== null) ? pages : null;
        },
        'every table is at rest',
        2000,
      );
      // What is compared is there: nothing at all would always be the same.
      for (const page of before) {
        expect([page.near.length, page.castle.length, page.others.length]).toEqual([3, 9, 4]);
        // Whoever has had their turn reads the number of their next one.
        expect(page.turn).toMatch(/^Turn [23] of 9$/);
      }
      const views = players.map((p) => p.framesOf('castle.view').length);
      for (const [code, frame] of frames())
        expect(await cheat.forge({ t: 'castle.take', ...frame }), JSON.stringify(frame)).toMatchObject({
          t: 'err',
          code,
        });
      expect(await Promise.all(players.map((p) => p.shown()))).toEqual(before);
      // Nor was anybody sent something that is not shown.
      expect(players.map((p) => p.framesOf('castle.view').length)).toEqual(views);
    };

    const real = () => {
      const { view } = cheat,
        spot = view.mine.down[0],
        near = view.rows[view.messenger].cards,
        far = view.rows[view.messenger === 'castle' ? 'village' : 'castle'].cards;
      if (!spot || near[0] === undefined || far[0] === undefined) throw new Error('There is no move to forge');
      const nowhere = Array.from({ length: 78 }, (_, id) => id).find((id) => !near.includes(id) && !far.includes(id));
      return { turn: view.turn, card: near[0], far: far[0], nowhere, row: spot.row, col: spot.col, up: false };
    };
    const cheats = async (): Promise<void> => {
      await refused(player(4), () => {
        const { turn, card, row, col, up } = real();
        return [
          ['NOT_YOUR_TURN', { turn, card, row, col, up }],
          ['STALE', { turn: turn - 1, card, row, col, up }],
        ];
      });
      await plays(player(4), [2]);
    };
    const cheatsOnItsTurn = async (): Promise<void> => {
      await refused(cheat, () => {
        const { turn, card, far, nowhere, row, col, up } = real();
        return [
          ['ILLEGAL_MOVE', { turn, card: nowhere, row, col, up }],
          ['ILLEGAL_MOVE', { turn, card: far, row, col, up }],
          // Everything about it is right but the turn, which is the one before.
          ['STALE', { turn: turn - 1, card, row, col, up }],
        ];
      });
      // It was still this player's turn, and it is played like any other.
      await plays(cheat, [2]);
    };
    await Promise.all([cheats(), cheatsOnItsTurn(), all([2], [cheat, player(4)])]);
    await Promise.all(players.map((p) => p.still(false)));
    expect(errorsOf(players)).toEqual([]);
  });

  it('player 3 loses the network on turn 4 and comes back to the same castle', async () => {
    const lost = player(3),
      watcher = player(1);
    await all([3]);
    const rest = all([4], [lost]);
    await lost.arrives(4);
    const before = await lost.castle();
    expect(before).toHaveLength(3);
    const { turn } = lost.view;

    await lost.network(false);
    const heard = lost.received.length,
      tried = lost.sockets;
    // Skull King's box, over the table, which takes no input now.
    const says = lost.page.getByRole('alertdialog', { name: 'Connection lost' });
    expect.soft(await appears(says, 2000), 'the page says "Connection lost"').toBe(true);
    expect.soft(await says.getByRole('button', { name: 'Try now' }).count(), 'and has "Try now"').toBe(1);
    expect.soft(await lost.page.locator('.ct-table').count(), 'over the table, which stays').toBe(1);
    const card = lost.page.locator('.ct-near [data-card]').first();
    expect.soft(await card.count(), 'with its cards').toBe(1);
    const free = await card.click({ trial: true, timeout: 500 }).then(
      () => true,
      () => false,
    );
    expect.soft(free, 'and a card can still be pressed').toBe(false);
    await picture(lost, 'connection-lost');

    // The others play on: the table takes the turn when its time is up.
    await until(() => watcher.view.turn > turn, 'the table plays the turn of the one who is away');
    taken.push(`${lost.name}, turn 4`);
    // It was gone: the page tried, and heard nothing, neither on a new connection nor on the old one.
    expect(lost.sockets).toBeGreaterThan(tried);
    expect(lost.received).toHaveLength(heard);
    expect(lost.leaked).toEqual([]);
    const sockets = lost.sockets;
    await lost.network(true);
    // By itself, or at once when it is asked to.
    if (await says.count()) await says.getByRole('button', { name: 'Try now' }).click({ timeout: 1000 });
    await until(() => lost.sockets > sockets && lost.view.turn > turn, 'player 3 is back at the table');
    await expect.poll(() => lost.page.locator('.ct-turn').textContent()).toBe('Turn 5 of 9');
    expect(await says.count()).toBe(0);

    const after = await lost.castle();
    expect(after).toHaveLength(4);
    // The cards lie as they lay, and the one the table has taken lies beside them.
    const by = (castle: Lies[], card: Lies): Lies | undefined => castle.find((c) => c.card === card.card),
      from = before.find((c) => before.filter((other) => other.card === c.card).length === 1);
    const now = from && by(after, from);
    if (!from || !now) throw new Error(`Its castle was ${JSON.stringify(before)} and is ${JSON.stringify(after)}`);
    const moved = before.map((c) => ({ ...c, row: c.row + now.row - from.row, col: c.col + now.col - from.col }));
    expect(after).toEqual(expect.arrayContaining(moved));
    // And it is the castle that the others see.
    const seen = await watcher.castleOf(names[2] ?? '');
    expect(seen.sort()).toEqual(after.map((c) => c.card).sort());
    // One missed turn: the seat is not away.
    expect(watcher.table.players.filter((other) => other.away)).toEqual([]);
    await rest;
  });

  it('player 1 opens a second tab: the first says so and lets it play', async () => {
    const first = player(1);
    await all([5]);
    const second = await first.anotherTab();
    pages.push(second);
    // Nobody waits for these two tabs: the others play on to the end of the game.
    const others = all([6, 7, 8, 9], [first]),
      goesOn = plays(second, [6, 7, 8]);

    // The first page leaves the seat to it.
    const says = first.page.getByText('Playing in another tab');
    expect.soft(await appears(says, 3000), 'the first tab says "Playing in another tab"').toBe(true);
    expect.soft(await first.page.locator('.ct-table').count(), 'over the table').toBe(1);
    await picture(first, 'another-tab');
    expect(first.framesOf('castle.superseded')).toHaveLength(1);
    const sockets = first.sockets,
      frames = first.received.length;
    // Not a state to wait for: that nothing happens takes this long to see.
    await new Promise((r) => setTimeout(r, 5000));
    expect(first.sockets, 'sockets of the first tab after 5 s').toBe(sockets);
    expect(first.received).toHaveLength(frames);
    expect(second.framesOf('castle.superseded')).toEqual([]);
    expect(await says.count()).toBe(1);
    await goesOn;

    // The player goes back to the first tab: a browser lets the one behind it run slowly. Asked to, it
    // takes the seat back, once, and now the second one keeps quiet.
    await first.page.bringToFront();
    await first.tap(first.button('Play here'));
    await first.page.locator('.ct-table').waitFor();
    await second.page.getByText('Playing in another tab').waitFor();
    expect([first.sockets, second.sockets]).toEqual([sockets + 1, 1]);
    // Its last turn is played where the seat is now.
    await Promise.all([others, plays(first, [9])]);
    expect([first.sockets, second.sockets]).toEqual([sockets + 1, 1]);
    expect(second.errors).toEqual([]);
    await second.page.close();
  });

  it('play to the last card, and all five pages have the same points and places', async () => {
    expect(taken).toEqual(LET_GO);
    questions = pages.flatMap((p) => p.asked).length;
    for (const p of players) {
      await heading(p, /^Counting /).waitFor();
      await p.tap(skip(p));
      await result(p).waitFor();
    }
    await picture(player(1), 'result-wide');
    await picture(player(4), 'result-phone');
    const [mine = [], ...theirs] = (await Promise.all(players.map((p) => p.places()))).map((places) =>
      places.map(({ seat, place, points }) => ({ seat, place, points })),
    );
    expect(mine).toHaveLength(5);
    expect(mine.every((p) => p.points > 0 && p.place >= 1 && p.place <= 5)).toBe(true);
    expect(theirs).toEqual([mine, mine, mine, mine]);
    // Each of them is "you" on one page.
    const seats = (await Promise.all(players.map((p) => p.places()))).map((places) => places.find((p) => p.you)?.seat);
    expect(seats).toEqual(players.map((p) => p.view.you));
    expect(new Set(seats).size).toBe(5);
    expect(errorsOf(players)).toEqual([]);
    expect(slow()).toEqual([]);
  });

  it('play again: back in the waiting room, and nobody is torn out of the count', async () => {
    const [first, second, ...rest] = players as [CastlePlayer, CastlePlayer, ...CastlePlayer[]];
    await first.tap(first.button('Play again'));
    // The table and its people stay. This time everybody says that they are ready.
    for (const p of players) await inTheRoom(p, 5).waitFor();
    expect(await first.button('Start', { exact: true }).isEnabled()).toBe(false);

    // Three of them have had enough, and bots sit down for them.
    for (const [i, p] of rest.entries()) {
      await p.tap(p.button('Leave the table'));
      await inTheRoom(first, 4 - i).waitFor();
      await p.context.close();
    }
    for (const seated of [3, 4, 5]) {
      await first.tap(first.button('Add a bot'));
      await inTheRoom(first, seated).waitFor();
    }
    for (const p of [first, second]) await p.tap(p.button('Ready', { exact: true }));
    await expect.poll(() => first.button('Start', { exact: true }).isEnabled()).toBe(true);
    await first.tap(first.button('Start', { exact: true }));
    await Promise.all([first, second].map((p) => p.page.locator('.ct-table').waitFor()));
    await Promise.all([first, second].map((p) => plays(p, TURNS)));
    // The table is as good as the first time: both have played all of it themselves.
    expect(taken).toEqual(LET_GO);

    await heading(second, /^Counting /).waitFor();
    await first.tap(skip(first));
    await result(first).waitFor();
    const places = (await first.places()).map(({ seat, place, points }) => ({ seat, place, points }));
    const lobbies = second.framesOf('castle.lobby').length;
    await first.tap(first.button('Play again'));
    await inTheRoom(first, 5).waitFor();

    // The other one is still counting, and goes on until it is over or skipped.
    await until(
      () => second.framesOf('castle.lobby').length > lobbies,
      'the second page hears of the waiting room',
      5000,
    );
    expect(await appears(skip(second), 500), 'the count goes on').toBe(true);
    await picture(second, 'count-goes-on');
    await second.tap(skip(second));
    await result(second).waitFor();
    expect((await second.places()).map(({ seat, place, points }) => ({ seat, place, points }))).toEqual(places);
    // From the result it goes on to the waiting room when it wants to.
    await second.tap(second.button('To the waiting room'));
    await inTheRoom(second, 5).waitFor();
    expect(errorsOf([first, second])).toEqual([]);
    expect(slow()).toEqual([]);

    // Last, since it says nothing about the page: without a question, nobody has seen a choice under a clock.
    expect(
      questions,
      'questions in the game of five. That there was none can be the deal: then run it once more',
    ).toBeGreaterThan(0);
  });
});
