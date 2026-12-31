/* The Castle Combo connection: hello, one answer per intent, what the server pushed, a dropped
   socket, and the two frames after which the page stays quiet. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Home, Lobby } from '../protocol/generated/castle';
import { ANSWER_MS, BACKOFF_BASE_MS, BACKOFF_MAX_MS, CastleClient, LATE_MS } from './client';
import type { CastleResult } from './client';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';
import { GAME } from './names';
import { NOTHING } from './own';

const tick = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => {});

const home: Home = { record: { games: 2, wins: 1, best: 60 }, running: null };
const lobby: Lobby = {
  id: 'l1',
  code: 'QK7M2P',
  host: 'u0',
  seats: 2,
  open: true,
  level: 'normal',
  extra: false,
  members: [{ user: 'u0', name: 'Remy', ready: true, bot: false }],
};
const view = () => ({ t: 'castle.view', ...sample('first') });

async function online(): Promise<{ fake: FakeCastle; castle: CastleClient }> {
  const fake = fakeCastle();
  const castle = new CastleClient(fake.transport);
  castle.open();
  await up(fake);
  return { fake, castle };
}
/** The socket opens, and the server answers `hello`. */
async function up(fake: FakeCastle): Promise<void> {
  await tick();
  fake.ok();
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Castle Combo connection', () => {
  it('opens no socket until asked, and says hello with the protocol first', async () => {
    const fake = fakeCastle();
    const castle = new CastleClient(fake.transport);
    await tick(BACKOFF_MAX_MS);
    expect(fake.opened).toBe(0);
    expect(castle.getState()).toEqual({
      link: 'idle',
      failed: 0,
      freed: false,
      seated: null,
      home: null,
      lobby: null,
      view: null,
      table: null,
      tables: null,
      own: NOTHING,
    });
    castle.open();
    expect(castle.getState().link).toBe('connecting');
    castle.open();
    await tick();
    expect(fake.opened).toBe(1);
    // An open socket is not a connection yet.
    expect(castle.getState().link).toBe('connecting');
    expect(fake.sent).toEqual([{ t: 'hello', id: 1, protocol: 3 }]);
    fake.ok();
    expect(castle.getState().link).toBe('online');
  });

  it('settles each send once, with what the server answered', async () => {
    const { fake, castle } = await online();
    const results: CastleResult[] = [];
    void castle.send({ t: 'castle.ready', ready: true }).then((r) => results.push(r));
    void castle.send({ t: 'castle.start' }).then((r) => results.push(r));
    expect(fake.sent.slice(1)).toEqual([
      { t: 'castle.ready', ready: true, id: 2 },
      { t: 'castle.start', id: 3 },
    ]);
    fake.push({ t: 'err', re: 3, code: 'NOT_HOST', message: 'Only the host may do that.' });
    fake.push({ t: 'ok', re: 2 });
    fake.push({ t: 'ok', re: 2 });
    fake.push({ t: 'err', re: 3, code: 'INTERNAL', message: 'again' });
    fake.push({ t: 'ok', re: 99 });
    await tick();
    expect(results).toEqual([{ ok: false, code: 'NOT_HOST', message: 'Only the host may do that.' }, { ok: true }]);
  });

  it('answers OFFLINE without a socket', async () => {
    const castle = new CastleClient(fakeCastle().transport);
    expect(await castle.send({ t: 'castle.tables' })).toMatchObject({ ok: false, code: 'OFFLINE' });
    castle.open();
    expect(await castle.send({ t: 'castle.tables' })).toMatchObject({ ok: false, code: 'OFFLINE' });
  });

  it('keeps what the server pushed: a lobby replaces the table, a view replaces the lobby', async () => {
    const { fake, castle } = await online();
    let told = 0;
    const stop = castle.subscribe(() => told++);
    fake.push({ t: 'castle.home', home });
    fake.push({ t: 'castle.lobby', lobby });
    expect(castle.getState()).toMatchObject({ home, lobby, view: null, table: null });
    const dealt = sample('first');
    fake.push({ t: 'castle.view', ...dealt });
    expect(castle.getState()).toMatchObject({ home, lobby: null, view: dealt.view, table: dealt.table });
    // The record changes when a game ends: the finished table stays up.
    fake.push({ t: 'castle.home', home: { record: null, running: null } });
    expect(castle.getState()).toMatchObject({ view: dealt.view, table: dealt.table });
    fake.push({ t: 'castle.lobby', lobby });
    expect(castle.getState()).toMatchObject({ lobby, view: null, table: null });
    fake.push(view());
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(castle.getState()).toMatchObject({ lobby: null, view: null, table: null });
    expect(told).toBe(7);
    stop();
    fake.push({ t: 'castle.lobby', lobby });
    expect(told).toBe(7);
  });

  it('has the open tables by the time their ok arrives', async () => {
    const { fake, castle } = await online();
    const tables = [{ id: 'l7', hostName: 'Anne', seats: 4, seated: 1 }];
    const asked = castle.send({ t: 'castle.tables' }).then(() => castle.getState().tables);
    fake.push({ t: 'castle.tables', tables });
    fake.ok();
    expect(await asked).toEqual(tables);
  });

  it('forgets the table but not the home or the list', async () => {
    const { fake, castle } = await online();
    fake.push({ t: 'castle.home', home });
    fake.push({ t: 'castle.tables', tables: [] });
    fake.push(view());
    castle.forget();
    expect(castle.getState()).toMatchObject({ home, tables: [], lobby: null, view: null, table: null });
    fake.push({ t: 'castle.lobby', lobby });
    castle.forget();
    expect(castle.getState().lobby).toBeNull();
  });

  it('keeps what was shown when the socket drops, and answers what was waiting', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    let result: CastleResult | null = null;
    void castle.send({ t: 'castle.back' }).then((r) => (result = r));
    fake.drop();
    await tick();
    expect(result).toEqual({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    expect(castle.getState().link).toBe('offline');
    expect(castle.getState().view).not.toBeNull();
    expect(await castle.send({ t: 'castle.back' })).toMatchObject({ ok: false, code: 'OFFLINE' });
  });

  it('waits 500 ms, then doubles up to 15 s', async () => {
    const fake = fakeCastle();
    const castle = new CastleClient(fake.transport);
    fake.refuse = true;
    castle.open();
    await tick();
    let opened = 1;
    for (const wait of [BACKOFF_BASE_MS, 1000, 2000, 4000, 8000, BACKOFF_MAX_MS, BACKOFF_MAX_MS]) {
      expect(castle.getState().link).toBe('offline');
      await tick(wait - 1);
      expect(fake.opened, `${wait}`).toBe(opened);
      await tick(1);
      expect(fake.opened, `${wait}`).toBe(++opened);
    }
    expect([BACKOFF_BASE_MS, BACKOFF_MAX_MS]).toEqual([500, 15_000]);
    fake.refuse = false;
    await tick(BACKOFF_MAX_MS);
    fake.ok();
    expect(castle.getState().link).toBe('online');
    // A connection that worked starts the waiting over.
    fake.drop();
    opened = fake.opened;
    await tick(BACKOFF_BASE_MS);
    expect(fake.opened).toBe(opened + 1);
  });

  it('tries again at once when asked while it waits', async () => {
    const { fake, castle } = await online();
    fake.drop();
    castle.retry();
    await up(fake);
    expect(fake.opened).toBe(2);
    expect(castle.getState().link).toBe('online');
    // The timer it was waiting on is gone, and retry does nothing to a socket that is up.
    castle.retry();
    await tick(BACKOFF_MAX_MS);
    expect(fake.opened).toBe(2);
  });

  it('ignores what an old socket still says, after retry() and after close() and open()', async () => {
    const { fake, castle } = await online();
    fake.push({ t: 'castle.superseded' });
    castle.retry();
    // Before the new socket is up, and after.
    fake.push({ t: 'castle.lobby', lobby }, 0);
    await up(fake);
    fake.push({ t: 'castle.home', home }, 0);
    fake.push({ t: 'castle.superseded' }, 0);
    expect(castle.getState()).toMatchObject({ link: 'online', home: null, lobby: null });

    castle.close();
    fake.push({ t: 'castle.lobby', lobby }, 1);
    castle.open();
    await up(fake);
    fake.push({ t: 'castle.home', home }, 1);
    fake.push({ t: 'err', re: 2, code: 'PROTOCOL_UNSUPPORTED', message: 'Reload to update' }, 1);
    expect(castle.getState()).toMatchObject({ link: 'online', home: null, lobby: null });
    // The socket that is up is heard.
    fake.push({ t: 'castle.home', home }, 2);
    expect(castle.getState().home).toEqual(home);
    expect(fake.opened).toBe(3);
  });

  it('makes no other socket when it is closed the moment it says the connection is lost', async () => {
    const { fake, castle } = await online();
    castle.subscribe(() => {
      if (castle.getState().link === 'offline') castle.close();
    });
    fake.drop();
    await tick(BACKOFF_MAX_MS);
    expect(castle.getState().link).toBe('idle');
    expect(fake.opened).toBe(1);
  });

  it('stops at close, and a socket that arrives late is shut', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    castle.close();
    fake.drop();
    await tick(BACKOFF_MAX_MS);
    expect(castle.getState().link).toBe('idle');
    expect(castle.getState().view).not.toBeNull();
    castle.retry();
    expect(fake.opened).toBe(1);
    castle.open();
    castle.close();
    await tick(BACKOFF_MAX_MS);
    expect(castle.getState().link).toBe('idle');
    expect(fake.opened).toBe(2);
    expect(fake.closed).toBe(2);
  });

  it('does not reconnect after castle.superseded until retry()', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    const waiting = castle.send({ t: 'castle.back' });
    fake.push({ t: 'castle.superseded' });
    expect(await waiting).toMatchObject({ ok: false, code: 'OFFLINE' });
    expect(castle.getState().link).toBe('superseded');
    expect(castle.getState().view).not.toBeNull();
    expect(fake.closed).toBe(1);
    fake.drop();
    castle.open();
    castle.close();
    castle.open();
    await tick(BACKOFF_MAX_MS * 4);
    expect(fake.opened).toBe(1);
    expect(castle.getState().link).toBe('superseded');
    expect(await castle.send({ t: 'castle.back' })).toMatchObject({ ok: false, code: 'OFFLINE' });
    castle.retry();
    expect(castle.getState().link).toBe('connecting');
    await up(fake);
    expect(fake.opened).toBe(2);
    expect(castle.getState().link).toBe('online');
    expect(fake.sent.filter((frame) => frame.t === 'hello')).toHaveLength(2);
  });

  it('never reconnects after PROTOCOL_UNSUPPORTED', async () => {
    const { fake, castle } = await online();
    fake.err('PROTOCOL_UNSUPPORTED', 'Reload to update');
    expect(castle.getState().link).toBe('unsupported');
    expect(fake.closed).toBe(1);
    fake.drop();
    castle.retry();
    castle.close();
    castle.open();
    castle.retry();
    await tick(BACKOFF_MAX_MS * 4);
    expect(fake.opened).toBe(1);
    expect(castle.getState().link).toBe('unsupported');
  });

  it('drops a table that ended while the connection was down, once hello says so', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    // It only says hello: the server tells where the account sits.
    expect(fake.sent.slice(1)).toEqual([{ t: 'hello', id: 2, protocol: 3 }]);
    fake.push({ t: 'ok', re: 2 });
    fake.push({ t: 'castle.home', home });
    // The last picture stays until that is said, so a game that goes on never flickers.
    expect(castle.getState().link).toBe('online');
    expect(castle.getState().view).not.toBeNull();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(castle.getState()).toMatchObject({ home, lobby: null, view: null, table: null });
  });

  it('knows whether there is a seat once the server has said, and from the ok of an intent that takes one', async () => {
    const { fake, castle } = await online();
    const seated = (): boolean | null => castle.getState().seated;
    // `hello` is answered in three parts, and only the last one says it.
    fake.push({ t: 'castle.home', home });
    expect(seated()).toBeNull();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(seated()).toBe(false);
    // The table follows its `ok`: in between there is a seat, and nothing to show of it yet.
    for (const intent of [
      { t: 'castle.solo', bots: 3, level: 'normal', extra: false },
      { t: 'castle.open', seats: 4, open: true, extra: false },
      { t: 'castle.join', code: 'QK7M2P' },
      { t: 'castle.joinOpen', table: 'l1' },
    ] as const) {
      let known: boolean | null = null;
      void castle.send(intent).then(() => (known = seated()));
      expect(seated()).toBe(false);
      fake.ok();
      await tick();
      expect(known).toBe(true);
      expect(castle.getState()).toMatchObject({ seated: true, lobby: null, view: null });
      fake.push({ t: 'castle.lobby', lobby: null });
    }
    // A refusal takes none, and neither does an intent about something else.
    void castle.send({ t: 'castle.join', code: 'QK7M2P' });
    fake.err('NOT_FOUND', 'That table is gone.');
    void castle.send({ t: 'castle.tables' });
    fake.ok();
    expect(seated()).toBe(false);

    fake.push({ t: 'castle.lobby', lobby });
    expect(seated()).toBe(true);
    castle.forget();
    expect(seated()).toBe(false);
    fake.push(view());
    expect(seated()).toBe(true);
    // A connection that is only lost changes nothing about it.
    fake.drop();
    expect(seated()).toBe(true);
  });

  it('keeps nothing of an account that is reset, and connects again only when asked', async () => {
    const { fake, castle } = await online();
    fake.push({ t: 'castle.home', home });
    fake.push({ t: 'castle.tables', tables: [{ id: 'l1', hostName: 'Remy', seats: 2, seated: 1 }] });
    fake.push(view());
    const waiting = castle.send({ t: 'castle.tables' });
    castle.reset();
    const empty = {
      link: 'idle',
      failed: 0,
      freed: false,
      seated: null,
      home: null,
      lobby: null,
      view: null,
      table: null,
      tables: null,
      own: NOTHING,
    };
    expect(castle.getState()).toEqual(empty);
    expect(await waiting).toMatchObject({ ok: false, code: 'OFFLINE' });
    expect(fake.closed).toBe(1);
    // What the last account's socket still says is not the next one's.
    fake.push({ t: 'castle.home', home }, 0);
    await tick(BACKOFF_MAX_MS);
    expect(castle.getState()).toEqual(empty);
    expect(fake.opened).toBe(1);
    castle.open();
    await up(fake);
    expect(castle.getState()).toEqual({ ...empty, link: 'online' });
    expect(fake.sent.at(-1)).toMatchObject({ t: 'hello' });
  });

  it('is reset out of superseded, out of unsupported and out of the wait for a lost connection', async () => {
    const ends: [string, (fake: FakeCastle) => void][] = [
      ['superseded', (fake) => fake.push({ t: 'castle.superseded' })],
      ['unsupported', (fake) => fake.err('PROTOCOL_UNSUPPORTED', 'Reload to update')],
      ['offline', (fake) => fake.drop()],
    ];
    for (const [link, end] of ends) {
      const { fake, castle } = await online();
      fake.push(view());
      end(fake);
      expect(castle.getState().link).toBe(link);
      castle.reset();
      expect(castle.getState()).toMatchObject({ link: 'idle', view: null, table: null });
      await tick(BACKOFF_MAX_MS);
      expect(fake.opened).toBe(1);
      castle.open();
      await up(fake);
      expect(castle.getState().link).toBe('online');
      expect(fake.opened).toBe(2);
    }
  });

  it('waits longer each time a server lets it in and then fails, and is not a connection meanwhile', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    fake.drop();
    const links: string[] = [];
    castle.subscribe(() => links.push(castle.getState().link));
    let opened = 1;
    for (const wait of [BACKOFF_BASE_MS, 1000, 2000, 4000]) {
      await tick(wait - 1);
      expect(fake.opened, `${wait}`).toBe(opened);
      await tick(1);
      expect(fake.opened, `${wait}`).toBe(++opened);
      // The database is down: `hello` is refused, and the socket closed with 1011.
      fake.err('INTERNAL', 'Something went wrong.');
      fake.drop();
    }
    expect(new Set(links)).toEqual(new Set(['offline']));
    expect(castle.getState().failed).toBe(5);
    await tick(8000);
    fake.ok();
    expect(castle.getState()).toMatchObject({ link: 'online', failed: 0 });
  });

  it('gives up a socket that is silent when the server owes an answer, to hello or to a move', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    const move = castle.send({ t: 'castle.back' });
    await tick(ANSWER_MS - 1);
    expect(castle.getState().link).toBe('online');
    await tick(1);
    expect(await move).toMatchObject({ ok: false, code: 'OFFLINE' });
    expect(castle.getState().link).toBe('offline');
    expect(fake.closed).toBe(1);
    // The next one opens, and nothing comes over it either.
    await tick(BACKOFF_BASE_MS + ANSWER_MS);
    expect(castle.getState()).toMatchObject({ link: 'offline', failed: 2 });
    expect(fake.closed).toBe(2);
    await tick(1000);
    fake.ok();
    // Nothing is owed: silence is only silence.
    await tick(10 * ANSWER_MS);
    expect(castle.getState().link).toBe('online');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('gives up a socket that never opens, and shuts it when it opens after all', async () => {
    const fake = fakeCastle(),
      castle = new CastleClient(fake.transport);
    fake.hang = true;
    castle.open();
    await tick(ANSWER_MS - 1);
    expect(castle.getState()).toMatchObject({ link: 'connecting', failed: 0 });
    await tick(1);
    expect(castle.getState()).toMatchObject({ link: 'offline', failed: 1 });
    fake.hang = false;
    await tick(BACKOFF_BASE_MS);
    await up(fake);
    expect(castle.getState()).toMatchObject({ link: 'online', failed: 0 });
    // Let go while it is on its way, it is not given up a second time.
    castle.close();
    fake.hang = true;
    castle.open();
    castle.close();
    await tick(2 * ANSWER_MS);
    expect(castle.getState().link).toBe('idle');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('asks whether anybody is there when a view is overdue, and goes on asking quietly while it is', async () => {
    const { fake } = await online(),
      asked = () => fake.sent.filter((frame) => frame.t === 'castle.tables').length,
      drawn = (deadline: number | null, active: number, solo = false, phase?: 'over') => {
        const { view, table } = sample('turn-4');
        Object.assign(view, { active, phase: phase ?? 'turn' });
        const now = 1_000_000;
        return {
          t: 'castle.view',
          view,
          table: { ...table, solo, deadline: deadline === null ? null : { at: now + deadline, now, lengthMs: 60_000 } },
        };
      };
    /** Time goes by at a server that answers. */
    const answered = async (ms: number): Promise<void> => {
      for (let left = ms; left > 0; left -= 500) {
        await tick(500);
        if (fake.sent.at(-1)?.t === 'castle.tables') fake.ok();
      }
      expect(fake.opened).toBe(1);
    };
    fake.push(drawn(30_000, 1));
    await tick(30_000 + LATE_MS - 1);
    expect(asked()).toBe(0);
    await answered(500);
    expect(asked()).toBe(1);
    // Nothing is wrong with the connection. The server may be at its record.
    await answered(60_000);
    expect(asked()).toBeGreaterThan(1);
    expect(asked()).toBeLessThan(8);
    // The next view has a time of its own.
    fake.push(drawn(60_000, 2));
    let before = asked();
    await answered(60_000);
    expect(asked()).toBe(before);
    // Nobody has a clock where the server moves, and it doesn't take long to.
    fake.push(drawn(null, 1, true));
    await answered(10_000);
    expect(asked()).toBe(before + 1);
    // In a solo game you may think as long as you like, and at the end nothing comes any more.
    for (const quiet of [drawn(null, 0, true), drawn(null, 0, false, 'over')]) {
      fake.push(quiet);
      before = asked();
      await answered(600_000);
      expect(asked()).toBe(before);
    }
    fake.push(drawn(1000, 1));
    fake.push({ t: 'castle.lobby', lobby });
    await answered(600_000);
    expect(asked()).toBe(before);
  });

  it('asks no more often than the server allows, and never while it waits for an answer', async () => {
    const { fake, castle } = await online(),
      { length } = fake.sent;
    void castle.send({ t: 'castle.ready', ready: true });
    castle.check();
    expect(fake.sent).toHaveLength(length + 1);
    fake.ok();
    for (let k = 0; k < 100; k++) {
      castle.check();
      if (fake.sent.at(-1)?.t === 'castle.tables') fake.ok();
      await tick(100);
    }
    // 30 in 10 s are allowed, and the player wants to make moves too.
    expect(fake.sent.length).toBeLessThan(length + 8);
    castle.close();
    castle.check();
    expect(fake.sent.length).toBeLessThan(length + 8);
  });

  it('is superseded by the close code alone, and answers without a promise to try again', async () => {
    const { fake, castle } = await online();
    fake.drop(4001);
    expect(castle.getState().link).toBe('superseded');
    await tick(BACKOFF_MAX_MS);
    expect(fake.opened).toBe(1);
    expect(await castle.send({ t: 'castle.back' })).toEqual({
      ok: false,
      code: 'OFFLINE',
      message: `${GAME.name} is open in another tab or on another device.`,
    });
  });

  it('knows that a seat in the waiting room went by itself, and forgets it when it is heard', async () => {
    const { fake, castle } = await online();
    const freed = (): boolean => castle.getState().freed;
    fake.push({ t: 'castle.lobby', lobby });
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    fake.ok();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(true);
    castle.heard();
    expect(freed()).toBe(false);
    // Said while there is a connection, it is the answer to something the player did.
    fake.push({ t: 'castle.lobby', lobby });
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(false);
    // Lost twice before the server answers.
    fake.push({ t: 'castle.lobby', lobby });
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    fake.drop();
    await tick(1000);
    fake.ok();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(true);
  });

  it('knows that a game with others went by itself, and that nobody misses one that was over, alone or given up', async () => {
    const { fake, castle } = await online();
    const freed = (): boolean => castle.getState().freed;
    /** A table, then a lost connection, and the server knows of no seat any more. */
    const gone = async (change: (drawn: ReturnType<typeof sample>) => void): Promise<boolean> => {
      castle.heard();
      const drawn = sample('turn-4');
      drawn.table = { ...drawn.table, solo: false, code: 'QK7M2P' };
      change(drawn);
      fake.push({ t: 'castle.view', ...drawn });
      fake.drop();
      await tick(BACKOFF_BASE_MS);
      fake.ok();
      // What was there is still shown, and nothing is said before the server has.
      expect(freed()).toBe(false);
      fake.push({ t: 'castle.lobby', lobby: null });
      return freed();
    };
    expect(await gone(() => {})).toBe(true);
    // The choice after the last card is still the game.
    expect(await gone((drawn) => void (drawn.view.phase = 'choice'))).toBe(true);
    expect(await gone((drawn) => void (drawn.view.phase = 'over'))).toBe(false);
    expect(await gone((drawn) => void (drawn.table.solo = true))).toBe(false);

    // Given up, and the connection went before the answer came.
    const leaving = { ...sample('turn-4') };
    leaving.table = { ...leaving.table, solo: false };
    fake.push({ t: 'castle.view', ...leaving });
    void castle.send({ t: 'castle.leave' });
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    fake.ok();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(false);
    // Given up in the ordinary way.
    fake.push({ t: 'castle.view', ...leaving });
    void castle.send({ t: 'castle.leave' });
    fake.ok();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(false);
    // Another tab had it, and did with it what it wanted.
    fake.push({ t: 'castle.view', ...leaving });
    fake.push({ t: 'castle.superseded' });
    castle.retry();
    await tick();
    fake.ok();
    fake.push({ t: 'castle.lobby', lobby: null });
    expect(freed()).toBe(false);
  });

  it('gives each caller of sample() a copy of its own', () => {
    const one = sample('first');
    one.view.seats[0].gold = 0;
    one.table.players[0].name = 'changed';
    expect(sample('first').view.seats[0].gold).not.toBe(0);
    expect(sample('view-first').table.players[0].name).not.toBe('changed');
    expect(() => sample('nothing')).toThrow('nothing');
  });
});
