/* What there is of the castle game before its code (code.ts) and its server's first word are here: a page
   in outline, as the frames `Castle-Loading` and `Castle-Phone-Loading` draw the table's. Its styles are in
   castle-loading.css, which every visitor has, and nothing here needs those that are loaded later. */
import type { CSSProperties, ReactNode } from 'react';
import { useTitle } from '../gameon/Frame';
import type { CastlePage } from '../router/addresses';
import { useSizes } from './measures';
import { GAME } from './names';

/** What the tab says while the game is not here yet. */
export const TAB = `GameOn · ${GAME.name}`;

/* ---------- a page in outline ---------- */

const some = (n: number, one?: ReactNode): ReactNode[] => Array.from({ length: n }, (_, i) => <i key={i}>{one}</i>);

/** How many sit at the table is not known yet: as many as most often do. */
const SEATS = 4;

/**
 * The table's own shapes, where the table will have them: its sizes are the table's (measures.ts), so
 * nothing moves when it comes. The Messenger is at the Village row, where he is when a game starts; on a phone
 * the rows open and fold when that is not so. Always on its dark ground.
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
              <div>
                {wide && <i className="cl-messenger cl-vacant" />}
                {pile}
              </div>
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
 * A page in outline while it is not known what it shows, or while its code is on the way. Nothing of it
 * is seen before the wait is long enough to notice (castle-loading.css).
 */
export function Shapes({ page }: { page: CastlePage }) {
  useTitle(TAB);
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
