/* The Castle Combo connection: one socket to /castle/v1/ws (docs/castle-protocol.md). It says
   hello, answers every intent with exactly one result, keeps what the server last pushed, and
   reconnects with backoff when the socket drops. A socket counts only once the server has answered
   `hello` on it: one that opens and closes again is one more attempt that failed.

   The page only ever shows what is kept here, and what is kept here is only what the server sent.
   Nothing is decided on this side: an intent goes out, and the next `castle.view` is the answer. */
import type { Transport, Wire } from '../net/socket';
import type { Home, Lobby, OpenTable, TableInfo, View } from '../protocol/generated/castle';
import { arrived, leftOf } from './clock';
import { GAME } from './names';
import { accepted, cutOff, following, NOTHING, refused, sending, waitsFor } from './own';
import type { Own, Seen } from './own';
import { parseFrame, PROTOCOL } from './wire';
import type { Intent } from './wire';

/**
 * idle: not asked to connect. connecting: the first attempt. online: greeted. offline: lost, trying
 * again. superseded: this account plays in another tab, and nothing happens until `retry`.
 * unsupported: the server speaks another protocol, and only a reload helps.
 */
export type CastleLink = 'idle' | 'connecting' | 'online' | 'offline' | 'superseded' | 'unsupported';

export interface CastleState {
  link: CastleLink;
  /** How many attempts in a row have failed. A browser is not told why: it may be signed out. */
  failed: number;
  /** The seat, in a waiting room or at a game with others, went while the connection was lost. Until the page
      has `heard` it. */
  freed: boolean;
  /**
   * Whether this account has a seat: null until the server has said. True also in the moment between
   * the `ok` of an intent that takes a seat and the lobby or the view that follows it.
   */
  seated: boolean | null;
  home: Home | null;
  /** The waiting room. Never set together with `view`. */
  lobby: Lobby | null;
  /** The game as this seat sees it. Set together with `table`. */
  view: View | null;
  table: TableInfo | null;
  /** The open tables the server last listed. Null until it has listed them once. */
  tables: OpenTable[] | null;
  /** What became of your own moves in this game. */
  own: Own;
}

/** `OFFLINE` is this client's own: there was no socket to send on, or it closed before the answer. */
export type CastleResult = { ok: true } | { ok: false; code: string; message: string };

const offline = (message: string): CastleResult => ({ ok: false, code: 'OFFLINE', message });
/** Nothing is tried again after the last two: the player has to do something first. */
const OFFLINE = offline('Not connected. Trying again…'),
  HALTED = {
    superseded: offline(`${GAME.name} is open in another tab or on another device.`),
    unsupported: offline('This page is out of date. Reload it to go on.'),
  };
/** How long the server may owe an answer. A network can go without the browser noticing for minutes. */
export const ANSWER_MS = 10_000;
/** How long after its time a view may still be on its way before the page asks whether anybody is there. */
export const LATE_MS = 3000;
/** How long the server takes at most to move for a bot, or for somebody who is away. */
const SERVER_MS = 1500;
/** While a view is overdue the page asks again, now and then, and never more often than this for any reason. */
const ASK_EVERY_MS = 15_000,
  ASK_REST_MS = 2000;
/** When the next view has to be there. Null while the game waits for a player who has no clock, or is over. */
function dueIn({ view, table }: Seen): number | null {
  if (view.phase === 'over') return null;
  if (table.deadline) return leftOf(table.deadline);
  // With the leftover gold you can be one of several, and the bots among them are still to come.
  const you = waitsFor(view, view.you) && (view.leftover?.seats.length ?? 1) === 1;
  return table.solo && you ? null : SERVER_MS;
}
/** The server's close code for a socket that another one took over from. */
const SUPERSEDED = 4001;
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 15_000;

/** Whether somebody who sat there wonders where it went: a waiting room, or a game with others that is still on. */
const missed = ({ lobby, view, table }: CastleState): boolean =>
  lobby !== null || (view !== null && view.phase !== 'over' && table !== null && !table.solo);

