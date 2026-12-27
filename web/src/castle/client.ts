/* The Castle Combo connection: one socket to /castle/v1/ws (docs/castle-protocol.md). It says
   hello, answers every intent with exactly one result, keeps what the server last pushed, and
   reconnects with backoff when the socket drops. A socket counts only once the server has answered
   `hello` on it: one that opens and closes again is one more attempt that failed.

   The page only ever shows what is kept here, and what is kept here is only what the server sent.
   Nothing is decided on this side: an intent goes out, and the next `castle.view` is the answer. */
import type { Transport, Wire } from '../net/socket';
import type { Home, Lobby, OpenTable, TableInfo, View } from '../protocol/generated/castle';
import { arrived } from './clock';
import { GAME } from './names';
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
  /** The seat in a waiting room went while the connection was lost. Until the page has `heard` it. */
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
/** The server's close code for a socket that another one took over from. */
const SUPERSEDED = 4001;
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 15_000;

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
};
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

  /** Forget the lobby and the table on this page: the player has left them. Home and list stay. */
  forget(): void {
    this.set({ seated: false, freed: false, lobby: null, view: null, table: null });
  }

  /** The page has taken note that the seat in the waiting room went. */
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
      { link } = this.state;
    if (link === 'superseded' || link === 'unsupported') return Promise.resolve(HALTED[link]);
    if (!wire || link !== 'online') return Promise.resolve(OFFLINE);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, { sits: SITS.has(intent.t), leaves: intent.t === 'castle.leave', resolve });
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
    this.returning = false;
    this.settleAll(answer);
    this.owe();
    wire?.close();
  }

  /** The server owes an answer, or none any more. What it does not answer in time is not a connection. */
  private owe(): void {
    if (this.owed) clearTimeout(this.owed);
    this.owed = this.hello === null && !this.pending.size ? null : setTimeout(() => this.lost(), ANSWER_MS);
  }

  private connect(): void {
    const attempt = ++this.attempt;
    this.transport().then(
      (wire) => {
        if (attempt !== this.attempt) {
          wire.close();
          return;
        }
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
    for (const { resolve } of waiting) resolve(answer);
  }

  private settle(id: number, result: CastleResult): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    this.owe();
    // Known before the caller hears of it: the page goes to the table's address next.
    if (result.ok && waiting.sits) this.set({ seated: true });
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
          freed = !lobby && (this.state.freed || (this.returning && this.state.lobby !== null));
        this.returning = false;
        // `null` is also how `hello` says there is no seat: a table kept from before goes then.
        this.set({ seated: lobby !== null, freed, lobby, view: null, table: null });
        return;
      }
      case 'castle.view':
        this.returning = false;
        arrived(frame.table);
        this.set({
          freed: false,
          seated: true,
          lobby: null,
          view: frame.view,
          table: frame.table,
        });
        return;
      case 'castle.tables':
        this.set({ tables: frame.tables });
        return;
      case 'castle.superseded':
        this.halt('superseded');
        return;
    }
  }
}
