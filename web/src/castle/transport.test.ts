// @vitest-environment jsdom
/* The real socket, with a stand-in for the browser's: one that never opens must not hold up the next. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Wire } from '../net/socket';
import { ANSWER_MS } from './client';
import { castleTransport } from './transport';

class Socket {
  static made: Socket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  send = vi.fn<(data: string) => void>();
  // As a browser does: the close is told of afterwards.
  close = vi.fn(() => void setTimeout(() => this.onclose?.({ code: 1006 })));
  constructor(readonly url: URL) {
    Socket.made.push(this);
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  Socket.made = [];
  vi.stubGlobal('WebSocket', Socket);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('the socket of the page', () => {
  it('is shut when it has not opened in time: a browser opens no other to this server until then', async () => {
    const failed = vi.fn<(reason: unknown) => void>();
    castleTransport().catch(failed);
    const [socket] = Socket.made;
    expect(String(socket?.url)).toMatch(/^ws:.*\/castle\/v1\/ws$/);
    await vi.advanceTimersByTimeAsync(ANSWER_MS - 1);
    expect(socket?.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(socket?.close).toHaveBeenCalledTimes(1);
    expect(failed).toHaveBeenCalledTimes(1);
  });

  it('stays once it is open, and tells how it closed', async () => {
    let wire: Wire | undefined;
    void castleTransport().then((made) => (wire = made));
    const [socket] = Socket.made;
    socket?.onopen?.();
    await vi.advanceTimersByTimeAsync(10 * ANSWER_MS);
    expect(socket?.close).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    const closed = vi.fn<(code: number) => void>();
    if (wire) wire.onclose = closed;
    socket?.onclose?.({ code: 4001 });
    expect(closed.mock.calls).toEqual([[4001]]);
  });
});
