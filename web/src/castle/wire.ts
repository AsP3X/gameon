/* Castle Combo's wire (docs/castle-protocol.md). The types are generated from `castle-server`'s
   own: nothing is declared here a second time.

   The page ignores a frame whose `t` it doesn't know. The server is the authority on what is inside
   one, so nothing beyond what tells the frames apart is checked, as in src/net/messages.ts. */
import type { ClientFrame, ServerFrame } from '../protocol/generated/castle';

export type { ServerFrame };

/** The integer in `hello`. A server that does not speak it answers `PROTOCOL_UNSUPPORTED`. */
export const PROTOCOL = 1;

/** A frame to the server before it is given its `id`. `hello` is the connection's own to send. */
export type Intent = ClientFrame extends infer F
  ? F extends { t: 'hello' }
    ? never
    : F extends { id: number }
      ? Omit<F, 'id'>
      : never
  : never;

const SERVER_FRAMES: Record<ServerFrame['t'], true> = {
  ok: true,
  err: true,
  'castle.home': true,
  'castle.lobby': true,
  'castle.tables': true,
  'castle.view': true,
  'castle.superseded': true,
};

/** One text frame from the server, or null when it is not one the page knows. */
export function parseFrame(data: unknown): ServerFrame | null {
  if (typeof data !== 'string') return null;
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || !('t' in raw)) return null;
  const t = raw.t;
  if (typeof t !== 'string' || !Object.hasOwn(SERVER_FRAMES, t)) return null;
  if ((t === 'ok' || t === 'err') && !('re' in raw && typeof raw.re === 'number')) return null;
  return raw as ServerFrame;
}
