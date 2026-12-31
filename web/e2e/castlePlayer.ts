/* One player of Castle Combo's end-to-end script (castle.e2e.ts): a browser context of their own, so
   a session of their own, a page in it, the hands that tap on it, and every frame the page and
   `castle-server` exchanged.

   The hands do what the page offers and nothing else: a card of the lit row, a spot with a number on
   it, the button. A card nobody can pay goes face down because the page says so, and one that asks a
   question gets an answer from what is on screen. No rule is worked out here.

   The frames go through Playwright's WebSocket route, as in player.ts. It is also how the script sends
   what a cheater would, on the page's own connection, and how a network is taken away. */
import type { Browser, BrowserContext, Locator, Page, WebSocketRoute } from 'playwright-core';
import { GAME, MESSENGER } from '../src/castle/names';
import { CARDS } from '../src/protocol/generated/castle';
import type { ClientFrame, ServerFrame, TableInfo, View } from '../src/protocol/generated/castle';
import { AT } from '../src/router/addresses';

/** An id no page counts up to: the script's own frames are told apart by it. */
let forgedId = 900_000;

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Look again until `done()` has something to say, and fail with `what` when it never has. */
export async function until<T>(
  done: () => Promise<T> | T,
  what: string | (() => string),
  ms = 15_000,
): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const got = await done();
    if (got) return got;
    if (Date.now() > end)
      throw new Error(`Never happened within ${ms / 1000} s: ${typeof what === 'string' ? what : what()}`);
    await wait(25);
  }
}

export interface Device {
  width: number;
  height: number;
  theme: 'light' | 'dark';
  /** The player has asked for less motion. */
  still?: boolean;
}

/** What stands on a table's page, without what ticks: the same table gives the same twice. */
export interface Shown {
  turn: string;
  whose: string;
  /** The cards of the two rows, by their ids: the lit one, and the one out of reach. */
  near: number[];
  far: number[];
  /** What you hold, and your points so far. */
  held: string;
  points: string;
  castle: string[];
  others: string[];
}

/** A card in a castle on screen, and the row and column it is drawn in. */
export interface Lies {
  card: string;
  row: number;
  col: number;
}

/** Where the page's main button is, and what of the page could be scrolled. */
export interface Fit {
  turn: number;
  at: 'before a card' | 'a card and a spot' | 'a choice opens' | 'a choice' | 'a padlock' | 'the last gold';
  /** The main button lies inside the window. Null where there is none yet. */
  inside: boolean | null;
  scrolls: string[];
  window: string;
}

export interface How {
  /** Spend a key first: what its button says. */
  key?: 'move' | 'cards';
  down?: boolean;
  /** Look at every step whether the page fits its window. */
  watch?: boolean;
  /** Take a card with a purse, if one can be had and you have none yet. */
  purse?: boolean;
  /**
   * Take a card with a padlock, if one can be had, and use a padlock before your card or once it is placed.
   * Without it a turn that could end with one ends without.
   */
  lock?: 'before' | 'after';
}

/**
 * How long a turn took out of its time, in ms: from the view that gave this player the move, or that
 * asked, to the `ok` of the answer. The server's clock runs over the same stretch.
 */
export interface Spent {
  turn: number;
  take: number;
  choices: number[];
}

/** What became of a turn. Anything but the first is the server's doing, or the page's fault. */
export type Went = 'played' | 'the table took the card' | 'the page did not show the choice' | 'the table chose';

/** What the page waits for from this player, read off the page in one look. */
interface Look {
  over: boolean;
  turn: number;
  /** Cards that lie in your castle, without the one that is only shown on a spot. */
  placed: number;
  /** It says that it is your turn. */
  yours: boolean;
  /** And the rows are at rest: a card can be taken. */
  taking: boolean;
  /** A card is explained, over the table. */
  sheet: boolean;
  asks: 'gain' | 'purses' | null;
  /** The panel of a padlock is open. */
  lock: boolean;
  picked: boolean;
  spots: number;
  spotChosen: boolean;
  /** The button at the foot, or the one under a choice. */
  ready: boolean;
  down: boolean;
}

