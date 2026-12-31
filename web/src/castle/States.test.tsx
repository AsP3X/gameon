// @vitest-environment jsdom
/* The table when time runs and when the connection does not: the clocks, what lies over the table while
   the server cannot be heard, an away seat, and who is told what when a seat or a session is gone. */
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import type { Me } from '../protocol/generated';
import type { Lobby, TableInfo } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import type { CastlePage as Page } from '../router/addresses';
import { Sound } from '../sound/sound';
import { CastlePage } from './CastlePage';
import { ANSWER_MS, BACKOFF_BASE_MS, CastleClient, LATE_MS } from './client';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';
import { all, atTable, button, draw, one, PHONE, press, put, resize, says, send, SIZES, SMALL } from './onTable';
import type { Drawn } from './onTable';

const reload = vi.hoisted(() => vi.fn());
vi.mock('../online/reload', () => ({ reloadPage: reload }));

let still: boolean;
let spy: MockInstance;
atTable();
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'],
  });
  still = false;
  vi.stubGlobal('matchMedia', (media: string) => ({ media, matches: media.includes('reduce') && still }));
  spy = vi.spyOn(Sound, 'play').mockImplementation(() => undefined);
  reload.mockReset();
});
afterEach(() => {
  castle?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const pass = (ms: number): Promise<void> => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** The server's clock is an hour behind this device's. */
const clock = (left: number, lengthMs = 60_000): TableInfo['deadline'] => {
  const now = Date.now() - 3_600_000;
  return { at: now + left, now, lengthMs };
};
/** Your fourth turn at a table with others, or somebody else's, with this much left on the clock. */
function timed(left: number, seat = 0, lengthMs?: number): Drawn {
  const drawn = sample('turn-4');
  drawn.view.active = seat;
  drawn.view.turn = 12 + seat;
  drawn.table = { ...drawn.table, solo: false, code: 'QK7M2P', deadline: clock(left, lengthMs) };
  return drawn;
}
const ring = (within: string): (string | undefined)[] => {
  const [svg] = all(`${within} .ct-clock`);
  return ['--gone', '--left', '--ticks'].map((name) => svg?.style.getPropertyValue(name));
};

/* ---------- the clocks ---------- */

describe('the clock', () => {
  it('runs round the picture of whoever has the move, from what is left of the full length', async () => {
    resize(PHONE);
    draw(timed(45_000, 1));
    expect(all('.ct-clock')).toHaveLength(1);
    // A quarter is gone, whatever this device thinks the time is.
    expect(ring('[data-seat="1"]')).toEqual(['25', '45000ms', '45']);
    // Another view of the same turn lets it run on, and the next turn starts another.
    const before = one('.ct-clock');
    await pass(5000);
    const same = timed(0, 1);
    same.table.deadline = { ...clock(40_000), at: Date.now() - 5000 - 3_600_000 + 45_000, lengthMs: 60_000 } as never;
    draw(same);
    expect(one('.ct-clock')).toBe(before);
    draw(timed(60_000, 2));
    expect(one('.ct-clock')).not.toBe(before);
    expect(ring('[data-seat="2"]')).toEqual(['0', '60000ms', '60']);
  });

  it('is right when the table is drawn long after its view came', async () => {
    const drawn = timed(45_000, 1),
      { arrived } = await import('./clock');
    arrived(drawn.table);
    await pass(15_000);
    resize(PHONE);
    draw(drawn);
    expect(ring('[data-seat="1"]')).toEqual(['50', '30000ms', '30']);
  });

  it.each(SIZES)('is at the end of the foot on your own turn, at %i × %i, with ✕ where it was', async (...size) => {
    resize(size);
    draw(timed(60_000));
    expect(ring('.ct-foot')).toEqual(['0', '60000ms', '60']);
    expect(all('.ct-others .ct-clock')).toHaveLength(0);
    await press(one('.ct-near [data-card]'));
    const foot = one('.ct-foot');
    expect(foot.firstElementChild?.querySelector('.ct-back') ?? one('.ct-back', foot)).toBe(
      foot.querySelector('button'),
    );
    expect(ring('.ct-foot')).toEqual(['0', '60000ms', '60']);
  });

  it('is the same clock when the server works its end out anew, a little beside the last', async () => {
    resize(PHONE);
    const at = Date.now() - 3_600_000 + 20_000,
      /** The view is sent again, with an end that is `off` ms from the first. */
      again = (off: number): void => {
        const drawn = timed(0),
          now = Date.now() - 3_600_000;
        drawn.table.deadline = { at: at + off, now, lengthMs: 60_000 };
        draw(drawn);
      },
      heard: string[] = [];
    again(0);
    const ring = one('.ct-foot .ct-clock');
    new MutationObserver(() => heard.push(says(one('.ct-foot [data-aloud]')))).observe(one('.ct-foot'), {
      childList: true,
      subtree: true,
      characterData: true,
    });
    for (const off of [1, -1, 2, 0]) {
      await pass(3000);
      again(off);
      expect(one('.ct-foot .ct-clock')).toBe(ring);
    }
    await pass(1000);
    expect([...new Set(heard)].filter(Boolean)).toEqual(['15 seconds left.']);
    expect(says(one('.ct-foot .ct-seconds'))).toBe('7');
    // One that runs for longer is another.
    again(5000);
    expect(one('.ct-foot .ct-clock')).not.toBe(ring);
  });

  it('counts the last fifteen seconds in figures, and says it aloud once', async () => {
    resize(PHONE);
    draw(timed(20_000));
    const figures = (): string => says(one('.ct-foot .ct-seconds')),
      aloud = (): string => says(one('.ct-foot [data-aloud]'));
    expect([figures(), aloud()]).toEqual(['', '']);
    await pass(4900);
    expect([figures(), aloud()]).toEqual(['', '']);
    await pass(100);
    expect([figures(), aloud()]).toEqual(['15', '15 seconds left.']);
    await pass(1000);
    expect([figures(), aloud()]).toEqual(['14', '15 seconds left.']);
    await pass(13_500);
    expect(figures()).toBe('1');
    await pass(5000);
    expect([figures(), aloud()]).toEqual(['0', '15 seconds left.']);
    // Nothing goes on after that.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('runs for your choice too, and there is none in a solo game', () => {
    resize(PHONE);
    const asked = sample('choice-banker');
    asked.table = { ...asked.table, solo: false, deadline: clock(30_000, 30_000) };
    draw(asked);
    expect(ring('.ct-foot')).toEqual(['0', '30000ms', '30']);
    const solo = sample('turn-4');
    solo.table = { ...solo.table, solo: true, deadline: null };
    draw(solo);
    expect(all('.ct-clock')).toHaveLength(0);
  });
});

describe('a deadline that was missed', () => {
  /** What comes when the time of `before` is out and somebody plays a card face down for you. */
  function after(before: Drawn): Drawn {
    const next = timed(60_000, 1);
    next.view.happened = [
      { t: 'take', seat: 0, deck: 'village', slot: 0, up: false, card: null, row: 0, col: 1, paid: 0 },
      { t: 'fill', deck: 'village', slot: 2, card: 68 },
    ];
    next.view.rows.village.cards = [...before.view.rows.village.cards.slice(1), 68];
    next.view.seats[0]?.castle.push({ row: 0, col: 1, card: null, purse: null, key: false });
    return next;
  }
  const LINE = 'Time ran out. The table played for you.';

  it('is told in the foot, until your next turn', async () => {
    resize(PHONE);
    const before = timed(3000);
    draw(before);
    await pass(3000);
    draw(after(before));
    expect(says(one('.ct-foot'))).toContain(LINE);
    const third = timed(60_000, 2);
    third.view.happened = [{ t: 'key', seat: 1, use: 'cards' }];
    draw(third);
    expect(says(one('.ct-foot'))).toContain(LINE);
    const next = timed(60_000);
    next.view.turn = 16;
    draw(next);
    expect(says(one('.ct-foot'))).not.toContain(LINE);
  });

  it('is told also when a key is spent for you first, and no move of it is called yours', async () => {
    resize(PHONE);
    const before = timed(3000);
    draw(before);
    await pass(3000);
    // The server is not through with this turn: there is no clock any more.
    const key = timed(0);
    key.table.deadline = null;
    key.view.keyUses = [];
    key.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    draw(key);
    expect(says(one('.ct-foot'))).toContain(LINE);
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('The table brought new cards.');
    await pass(1000);
    draw(after(key));
    expect(says(one('.ct-foot'))).toContain(LINE);
    expect(says(one('.ct-last'))).toMatch(/The table placed a card face down$/);
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('The table placed a card face down.');
  });

  it('is not told once you have spent a key yourself in time, nor when you finish the turn after all', async () => {
    resize(PHONE);
    draw(timed(3000));
    await pass(100);
    await press(button('New cards'));
    const key = timed(2000);
    key.view.keyUses = [];
    key.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    draw(key);
    expect(says(one('.ct-foot'))).not.toContain(LINE);
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('You brought new cards.');
    // The time runs out, a key is spent for you, and you place the card yourself before the server does.
    act(() => put(null));
    draw(timed(3000));
    await pass(3000);
    const theirs = timed(0);
    theirs.table.deadline = null;
    theirs.view.keyUses = [];
    theirs.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    draw(theirs);
    expect(says(one('.ct-foot'))).toContain(LINE);
    await press(one('.ct-near [data-card]'));
    await press(one('.ct-put'));
    await press(one('.ct-foot .ct-main'));
    draw(after(theirs));
    expect(says(one('.ct-foot'))).not.toContain(LINE);
  });

  it('is over when another turn of yours has gone by unseen, as in another tab', async () => {
    resize(PHONE);
    const before = timed(3000);
    draw(before);
    await pass(3000);
    draw(after(before));
    expect(says(one('.ct-foot'))).toContain(LINE);
    const back = timed(60_000, 1);
    back.view.turn = 17;
    draw(back);
    expect(says(one('.ct-foot'))).not.toContain(LINE);
  });

  it('is not told of a move of your own, however late, nor of one that was missed here', async () => {
    resize(PHONE);
    const before = timed(3000);
    draw(before);
    await press(one('.ct-near [data-card]'));
    await press(one('.ct-put'));
    await press(one('.ct-foot .ct-main'));
    expect(send).toHaveBeenCalledTimes(1);
    await pass(3000);
    draw(after(before));
    expect(says(one('.ct-foot'))).not.toContain(LINE);

    // The connection was lost in between: the view tells of no move, and nobody knows whose it was.
    act(() => put(null));
    draw(before);
    const quiet = after(before);
    quiet.view.happened = [];
    draw(quiet);
    expect(says(one('.ct-foot'))).not.toContain(LINE);
  });
});

/* ---------- away ---------- */

describe('a seat of yours that is away', () => {
  const away = (seat: number): Drawn => {
    const drawn = timed(0, seat);
    drawn.table.deadline = null;
    const you = drawn.table.players[0];
    if (you) you.away = true;
    return drawn;
  };

  it.each([
    ['on your turn', 0],
    ['while others play', 2],
  ])('has "I’m back" in the foot %s', async (_, seat) => {
    resize(SMALL);
    draw(away(seat));
    expect(says(one('.ct-foot'))).toBe('You are away. The table plays for you. I’m back');
    await press(button('I’m back'));
    expect(send.mock.calls).toEqual([[{ t: 'castle.back' }]]);
    // The next view says that you are there again.
    draw(timed(60_000, seat));
    expect(all('.ct-foot .ct-return')).toHaveLength(0);
  });

  it('says why it did not work', async () => {
    resize(PHONE);
    send.mockResolvedValue({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    draw(away(1));
    await press(button('I’m back'));
    expect(says(one('.ct-foot [role="alert"]'))).toBe('Not connected. Trying again…');
    expect(button('I’m back').getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('a line in the foot that says what became of your move', () => {
  it('is smaller only when it does not fit into one line', async () => {
    // jsdom lays nothing out: these are the heights of one line and of two, at 14 px a line.
    let high = 14;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => high);
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      lineHeight: '14px',
      paddingTop: '2px',
    } as CSSStyleDeclaration);
    resize(PHONE);
    draw(timed(3000));
    await pass(3000);
    const next = timed(60_000, 1);
    next.view.happened = [
      { t: 'take', seat: 0, deck: 'village', slot: 0, up: false, card: null, row: 0, col: 1, paid: 0 },
    ];
    draw(next);
    const line = one('.ct-foot [role="alert"]');
    expect(line.classList.contains('ct-two')).toBe(false);
    // The window is narrower: the same words take two lines.
    high = 30;
    resize(SMALL);
    draw(structuredClone(next));
    expect(one('.ct-foot [role="alert"]')).toBe(line);
    expect(line.classList.contains('ct-two')).toBe(true);
  });
});

/* ---------- the connection ---------- */

let server: FakeCastle, castle: CastleClient;
const go = vi.fn<(path: string) => void>(),
  up = vi.fn<(path: string) => void>(),
  onAgain = vi.fn<() => void>();
const me = (id: string, guest = false): Me =>
  ({ user: { id, name: 'Remy', color: 'red', tier: null }, guest, username: guest ? null : 'remy' }) as unknown as Me;
function page(at: Page = 'castleTable', who: Me = me('u0')): void {
  act(() =>
    put(
      <CastlePage
        castle={castle}
        who={{ is: 'player', me: who }}
        page={at}
        go={go}
        up={up}
        back={go}
        onAgain={onAgain}
      />,
    ),
  );
}
const say = (...frames: unknown[]): Promise<void> =>
  act(async () => {
    for (const frame of frames) server.push(frame);
    await vi.advanceTimersByTimeAsync(0);
  });
const greet = (seat: unknown): Promise<void> =>
  say(
    { t: 'ok', re: server.sent.findLast((frame) => frame.t === 'hello')?.id },
    { t: 'castle.home', home: { record: null, running: null } },
    seat,
  );
const table = (drawn: Drawn) => ({ t: 'castle.view', ...drawn });
const NOBODY = { t: 'castle.lobby', lobby: null };
const waiting: { t: string; lobby: Lobby } = {
  t: 'castle.lobby',
  lobby: {
    id: 'l1',
    code: 'QK7M2P',
    host: 'u1',
    seats: 3,
    open: true,
    level: 'normal',
    extra: false,
    members: [
      { user: 'u1', name: 'Calico', ready: true, bot: false },
      { user: 'u0', name: 'Remy', ready: true, bot: false },
    ],
  },
};
const cover = (): string => all('.ct-cover').map(says).join();
async function open(seat: unknown, who?: Me, at: Page = 'castleTable'): Promise<void> {
  server = fakeCastle();
  castle = new CastleClient(server.transport);
  for (const mock of [go, up, onAgain]) mock.mockReset();
  page(at, who);
  await pass(0);
  await greet(seat);
}
const drop = (): Promise<void> =>
  act(async () => {
    server.drop();
    await vi.advanceTimersByTimeAsync(0);
  });
/** The connection goes and comes back, and this is what the server says then. */
const returns = async (seat: unknown): Promise<void> => {
  await drop();
  await pass(BACKOFF_BASE_MS);
  await greet(seat);
};

describe('a lost connection', () => {
  it('lies over the table, which stays and takes no input, until the server has answered again', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    expect(all('.ct-cover')).toHaveLength(0);
    await drop();
    expect(says(one('.ct-cover h2'))).toBe('Connection lost');
    expect(one('.ct-cover [role="alertdialog"], .ct-cover[role="alertdialog"]')).not.toBeNull();
    expect(all('.ct-near [data-card]')).toHaveLength(3);
    expect(one('.ct-near [data-card]').closest('[inert]')).not.toBeNull();
    expect(document.activeElement).toBe(button('Try now'));
    expect(one('.ct-cover').closest('[inert]')).toBeNull();
    // A socket that opens is not an answer.
    await pass(BACKOFF_BASE_MS);
    expect(server.opened).toBe(2);
    expect(cover()).toContain('Connection lost');
    await greet(table(timed(30_000)));
    expect(all('.ct-cover')).toHaveLength(0);
    expect(one('.ct-near [data-card]').closest('[inert]')).toBeNull();
    // The keyboard is somewhere at the table, not lost with the button.
    expect(document.activeElement).not.toBe(document.body);
  });

  it('is tried again at once when asked, and shows that it is tried only when it takes half a second', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    server.refuse = true;
    await drop();
    await pass(BACKOFF_BASE_MS);
    expect(server.opened).toBe(2);
    server.refuse = false;
    await press(button('Try now'));
    expect(server.opened).toBe(3);
    await pass(499);
    expect(says(one('.ct-cover button'))).toBe('Try now');
    await pass(1);
    expect(says(one('.ct-cover button'))).toBe('Trying…');
    await drop();
    expect(says(one('.ct-cover button'))).toBe('Try now');
  });

  it('is not taken for another tab while the page connects anew', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    act(() => put(null));
    server.refuse = true;
    await drop();
    // "Try again" at the open tables, and then back to the table (Games.tsx).
    act(() => {
      castle.close();
      server.refuse = false;
      castle.open();
    });
    page();
    await pass(1000);
    expect(castle.getState().link).toBe('connecting');
    expect(says(one('.ct-cover h2'))).toBe('Connection lost');
  });

  it('is not tried for ever when nobody answers: then it can be asked for again', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    server.hang = true;
    await drop();
    await pass(BACKOFF_BASE_MS);
    expect(server.opened).toBe(2);
    await press(button('Try now'));
    await pass(500);
    expect(says(one('.ct-cover button'))).toBe('Trying…');
    await pass(ANSWER_MS);
    expect(says(one('.ct-cover button'))).toBe('Try now');
    server.hang = false;
    await press(button('Try now'));
    expect(server.opened).toBe(3);
    await greet(table(timed(30_000)));
    expect(all('.ct-cover')).toHaveLength(0);
  });

  it('is noticed while another player has the move, when their time is long out and nothing came', async () => {
    resize(PHONE);
    await open(table(timed(20_000, 1)));
    const asked = server.sent.length;
    await pass(20_000 + LATE_MS - 1);
    expect(server.sent).toHaveLength(asked);
    await pass(1);
    expect(server.sent.slice(asked)).toEqual([expect.objectContaining({ t: 'castle.tables' })]);
    expect(all('.ct-cover')).toHaveLength(0);
    await pass(ANSWER_MS);
    expect(says(one('.ct-cover h2'))).toBe('Connection lost');
  });

  it('is looked for when the page is seen again and when the network is back, also in a solo game', async () => {
    resize(PHONE);
    const solo = sample('turn-4');
    solo.table = { ...solo.table, solo: true, deadline: null };
    let hidden = true;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    for (const wakes of [
      () => document.dispatchEvent(new Event('visibilitychange')),
      () => window.dispatchEvent(new Event('online')),
    ]) {
      act(() => put(null));
      await open(table(solo));
      const asked = server.sent.length;
      await pass(3_600_000);
      hidden = true;
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(server.sent).toHaveLength(asked);
      hidden = false;
      act(() => void wakes());
      expect(server.sent.slice(asked)).toEqual([expect.objectContaining({ t: 'castle.tables' })]);
      await pass(ANSWER_MS);
      expect(says(one('.ct-cover h2'))).toBe('Connection lost');
      castle.close();
    }
    // The page is gone, and asks nothing any more.
    act(() => put(null));
    const { length } = server.sent;
    act(() => void window.dispatchEvent(new Event('online')));
    expect(server.sent).toHaveLength(length);
  });

  it('closes what is open above the table, which would lie above this too', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await press(one('.ct-far [data-card]'));
    expect(all('dialog')).toHaveLength(1);
    await drop();
    expect(all('dialog')).toHaveLength(0);
    expect(cover()).toContain('Connection lost');
  });

  it('tells a solo player that the game waits, and the others that the table plays for them', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await drop();
    expect(cover()).toContain(
      'When your time runs out, the table plays for you. Your seat is kept while the game runs.',
    );
    const solo = sample('turn-4');
    solo.table = { ...solo.table, solo: true, deadline: null };
    act(() => put(null));
    await open(table(solo));
    await drop();
    expect(cover()).toContain('Your game is saved on the server and waits for you.');
  });

  it('asks who is signed in after a few attempts, and not at every one', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    server.refuse = true;
    await drop();
    await pass(BACKOFF_BASE_MS);
    expect(onAgain).not.toHaveBeenCalled();
    await pass(2 * BACKOFF_BASE_MS);
    expect(onAgain).toHaveBeenCalledTimes(1);
    await pass(60_000);
    expect(onAgain.mock.calls.length).toBeLessThan(4);
  });

  /** The account server has made a guest of whoever sat at a table. */
  const madeGuest = async (who: Me): Promise<void> => {
    resize(PHONE);
    await open(table(timed(60_000)), who);
    server.refuse = true;
    await drop();
    await pass(3 * BACKOFF_BASE_MS);
    server.refuse = false;
    // App lets go of what the last account saw once the page is drawn for this one.
    page('castleTable', me('u9', true));
    act(() => castle.reset());
    page('castleTable', me('u9', true));
    act(() => castle.open());
    await pass(0);
    await greet(NOBODY);
    expect(up.mock.calls).toEqual([[AT.castle]]);
    page('castle', me('u9', true));
  };

  it('leads somebody who was signed out to signing in, and does not leave them at a table they lost', async () => {
    await madeGuest(me('u0'));
    // They need not have had a game.
    expect(says(one('.gh-note'))).toBe('You were signed out. Sign in to go on. Sign in');
    expect(one('.gh-note a').getAttribute('href')).toBe(AT.signIn);
  });

  it('tells a guest whose session is over why they start anew, until they have a seat again', async () => {
    await madeGuest(me('u0', true));
    expect(says(one('.gh-note'))).toBe('Your guest session has ended, so you start anew.');
    await say(table(timed(60_000)));
    expect(all('.gh-note')).toEqual([]);
  });
});

