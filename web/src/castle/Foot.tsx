/* The foot of the table while it has no button: whose turn it is and what comes next, or, for as
   long as it matters, the one line that says what became of the card you had picked. */
import type { ReactNode, Ref } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { capital } from './moves';
import type { Gone, Move } from './moves';
import { theCard } from './countWhy';
import type { Sizes } from './measures';
import { MESSENGER } from './names';
import { DECK_NAME } from './sentences';
import type { Picked } from './sums';
import { yourTurn } from './turns';

/** A name inside a sentence. It is cut off where the line is too short, the words around it are not. */
const Name = ({ children }: { children: string }) => <span className="ct-name">{children}</span>;

export interface TurnProps {
  view: View;
  table: TableInfo;
  sizes: Sizes;
  picked: Picked;
  /** The last move anybody made. */
  last: Move | null;
  said: Gone | null;
}

/** Whose turn it is, and what comes next. */
export function WhoseTurn({ view, table, sizes, picked, last, said }: TurnProps) {
  const nameOf = (seat: number): string => table.players[seat]?.name ?? '',
    turn = yourTurn(view),
    yours = view.active === view.you,
    pick = sizes.wide ? 'Pick' : 'Tap';

  const others = (): ReactNode => {
    if (view.choice) return `${capital(theCard(view.choice.card))} offers a choice`;
    if (turn.away === null) return 'Your castle is finished';
    const after = nameOf((view.active + 1) % view.seats.length),
      plan = !picked && !sizes.wide && !sizes.tight && turn.away < 3 ? '. Tap a card to plan ahead' : '';
    if (turn.away === 1) return `Then you${plan}`;
    return (
      <>
        {/* The comma is the name's, so that none stands behind a name that is cut off. */}
        Then <Name>{`${after},`}</Name>
        {turn.away === 2 ? ` then you${plan}` : ` you in ${turn.away} turns`}
      </>
    );
  };
  const own = (): string => {
    // A card you planned with that lies in the other row when your turn comes.
    if (picked)
      return view.keyUses.includes('move')
        ? `Move the ${MESSENGER} to take ${theCard(picked.card)}`
        : `${capital(theCard(picked.card))} is out of reach this turn`;
    return `${pick} a card in the ${DECK_NAME[view.messenger]} row`;
  };

  const news = said && (
    <p className="ct-next ct-news" role="alert">
      {said.seat !== null && <Name>{nameOf(said.seat)}</Name>}
      {said.seat !== null && ' '}
      {said.did}
    </p>
  );
  if (view.choice?.seat === view.you) {
    // After a lost connection the last move seen can be another player's, or yours of a turn ago.
    const paid = last?.seat === view.you && last.card === view.choice.card ? last.paid : 0;
    return (
      <div className="ct-whose">
        {news ?? <p className="ct-paid">{paid ? `You paid ${paid} gold. ` : ''}This finishes your turn.</p>}
      </div>
    );
  }
  return (
    <div className="ct-whose">
      <p className="ct-now">
        {yours ? (
          'Your turn'
        ) : (
          <>
            <Name>{nameOf(view.active)}</Name> is choosing
          </>
        )}
      </p>{' '}
      {news ?? <p className="ct-next">{yours ? own() : others()}</p>}
    </div>
  );
}

/** The foot itself. The keyboard waits on it where the thing it was on is gone. */
export const Foot = ({
  children,
  className = '',
  ref,
}: {
  children: ReactNode;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) => (
  <div className={`ct-foot ${className}`} tabIndex={-1} data-rest ref={ref}>
    {children}
  </div>
);