export class CastlePlayer {
  /** Every frame the server sent this page, and every one the page sent, oldest first. */
  readonly received: ServerFrame[] = [];
  readonly sent: ClientFrame[] = [];
  /** When each of `received` came. */
  private readonly heard: number[] = [];
  /** Whatever still came on the old connection while the network was gone. */
  readonly leaked: ServerFrame[] = [];
  private gone = false;
  /** What the server said and the page has not heard yet, while its words are kept back. */
  private late: (() => unknown)[] | null = null;
  /** What went wrong in the page: uncaught errors and console errors. */
  readonly errors: string[] = [];
  /** How many sockets to the game's server this page has opened. */
  sockets = 0;
  readonly fits: Fit[] = [];
  /** The turns this player played itself. */
  readonly spent: Spent[] = [];
  /** For the report of a turn that never ended: the last look at the page, and why the last tap did not land. */
  private seen: Look | null = null;
  private missed = '';
  private server: WebSocketRoute | null = null;
  private client: WebSocketRoute | null = null;

  private constructor(
    readonly name: string,
    readonly context: BrowserContext,
    readonly page: Page,
    readonly device: Device,
    readonly url: string,
  ) {}

  /** A browser nobody knows, on the game's own home. */
  static async join(browser: Browser, name: string, url: string, device: Device): Promise<CastlePlayer> {
    const { width, height, theme, still } = device,
      phone = width < 1024;
    const context = await browser.newContext({
      viewport: { width, height },
      colorScheme: theme,
      reducedMotion: still ? 'reduce' : 'no-preference',
      hasTouch: phone,
      isMobile: phone,
    });
    const player = await CastlePlayer.open(context, name, url, device);
    await player.page.goto(new URL(AT.castle, url).href);
    await player.page.getByRole('heading', { name: GAME.name, level: 1 }).waitFor();
    return player;
  }

  private static async open(context: BrowserContext, name: string, url: string, device: Device): Promise<CastlePlayer> {
    const page = await context.newPage();
    const player = new CastlePlayer(name, context, page, device, url);
    page.on('pageerror', (e) => player.errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => {
      // A request that failed, or a socket: the browser's own line, and what the page does then is looked at.
      if (m.type() === 'error' && !/Failed to load resource|WebSocket connection to/.test(m.text()))
        player.errors.push(`${name}: ${m.text()}`);
    });
    await page.routeWebSocket(/\/castle\/v1\/ws$/, (client) => {
      const server = client.connectToServer();
      player.sockets++;
      player.client = client;
      player.server = server;
      client.onMessage((m) => {
        if (typeof m === 'string') player.sent.push(JSON.parse(m) as ClientFrame);
        server.send(m);
      });
      server.onMessage((m) => {
        const frame = typeof m === 'string' ? (JSON.parse(m) as ServerFrame) : null;
        // A socket the page has no more. Nothing should come on it while the network is gone.
        if (player.client !== client) {
          if (frame && player.gone) player.leaked.push(frame);
          return;
        }
        if (frame) {
          player.received.push(frame);
          player.heard.push(Date.now());
        }
        if (!player.late) client.send(m);
        // Not to a page that has gone in the meantime.
        else player.late.push(() => player.client === client && client.send(m));
      });
    });
    return player;
  }

  /** The same player in another tab, at the table's address. */
  async anotherTab(): Promise<CastlePlayer> {
    const tab = await CastlePlayer.open(this.context, `${this.name}, second tab`, this.url, this.device);
    await tab.page.goto(new URL(AT.castleTable, this.url).href);
    return tab;
  }

  /* ---------- the frames ---------- */

