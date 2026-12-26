/* The Castle Combo connection: one socket to /castle/v1/ws (docs/castle-protocol.md). It says
   hello, answers every intent with exactly one result, keeps what the server last pushed, and
   reconnects with backoff when the socket drops.

   The page only ever shows what is kept here, and what is kept here is only what the server sent.
   Nothing is decided on this side: an intent goes out, and the next `castle.view` is the answer. */
import type { Transport, Wire } from '../net/socket';
import type { Home, Lobby, OpenTable, TableInfo, View } from '../protocol/generated/castle';
import { parseFrame, PROTOCOL } from './wire';
import type { Intent } from './wire';

/**
 * idle: not asked to connect. connecting: the first attempt. online: open. offline: lost, trying
 * again. superseded: this account plays in another tab, and nothing happens until `retry`.
 * unsupported: the server speaks another protocol, and only a reload helps.
 */
export type CastleLink = 'idle' | 'connecting' | 'online' | 'offline' | 'superseded' | 'unsupported';

export interface CastleState {
  link: CastleLink;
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

const OFFLINE: CastleResult = { ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' };
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 15_000;

/** Before the server has said anything. */
const EMPTY: CastleState = {
  link: 'idle',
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
  resolve: (result: CastleResult) => void;
}

export class CastleClient {
  private readonly transport: Transport;
  private readonly listeners = new Set<Listener>();
  private readonly pending = new Map<number, Pending>();
  private state: CastleState = EMPTY;
  private wire: Wire | null = null;
  private attempt = 0;
  private failures = 0;
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;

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
    if (link !== 'idle' && link !== 'superseded' && link !== 'unsupported') this.set({ link: 'idle' });
  }

  /** The player asks: take the seat back from the other tab, or try a lost connection now. */
  retry(): void {
    if (this.state.link === 'superseded') {
      this.failures = 0;
      this.set({ link: 'connecting' });
      this.connect();
    } else if (this.state.link === 'offline' && this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
      this.connect();
    }
  }

  /** Forget the lobby and the table on this page: the player has left them. Home and list stay. */
  forget(): void {
    this.set({ seated: false, lobby: null, view: null, table: null });
  }

  /**
   * Another account, or none: let go of the socket, which was the last one's, and forget all it
   * said, also after `castle.superseded` or `PROTOCOL_UNSUPPORTED`. `open` connects again.
   */
  reset(): void {
    this.drop();
    this.failures = 0;
    this.set(EMPTY);
  }

  /**
   * Send one intent. The promise settles with the server's `ok` or `err`, or `OFFLINE`. It can be
   * handed on without the client.
   */
  send = (intent: Intent): Promise<CastleResult> => {
    const wire = this.wire;
    if (!wire || this.state.link !== 'online') return Promise.resolve(OFFLINE);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, { sits: SITS.has(intent.t), resolve });
      wire.send(JSON.stringify({ ...intent, id }));
    });
  };

  /** Let go of the socket, of the one on its way and of the wait for the next. */
  private drop(): void {
    this.attempt++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const wire = this.wire;
    this.wire = null;
    this.settleAll();
    wire?.close();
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
        this.failures = 0;
        wire.onmessage = (data) => {
          if (attempt === this.attempt) this.receive(data);
        };
        wire.onclose = () => {
          if (attempt === this.attempt) this.lost();
        };
        wire.send(JSON.stringify({ t: 'hello', id: this.nextId++, protocol: PROTOCOL }));
        this.set({ link: 'online' });
      },
      () => {
        if (attempt === this.attempt) this.lost();
      },
    );
  }

  private lost(): void {
    this.wire = null;
    this.settleAll();
    const wait = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.failures++);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, wait);
    // Said last: whoever hears it may close at once, and that has to end the wait too.
    this.set({ link: 'offline' });
  }

  private settleAll(): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const { resolve } of waiting) resolve(OFFLINE);
  }

  private settle(id: number, result: CastleResult): void {
    const waiting = this.pending.get(id);
    if (!waiting) return;
    this.pending.delete(id);
    // Known before the caller hears of it: the page goes to the table's address next.
    if (result.ok && waiting.sits) this.set({ seated: true });
    waiting.resolve(result);
  }

  /** Stop for good, or until `retry`: the socket is let go and no other is made. */
  private halt(link: 'superseded' | 'unsupported'): void {
    this.drop();
    this.set({ link });
  }

  private receive(data: unknown): void {
    const frame = parseFrame(data);
    if (!frame) return;
    switch (frame.t) {
      case 'ok':
        this.settle(frame.re, { ok: true });
        return;
      case 'err':
        this.settle(frame.re, { ok: false, code: frame.code, message: frame.message });
        // It answers `hello`, which nothing waits for.
        if (frame.code === 'PROTOCOL_UNSUPPORTED') this.halt('unsupported');
        return;
      case 'castle.home':
        this.set({ home: frame.home });
        return;
      case 'castle.lobby':
        // `null` is also how `hello` says there is no seat: a table kept from before goes then.
        this.set({ seated: frame.lobby !== null, lobby: frame.lobby, view: null, table: null });
        return;
      case 'castle.view':
        this.set({ seated: true, lobby: null, view: frame.view, table: frame.table });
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
