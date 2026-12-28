/* The Ocho connection: one socket to /ocho/v1/ws (docs/ocho-protocol.md). It says hello, answers
   every intent with exactly one result, keeps the last lobby and the last per-seat view the server
   pushed, and reconnects with backoff when the socket drops.

   The page only ever shows what is kept here, and what is kept here is only what the server sent.
   Nothing is decided on this side: an intent goes out, and the next `ocho.view` is the answer. */
import type { Transport, Wire } from '../net/socket';
import { parseFrame } from './wire';
import type { Clock, Intent, Lobby, OpenTable, SeatInfo, View } from './wire';

/** idle: not asked to connect. connecting: the first attempt. online: open. offline: lost, trying again. */
export type OchoLink = 'idle' | 'connecting' | 'online' | 'offline';

/** Whom the table waits for, and until when on this page's own clock (`performance.now`). */
export interface RunningClock {
  seat: number;
  ends: number;
  /** The whole wait, in ms. */
  of: number;
}

export interface OchoState {
  link: OchoLink;
  lobby: Lobby | null;
  view: View | null;
  /** Who sits where, and whether they are there. Empty before the first hand. Who has left keeps their name. */
  seats: SeatInfo[];
  clock: RunningClock | null;
  /** The player missed two turns without a connection, and the seat is gone. Until they sit down again. */
  lost: boolean;
  /** The table the player sat at was closed while there was no connection. Until they sit down again. */
  closed: boolean;
  /** The public tables the server last listed. Null until it has listed them once. */
  tables: OpenTable[] | null;
  /** Whether this account has a seat. Null until the server has said so. */
  seated: boolean | null;
}

/** `OFFLINE` is this client's own: there was no socket to send on, or it closed before the answer. */
export type OchoResult = { ok: true } | { ok: false; code: string; message: string };

