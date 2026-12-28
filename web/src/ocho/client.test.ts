/* The Ocho connection: hello, one answer per intent, what the server pushed, and a dropped socket. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { BACKOFF_BASE_MS, OchoClient, PING_MS, UNANSWERED } from './client';
import type { OchoResult } from './client';
import { aLobby, aView, fakeOcho, theSeats } from './fake';

const tick = (ms = 0): Promise<void> => vi.advanceTimersByTimeAsync(ms).then(() => {});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Ocho connection', () => {
  it('says hello first, and sends an intent with an id and nothing else of its own', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    expect(ocho.getState().link).toBe('idle');
    ocho.open();
    await tick();
    expect(ocho.getState().link).toBe('online');
    expect(fake.sent).toEqual([{ t: 'hello', id: 1 }]);
    const answer = ocho.send({ t: 'ocho.play', card: 11 });
    expect(fake.sent[1]).toEqual({ t: 'ocho.play', card: 11, id: 2 });
    fake.ok();
    expect(await answer).toEqual({ ok: true });
    const refused = ocho.send({ t: 'ocho.draw' });
    fake.err('NOT_YOUR_TURN', 'That move is not legal.');
    expect(await refused).toEqual({ ok: false, code: 'NOT_YOUR_TURN', message: 'That move is not legal.' });
  });

  it('keeps the lobby and the view the server pushed, and a new lobby has no table', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    fake.push({ t: 'ocho.view', view: aView() });
    expect(ocho.getState().lobby?.code).toBe('K7QX2P');
    expect(ocho.getState().view?.handNo).toBe(1);
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ id: 'l2' }) });
    expect(ocho.getState().view).toBeNull();
    ocho.forget();
    expect(ocho.getState().lobby).toBeNull();
  });

  it('knows who sits where from the server, and forgets it with the table', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    const dealt = aLobby({ started: true }, 3, 3);
    fake.push({ t: 'ocho.lobby', lobby: dealt });
    fake.push(theSeats({ 1: 'gone' }, null, 3));
    expect(ocho.getState().seats.map((s) => s.name)).toEqual(['Remy', 'Ana', 'Ben']);
    expect(ocho.getState().seats[1]?.status).toBe('gone');
    // The lobby without the one who left does not move the others up.
    fake.push({ t: 'ocho.lobby', lobby: { ...dealt, members: dealt.members.filter((m) => m.name !== 'Ana') } });
    expect(ocho.getState().seats).toHaveLength(3);
    fake.push({ t: 'ocho.lobby', lobby: { ...dealt, id: 'l2' } });
    expect(ocho.getState().seats).toEqual([]);
    fake.push(theSeats({}, { seat: 1, left: 9000, of: 30_000 }, 3));
    ocho.forget();
    expect(ocho.getState()).toMatchObject({ seats: [], clock: null });
  });

  it('counts what is left of a turn from the moment the server said it', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    const at = performance.now();
    fake.push(theSeats({}, { seat: 1, left: 9000, of: 30_000 }, 3));
    expect(ocho.getState().clock).toEqual({ seat: 1, ends: at + 9000, of: 30_000 });
    // The same wait, sent again a second later. It lands a little beside the first, and is still the same.
    const first = ocho.getState().clock;
    await tick(1000);
    fake.push(theSeats({ 2: 'offline' }, { seat: 1, left: 7960, of: 30_000 }, 3));
    expect(ocho.getState().clock).toBe(first);
    fake.push(theSeats({}, { seat: 1, left: 30_000, of: 30_000 }, 3));
    expect(ocho.getState().clock).toEqual({ seat: 1, ends: at + 31_000, of: 30_000 });
    fake.push(theSeats({}, null, 3));
    expect(ocho.getState().clock).toBeNull();
  });

  it('drops the table when the seat is lost, and says so until the player sits down again', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    fake.push({ t: 'ocho.view', view: aView() });
    fake.push({ t: 'ocho.lost' });
    expect(ocho.getState()).toMatchObject({ lobby: null, view: null, seats: [], lost: true });
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ id: 'l2' }) });
    expect(ocho.getState().lost).toBe(false);
  });

  it('says whether there is a seat once the server has, and not before', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    const pings = (): number => fake.sent.filter((f) => f.t === 'ping').length;
    ocho.open();
    await tick();
    expect(ocho.getState().seated).toBeNull();
    // The answer to `hello` comes before the table does, so it says nothing yet.
    fake.ok();
    expect(ocho.getState().seated).toBeNull();
    expect(pings()).toBe(1);
    fake.ok();
    expect(ocho.getState()).toMatchObject({ seated: false, closed: false });
    fake.push({ t: 'ocho.lobby', lobby: aLobby() });
    expect(ocho.getState().seated).toBe(true);
    // Gone for a moment, and back at the same table.
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    expect(ocho.getState().seated).toBe(true);
    fake.ok();
    fake.push({ t: 'ocho.lobby', lobby: aLobby() });
    fake.ok();
    expect(ocho.getState()).toMatchObject({ seated: true, lobby: { id: 'l1' } });
    // And once more, after which the table is there no more.
    fake.drop();
    await tick(BACKOFF_BASE_MS);
    fake.ok();
    fake.ok();
    expect(ocho.getState()).toMatchObject({ seated: false, closed: true, lobby: null, view: null });
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ id: 'l2' }) });
    expect(ocho.getState()).toMatchObject({ seated: true, closed: false });
    ocho.forget();
    expect(ocho.getState()).toMatchObject({ seated: false, closed: false });
  });

  it('tries again at once when it is asked to, and only while there is no connection', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    ocho.retry();
    await tick();
    expect(fake.opened).toBe(1);
    fake.drop();
    ocho.retry();
    await tick();
    expect(fake.opened).toBe(2);
    expect(ocho.getState().link).toBe('online');
    // The attempt that was already waiting does not come as well.
    await tick(BACKOFF_BASE_MS * 4);
    expect(fake.opened).toBe(2);
  });

  it('keeps the public tables the server listed before its answer, and forgetting a table keeps them', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    expect(ocho.getState().tables).toBeNull();
    ocho.open();
    await tick();
    const anne = { id: 'l7', hostName: 'Anne', players: 4, seated: 1, teams: false, match: 'one' };
    const asked = ocho.send({ t: 'ocho.tables' });
    expect(fake.sent[1]).toEqual({ t: 'ocho.tables', id: 2 });
    fake.push({ t: 'ocho.tables', tables: [anne] });
    fake.push({ t: 'ok', re: 2 });
    expect(await asked).toEqual({ ok: true });
    expect(ocho.getState().tables).toEqual([anne]);
    ocho.forget();
    expect(ocho.getState().tables).toEqual([anne]);
    // An empty list is an answer too.
    fake.push({ t: 'ocho.tables', tables: [] });
    expect(ocho.getState().tables).toEqual([]);
    // Sitting down at a listed table sends its lobby id, and nothing else of the page's own.
    void ocho.send({ t: 'ocho.joinOpen', lobby: 'l7' });
    expect(fake.sent[2]).toEqual({ t: 'ocho.joinOpen', lobby: 'l7', id: 3 });
    void ocho.send({ t: 'ocho.create', players: 4, teams: false, match: 'one', open: true });
    expect(fake.sent[3]).toEqual({ t: 'ocho.create', players: 4, teams: false, match: 'one', open: true, id: 4 });
  });

  it('asks whether the server is still there, and gives up a connection that has gone silent', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    const pings = (): number => fake.sent.filter((f) => f.t === 'ping').length;
    ocho.open();
    await tick();
    fake.push({ t: 'ocho.lobby', lobby: aLobby({ started: true }) });
    await tick(PING_MS);
    expect(pings()).toBe(1);
    // Any frame says that the line is up, an answer to a ping as well as a view.
    fake.ok();
    await tick(PING_MS * 2);
    fake.push({ t: 'ocho.view', view: aView() });
    // Nothing comes any more, and no close either: the network is gone without a word. The page asks twice.
    await tick(PING_MS * UNANSWERED);
    expect(ocho.getState().link).toBe('online');
    expect(pings()).toBe(3 + UNANSWERED);
    await tick(PING_MS);
    expect(ocho.getState().link).toBe('offline');
    expect(fake.closed).toBe(1);
    expect(ocho.getState().view).not.toBeNull();
    await tick(BACKOFF_BASE_MS);
    expect(fake.opened).toBe(2);
    expect(ocho.getState().link).toBe('online');
    // Once closed by the page, nothing asks any more.
    ocho.close();
    const asked = pings();
    await tick(PING_MS * 6);
    expect(pings()).toBe(asked);
    expect(ocho.getState().link).toBe('idle');
  });

  it('answers what was waiting when the socket drops, and connects again with backoff', async () => {
    const fake = fakeOcho();
    const ocho = new OchoClient(fake.transport);
    ocho.open();
    await tick();
    let result: OchoResult | null = null;
    void ocho.send({ t: 'ocho.draw' }).then((r) => (result = r));
    fake.drop();
    await tick();
    expect(result).toEqual({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    expect(ocho.getState().link).toBe('offline');
    expect(await ocho.send({ t: 'ocho.draw' })).toMatchObject({ ok: false, code: 'OFFLINE' });
    expect(fake.opened).toBe(1);
    await tick(BACKOFF_BASE_MS);
    expect(fake.opened).toBe(2);
    expect(ocho.getState().link).toBe('online');
    expect(fake.sent[fake.sent.length - 1]).toMatchObject({ t: 'hello' });
    ocho.close();
    expect(ocho.getState().link).toBe('idle');
  });
});