describe('a page that must not try again', () => {
  it('says that another tab plays, over the table, and plays here when asked', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await say({ t: 'castle.superseded' });
    expect(says(one('.ct-cover h2'))).toBe('Playing in another tab');
    expect(all('.ct-near [data-card]')).toHaveLength(3);
    expect(document.body.textContent).not.toContain('Trying again');
    await pass(60_000);
    expect(server.opened).toBe(1);
    await press(button('Play here'));
    expect(server.opened).toBe(2);
    await greet(table(timed(50_000)));
    expect(all('.ct-cover')).toHaveLength(0);
  });

  it('says that the page is old, and reloads it when asked', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await say({ t: 'err', re: 1, code: 'PROTOCOL_UNSUPPORTED', message: 'Reload' });
    expect(says(one('.ct-cover button'))).toBe('Reload to update');
    expect(document.body.textContent).not.toContain('Trying again');
    await press(button('Reload to update'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('never says "Trying again…" to a move either', async () => {
    await open(table(timed(60_000)));
    const asked = castle.send({ t: 'castle.back' });
    await say({ t: 'castle.superseded' });
    for (const answer of [await asked, await castle.send({ t: 'castle.back' })])
      expect(answer).toMatchObject({ ok: false, message: expect.not.stringContaining('Trying again') as string });
  });
});

describe('a seat that was freed', () => {
  // Which of the two it was the page can't tell.
  const WORDS = 'Your seat is gone. You were away too long, or the table was closed.';

  it('is told of at the home, where the page goes', async () => {
    resize(PHONE);
    await open(waiting);
    expect(all('.ch-waiting')).toHaveLength(1);
    await drop();
    expect(says(one('.go-banner'))).toBe('Not connected. Trying again…');
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    expect(up.mock.calls).toEqual([[AT.castle]]);
    page('castle');
    expect(says(one('.gh-note'))).toBe(WORDS);
    // Until there is another seat.
    await say(waiting);
    await say(NOBODY);
    expect(all('.gh-note')).toHaveLength(0);
  });

  it('is told of also when it was at a game that ended meanwhile', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    expect(up.mock.calls).toEqual([[AT.castle]]);
    page('castle');
    expect(says(one('.gh-note'))).toBe(WORDS);
  });

  it.each([
    ['was over already', (drawn: Drawn) => void (drawn.view.phase = 'over')],
    ['was a solo game', (drawn: Drawn) => void (drawn.table = { ...drawn.table, solo: true, deadline: null })],
  ])('is nothing to tell of when the game %s', async (_, change) => {
    resize(PHONE);
    const drawn = timed(60_000);
    change(drawn);
    await open(table(drawn), undefined, 'castle');
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    page('castle');
    expect(all('.gh-note')).toHaveLength(0);
  });

  it('is nothing to tell of when it was given up, when another tab did it, or when there was none', async () => {
    resize(PHONE);
    await open(waiting);
    void castle.send({ t: 'castle.leave' });
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    page('castle');
    expect(all('.gh-note')).toHaveLength(0);

    act(() => put(null));
    await open(waiting);
    await say({ t: 'castle.superseded' });
    await press(button('Play here'));
    await greet(NOBODY);
    page('castle');
    expect(all('.gh-note')).toHaveLength(0);

    act(() => put(null));
    await open(NOBODY, undefined, 'castle');
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    expect(all('.gh-note')).toHaveLength(0);
  });
});

/* ---------- a move on its way ---------- */

describe('a move that is on its way', () => {
  const LOST = 'Your move got lost. Try again.',
    LINE = 'Time ran out. The table played for you.';
  const said = (): string[] => all('.ct-foot [role="alert"]').map(says);
  /** Your first card in reach, on the first free spot. */
  const place = async (): Promise<void> => {
    await press(one('.ct-near [data-card]'));
    await press(one('.ct-put'));
    await press(one('.ct-foot .ct-main'));
  };
  /** After your turn, told by a view that no move is behind. */
  const later = (happened: Drawn['view']['happened'] = []): Drawn => {
    const next = timed(60_000, 1);
    next.view.happened = happened;
    return next;
  };

  it('and got lost is asked for again, until you make it or the turn is over', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await place();
    expect(server.sent.at(-1)).toMatchObject({ t: 'castle.take' });
    await returns(table(timed(50_000)));
    expect(all('.ct-cover')).toHaveLength(0);
    expect(said()).toEqual([LOST]);
    // Somebody goes away: it is still so.
    await say(table(timed(45_000)));
    expect(said()).toEqual([LOST]);
    await press(one('.ct-near [data-card]'));
    expect(said()).toEqual([]);
    await press(one('.ct-put'));
    await press(one('.ct-foot .ct-main'));
    expect(server.sent.at(-1)).toMatchObject({ t: 'castle.take' });
    await say(table(later()));
    expect(said()).toEqual([]);
  });

  it('is asked for again also when it was a key or a decision, and when another tab had the seat meanwhile', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await press(button('New cards'));
    await returns(table(timed(50_000)));
    expect(said()).toEqual([LOST]);
    // It came through after all: the turn is the same one, and still nothing is asked for again.
    const spent = timed(48_000);
    spent.view.keyUses = [];
    spent.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    await say(table(spent));
    expect(said()).toEqual([]);

    act(() => put(null));
    const asks = sample('choice-banker');
    asks.table = { ...asks.table, solo: false, deadline: clock(30_000, 30_000) };
    await open(table(asks));
    await press(one('.ct-option'));
    await press(one('.ct-choice .ct-main'));
    expect(server.sent.at(-1)).toMatchObject({ t: 'castle.choose' });
    await returns(table(structuredClone(asks)));
    expect(said()).toEqual([LOST]);

    act(() => put(null));
    await open(table(timed(60_000)));
    await place();
    await say({ t: 'castle.superseded' });
    await press(button('Play here'));
    await greet(table(timed(50_000)));
    expect(said()).toEqual([LOST]);
  });

  it('is not asked for again when it arrived, when it was answered, or when none was made', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await place();
    await returns(table(later()));
    expect(said()).toEqual([]);

    act(() => put(null));
    await open(table(timed(60_000)));
    await place();
    await act(async () => {
      server.err('ILLEGAL_MOVE', 'That card can’t go there.');
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(said()).toEqual(['That card can’t go there.']);
    await returns(table(timed(50_000)));
    expect(said()).not.toContain(LOST);

    act(() => put(null));
    await open(table(timed(60_000)));
    await press(one('.ct-near [data-card]'));
    await returns(table(timed(50_000)));
    expect(said()).toEqual([]);
  });

  /** The answers to the last move, as the server gives them: `ok` comes before the view the move made. */
  const taken = (): Promise<void> => say({ t: 'ok', re: moveId() });
  const passed = (): Promise<void> => say({ t: 'err', re: moveId(), code: 'STALE', message: 'That turn has passed.' });
  const moveId = (): unknown => server.sent.findLast(({ t }) => /key|take|choose/.test(String(t)))?.id;
  const DOWN = {
    t: 'take',
    seat: 0,
    deck: 'village',
    slot: 0,
    up: false,
    card: null,
    row: 0,
    col: 1,
    paid: 0,
  } as const;

  it('and came too late is told as what it was: the time ran out, and the table played', async () => {
    resize(PHONE);
    await open(table(timed(2000)));
    await place();
    await say(table(later([DOWN])));
    // The truth at once, and it is still there when the answer has come.
    expect(said()).toEqual([LINE]);
    expect(says(one('.ct-last'))).toMatch(/The table placed a card face down$/);
    await passed();
    expect(said()).toEqual([LINE]);
    await pass(100);
    expect(says(one('.ct-aloud'))).toContain('The table placed a card face down.');
    expect(says(one('.ct-aloud'))).not.toContain('You placed');

    // Accepted in the last moment, it is yours.
    act(() => put(null));
    await open(table(timed(2000)));
    await place();
    await taken();
    const yours = later([DOWN, { t: 'fill', deck: 'village', slot: 2, card: 68 }]);
    const [gone, ...left] = yours.view.rows.village.cards;
    yours.view.rows.village.cards = [...left, 68];
    yours.view.mine.offers = yours.view.mine.offers.filter(({ card }) => card !== gone);
    await say(table(yours));
    expect(said()).toEqual([]);
    expect(says(one('.ct-last'))).toMatch(/You placed a card face down$/);
  });

  it('and came too late is told the same way when it was a key or a decision', async () => {
    resize(PHONE);
    await open(table(timed(2000)));
    await press(button('New cards'));
    await say(table(later([DOWN])));
    await passed();
    expect(said()).toEqual([LINE]);

    act(() => put(null));
    const asks = sample('choice-banker');
    asks.table = { ...asks.table, solo: false, deadline: clock(2000, 30_000) };
    await open(table(asks));
    await press(one('.ct-option'));
    await press(one('.ct-choice .ct-main'));
    const decided = later([{ t: 'gain', seat: 0, gold: 0, keys: 3, whose: 0, from: [] }]);
    decided.view.turn = asks.view.turn + 1;
    await say(table(decided));
    await passed();
    expect(said()).toEqual([LINE]);
  });

  it('is still the only one on its way when a key is spent for you meanwhile, and counts if it is taken', async () => {
    resize(PHONE);
    await open(table(timed(2000)));
    await place();
    const key = timed(0);
    key.table.deadline = null;
    key.view.keyUses = [];
    key.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    await say(table(key));
    expect(said()).toEqual([LINE]);
    await press(one('.ct-near [data-card]'));
    expect(all('.ct-picked')).toHaveLength(0);
    await taken();
    await say(table(later([DOWN])));
    expect(said()).toEqual([]);
    expect(says(one('.ct-last'))).toMatch(/You placed a card face down$/);
    expect(server.sent.filter(({ t }) => t === 'castle.take')).toHaveLength(1);
  });

  it('and got lost is still said when you come back from the rules, whatever came meanwhile', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await place();
    page('castleRules');
    await returns(table(timed(50_000)));
    // Somebody goes away, and comes back.
    await say(table(timed(48_000)));
    await say(table(timed(46_000)));
    page();
    expect(said()).toEqual([LOST]);
    // Whoever starts again knows it, and is not told again by the next view.
    await press(one('.ct-near [data-card]'));
    await press(button('Put the'));
    expect(said()).toEqual([]);
    await say(table(timed(44_000)));
    expect(said()).toEqual([]);
    // The next one that gets lost is another one.
    await place();
    await returns(table(timed(40_000)));
    expect(said()).toEqual([LOST]);
  });

  it('is nothing to another game, at the same turn too', async () => {
    resize(PHONE);
    await open(table(timed(60_000)));
    await place();
    await say({ t: 'castle.superseded' });
    await press(button('Play here'));
    // In the other tab you left, and began another one.
    const other = timed(60_000);
    other.table.id = 'another';
    await greet(table(other));
    expect(said()).toEqual([]);

    act(() => put(null));
    await open(table(timed(2000)));
    await pass(2000);
    await say(table(later([DOWN])));
    expect(said()).toEqual([LINE]);
    const next = later();
    next.table.id = 'another';
    await returns(table(next));
    expect(said()).toEqual([]);
  });

  it('is not forgotten when you look at the rules meanwhile', async () => {
    resize(PHONE);
    await open(table(timed(2000)));
    await place();
    page('castleRules');
    await pass(100);
    page();
    // It is still on its way: nothing else can be sent.
    expect(button('New cards').disabled).toBe(true);
    expect(server.sent.filter((frame) => frame.t === 'castle.take')).toHaveLength(1);
    await taken();
    await pass(3000);
    const take = { t: 'take', seat: 0, deck: 'village', slot: 0, up: true, card: 51, row: 0, col: 1, paid: 0 } as const;
    await say(table(later([take])));
    expect(said()).not.toContain(LINE);

    // And one the server made while you read the rules is known when you come back.
    act(() => put(null));
    await open(table(timed(2000)));
    page('castleRules');
    await pass(2000);
    await say(table(later([{ ...take, up: false, card: null }])));
    page();
    expect(said()).toEqual([LINE]);

    // One that got lost while you read them, too.
    act(() => put(null));
    await open(table(timed(60_000)));
    await place();
    page('castleRules');
    await returns(table(timed(50_000)));
    page();
    expect(said()).toEqual([LOST]);
  });
});

