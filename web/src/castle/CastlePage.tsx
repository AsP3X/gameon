/* The castle game's three addresses: its home, its table and its rules. This page owns the
   connection to the game's server (docs/castle-protocol.md): it is opened here, once the player has
   a session, and never before the server has said that the game is switched on (src/gameon/GameOn.tsx
   asks for this page only then).

   The table's address shows whatever the server says the player's seat is: the waiting room, the
   table, or the finish. Without a seat it leads to the home. What each of them draws is a component
   of its own; here is only which one is up. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Go, Who } from '../gameon/Frame';
import { reloadPage } from '../online/reload';
import { AT } from '../router/addresses';
import type { CastlePage as Page } from '../router/addresses';
import type { View } from '../protocol/generated/castle';
import type { CastleClient, CastleState } from './client';
import { Finish, useEnding } from './Finish';
import { Bar, Home } from './Home';
import { GAME } from './names';
import { Rules } from './Rules';
import { CastleSounds } from './sounds';
import { Cover, HALT, useAwake, useWhoAgain } from './States';
import type { Note } from './States';
import { Table } from './Table';
import { Waiting } from './Waiting';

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
export function Notice(props: { title: string; text: string; action: string; onAct: () => void }) {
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

/** What there is to say at the home, until there is another seat or the player goes to another page. */
function useNote(castle: CastleClient, { freed, seated }: CastleState, who: Who): Note | null {
  const [note, setNote] = useState<Note | null>(null),
    me = who.is === 'player' ? who.me : null,
    [last, setLast] = useState(me),
    [sat, setSat] = useState(seated);
  if (me && me !== last) {
    // Nobody signs out on these pages: another player here is the guest the account server made when it
    // was asked again and knew nobody (useWhoAgain).
    if (last && last.user.id !== me.user.id && me.guest) setNote(last.guest ? 'guestEnded' : 'signedOut');
    setLast(me);
  }
  if (freed && note !== 'freed') setNote('freed');
  // Another seat, that is: the last player's is still there when the page hears of the new one.
  if (seated !== sat) {
    setSat(seated);
    if (seated) setNote(null);
  }
  // It is this page's to say from here on.
  useEffect(() => {
    if (freed) castle.heard();
  }, [castle, freed]);
  return note;
}

/** The table's sounds. Where the table is not up, only the bell for your turn is heard. */
function useSounds(view: View | null, up: boolean): void {
  const [away] = useState({ up }),
    [before] = useState(view),
    [sounds] = useState(() => new CastleSounds(undefined, () => document.hidden || !away.up));
  useEffect(() => {
    away.up = up;
  }, [away, up]);
  useEffect(() => {
    if (view && view === before) sounds.known(view);
    else if (view) sounds.view(view);
  }, [sounds, before, view]);
  useEffect(() => () => sounds.reset(), [sounds]);
}

export interface CastlePageProps {
  castle: CastleClient;
  who: Who;
  page: Page;
  go: Go;
  /** The Back of a page with one parent, and of one that was opened from several (src/router/router.ts). */
  up: (parent: string) => void;
  back: (fallback: string) => void;
  /**
   * A table's code the player typed on the landing. It is filled in and nobody sits down by it.
   * Empty when they asked for a table of their own to open, and null when they asked for neither.
   */
  invite?: string | null;
  /** The account server did not answer: ask it again who this is. */
  onAgain: () => void;
}

export function CastlePage({ castle, who, page, go, up, back, invite = null, onAgain }: CastlePageProps) {
  const state = useSyncExternalStore(castle.subscribe, castle.getState);
  const meId = who.is === 'player' ? who.me.user.id : null;
  const { link, seated, lobby, view } = state;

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

  useWhoAgain(state, onAgain);
  useAwake(castle);
  const note = useNote(castle, state, who);
  const ending = useEnding(state, page === 'castleTable');
  useSounds(view, page === 'castleTable');

  // The rules are the page's own words: they need nobody's answer.
  if (page === 'castleRules') return <Rules onBack={() => back(AT.castle)} me={who.is === 'player' ? who.me : null} />;

  const halted = link === 'superseded' || link === 'unsupported',
    atTable = page === 'castleTable' && (ending ?? (view && state.table && { view, table: state.table }));
  if (halted && !atTable)
    return <Notice {...HALT[link]} onAct={link === 'unsupported' ? reloadPage : () => castle.retry()} />;

  const again = (): void => {
    if (who.is === 'unknown') onAgain();
    else castle.retry();
  };
  if (page === 'castle') return <Home castle={castle} who={who} go={go} invite={invite} onAgain={again} note={note} />;
  if (atTable) {
    const home = (): void => go(AT.castle);
    if (ending)
      return (
        <>
          {/* A box that only takes the input off what it holds. The result is whole without a connection. */}
          <div className="ct-behind" inert={halted}>
            <Finish
              {...ending}
              send={castle.send}
              offline={link === 'offline' || link === 'connecting'}
              onLeave={() => {
                // The game is over and the seat is of no more use. The server says it is gone.
                void castle.send({ t: 'castle.leave' });
                home();
              }}
            />
          </div>
          {halted && <Cover castle={castle} state={state} solo={atTable.table.solo} />}
        </>
      );
    const covered = link !== 'online';
    return (
      <>
        <Table
          view={atTable.view}
          table={atTable.table}
          send={castle.send}
          own={state.own}
          // The seat is kept: the home offers the way back to it.
          onLeave={home}
          onRules={() => go(AT.castleRules)}
          covered={covered}
        />
        {covered && <Cover castle={castle} state={state} solo={atTable.table.solo} />}
      </>
    );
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
