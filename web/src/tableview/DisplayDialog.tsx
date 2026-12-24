import { useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { session, ui, isTableView } from './state';
import type { DisplayBoard, DisplayRequest } from '../protocol/generated';
import { displayRequest, DisplayError, publicBoard } from './display';

type Channel = {
  owner: object;
  remote: boolean;
  writer: string;
  url: string;
  queue: DisplayBoard[];
  last: string;
  lastPublic?: DisplayBoard;
  sequence: number;
  sending: boolean;
  final: boolean;
  heartbeat?: number;
};
let channel: Channel | undefined;
let notify: (() => void) | undefined;
let generation = 0;
let opened = false;
let error = '';
function trackerActive() {
  return ui.screen === 'track' || (ui.screen === 'end' && ui.endFrom === 'track');
}
function owner() {
  return trackerActive() ? session.trk : ui.screen === 'game' || ui.screen === 'end' ? session.table : null;
}
function current(): DisplayBoard | undefined {
  if (trackerActive()) {
    if (!session.trk) return undefined;
    // Close the sheet on edit without publishing the mutable correction draft.
    if (session.trk.edit !== null && !session.trk.draft) return channel?.lastPublic;
    return publicBoard(session.trk, ui.sheet === 'trkResults', ui.sheet === 'trkBoard' || ui.sheet === 'board');
  }
  if (session.view && isTableView(session.view) && !session.online && !session.view.online)
    return publicBoard(session.view);
  return undefined;
}
function expire(c: Channel) {
  if (channel !== c) return;
  window.clearInterval(c.heartbeat);
  channel = undefined;
  error = 'Display expired. Create another link to continue.';
  notify?.();
}
// Keep Check in front of Next, even when a slow connection carries several rounds.
async function flush(c: Channel) {
  if (c.sending || !c.writer || !c.queue.length || channel !== c) return;
  c.sending = true;
  try {
    while (c.queue.length && channel === c) {
      const board = c.queue[0];
      await displayRequest({ op: 'update', writer: c.writer, board, sequence: ++c.sequence });
      c.queue.shift();
      if (error) {
        error = '';
        notify?.();
      }
    }
  } catch (e) {
    if (channel !== c) return;
    if (e instanceof DisplayError && e.status === 404) expire(c);
    else {
      error = 'Reconnecting to the display…';
      notify?.();
    }
  } finally {
    c.sending = false;
  }
}
function enqueue(c: Channel, heartbeat = false) {
  if (channel !== c || c.remote) return;
  const b = current();
  if (!b) return;
  const key = JSON.stringify(b);
  if (c.last !== key || (heartbeat && !c.queue.length)) {
    c.last = key;
    c.lastPublic = { ...b };
    delete c.lastPublic.scoreboard;
    c.final = b.phase === 'final';
    const prev = c.queue.at(-1);
    if (c.queue.length > 1 && prev && prev.phase !== 'result' && prev.phase !== 'final') c.queue.pop();
    c.queue.push(b);
  }
  void flush(c);
}
export function releaseDisplay() {
  const c = channel;
  generation++;
  opened = false;
  channel = undefined;
  error = '';
  if (c) {
    window.clearInterval(c.heartbeat);
    if (c.writer && !c.final) void displayRequest({ op: 'revoke', writer: c.writer }).catch(() => {});
  }
  notify?.();
}
// Called after a committed table redraw, never on range-input preview.
export function syncDisplay() {
  const c = channel;
  if (!c) return;
  if (ui.screen === 'end') c.final = true;
  if (c.owner !== owner()) {
    releaseDisplay();
    return;
  }
  if (!c.remote) enqueue(c);
}
export async function shareDisplay() {
  const key = owner();
  if (!key) return;
  opened = true;
  notify?.();
  if (channel) return;
  const remote = !!session.online || !!(session.view && isTableView(session.view) && session.view.online);
  const game = session.table && 'gameId' in session.table ? session.table.gameId : null;
  const board = remote ? null : current();
  const req: DisplayRequest | null =
    remote && typeof game === 'string' ? { op: 'open', game } : board ? { op: 'local', board } : null;
  if (!req) {
    error = 'Sharing is unavailable on this screen.';
    notify?.();
    return;
  }
  const id = ++generation;
  error = '';
  const c: Channel = {
    remote,
    owner: key,
    writer: '',
    url: '',
    last: JSON.stringify(board),
    lastPublic: board ?? undefined,
    sending: false,
    final: board?.phase === 'final',
    queue: [],
    sequence: 0,
  };
  channel = c;
  notify?.();
  try {
    const link = await displayRequest(req);
    if (link.op !== 'opened' || !/^[a-f0-9]{64}$/.test(link.viewer)) throw Error();
    if (generation !== id) {
      void displayRequest({ op: 'revoke', writer: link.writer }).catch(() => {});
      return;
    }
    c.writer = link.writer;
    c.url = location.origin + '/#display/' + link.viewer;
    if (!remote) {
      c.heartbeat = window.setInterval(() => enqueue(c, true), 5000);
      enqueue(c);
    }
  } catch {
    if (generation !== id) return;
    channel = undefined;
    error = 'Could not create a display. Check your connection.';
  }
  notify?.();
}
async function revoke() {
  const c = channel;
  if (!c?.writer) return;
  try {
    await displayRequest({ op: 'revoke', writer: c.writer });
  } catch (e) {
    if (!(e instanceof DisplayError && e.status === 404)) {
      if (channel === c) {
        error = 'Could not revoke the link. Try again.';
        notify?.();
      }
      return;
    }
  }
  if (channel === c) {
    c.writer = '';
    releaseDisplay();
  }
}

export function DisplayDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [, refresh] = useState(0);
  const [copied, setCopied] = useState('');
  useEffect(() => {
    const update = () => {
      refresh((x) => x + 1);
      const el = dialog.current;
      if (opened && !el?.open) {
        setCopied('');
        el?.showModal();
      } else if (!opened && el?.open) el.close();
    };
    notify = update;
    return () => {
      notify = undefined;
    };
  }, []);
  const url = channel?.url;
  return (
    <dialog
      className="display-dialog"
      ref={dialog}
      aria-labelledby="share-heading"
      onClose={() => {
        opened = false;
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
    >
      <div>
        <button className="icon-btn" aria-label="Close" onClick={() => dialog.current?.close()}>
          ×
        </button>
        <h2 id="share-heading">Share display</h2>
        <p>Anyone with the link can watch scores, bids and tricks. They can’t play or see hands.</p>
        {error && <p role="alert">{error}</p>}
        {url ? (
          <>
            <QRCodeSVG value={url} size={210} marginSize={4} title="Scan on another device" />
            <strong>Scan on another device</strong>
            <input aria-label="Display link" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
            <button
              className="btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied('Copied');
                } catch {
                  dialog.current?.querySelector('input')?.select();
                  setCopied('Select and copy above');
                }
              }}
            >
              {copied || 'Copy link'}
            </button>
            <button className="btn ghost" onClick={() => void revoke()}>
              Revoke link
            </button>
            <small>Expires 30 minutes after the game ends</small>
          </>
        ) : error ? (
          <button className="btn" onClick={() => void shareDisplay()}>
            Try again
          </button>
        ) : (
          <p>Creating link…</p>
        )}
      </div>
    </dialog>
  );
}