  framesOf<T extends ServerFrame['t']>(t: T): Extract<ServerFrame, { t: T }>[] {
    return this.received.filter((f): f is Extract<ServerFrame, { t: T }> => f.t === t);
  }
  private get last(): Extract<ServerFrame, { t: 'castle.view' }> {
    const view = this.framesOf('castle.view').at(-1);
    if (!view) throw new Error(`${this.name} has no view of a game yet`);
    return view;
  }
  /** What the server last told this seat. For what a page cannot say: a cheater's frame needs a real turn. */
  get view(): View {
    return this.last.view;
  }
  get table(): TableInfo {
    return this.last.table;
  }
  /** What the page sent of this kind and the server accepted: when it said so, and with which frame. */
  private passed(t: ClientFrame['t']): { at: number; frame: number }[] {
    return this.sent.flatMap((f) => {
      const frame = f.t === t ? this.received.findIndex((r) => r.t === 'ok' && r.re === f.id) : -1;
      return frame < 0 ? [] : [{ at: this.heard[frame] ?? NaN, frame }];
    });
  }
  /** How many frames of this kind the page sent and the server accepted. */
  accepted(t: ClientFrame['t']): number {
    return this.passed(t).length;
  }
  /** What the server has asked this player, once each: when it did, and with which frame. */
  get asked(): { what: string; at: number; frame: number }[] {
    const all: { what: string; at: number; frame: number }[] = [];
    let last: string | null = null;
    this.received.forEach((f, frame) => {
      if (f.t !== 'castle.view') return;
      const { choice, turn, you } = f.view,
        what = choice?.seat === you ? JSON.stringify([turn, choice]) : null;
      if (what && what !== last) all.push({ what, at: this.heard[frame] ?? NaN, frame });
      last = what;
    });
    return all;
  }
  /** What the server asks this player now and waits for, as `asked` has it. */
  private get open(): string | null {
    const { choice, turn, you } = this.view;
    return choice?.seat === you ? JSON.stringify([turn, choice]) : null;
  }

  /**
   * Send a frame on the page's own connection, as from the browser's console, and wait for the one
   * reply to it. The page hears that reply too and ignores it: it never sent that id.
   */
  async forge(frame: Record<string, unknown>): Promise<ServerFrame> {
    const { server } = this;
    if (!server) throw new Error(`${this.name} has no connection`);
    const id = ++forgedId;
    server.send(JSON.stringify({ ...frame, id }));
    return until(
      () => this.received.find((f) => (f.t === 'ok' || f.t === 'err') && f.re === id),
      `${this.name} gets an answer to a forged ${String(frame.t)}`,
      5000,
    );
  }

  /**
   * The network is gone, or back. Gone, the browser drops the socket and gets no other; the server is
   * not told, as with a phone in a tunnel: to it the old connection is only silent.
   */
  async network(there: boolean): Promise<void> {
    this.gone = !there;
    await this.context.setOffline(!there);
    if (there) return;
    const { client } = this;
    this.client = null;
    this.server = null;
    await client?.close();
  }

  /**
   * A slow line: the page gets no word of the server until the function that comes back is called.
   * `received` has them as they come.
   */
  keepsBack(): () => void {
    const late: (() => unknown)[] = (this.late = []);
    return () => {
      this.late = null;
      for (const say of late) say();
    };
  }
  /** The same for the game's code, which the page asks for by itself (src/castle/code.ts), from its next load on. */
  async keepsCodeBack(): Promise<() => void> {
    let come = (): void => {};
    const here = new Promise<void>((r) => (come = r));
    await this.page.route(/\/src\/castle\/pages\.ts/, async (route) => {
      await here;
      await route.continue();
    });
    return come;
  }

  /* ---------- the hands ---------- */

  button(name: string | RegExp, how: { exact?: boolean } = {}): Locator {
    return this.page.getByRole('button', { name, ...how });
  }
  /** One tap of a finger on a phone, one click on a wide window. */
  tap(what: Locator, ms = 5000): Promise<void> {
    return this.device.width < 1024 ? what.tap({ timeout: ms }) : what.click({ timeout: ms });
  }
  /** A tap on something that may have been drawn anew just now. Then it misses, and the next look tries again. */
  private async reach(what: Locator): Promise<void> {
    try {
      await this.tap(what, 800);
    } catch (e) {
      this.missed = e instanceof Error ? e.message : String(e);
    }
  }