/* ---------- what is heard ---------- */

describe('the sounds of the page', () => {
  const heard = (): unknown[] => spy.mock.calls.map(([name]) => name);

  it('are the table’s, once for each view, and go on with the bell where the table is not up', async () => {
    resize(PHONE);
    await open(table(timed(60_000, 3)));
    const next = timed(60_000);
    next.view.turn = 16;
    next.view.happened = [
      { t: 'take', seat: 3, deck: 'village', slot: 0, up: false, card: null, row: 1, col: 0, paid: 0 },
    ];
    await say(table(next));
    page();
    await pass(1000);
    expect(heard()).toEqual(['cardPlay', 'yourTurn']);
    page('castleRules');
    const later = timed(60_000);
    later.view.turn = 20;
    later.view.happened = next.view.happened;
    await say(table(later));
    await pass(1000);
    expect(heard()).toEqual(['cardPlay', 'yourTurn', 'yourTurn']);
    page();
    await pass(1000);
    expect(heard()).toHaveLength(3);
  });

  it('ring for another table that comes in the same turn as the last one', async () => {
    resize(PHONE);
    await open(table(timed(60_000, 3)));
    const mine = timed(60_000);
    mine.view.turn = 16;
    mine.view.happened = [{ t: 'key', seat: 0, use: 'cards' }];
    await say(table(mine));
    page();
    await pass(1000);
    expect(heard()).toEqual(['key', 'yourTurn']);
    // The connection was lost: the same table is no news, and another one is.
    await returns(table(mine));
    await pass(1000);
    expect(heard()).toEqual(['key', 'yourTurn', 'key']);
    await returns(table({ ...mine, table: { ...mine.table, id: 'another' } }));
    await pass(1000);
    expect(heard()).toEqual(['key', 'yourTurn', 'key', 'key', 'yourTurn']);
  });

  it('end with the page', async () => {
    await open(table(timed(60_000, 3)));
    const next = timed(60_000);
    next.view.turn = 16;
    next.view.happened = [
      { t: 'take', seat: 3, deck: 'village', slot: 0, up: false, card: null, row: 1, col: 0, paid: 0 },
    ];
    await say(table(next));
    act(() => put(null));
    await pass(1000);
    expect(heard()).toEqual(['cardPlay']);
  });
});

