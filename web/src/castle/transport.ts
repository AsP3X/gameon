/* The real Castle Combo socket: this origin's /castle/v1/ws, through the dev proxy in development.
   The upgrade carries the `skt_session` cookie by itself; `castle-server` reads it and issues none of
   its own. */
import type { Transport, Wire } from '../net/socket';
import { ANSWER_MS } from './client';

export const castleTransport: Transport = () => {
  const url = new URL('/castle/v1/ws', location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const socket = new WebSocket(url);
  return new Promise<Wire>((resolve, reject) => {
    const wire: Wire = {
      send: (data) => socket.send(data),
      close: () => socket.close(),
      onmessage: null,
      onclose: null,
    };
    // Where nobody answers, a browser waits for minutes, and lets no other socket to this server be opened
    // in that time.
    const limit = setTimeout(() => socket.close(), ANSWER_MS);
    socket.onopen = () => {
      clearTimeout(limit);
      resolve(wire);
    };
    socket.onmessage = (event) => wire.onmessage?.(event.data);
    socket.onclose = (event) => {
      clearTimeout(limit);
      // Before it opened, this is a failed upgrade: 401 without a session.
      reject(new Error(`The socket closed with code ${event.code}`));
      wire.onclose?.(event.code);
    };
  });
};
