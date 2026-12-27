/* The clock of whoever has the move. The server sends its end on its own clock, with the time it was
   there when it sent it (docs/castle-protocol.md): what is left counts down here from the moment the
   view arrived, and is right whatever this device's clock says. It is shown and nothing more: when
   the time is out, the server plays. */
import type { TableInfo } from '../protocol/generated/castle';

export type Deadline = NonNullable<TableInfo['deadline']>;

/** When each one arrived, on this page's clock. */
const came = new WeakMap<Deadline, number>();

/** A table has arrived. A page that draws it later still counts from now. */
export function arrived({ deadline }: TableInfo): void {
  if (deadline && !came.has(deadline)) came.set(deadline, performance.now());
}

/** How long is left, in ms. Never less than none. */
export function leftOf(deadline: Deadline): number {
  const since = came.get(deadline) ?? performance.now();
  came.set(deadline, since);
  return Math.max(0, deadline.at - deadline.now - (performance.now() - since));
}
