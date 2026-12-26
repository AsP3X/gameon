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

type Listener = () => void;

export class CastleClient {
  private readonly transport: Transport;
  private readonly listeners = new Set<Listener>();
  private readonly pending = new Map<number, (result: CastleResult) => void>();
  private state: CastleState = { link: 'idle', home: null, lobby: null, view: null, table: null, tables: null };
  private wire: Wire | null = null;
  private attempt = 0;
  private failures = 0;
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** This socket has said where the account sits: a lobby, its end, or a view. */
  private seatTold = false;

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
    this.set({ lobby: null, view: null, table: null });
  }

  /** Send one intent. The promise settles with the server's `ok` or `err`, or `OFFLINE`. */
  send(intent: Intent): Promise<CastleResult> {
    const wire = this.wire;
    if (!wire || this.state.link !== 'online') return Promise.resolve(OFFLINE);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      wire.send(JSON.stringify({ ...intent, id }));
    });
  }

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
        this.seatTold = false;
        wire.onmessage = (data) => {
          if (attempt === this.attempt) this.receive(data);
        };
        wire.onclose = () => {
          if (attempt === this.attempt) this.lost();
        };
        wire.send(JSON.stringify({ t: 'hello', id: this.nextId++, protocol: PROTOCOL }));
        this.set({ link: 'online' });
        if (this.state.lobby || this.state.view) this.checkSeat(attempt);
      },
      () => {
        if (attempt === this.attempt) this.lost();
      },
    );
  }

  /**
   * A table is still shown from before this socket. `hello` is followed by a lobby or a view only
   * while the account is seated, and nothing says that it is not. So something harmless is asked:
   * its answer comes after all that `hello` brings, and with no seat told by then there is none.
   */
  private checkSeat(attempt: number): void {
    void this.send({ t: 'castle.tables' }).then((result) => {
      if (result.ok && !this.seatTold && attempt === this.attempt) this.forget();
    });
  }

  private lost(): void {
    this.wire = null;
    this.settleAll();
    this.set({ link: 'offline' });
    const wait = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.failures++);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, wait);
  }

  private settleAll(): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const resolve of waiting) resolve(OFFLINE);
  }

  private settle(id: number, result: CastleResult): void {
    const resolve = this.pending.get(id);
    this.pending.delete(id);
    resolve?.(result);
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
        this.seatTold = true;
        this.set({ lobby: frame.lobby, view: null, table: null });
        return;
      case 'castle.view':
        this.seatTold = true;
        this.set({ lobby: null, view: frame.view, table: frame.table });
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
