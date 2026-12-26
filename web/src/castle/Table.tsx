/* The running game, drawn from the view the server sends: the two rows, your castle, the other
   players and whose turn it is. Nothing here is worked out that the server knows, and what is not
   in the view is not shown.

   Two layouts (`measures.ts` says which, and how large the cards are): on a phone the parts stand
   under each other, from 1024 px side by side. Each part is a component with room for what a turn
   adds: `Rows` for a picked card and its words, `Castle` for the numbers on the spots, and the foot
   for the main button. */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Castle } from './Castle';
import type { CastleClient } from './client';
import { theCard } from './countWhy';
import { Leave } from './Leave';
import { useSizes } from './measures';
import { lastMove } from './moves';
import type { Move } from './moves';
import { Rivals } from './Rivals';
import { Rows } from './Rows';
import { DECK_NAME } from './sentences';
import { Top } from './Top';
import { yourTurn } from './turns';
import { Keys, LastMove } from './Under';

export interface TableProps {
  view: View;
  table: TableInfo;
  send: CastleClient['send'];
  /** Go home. The seat is kept unless it was given up here first. */
  onLeave: () => void;
  /** Open the rules and all the cards. */
  onRules: () => void;
}

/** The last move anybody made. Later views may tell of none: then it is still the last one. */
function useLastMove(view: View): Move | null {
  const [seen, setSeen] = useState<View | null>(null),
    [last, setLast] = useState<Move | null>(null);
  if (view === seen) return last;
  const move = lastMove(view.happened) ?? last;
  setSeen(view);
  setLast(move);
  return move;
}

/** A name inside a sentence. It is cut off where the line is too short, the words around it are not. */
const Name = ({ children }: { children: string }) => <span className="ct-name">{children}</span>;

/** Whose turn it is and what comes next: the foot of the table while there is no button. */
function Foot({ title, sub }: { title: ReactNode; sub: ReactNode }) {
  return (
    <div className="ct-foot">
      <p className="ct-now">{title}</p> <p className="ct-next">{sub}</p>
    </div>
  );
}

export function Table({ view, table, send, onLeave, onRules }: TableProps) {
  const sizes = useSizes(view.seats.length),
    last = useLastMove(view),
    [asking, setAsking] = useState(false),
    asked = useRef(false),
    leave = useRef<HTMLButtonElement>(null);
  // Back from the question, the keyboard is where it was.
  useEffect(() => {
    if (asked.current && !asking) leave.current?.focus();
    asked.current = asking;
  }, [asking]);
  const nameOf = (seat: number): string => table.players[seat]?.name ?? '';

  const turn = yourTurn(view),
    yours = view.active === view.you,
    taking = yours && view.phase === 'turn',
    // Your spots are open to plan with on other players' turns, up to your last one.
    planning = !yours && turn.away !== null,
    pick = sizes.wide ? 'Pick' : 'Tap';

  const next = (): ReactNode => {
    if (turn.away === null) return 'Your castle is finished';
    const after = nameOf((view.active + 1) % view.seats.length),
      plan = !sizes.wide && !sizes.tight && turn.away < 3 ? '. Tap a card to plan ahead' : '';
    if (turn.away === 1) return `Then you${plan}`;
    return (
      <>
        {/* The comma is the name's, so that none stands behind a name that is cut off. */}
        Then <Name>{`${after},`}</Name>
        {turn.away === 2 ? ` then you${plan}` : ` you in ${turn.away} turns`}
      </>
    );
  };
  const foot = yours ? (
    <Foot
      title="Your turn"
      sub={
        view.choice
          ? `${theCard(view.choice.card).replace(/^t/, 'T')} offers a choice`
          : `${pick} a card in the ${DECK_NAME[view.messenger]} row`
      }
    />
  ) : (
    <Foot
      title={
        <>
          <Name>{nameOf(view.active)}</Name> is choosing
        </>
      }
      sub={next()}
    />
  );

  const see = 'to see what it does and what each spot is worth';
  const rows = (
    <Rows
      key="rows"
      view={view}
      sizes={sizes}
      taking={taking}
      under={
        yours || !last ? (
          <Keys uses={view.keyUses} />
        ) : (
          <LastMove move={last} name={nameOf(last.seat)} you={last.seat === view.you} />
        )
      }
      hints={
        taking
          ? ['One key a turn, before you take a card', `Or pick a card ${see}`]
          : planning
            ? [`Pick a card ${see}`]
            : []
      }
    />
  );
  const castle = <Castle key="castle" view={view} sizes={sizes} foot={sizes.wide && foot} />,
    rivals = <Rivals key="rivals" view={view} table={table} sizes={sizes} />;

  return (
    <div
      className={`ct-table ${sizes.wide ? 'ct-wide' : 'ct-phone'}${sizes.tight ? ' ct-tight' : ''}`}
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
          '--seats': view.seats.length,
        } as CSSProperties & Record<`--${string}`, string | number>
      }
    >
      <div className="ct-in" inert={asking}>
        <Top
          wide={sizes.wide}
          turn={turn}
          leaveRef={leave}
          onLeave={() => (table.solo ? onLeave() : setAsking(true))}
          onRules={onRules}
        />
        <main>
          {/* In the order they are seen in, which is the order the keyboard takes them in. */}
          {sizes.wide ? [rows, castle, rivals] : [rivals, rows, castle]}
          {!sizes.wide && foot}
        </main>
      </div>
      {asking && <Leave send={send} onLeave={onLeave} onStay={() => setAsking(false)} />}
    </div>
  );
}
