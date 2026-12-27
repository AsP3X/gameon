/* What there is of the castle game before its code (code.ts) and its server's first word are here: a page
   in outline, as the frames `Castle-Loading` and `Castle-Phone-Loading` draw the table's, the notice that
   stands in a page's place, and the bar that all of the game's pages have. Their styles are in
   castle-loading.css, which every visitor has, and nothing here needs those that are loaded later. */
import { useEffect, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link, useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { Me } from '../protocol/generated';
import { AT } from '../router/addresses';
import type { CastlePage } from '../router/addresses';
import { LegacyIcon, Player } from '../skullking/parts';
import { prefs } from '../tableview/state';
import { useSizes } from './measures';
import { GAME } from './names';

/* ---------- the bar ---------- */

/** The bar of the game's pages: the way back, the sound settings, the player. */
export function Bar({ to, label, onBack, me }: { to: string; label: string; onBack?: () => void; me?: Me | null }) {
  return (
    <header className="cl-bar">
      <Link to={to} className="go-text-link cl-back" onFollow={onBack}>
        <Icon name="chevronLeft" />
        {label}
      </Link>
      <div className="cl-bar-right">
        {/* The sound settings are one of the renderer's sheets: `data-act` is how it is asked for one. */}
        <button type="button" className="icon-btn cl-sound" data-act="soundSheet" aria-label="Sound settings">
          <LegacyIcon icon={prefs.muted ? 'mute' : 'sound'} />
        </button>
        {me && <Player me={me} />}
      </div>
    </header>
  );
}

/**
 * What the tab says. The game's name is in it only when it is `known` that there is such a game: until the
 * server has said so, it says `otherwise`.
 */
const tab = (known: boolean, otherwise: string): string => `GameOn · ${known ? GAME.name : otherwise}`;

/* ---------- something to do first ---------- */

/** What is said when the game can't be reached, whether that is its server or its code. */
export const UNREACHED = {
  title: `${GAME.name} can’t be reached right now.`,
  text: 'The page keeps trying. If you have a seat, it is kept.',
  action: 'Try again',
};

/** Something the player has to do before the game goes on here, in the page's place. */
export function Notice(props: { title: string; text: string; action: string; onAct: () => void; known?: boolean }) {
  useTitle(tab(props.known ?? true, 'Not connected'));
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="cl-page">
      <Bar to={AT.games} label="Games" />
      <main className="cl-notice">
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

/* ---------- a page in outline ---------- */

const some = (n: number, one?: ReactNode): ReactNode[] => Array.from({ length: n }, (_, i) => <i key={i}>{one}</i>);

/** How many sit at the table is not known yet: as many as most often do. */
const SEATS = 4;

/**
 * The table's own shapes, where the table will have them: its sizes are the table's (measures.ts), so
 * nothing moves when it comes. Always on its dark ground.
 */
function TableShapes() {
  const sizes = useSizes(SEATS),
    { wide, tight } = sizes;
  const pile = <i className="cl-pile" />,
    rows = (
      <div key="rows" className="cl-rows">
        {tight ? (
          <div className="cl-line-far">{some(3)}</div>
        ) : (
          <>
            <div className="cl-head">{some(1)}</div>
            <div className="cl-line cl-far">
              <div>{pile}</div>
              {some(3)}
            </div>
          </>
        )}
        <div className="cl-head">{some(1)}</div>
        <div className="cl-line">
          <div>
            <i className="cl-messenger" />
            {pile}
          </div>
          {some(3)}
        </div>
        <i className="cl-under" />
      </div>
    ),
    foot = (
      <div key="foot" className="cl-foot">
        {some(2)}
      </div>
    ),
    castle = (
      <div key="castle" className="cl-castle">
        <div className="cl-head">{some(2)}</div>
        {wide && <div className="cl-held">{some(3)}</div>}
        <div className="cl-grid">{some(9)}</div>
        {wide && foot}
      </div>
    ),
    rivals = (
      <div key="rivals" className="cl-rivals">
        {some(
          SEATS - 1,
          <>
            {some(4)}
            <span>{some(9)}</span>
          </>,
        )}
      </div>
    );
  return (
    <div
      className={`cl-in ${wide ? 'cl-wide' : tight ? 'cl-phone cl-tight' : 'cl-phone'}`}
      aria-hidden="true"
      style={
        {
          '--width': `${sizes.width}px`,
          '--height': `${sizes.height}px`,
          '--row': `${sizes.row}px`,
          '--pile': `${sizes.pile}px`,
          '--stood': `${sizes.stood}px`,
          '--rival': `${sizes.rival}px`,
          '--high': sizes.high,
          '--broad': sizes.broad,
        } as CSSProperties & Record<`--${string}`, string | number>
      }
    >
      <div className="cl-top">{some(wide ? 6 : 4)}</div>
      <div className="cl-main">{wide ? [rows, castle, rivals] : [rivals, rows, castle, foot]}</div>
    </div>
  );
}

/**
 * A page in outline while it is not known what it shows, or while its code is on the way. It names
 * nothing, and neither does the tab before it is `known` that there is such a game: the server may yet say
 * there is none. Nothing of it is seen before the wait is long enough to notice (castle-loading.css).
 */
export function Shapes({ page, known = true }: { page: CastlePage; known?: boolean }) {
  useTitle(tab(known, 'Loading'));
  const table = page === 'castleTable';
  return (
    <div className={table ? 'cl-shapes cl-table' : 'cl-shapes cl-home'} role="status">
      <span className="go-sr">Loading</span>
      {table ? (
        <TableShapes />
      ) : (
        <div className="cl-in" aria-hidden="true">
          {some(4)}
        </div>
      )}
    </div>
  );
}