const OFFLINE: OchoResult = { ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' };
export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 15_000;
/** The page asks this often whether the server is still there, as Skull King's does. */
export const PING_MS = 15_000;
/** So many questions in a row without a sign of life: the connection is gone, and nobody told the page. */
export const UNANSWERED = 2;
/** How far the ends of one wait may lie apart when it is told again. */
const SAME_MS = 1000;

/** What a page without a table knows of one. */
const NO_TABLE = { lobby: null, view: null, seats: [], clock: null };

type Listener = () => void;

export class OchoClient {
  private readonly transport: Transport;
  private readonly listeners = new Set<Listener>();
  private readonly pending = new Map<number, (result: OchoResult) => void>();
  private state: OchoState = { link: 'idle', ...NO_TABLE, lost: false, closed: false, tables: null, seated: null };
  private wire: Wire | null = null;
  private attempt = 0;
  private failures = 0;
  private nextId = 1;
  private again: ReturnType<typeof setTimeout> | null = null;
  private asking: ReturnType<typeof setInterval> | null = null;
  /** How often the page has asked since it last heard anything. They are counted, not timed: a page in the
      background asks late, and is not cut off for that. */
  private asked = 0;
  /** The questions that find out whether there is a seat: `hello`, and the one after it. */
  private greeting: { hello: number; after: number | null } | null = null;

  constructor(transport: Transport) {
    this.transport = transport;
  }

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  getState = (): OchoState => this.state;

  private set(change: Partial<OchoState>): void {
    this.state = { ...this.state, ...change };
    for (const fn of this.listeners) fn();
  }

  /** Connect, and stay connected until `close`. Does nothing while a socket is up or on its way. */
  open(): void {
    if (this.state.link !== 'idle') return;
    this.set({ link: 'connecting' });
    this.connect();
  }

  /** Try again now instead of at the end of the wait. Does nothing while there is a connection. */
  retry(): void {
    if (this.state.link !== 'offline') return;
    if (this.again) clearTimeout(this.again);
    this.again = null;
    this.connect();
  }

  /** Drop the socket and stop trying. What the server last said is kept. */
  close(): void {
    this.attempt++;
    if (this.again) clearTimeout(this.again);
    this.again = null;
    const wire = this.wire;
    this.wire = null;
    this.stopAsking();
    this.settleAll();
    wire?.close();
    if (this.state.link !== 'idle') this.set({ link: 'idle' });
  }

  /** Forget the lobby and the table on this page: the player has left them. The public list stays. */
  forget(): void {
    this.set({ ...NO_TABLE, seated: false });
  }

  /** Send one intent. The promise settles with the server's `ok` or `err`, or `OFFLINE`. */
  send(intent: Intent): Promise<OchoResult> {
    const wire = this.wire;
    if (!wire || this.state.link !== 'online') return Promise.resolve(OFFLINE);
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      wire.send(JSON.stringify({ ...intent, id }));
    });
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
          if (attempt !== this.attempt) return;
          this.asked = 0;
          this.receive(data);
        };
        wire.onclose = () => {
          if (attempt === this.attempt) this.lost();
        };
        this.greeting = { hello: this.nextId, after: null };
        wire.send(JSON.stringify({ t: 'hello', id: this.nextId++ }));
        this.asking = setInterval(() => this.ask(), PING_MS);
        this.set({ link: 'online' });
      },
      () => {
        if (attempt === this.attempt) this.lost();
      },
    );
  }

  /** A network can go without a word: then the socket stays open, and nothing comes. */
  private ask(): void {
    const wire = this.wire;
    if (!wire) return;
    if (this.asked >= UNANSWERED) {
      // What this socket still says is not listened to any more.
      this.attempt++;
      this.lost();
      wire.close();
      return;
    }
    this.asked++;
    wire.send(JSON.stringify({ t: 'ping', id: this.nextId++ }));
  }

  private stopAsking(): void {
    if (this.asking) clearInterval(this.asking);
    this.asking = null;
    this.asked = 0;
  }

  private lost(): void {
    this.wire = null;
    this.stopAsking();
    this.settleAll();
    this.set({ link: 'offline' });
    const wait = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** this.failures++);
    this.again = setTimeout(() => {
      this.again = null;
      this.connect();
    }, wait);
  }

  private settleAll(): void {
    const waiting = [...this.pending.values()];
    this.pending.clear();
    for (const resolve of waiting) resolve(OFFLINE);
  }

  /** The same wait can be told twice, a little apart: the clock that runs already runs on. */
  private clockOf(clock: Clock | null): RunningClock | null {
    if (!clock) return null;
    const ends = performance.now() + clock.left,
      was = this.state.clock;
    if (was && was.seat === clock.seat && was.of === clock.of && Math.abs(was.ends - ends) < SAME_MS) return was;
    return { seat: clock.seat, ends, of: clock.of };
  }

  /**
   * The server answers `hello` and sends the table the player sits at after that. It says nothing when there
   * is none. But it answers in order: what has not come before the answer to the next question does not come.
   */
  private greet(re: number): void {
    const greeting = this.greeting;
    if (!greeting) return;
    if (re === greeting.hello) {
      greeting.after = this.nextId++;
      this.wire?.send(JSON.stringify({ t: 'ping', id: greeting.after }));
    } else if (re === greeting.after) {
      this.greeting = null;
      this.set({ ...NO_TABLE, closed: this.state.closed || this.state.seated === true, seated: false });
    }
  }

  private receive(data: unknown): void {
    const frame = parseFrame(data);
    if (!frame) return;
    switch (frame.t) {
      case 'ok':
      case 'err': {
        this.greet(frame.re);
        const resolve = this.pending.get(frame.re);
        if (!resolve) return;
        this.pending.delete(frame.re);
        resolve(frame.t === 'ok' ? { ok: true } : { ok: false, code: frame.code, message: frame.message });
        return;
      }
      case 'ocho.lobby':
        this.greeting = null;
        // A lobby that has not dealt has no table, and what is known of another one is not this one's.
        this.set({
          ...((!frame.lobby.started || this.state.lobby?.id !== frame.lobby.id) && NO_TABLE),
          lobby: frame.lobby,
          lost: false,
          closed: false,
          seated: true,
        });
        return;
      case 'ocho.tables':
        this.set({ tables: frame.tables });
        return;
      case 'ocho.seats':
        this.set({ seats: frame.seats, clock: this.clockOf(frame.clock) });
        return;
      case 'ocho.lost':
        this.greeting = null;
        this.set({ ...NO_TABLE, lost: true, seated: false });
        return;
      case 'ocho.view':
        this.set({ view: frame.view });
        return;
    }
  }
}
