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
import { BACKOFF_BASE_MS, CastleClient } from './client';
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
    next.view.seats[0]?.castle.push({ row: 0, col: 1, card: null, purse: null });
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
    draw(timed(60_000, 2));
    expect(says(one('.ct-foot'))).toContain(LINE);
    const next = timed(60_000);
    next.view.turn = 16;
    draw(next);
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
    expect(cover()).toContain('When your time runs out, the table plays for you.');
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
    expect(says(one('.ch-note'))).toBe('You were signed out. Sign in to come back to your game. Sign in');
    expect(one('.ch-note a').getAttribute('href')).toBe(AT.signIn);
  });

  it('tells a guest whose session is over why they start anew, until they have a seat again', async () => {
    await madeGuest(me('u0', true));
    expect(says(one('.ch-note'))).toBe('Your guest session has ended, so you start anew.');
    await say(table(timed(60_000)));
    expect(all('.ch-note')).toEqual([]);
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

describe('a seat in the waiting room that was freed', () => {
  const WORDS = 'You were away too long, so your seat was freed.';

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
    expect(says(one('.ch-note'))).toBe(WORDS);
    // Until there is another seat.
    await say(waiting);
    await say(NOBODY);
    expect(all('.ch-note')).toHaveLength(0);
  });

  it('is nothing to tell of when it was given up, when another tab did it, or when there was none', async () => {
    resize(PHONE);
    await open(waiting);
    void castle.send({ t: 'castle.leave' });
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    page('castle');
    expect(all('.ch-note')).toHaveLength(0);

    act(() => put(null));
    await open(waiting);
    await say({ t: 'castle.superseded' });
    await press(button('Play here'));
    await greet(NOBODY);
    page('castle');
    expect(all('.ch-note')).toHaveLength(0);

    act(() => put(null));
    await open(NOBODY, undefined, 'castle');
    await drop();
    await pass(BACKOFF_BASE_MS);
    await greet(NOBODY);
    expect(all('.ch-note')).toHaveLength(0);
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
});