  private look(): Promise<Look> {
    return this.page.evaluate((here) => {
      const one = (s: string): HTMLElement | null => document.querySelector<HTMLElement>(s),
        all = (s: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(s)],
        choosing = one('.ct-castle [role="grid"]') != null,
        lock = one('.ct-panel') != null,
        // Where the last gold goes has a panel of its own (`stow`), and so has a padlock.
        choice = lock ? null : one('.ct-choice:not(.ct-stow)'),
        main = one(choice || lock ? '.ct-choice .ct-main' : '.ct-foot .ct-main');
      return {
        over: one('.cc-page') != null,
        turn: Number(/\d+/.exec(one('.ct-turn')?.textContent ?? '')?.[0] ?? 0),
        placed: all('.ct-castle .ct-cell').filter(
          (cell) => cell.querySelector('.ca-card') && !(choosing && cell.querySelector('.ct-put')),
        ).length,
        yours: one('.ct-now')?.textContent === 'Your turn',
        taking: one('.ct-near .ct-note')?.textContent === here,
        sheet: one('dialog[open]') != null,
        asks: !choice ? null : one('.ct-castle .ct-put') ? 'purses' : 'gain',
        lock,
        picked: one('.ct-placing') != null,
        spots: all('.ct-castle [role="grid"] .ct-put').length,
        spotChosen: one('.ct-castle [role="grid"] .ct-put[aria-pressed="true"]') != null,
        ready: main instanceof HTMLButtonElement && !main.disabled,
        down: one('.ct-words h3')?.textContent?.endsWith(', face down') === true,
      };
    }, `${MESSENGER} is here: take a card`);
  }

  /**
   * Whether everything is in the window: the main button is, and nothing is there to scroll. False when
   * what was to be measured has gone in the meantime: a choice closes with its answer.
   */
  private async measure(turn: number, at: Fit['at']): Promise<boolean> {
    const choice = at !== 'before a card' && at !== 'a card and a spot',
      fit = await this.page.evaluate((choice) => {
        if (choice && !document.querySelector('.ct-choice')) return null;
        const main = document.querySelector(choice ? '.ct-choice .ct-main' : '.ct-main')?.getBoundingClientRect(),
          root = document.documentElement,
          named = (el: Element): string =>
            `${el.tagName.toLowerCase()}.${el.className} ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`,
          open = (el: Element): boolean => {
            const { overflowX, overflowY } = getComputedStyle(el),
              can = (o: string): boolean => o === 'auto' || o === 'scroll';
            return (
              (can(overflowY) && el.scrollHeight > el.clientHeight) ||
              (can(overflowX) && el.scrollWidth > el.clientWidth)
            );
          },
          page = root.scrollHeight > root.clientHeight || root.scrollWidth > root.clientWidth;
        return {
          inside: main
            ? main.width > 0 &&
              main.top >= 0 &&
              main.left >= 0 &&
              main.bottom <= window.innerHeight &&
              main.right <= window.innerWidth
            : null,
          scrolls: [
            ...(page ? [named(root)] : []),
            ...(window.scrollX || window.scrollY ? [`the page stands at ${window.scrollX}, ${window.scrollY}`] : []),
            ...[...document.querySelectorAll('body *')].filter(open).map(named),
          ],
          window: `${window.innerWidth}x${window.innerHeight}`,
        };
      }, choice);
    if (fit) this.fits.push({ turn, at, ...fit });
    return fit !== null;
  }

  /**
   * Where a clock runs, it does so while the last move is still to be seen, for up to a second and a half
   * of the three. Then the hands are in a hurry, and a tap on a card shows at once what is so.
   */
  private get hurried(): boolean {
    return (this.framesOf('castle.view').at(-1)?.table.deadline ?? null) !== null;
  }

  /** Wait for your turn `n` to begin, with the rows at rest. For the `hands` it can begin sooner. */
  arrives(n: number, hands = false): Promise<unknown> {
    return until(
      async () => {
        const see = await this.look();
        return see.over || see.turn > n || (see.turn === n && (see.taking || (hands && this.hurried && see.yours)));
      },
      `turn ${n} of ${this.name} begins`,
      60_000,
    );
  }

  /** Your card is placed, and the server waits for a padlock, or for the end of your turn. */
  private get ending(): boolean {
    const { phase, active, you } = this.view;
    return phase === 'padlock' && active === you;
  }
  /**
   * The next tap on the way to a padlock's use: which card, if several have a key, then what of all it offers,
   * and the button. `n` is the turn's, so that it is not the first one every time.
   */
  private async unlocks(n: number, see: Look): Promise<void> {
    const { page } = this,
      pick = async (what: Locator): Promise<void> => this.reach(what.nth(n % Math.max(1, await what.count())));
    if (see.ready) {
      const used = this.accepted('castle.unlock');
      await this.reach(page.locator('.ct-choice .ct-main'));
      // A card beside it can lead to its own ways first: then the button has not been pressed yet.
      await until(
        async () => this.accepted('castle.unlock') > used || !(await this.look()).ready,
        'the key turns',
        3000,
      );
    } else if (await page.locator('.ct-choice .ct-option').count()) await pick(page.locator('.ct-choice .ct-option'));
    else if (await page.locator('.ct-choice .ct-filled').count())
      await this.reach(page.locator('.ct-castle .ct-put[aria-pressed="false"]').first());
    else await pick(page.locator('.ct-castle .ct-locked'));
  }