describe('what is said aloud', () => {
  it('is said once, a moment after the view is there', async () => {
    resize(PHONE);
    draw(timed(60_000));
    const region = one('.ct-aloud');
    expect(says(region)).toBe('');
    await pass(100);
    expect(says(region)).toBe('Your turn, 4 of 9.');
    // Somebody goes away: the turn is called already.
    draw(timed(50_000));
    await pass(100);
    expect(says(region)).toBe('');
    expect(one('.ct-aloud')).toBe(region);
  });

  it('starts with who begins, once', async () => {
    resize(PHONE);
    const start = (seat: number): Drawn => {
      const { view, table } = sample('first');
      return { view: { ...view, active: seat }, table };
    };
    draw(start(1));
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('Calico begins.');
    // Somebody goes away before the first card is taken.
    draw(start(1));
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('');
    act(() => put(null));
    draw(start(0));
    await pass(100);
    expect(says(one('.ct-aloud'))).toBe('You begin. Your turn, 1 of 9.');
  });

  it('is not lost when another view follows at once', async () => {
    resize(PHONE);
    draw(timed(60_000, 3));
    await pass(100);
    draw(timed(60_000));
    await pass(50);
    const away = timed(60_000);
    if (away.table.players[2]) away.table.players[2].away = true;
    draw(away);
    await pass(50);
    expect(says(one('.ct-aloud'))).toBe('Your turn, 4 of 9.');
    // And what is said again is something new: a voice hears it, though it reads the same.
    const words = one('.ct-aloud').firstElementChild;
    act(() => put(null));
    draw(timed(60_000));
    await pass(100);
    expect(one('.ct-aloud').firstElementChild).not.toBe(words);
  });

  it('is all said when both views tell something', async () => {
    resize(PHONE);
    draw(timed(60_000, 2));
    await pass(100);
    const took = (seat: number, next: number): Drawn => {
      const drawn = timed(60_000, next);
      drawn.view.turn = next || 16;
      drawn.view.happened = [
        { t: 'take', seat, deck: 'village', slot: 0, up: false, card: null, row: 1, col: 0, paid: 0 },
      ];
      return drawn;
    };
    draw(took(2, 3));
    await pass(60);
    draw(took(3, 0));
    await pass(200);
    const [, , c = '', d = ''] = timed(0).table.players.map(({ name }) => name);
    expect(says(one('.ct-aloud'))).toBe(
      `${c} placed a card face down. ${d} placed a card face down. Your turn, 5 of 9.`,
    );
  });
});
