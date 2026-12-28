/* The result of a game: the winning screen, and from there every castle and back. What is shown is the
   server's, and "Play again" is asked of it. */
import { useState } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Castles } from './Castles';
import type { CastleClient } from './client';
import { Victory } from './Victory';

export function Result(p: {
  view: View;
  table: TableInfo;
  send: CastleClient['send'];
  /** The player saw the game end just now: the winning screen comes in step by step. */
  live: boolean;
  /** Gives the seat up and goes to the home: the page around this does both. */
  onLeave: () => void;
  /** Somebody plays again already, and the table waits: the way there, instead of asking for it. */
  onWaiting?: () => void;
  /** Nothing can be asked of the server for now. */
  offline?: boolean;
}) {
  const { view, table, send, onLeave, onWaiting, offline = false } = p;
  /** Whose castle is looked at, if any. */
  const [picked, setPicked] = useState<number | null>(null);
  // It comes in once, also when what is behind it says meanwhile that the end has been seen.
  const [live, setLive] = useState(p.live);
  const [asked, setAsked] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const pick = (seat: number): void => {
    setLive(false);
    setPicked(seat);
  };
  const again = async (): Promise<void> => {
    setAsked(true);
    setRefused(null);
    const answer = await send({ t: 'castle.again' });
    // Accepted, the lobby of the next game takes this page's place.
    if (answer.ok) return;
    setAsked(false);
    setRefused(answer.message);
  };

  const actions = (
    <div className="cc-actions">
      {offline ? (
        <p className="cc-refused" role="status">
          Not connected. Trying again…
        </p>
      ) : (
        refused !== null && (
          <p className="cc-refused" role="alert">
            {refused}
          </p>
        )
      )}
      {picked === null ? (
        <button type="button" className="cc-chip" onClick={onLeave}>
          Leave
        </button>
      ) : (
        <button type="button" className="cc-chip" onClick={() => setPicked(null)}>
          Scoreboard
        </button>
      )}
      {onWaiting ? (
        <button type="button" className="cc-again" onClick={onWaiting}>
          To the waiting room
        </button>
      ) : (
        <button type="button" className="cc-again" disabled={asked || offline} onClick={() => void again()}>
          Play again
        </button>
      )}
    </div>
  );

  if (picked === null) return <Victory view={view} table={table} live={live} onPick={pick} actions={actions} />;
  return <Castles view={view} table={table} picked={picked} onPick={pick} actions={actions} />;
}
