/* The castle game's three addresses: its home, its table and its rules. This page owns the
   connection to the game's server (docs/castle-protocol.md): it is opened here, once the player has
   a session, and never before the server has said that the game is switched on (src/gameon/GameOn.tsx
   asks for this page only then).

   The table's address shows whatever the server says the player's seat is: the waiting room, the
   table, or the finish. Without a seat it leads to the home. What each of them draws is a component
   of its own; here is only which one is up. */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useTitle } from '../gameon/Frame';
import type { Go, Who } from '../gameon/Frame';
import type { TableInfo, View } from '../protocol/generated/castle';
import { reloadPage } from '../online/reload';
import { AT } from '../router/addresses';
import type { CastlePage as Page } from '../router/addresses';
import type { CastleClient } from './client';
import { Bar, Home } from './Home';
import { GAME } from './names';
import { Waiting } from './Waiting';

/* ---------- stand-ins, each replaced by the import of the component of the same name ---------- */

/** The table: `import { Table } from './Table'`. */
function Table({ view, onLeave }: { view: View; table: TableInfo; send: CastleClient['send']; onLeave: () => void }) {
  const title = useTitle(`GameOn · ${GAME.name} · The table`);
  return (
    <div className="ch-page">
      <main className="ch-notice">
        <h1 tabIndex={-1} ref={title}>
          The table
        </h1>
        <p>
          Turn {view.turn + 1} of {view.turns}
        </p>
        <button type="button" className="btn ghost" onClick={onLeave}>
          Leave
        </button>
      </main>
    </div>
  );
}

/** The count and the result: `import { Finish } from './Finish'`. */
function Finish({ onLeave }: { view: View; table: TableInfo; send: CastleClient['send']; onLeave: () => void }) {
  const title = useTitle(`GameOn · ${GAME.name} · The finish`);
  return (
    <div className="ch-page">
      <main className="ch-notice">
        <h1 tabIndex={-1} ref={title}>
          The finish
        </h1>
        <button type="button" className="btn ghost" onClick={onLeave}>
          Leave
        </button>
      </main>
    </div>
  );
}

/** The rules and all the cards: `import { Rules } from './Rules'`. `onBack` leads to where they were opened. */
function Rules({ onBack }: { onBack: () => void }) {
  const title = useTitle(`GameOn · ${GAME.name} · Rules and all the cards`);
  return (
    <div className="ch-page">
      <main className="ch-notice">
        <h1 tabIndex={-1} ref={title}>
          Rules and all the cards
        </h1>
        <button type="button" className="btn ghost" onClick={onBack}>
          Back
        </button>
      </main>
    </div>
  );
}

/* ---------- between the pages ---------- */

/**
 * A page in outline while it is not known what it shows. It names nothing: the server may yet say
 * there is no such game.
 */
export function Shapes({ page }: { page: Page }) {
  return (
    <div className={`ch-shapes ch-shapes-${page === 'castleTable' ? 'table' : 'home'}`} role="status">
      <span className="go-sr">Loading</span>
      {[0, 1, 2, 3].map((n) => (
        <span key={n} aria-hidden="true"></span>
      ))}
    </div>
  );
}

/** Something the player has to do before the game goes on here, in the page's place. */
function Notice(props: { title: string; text: string; action: string; onAct: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="ch-page">
      <Bar to={AT.games} label="Games" />
      <main className="ch-notice">
        <div role="alert">
          <h1>{props.title}</h1>
          <p>{props.text}</p>
        </div>
        <button type="button" className="btn" ref={button} onClick={props.onAct}>
          {props.action}
        </button>
      </main>
    </div>
  );
}

export interface CastlePageProps {
  castle: CastleClient;
  who: Who;
  page: Page;
  go: Go;
  /** The Back of a page with one parent, and of one that was opened from several (src/router/router.ts). */
  up: (parent: string) => void;
  back: (fallback: string) => void;
  /** A table's code the player typed on the landing. It is filled in and nobody sits down by it. */
  invite?: string;
  /** The account server did not answer: ask it again who this is. */
  onAgain: () => void;
}

export function CastlePage({ castle, who, page, go, up, back, invite = '', onAgain }: CastlePageProps) {
  const state = useSyncExternalStore(castle.subscribe, castle.getState);
  const meId = who.is === 'player' ? who.me.user.id : null;
  const { link, seated, lobby, view, table } = state;

  // The socket needs the session the frame has made sure of. Another account is another connection:
  // the page around this one has let go of the last one's by now (App.tsx).
  useEffect(() => {
    if (meId) castle.open();
  }, [castle, meId]);

  // The server says there is no seat: nothing is at the table's address, and the home is.
  const standing = page === 'castleTable' && seated === false;
  useEffect(() => {
    if (standing) up(AT.castle);
  }, [standing, up]);

  // The rules are the page's own words: they need nobody's answer.
  if (page === 'castleRules') return <Rules onBack={() => back(AT.castle)} />;
  if (link === 'superseded')
    return (
      <Notice
        title="Playing in another tab"
        text="This player is connected from another tab or device. Only one can play at a time."
        action="Play here"
        onAct={() => castle.retry()}
      />
    );
  if (link === 'unsupported')
    return (
      <Notice
        title="This page is out of date"
        text="It is older than the server. Reload to update."
        action="Reload to update"
        onAct={reloadPage}
      />
    );

  const again = (): void => {
    if (who.is === 'unknown') onAgain();
    else castle.retry();
  };
  if (page === 'castle') return <Home castle={castle} who={who} go={go} invite={invite} onAgain={again} />;
  if (view && table) {
    const home = (): void => go(AT.castle);
    if (view.phase === 'over')
      return (
        <Finish
          view={view}
          table={table}
          send={castle.send}
          onLeave={() => {
            // The game is over and the seat is of no more use. The server says it is gone.
            void castle.send({ t: 'castle.leave' });
            home();
          }}
        />
      );
    // The seat is kept: the home offers the way back to it.
    return <Table view={view} table={table} send={castle.send} onLeave={home} />;
  }
  if (lobby) return <Waiting castle={castle} lobby={lobby} meId={meId} link={link} up={up} />;
  if (who.is === 'unknown' || link === 'offline')
    return (
      <Notice
        title={`${GAME.name} can’t be reached right now.`}
        text="The page keeps trying. If you have a seat, it is kept."
        action="Try again"
        onAct={again}
      />
    );
  return <Shapes page={page} />;
}