  /**
   * Wait for your turn `n` and play it to its end: a key if asked for, a card, a spot, the button, and
   * an answer when the card asks for one. Whether it asks is the server's word, not the page's: a page
   * that shows nothing would look like a card without a question.
   */
  async turn(n: number, how: How = {}): Promise<Went> {
    const { page } = this,
      took = this.accepted('castle.take'),
      chose = this.accepted('castle.choose'),
      since = this.received.length,
      showed = new Set<string>(),
      /** What has been measured, by the question that was open: each state of the page once. */
      measured = new Set<string>();
    let key = how.key;
    await this.arrives(n, true);
    await until(
      async () => {
        const { open } = this,
          see = await this.look();
        this.seen = see;
        if (open && see.asks) showed.add(open);
        if (see.over || see.turn > n || (see.placed >= n && !see.asks && !this.open && !this.ending)) return true;
        // It came after `open` was read: the next look has both.
        if (see.asks && !open) return false;
        const at = see.lock
          ? 'a padlock'
          : see.asks
            ? see.ready
              ? 'a choice'
              : 'a choice opens'
            : see.picked
              ? 'a card and a spot'
              : 'before a card';
        // A choice that has been sent off has its button off once more, until the server has answered: that
        // is not another one that opens.
        const state = `${open ?? ''} ${at}`,
          due = see.lock || see.asks !== null || see.ready || at === 'before a card';
        if (how.watch && due && !measured.has(state) && (await this.measure(n, at))) measured.add(state);
        if (see.asks) {
          if (see.ready) await this.reach(page.locator('.ct-choice .ct-main'));
          else if (see.asks === 'purses')
            await this.reach(page.locator('.ct-castle .ct-put[aria-pressed="false"]').first());
          // Not the first one every time. The number is the turn's, so a run can be told from its report.
          else {
            const options = page.locator('.ct-choice .ct-option');
            await this.reach(options.nth(n % Math.max(1, await options.count())));
          }
        }
        // At the end of a turn the panel is there by itself.
        else if (see.lock)
          if (how.lock || !this.ending) await this.unlocks(n, see);
          else await this.reach(this.button('End turn'));
        // The card that was tapped had just gone, or is out of reach now: the page explains it instead, and
        // the sheet's button leads back to the table.
        else if (see.sheet) await this.reach(page.locator('dialog[open] .ct-main'));
        else if (!see.taking) {
          if (this.hurried && see.yours && !see.picked) await this.reach(page.locator('.ct-near [data-card]').first());
          return false;
        } else if (!see.picked && how.lock === 'before' && this.view.padlocks.length)
          await this.reach(page.locator('.ct-lock'));
        else if (!see.picked && key) {
          const spend = this.button(key === 'move' ? `Move ${MESSENGER}` : 'New cards');
          // One key is all a turn has: once it is spent, or while none can be, the button is off.
          if (await spend.isEnabled()) {
            const keys = this.accepted('castle.key');
            await this.reach(spend);
            await until(() => this.accepted('castle.key') > keys, `${this.name} spends a key`, 3000);
          }
          key = undefined;
        } else if (!see.picked) {
          const near = page.locator('.ct-near [data-card]'),
            wanted = (how.lock ? this.lockInReach() : null) ?? (how.purse ? this.purseInReach() : null);
          await this.reach(wanted === null ? near.nth(n % 3) : page.locator(`.ct-near [data-card="${wanted}"]`));
        } else if (how.down && !see.down) await this.reach(this.button(/^Face down/));
        else if (!see.spotChosen)
          await this.reach(page.locator('.ct-castle [role="grid"] .ct-put').nth((n * 2) % Math.max(1, see.spots)));
        else if (see.ready) await this.reach(page.locator('.ct-foot .ct-main'));
        return false;
      },
      () =>
        `${this.name} plays turn ${n}. The server asks ${this.open ?? 'nothing'}. It saw ${JSON.stringify(this.seen)}. The last tap that missed: ${this.missed || 'none'}`,
      20_000,
    );
    const take = this.passed('castle.take')[took];
    if (!take) return 'the table took the card';
    const asked = this.asked.filter((a) => a.frame >= since),
      chosen = this.passed('castle.choose').slice(chose);
    if (asked.some((a) => !showed.has(a.what))) return 'the page did not show the choice';
    if (chosen.length !== asked.length) return 'the table chose';
    // The turn began with the first view that has its number, of those in a row up to the card.
    let began = NaN,
      its: number | null = null;
    for (let i = take.frame; i >= 0; i--) {
      const f = this.received[i];
      if (f?.t !== 'castle.view') continue;
      its ??= f.view.turn;
      if (f.view.turn !== its) break;
      began = this.heard[i] ?? NaN;
    }
    this.spent.push({
      turn: n,
      take: take.at - began,
      choices: asked.map((a, i) => (chosen[i]?.at ?? NaN) - a.at),
    });
    return 'played';
  }

