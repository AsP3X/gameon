/* A stand-in for Castle Combo's server in tests: a transport whose socket records what the page
   sends and lets the test push the frames `castle-server` would. The tables come from the samples
   the server's own types write (fixtures/protocol/castle). Only tests import this. */
import type { Transport, Wire } from '../net/socket';
import type { TableInfo, View } from '../protocol/generated/castle';

export interface FakeCastle {
  transport: Transport;
  /** Every frame the page sent, parsed, in order. */
  sent: Record<string, unknown>[];
  /**
   * Push one frame to the page, on the newest socket. `socket` names an earlier one, counted from 0:
   * a frame that was still on its way when the page let that socket go.
   */
  push(frame: unknown, socket?: number): void;
  /** Answer the last frame the page sent with `ok`, or with `err`. */
  ok(): void;
  err(code: string, message: string): void;
  /** Drop the socket, as a lost network would, or with the code of a server that closed it. */
  drop(code?: number): void;
  /** How many sockets were asked for, and how many of them the page shut itself. */
  opened: number;
  closed: number;
  /** While true, a socket asked for is not opened: there is no server. */
  refuse: boolean;
  /** While true, a socket asked for neither opens nor fails: the network swallows everything. */
  hang: boolean;
}

export function fakeCastle(): FakeCastle {
  /** Every socket that was opened, in order, and the one that is up. */
  const wires: Wire[] = [];
  let wire: Wire | null = null;
  const fake: FakeCastle = {
    sent: [],
    opened: 0,
    closed: 0,
    refuse: false,
    hang: false,
    transport: () => {
      fake.opened++;
      if (fake.hang) return new Promise(() => undefined);
      if (fake.refuse) return Promise.reject(new Error('No server'));
      const made: Wire = {
        send: (data) => fake.sent.push(JSON.parse(data) as Record<string, unknown>),
        close: () => {
          fake.closed++;
        },
        onmessage: null,
        onclose: null,
      };
      wire = made;
      wires.push(made);
      return Promise.resolve(made);
    },
    push: (frame, socket) => (socket === undefined ? wire : wires[socket])?.onmessage?.(JSON.stringify(frame)),
    ok: () => fake.push({ t: 'ok', re: fake.sent[fake.sent.length - 1]?.id }),
    err: (code, message) => fake.push({ t: 'err', re: fake.sent[fake.sent.length - 1]?.id, code, message }),
    drop: (code = 1006) => {
      const gone = wire;
      wire = null;
      gone?.onclose?.(code);
    },
  };
  return fake;
}

const SAMPLES = import.meta.glob<{ view: View; table: TableInfo }>('../../../fixtures/protocol/castle/view-*.json', {
  eager: true,
  import: 'default',
});

/**
 * One `castle.view` sample, by the file's name with or without `view-`: `first`, `turn-4`, `over`.
 * You are seat 0. Each call gives a copy of its own, so a test may change it.
 */
export function sample(name: string): { view: View; table: TableInfo } {
  const found = SAMPLES[`../../../fixtures/protocol/castle/view-${name.replace(/^view-/, '')}.json`];
  if (!found) throw new Error(`No sample named ${name}`);
  const { view, table } = structuredClone(found);
  return { view, table };
}