/** Before the server has said anything. */
const EMPTY: CastleState = {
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
/** The moves of the game. */
const MOVES: ReadonlySet<Intent['t']> = new Set<Intent['t']>([
  'castle.key',
  'castle.take',
  'castle.choose',
  'castle.unlock',
  'castle.endTurn',
  'castle.stow',
]);
/** The intents that take a seat when they are accepted. */
const SITS: ReadonlySet<Intent['t']> = new Set<Intent['t']>([
  'castle.solo',
  'castle.open',
  'castle.join',
  'castle.joinOpen',
]);

type Listener = () => void;
interface Pending {
  sits: boolean;
  leaves: boolean;
  /** For a move, the moment of the game it was sent from (own.ts). */
  move: string | null;
  resolve: (result: CastleResult) => void;
}

export class CastleClient {
  private readonly transport: Transport;
  private readonly listeners = new Set<Listener>();
  private readonly pending = new Map<number, Pending>();
  private state: CastleState = EMPTY;
  private wire: Wire | null = null;
  private attempt = 0;
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The `hello` that has no answer yet, by its id. */
  private hello: number | null = null;
  private owed: ReturnType<typeof setTimeout> | null = null;
  /** A socket was asked for and has neither opened nor failed. */
  private reaching = false;
  /** Runs until a view is overdue, and when the page last asked whether anybody is there. */
  private overdue: ReturnType<typeof setTimeout> | null = null;
  private asked = -Infinity;
  /** The next word about the seat answers a `hello` that followed on a lost connection. */
  private returning = false;

  constructor(transport: Transport) {
    this.transport = transport;
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getState = (): CastleState => this.state;

  private set(change: Partial<CastleState>): void {
    this.state = { ...this.state, ...change };
    for (const fn of this.listeners) fn();
  }

  /**
   * Connect, and stay connected until `close`. Does nothing while a socket is up or on its way, nor
   * after `castle.superseded` (that takes `retry`) or `PROTOCOL_UNSUPPORTED`.
   */
  open(): void {
    if (this.state.link !== 'idle') return;
    this.set({ link: 'connecting' });
    this.connect();
  }

  /** Drop the socket and stop trying. What the server last said is kept. */
  close(): void {
    this.drop();
    const { link } = this.state;
    // These two outlive the page that was up: opening again must not take the seat back by itself.
    if (link !== 'idle' && link !== 'superseded' && link !== 'unsupported') this.set({ link: 'idle', failed: 0 });
  }

  /** The player asks: take the seat back from the other tab, or try a lost connection now. */
  retry(): void {
    if (this.state.link === 'superseded') {
      this.set({ link: 'connecting', failed: 0 });
      this.connect();
    } else if (this.state.link === 'offline' && this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      this.connect();
    }
  }

  /**
   * Whether anybody is still there: after a sleep, or in another network, a socket can be dead without a
   * word. This asks for something that changes nothing, and `owe` sees to it that it is answered.
   */
  check(): void {
    const now = performance.now();
    // An answer that is owed tells as much.
    if (this.state.link !== 'online' || this.owed || now - this.asked < ASK_REST_MS) return;
    this.asked = now;
    void this.send({ t: 'castle.tables' });
  }

  /** From now on the page waits for a view, or for none. */
  private expect(seen: Seen | null): void {
    if (this.overdue) clearTimeout(this.overdue);
    const due = seen && dueIn(seen),
      ask = (): void => {
        this.check();
        this.overdue = setTimeout(ask, ASK_EVERY_MS);
      };
    this.overdue = due === null ? null : setTimeout(ask, due + LATE_MS);
  }

  /** Forget the lobby and the table on this page: the player has left them. Home and list stay. */
  forget(): void {
    this.expect(null);
    this.set({ seated: false, freed: false, lobby: null, view: null, table: null, own: NOTHING });
  }

  /** The page has taken note that the seat went. */
  heard(): void {
    if (this.state.freed) this.set({ freed: false });
  }

  /**
   * Another account, or none: let go of the socket, which was the last one's, and forget all it
   * said, also after `castle.superseded` or `PROTOCOL_UNSUPPORTED`. `open` connects again.
   */
  reset(): void {
    this.drop();
    this.set(EMPTY);
  }

  /**
   * Send one intent. The promise settles with the server's `ok` or `err`, or `OFFLINE`. It can be
   * handed on without the client.
   */
  send = (intent: Intent): Promise<CastleResult> => {
    const wire = this.wire,
      { link, view, own } = this.state;
    if (link === 'superseded' || link === 'unsupported') return Promise.resolve(HALTED[link]);
    if (!wire || link !== 'online') return Promise.resolve(OFFLINE);
    const id = this.nextId++,
      next = view && MOVES.has(intent.t) ? sending(own, view) : null;
    if (next) this.set({ own: next });
    return new Promise((resolve) => {
      this.pending.set(id, {
        sits: SITS.has(intent.t),
        leaves: intent.t === 'castle.leave',
        move: next && next.sent,
        resolve,
      });
      if (!this.owed) this.owe();
      wire.send(JSON.stringify({ ...intent, id }));
    });
  };

  /** Let go of the socket, of the one on its way and of the wait for the next. */
  private drop(answer = OFFLINE): void {
    this.attempt++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const wire = this.wire;
    this.wire = null;
    this.hello = null;
    this.reaching = false;
    this.returning = false;
    this.expect(null);
    this.settleAll(answer);
    this.owe();
    wire?.close();
  }

  /** A socket or an answer is owed, or none any more. What does not come in time is not a connection. */
  private owe(): void {
    if (this.owed) clearTimeout(this.owed);
    const waits = this.reaching || this.hello !== null || this.pending.size > 0;
    this.owed = waits ? setTimeout(() => this.lost(), ANSWER_MS) : null;
  }

  private connect(): void {
    const attempt = ++this.attempt;
    this.reaching = true;
    this.owe();
    this.transport().then(
      (wire) => {
        if (attempt !== this.attempt) {
          wire.close();
          return;
        }
        this.reaching = false;
        this.wire = wire;
        wire.onmessage = (data) => {
          if (attempt === this.attempt) this.receive(data);
        };
        wire.onclose = (code) => {
          if (attempt !== this.attempt) return;
          this.wire = null;
          if (code === SUPERSEDED) this.halt('superseded');
          else this.lost();
        };
        this.hello = this.nextId++;
        this.owe();
        wire.send(JSON.stringify({ t: 'hello', id: this.hello, protocol: PROTOCOL }));
      },
      () => {
        if (attempt === this.attempt) this.lost();
      },
    );
  }

  /** The server has answered `hello`: this is a connection. */
  private greeted(): void {
    if (this.hello === null) return;
    this.hello = null;
    this.owe();
    this.set({ link: 'online', failed: 0 });
  }

  private lost(): void {
    // A seat that was being given up is not one that went by itself.
    const returning =
      this.returning || (this.state.link === 'online' && ![...this.pending.values()].some(({ leaves }) => leaves));
    this.drop();
    this.returning = returning;
    const { failed } = this.state;
    this.timer = setTimeout(
      () => {
        this.timer = null;
        this.connect();
      },
      Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** failed),
    );
    // Said last: whoever hears it may close at once, and that has to end the wait too.
    this.set({ link: 'offline', failed: failed + 1 });
  }

  private settleAll(answer: CastleResult): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const { move, resolve } of waiting) {
      // Whoever let go of the socket says so to the page next, and this with it.
      if (move !== null) this.state = { ...this.state, own: cutOff(this.state.own, move) };
      resolve(answer);
    }
  }

  private settle(id: number, result: CastleResult): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    this.owe();
    // Known before the caller hears of it: the page goes to the table's address next.
    if (result.ok && waiting.sits) this.set({ seated: true });
    if (waiting.move !== null) this.set({ own: (result.ok ? accepted : refused)(this.state.own, waiting.move) });
    waiting.resolve(result);
  }

  /** Stop for good, or until `retry`: the socket is let go and no other is made. */
  private halt(link: 'superseded' | 'unsupported'): void {
    this.drop(HALTED[link]);
    this.set({ link, failed: 0 });
  }

  private receive(data: unknown): void {
    const frame = parseFrame(data);
    if (!frame) return;
    if (frame.t === 'err' && frame.code === 'PROTOCOL_UNSUPPORTED') return this.halt('unsupported');
    // A `hello` that is refused, as by a server whose database fails, is a connection that did not come up.
    if (frame.t === 'err' && frame.re === this.hello) return this.lost();
    // Whatever else the server says, it says after the `ok` to `hello`.
    if (frame.t !== 'err' && frame.t !== 'castle.superseded') this.greeted();
    switch (frame.t) {
      case 'ok':
        this.settle(frame.re, { ok: true });
        return;
      case 'err':
        this.settle(frame.re, { ok: false, code: frame.code, message: frame.message });
        return;
      case 'castle.home':
        this.set({ home: frame.home });
        return;
      case 'castle.lobby': {
        const { lobby } = frame,
          freed = !lobby && (this.state.freed || (this.returning && missed(this.state)));
        this.returning = false;
        this.expect(null);
        // `null` is also how `hello` says there is no seat: a table kept from before goes then.
        this.set({ seated: lobby !== null, freed, lobby, view: null, table: null, own: NOTHING });
        return;
      }
      case 'castle.view': {
        const { view, table, own } = this.state;
        this.returning = false;
        arrived(frame.table);
        this.expect(frame);
        this.set({
          freed: false,
          seated: true,
          lobby: null,
          view: frame.view,
          table: frame.table,
          own: following(own, view && table && { view, table }, frame),
        });
        return;
      }
      case 'castle.tables':
        this.set({ tables: frame.tables });
        return;
      case 'castle.superseded':
        this.halt('superseded');
        return;
    }
  }
}
