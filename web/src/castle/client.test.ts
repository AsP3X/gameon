/* The Castle Combo connection: hello, one answer per intent, what the server pushed, a dropped
   socket, and the two frames after which the page stays quiet. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Home, Lobby } from '../protocol/generated/castle';
import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, CastleClient } from './client';
import type { CastleResult } from './client';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';

const tick = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => {});

const home: Home = { record: { games: 2, wins: 1, best: 60 }, running: null };
const lobby: Lobby = {
  id: 'l1',
  code: 'QK7M2P',
  host: 'u0',
  seats: 2,
  open: true,
  level: 'normal',
  members: [{ user: 'u0', name: 'Remy', ready: true, bot: false }],
};
const view = () => ({ t: 'castle.view', ...sample('first') });

async function online(): Promise<{ fake: FakeCastle; castle: CastleClient }> {
  const fake = fakeCastle();
  const castle = new CastleClient(fake.transport);
  castle.open();
  await tick();
  return { fake, castle };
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
      home: null,
      lobby: null,
      view: null,
      table: null,
      tables: null,
    });
    castle.open();
    expect(castle.getState().link).toBe('connecting');
    castle.open();
    await tick();
    expect(fake.opened).toBe(1);
    expect(castle.getState().link).toBe('online');
    expect(fake.sent).toEqual([{ t: 'hello', id: 1, protocol: 1 }]);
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
    await tick();
    expect(fake.opened).toBe(2);
    expect(castle.getState().link).toBe('online');
    // The timer it was waiting on is gone, and retry does nothing to a socket that is up.
    castle.retry();
    await tick(BACKOFF_MAX_MS);
    expect(fake.opened).toBe(2);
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
    await tick();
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

  it('drops a table the server no longer seats it at, once a new connection has said all it says', async () => {
    const { fake, castle } = await online();
    fake.push(view());
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    // Its question is answered after everything `hello` brings: no lobby and no view came.
    expect(fake.sent.slice(1)).toEqual([
      { t: 'hello', id: 2, protocol: 1 },
      { t: 'castle.tables', id: 3 },
    ]);
    fake.push({ t: 'ok', re: 2 });
    fake.push({ t: 'castle.home', home });
    expect(castle.getState().view).not.toBeNull();
    fake.push({ t: 'castle.tables', tables: [] });
    fake.ok();
    await tick();
    expect(castle.getState()).toMatchObject({ home, lobby: null, view: null, table: null });
  });

  it('keeps the seat a new connection says it still has', async () => {
    const { fake, castle } = await online();
    fake.push({ t: 'castle.lobby', lobby });
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    fake.push({ t: 'ok', re: 2 });
    fake.push({ t: 'castle.home', home });
    fake.push({ t: 'castle.lobby', lobby });
    fake.ok();
    await tick();
    expect(castle.getState().lobby).toEqual(lobby);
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