  /** A card with a padlock that you can take and pay. */
  private lockInReach(): number | null {
    return (
      this.view.mine.offers.find((o) => o.reach && o.payable && (CARDS[o.card]?.padlock ?? null) !== null)?.card ?? null
    );
  }
  /** The key to spend for a card with a padlock: none where one is in reach already. */
  keyForLock(): How['key'] {
    const { rows, messenger } = this.view,
      has = (row: 'castle' | 'village'): boolean =>
        rows[row].cards.some((card) => card !== null && (CARDS[card]?.padlock ?? null) !== null);
    if (has(messenger)) return undefined;
    return has(messenger === 'castle' ? 'village' : 'castle') ? 'move' : 'cards';
  }
  /** A card with a purse that you can take and pay, as long as you have none. */
  private purseInReach(): number | null {
    const { mine, seats, you } = this.view,
      bag = (card: number | null): boolean => card !== null && (CARDS[card]?.purse ?? null) !== null;
    if (seats[you]?.castle.some((c) => bag(c.card))) return null;
    return mine.offers.find((o) => o.reach && o.payable && bag(o.card))?.card ?? null;
  }

  /**
   * After the last turn: put 1 gold on the first of your purses, and send it. What lay on them and what you
   * held before and after is the server's word. Null when you had no gold, or no purse with room.
   * `look` is for a picture of it, before it is sent.
   */
  async stow(
    look?: () => Promise<void>,
  ): Promise<{ held: [was: number, is: number]; lies: [was: number, is: number] } | null> {
    const { page } = this,
      now = (): [held: number, lies: number] => {
        const { seats, you } = this.view;
        return [seats[you]?.gold ?? 0, (seats[you]?.castle ?? []).reduce((sum, c) => sum + (c.purse ?? 0), 0)];
      };
    await until(
      () => this.view.phase === 'purses' || this.view.phase === 'over',
      `${this.name} sees the last card fall`,
      60_000,
    );
    if (!this.view.leftover?.purses) return null;
    const [held, lies] = now(),
      main = page.locator('.ct-stow .ct-main');
    await main.waitFor();
    if (await main.isEnabled()) throw new Error('Something was chosen before anybody chose');
    await this.measure(10, 'the last gold');
    await this.tap(page.locator('.ct-castle .ct-put').first());
    await until(() => main.isEnabled(), `${this.name} has put 1 gold on a purse`, 3000);
    await this.measure(10, 'the last gold');
    await look?.();
    await this.tap(main);
    await until(() => this.accepted('castle.stow') > 0, `${this.name} has said where the gold goes`, 5000);
    await until(() => !this.view.leftover?.purses, `${this.name} sees it`, 5000);
    const [left, more] = now();
    return { held: [held, left], lies: [lies, more] };
  }

  /* ---------- what is on screen ---------- */

