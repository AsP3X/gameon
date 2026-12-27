/* The foot of the table while it has no button: whose turn it is and what comes next, or, for as
   long as it matters, the one line that says what became of the card you had picked. */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Sound } from '../sound/sound';
import type { CastleClient } from './client';
import type { Deadline } from './clock';
import { capital } from './moves';
import type { Gone, Move } from './moves';
import { theCard } from './countWhy';
import type { Sizes } from './measures';
import { MESSENGER } from './names';
import { OwnClock } from './Ring';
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

/** Your seat is away, and the server moves for you until you say that you are there. */
export function Away({ send }: { send: CastleClient['send'] }) {
  const [sending, setSending] = useState(false),
    [refused, setRefused] = useState<string | null>(null),
    here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  const back = async (): Promise<void> => {
    if (sending) return;
    Sound.play('tap');
    setSending(true);
    setRefused(null);
    const answer = await send({ t: 'castle.back' });
    // Accepted, the next view says that you are not away any more.
    if (!here.current || answer.ok) return;
    setSending(false);
    setRefused(answer.message);
  };
  return (
    <div className="ct-return">
      {refused === null ? <p role="status">You are away. The table plays for you.</p> : <p role="alert">{refused}</p>}{' '}
      <button type="button" className="ct-main" aria-disabled={sending} onClick={() => void back()}>
        I’m back
      </button>
    </div>
  );
}

/**
 * Whether your last move was the server's, because your time was out. The view doesn't say so, but this
 * page can tell: it holds the one connection you have, it had a clock of yours running and sent no move
 * since the last view, and this one says that a move was made. A view that was missed tells of none, and then nothing is said.
 */
export function useForced(view: View, table: TableInfo, busy: boolean): boolean {
  const [kept, setKept] = useState({ view, table, busy, forced: false });
  let now = kept;
  if (kept.view !== view) {
    const { view: before, forced } = kept,
      moved =
        view.happened.some((h) => h.t === 'take' && h.seat === view.you) ||
        (view.happened.length > 0 && before.choice?.seat === view.you && !view.choice);
    now = {
      view,
      table,
      busy,
      forced: moved
        ? (before.active === view.you && kept.table.deadline !== null && !kept.busy) || (forced && !kept.busy)
        : // Until it is your turn again.
          forced && !(view.active === view.you && view.turn !== before.turn),
    };
  } else if (busy && !kept.busy) now = { ...kept, busy };
  if (now !== kept) setKept(now);
  return now.forced;
}

/** The foot itself. The keyboard waits on it where the thing it was on is gone. Your clock is at its end. */
export const Foot = ({
  children,
  className = '',
  clock = null,
  ref,
}: {
  children: ReactNode;
  className?: string;
  clock?: Deadline | null;
  ref?: Ref<HTMLDivElement>;
}) => (
  <div className={`ct-foot ${className}`} tabIndex={-1} data-rest ref={ref}>
    {children}
    {clock && <OwnClock deadline={clock} />}
  </div>
);
