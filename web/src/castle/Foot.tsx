/* The foot of the table while it has no button: whose turn it is and what comes next, or, for as
   long as it matters, the one line that says what became of the card you had picked. */
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import type { Deck, TableInfo, View } from '../protocol/generated/castle';
import { Sound } from '../sound/sound';
import { theCard } from './cardNames';
import type { CastleClient } from './client';
import type { Deadline } from './clock';
import { useLine, useLines, useNotice } from './fit';
import type { Sizes } from './measures';
import { briefly, isGain } from './moves';
import type { Gone, Move } from './moves';
import { Name } from './Name';
import { DECK_NAME, MESSENGER } from './names';
import { endsTurn, waitsFor } from './own';
import { OwnClock } from './Ring';
import type { Picked } from './sums';
import { yourTurn } from './turns';
import { Told } from './Under';
import { capital } from './words';

/** What comes next. It finds its room together with the title above it. */
const Next = ({ children }: { children: ReactNode }) => (
  <p className="ct-next" ref={useLine()}>
    {children}
  </p>
);

/** What became of your move, as large as the line it stands in for. */
const News = ({ children }: { children: ReactNode }) => (
  <p className="ct-next ct-news" role="alert" ref={useNotice()}>
    {children}
  </p>
);

/** What the player before you did, while the turn is yours. It is said aloud where all moves are (Aloud.tsx). */
function Before({ move, name }: { move: Move; name: string }) {
  const brief = briefly(move),
    [line, did] = useLines<HTMLParagraphElement>(`${move.did}.`, brief && `${brief}.`);
  return (
    <p className={`ct-next ct-told${move.got && isGain(move.got) ? ' ct-more' : ''}`} ref={line}>
      <Told who={<Name hugs>{name}</Name>} did={did} got={move.got} />
    </p>
  );
}

export interface TurnProps {
  view: View;
  table: TableInfo;
  sizes: Sizes;
  /** The row he is seen at: on his way to the other one, still the old one. */
  messenger: Deck;
  picked: Picked;
  /** You are looking at a padlock instead of the rows. */
  unlocking: boolean;
  /** The last move anybody made. */
  last: Move | null;
  said: Gone | null;
}

/** Whose turn it is, and what comes next. */
export function WhoseTurn({ view, table, sizes, messenger, picked, unlocking, last, said }: TurnProps) {
  const nameOf = (seat: number): string => table.players[seat]?.name ?? '',
    turn = yourTurn(view),
    yours = waitsFor(view, view.you),
    placing = view.leftover?.seats ?? [],
    pick = sizes.wide ? 'Pick' : 'Tap';

  const others = (): ReactNode => {
    if (view.choice) return `${capital(theCard(view.choice.card))} offers a choice`;
    if (view.phase === 'padlock') return 'They can still use a padlock';
    if (placing.length) return 'Their last gold. Then the castles are counted';
    if (turn.away === null) return 'Your castle is finished';
    const after = nameOf((view.active + 1) % view.seats.length),
      plan = !picked && !sizes.wide && !sizes.tight && turn.away < 3 ? '. Tap a card to plan ahead' : '';
    if (turn.away === 1) return `Then you${plan}`;
    return (
      <>
        Then <Name hugs>{after}</Name>
        {turn.away === 2 ? `, then you${plan}` : `, you in ${turn.away} turns`}
      </>
    );
  };
  const own = (): string => {
    if (unlocking) return 'You still take a card after it';
    // A card you planned with that lies in the other row when your turn comes.
    if (picked)
      return view.keyUses.includes('move')
        ? `Move the ${MESSENGER} to take ${theCard(picked.card)}`
        : `${capital(theCard(picked.card))} is out of reach this turn`;
    return `${pick} a card in the ${DECK_NAME[messenger]} row`;
  };

  const by = said && said.seat !== null ? nameOf(said.seat) : '';
  const news = said && (
    <News>
      {by && <Name hugs>{by}</Name>}
      {by && ' '}
      {said.did}
    </News>
  );
  if (view.choice?.seat === view.you || endsTurn(view)) {
    // After a lost connection the last move seen can be another player's, or yours of a turn ago.
    const asks = view.choice?.card ?? view.seats[view.you]?.castle.at(-1)?.card,
      paid = last?.seat === view.you && last.card === asks ? last.paid : 0;
    return (
      <div className="ct-whose">
        {news ?? <p className="ct-paid">{paid ? `You paid ${paid} gold. ` : ''}This finishes your turn.</p>}
      </div>
    );
  }
  if (yours && placing.length)
    return (
      <div className="ct-whose">
        {news ?? <p className="ct-paid">All turns are played. Then the castles are counted.</p>}
      </div>
    );
  // On your first turn, and after your own key, you are told what to do instead.
  const before = yours && !picked && !unlocking && turn.number > 1 && last && last.seat !== view.you ? last : null;
  return (
    <div className="ct-whose">
      <p className="ct-now">
        {yours ? (
          'Your turn'
        ) : placing.length > 1 ? (
          `${placing.length} players are choosing`
        ) : (
          <>
            <Name hugs>{nameOf(view.active)}</Name> is choosing
          </>
        )}
      </p>{' '}
      {news ??
        (before ? (
          <Before key={view.turn} move={before} name={nameOf(before.seat)} />
        ) : (
          <Next>{yours ? own() : others()}</Next>
        ))}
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