  /** What stands on the table, and whether anything on it still moves, in one look. */
  private snap(): Promise<{ shown: Shown; still: boolean }> {
    return this.page.evaluate(() => {
      const text = (el: Element | null): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        // Two pages without a part would be the same, whatever it should say: it has to be there.
        need = (s: string, from: ParentNode = document): string => {
          const says = text(from.querySelector(s));
          if (!says) throw new Error(`Nothing on the page is in ${s}`);
          return says;
        },
        all = (s: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(s)],
        cards = (row: string): number[] => all(`.ct-rows ${row} [data-card]`).map((el) => Number(el.dataset.card));
      return {
        shown: {
          turn: need('.ct-turn'),
          whose: need('.ct-now'),
          near: cards('.ct-near'),
          far: cards('.ct-far'),
          held: need('.ct-held'),
          points: need('.ct-points'),
          castle: all('.ct-castle .ct-cell').map(
            (cell) => text(cell) + (cell.querySelector('[role="img"]')?.ariaLabel ?? ''),
          ),
          // Who is away says so, and a phone has no small castles: these two need not be there.
          others: all('.ct-rival').map((rival) =>
            [
              need('.ct-name', rival),
              text(rival.querySelector('.ct-away')),
              need('.ct-gold', rival),
              need('.ct-keys', rival),
              rival.querySelector('[role="img"][aria-label^="Castle"]')?.ariaLabel ?? '',
            ].join(' '),
          ),
        },
        still:
          all('.ct-table [data-n]').every((el) => Number(el.textContent) === Number(el.dataset.n)) &&
          document.getAnimations().every((a) => {
            const { effect } = a,
              of = effect instanceof KeyframeEffect ? effect.target : null;
            return (
              a.playState !== 'running' ||
              effect?.getComputedTiming().endTime === Infinity ||
              !!of?.closest('.ct-clock')
            );
          }),
      };
    });
  }
  async shown(): Promise<Shown> {
    return (await this.snap()).shown;
  }
  /**
   * The table once it shows the server's last view and nothing on it moves any more, and null until
   * then: the rows have its cards, no number is still counting (each has the one it counts to in
   * `data-n`), and no animation runs that has an end, but for the clock's ring.
   */
  async atRest(): Promise<Shown | null> {
    const { rows, messenger } = this.view,
      { shown, still } = await this.snap(),
      other = messenger === 'castle' ? 'village' : 'castle';
    return still && String([shown.near, shown.far]) === String([rows[messenger].cards, rows[other].cards])
      ? shown
      : null;
  }
  /** Ask for less motion from now on, or for what this player's device asks for. */
  still(on: boolean): Promise<void> {
    return this.page.emulateMedia({ reducedMotion: on || this.device.still ? 'reduce' : 'no-preference' });
  }

  /** Your castle as it is drawn: the cards by their names, and where each lies. */
  castle(): Promise<Lies[]> {
    return this.page.evaluate(() =>
      [...document.querySelectorAll('.ct-castle .ct-across')].flatMap((across, row) =>
        [...across.children].flatMap((cell, col) => {
          const card = cell.querySelector('.ca-card');
          return card ? [{ card: card.ariaLabel?.split(',')[0] ?? 'a face-down card', row, col }] : [];
        }),
      ),
    );
  }
  /** Another player's castle on a wide window: its cards by their names. */
  async castleOf(name: string): Promise<string[]> {
    const theirs = this.page.locator('.ct-rival', { has: this.page.getByText(name, { exact: true }) }),
      says = (await theirs.getByRole('img', { name: /^Castle: / }).getAttribute('aria-label')) ?? '';
    // "2 face-down cards" are two of them.
    return says
      .replace(/^Castle: /, '')
      .split(', ')
      .flatMap((card) => {
        const down = /^(\d) face-down cards$/.exec(card);
        return down ? Array.from({ length: Number(down[1]) }, () => 'a face-down card') : [card];
      });
  }

  /** The places on the winning screen, by seat: the names differ from page to page, since you are "You". */
  places(): Promise<{ seat: number; place: number; points: number; you: boolean }[]> {
    return this.page.evaluate(() => {
      const number = (el: Element | null): number => Number(/\d+/.exec(el?.textContent ?? '')?.[0] ?? NaN);
      return [...document.querySelectorAll<HTMLElement>('ul[aria-label="Places"] button')]
        .map((row) => ({
          seat: Number(row.dataset.seat),
          place: number(row.querySelector('.cw-place')),
          points: number(row.querySelector('.cw-score')),
          you: row.querySelector('.cw-who')?.textContent === 'You',
        }))
        .sort((a, b) => a.seat - b.seat);
    });
  }
}
