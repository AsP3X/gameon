/* The running game, drawn from the view the server sends: the two rows, your castle, the other
   players and whose turn it is. Nothing here is worked out that the server knows, and what is not
   in the view is not shown.

   Two layouts (`measures.ts` says which, and how large the cards are): on a phone the parts stand
   under each other, from 1024 px side by side. What you have picked is kept in `taking.ts`; here it
   is handed to the parts: the rows lift the card and say what it does, the castle shows what each
   spot is worth, and the foot has the button. */
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardId, Offer, Outcome, TableInfo, View } from '../protocol/generated/castle';
import { CardSheet } from './CardSheet';
import { Castle, EACH, Says } from './Castle';
import { Choice, useDecision } from './Choice';
import { TableAloud } from './Aloud';
import type { CastleClient } from './client';
import { Away, Foot, WhoseTurn } from './Foot';
import { useFollow } from './follow';
import { useFinger, useOnePress } from './Hold';
import { Leave } from './Leave';
import { useSizes } from './measures';
import { useMotion } from './motion';
import { gainOf, lastMove } from './moves';
import type { Move } from './moves';
import { waitsFor } from './own';
import type { Own } from './own';
import { Unlock, useUnlock } from './Padlock';
import { Rivals } from './Rivals';
import { RivalSheet } from './RivalSheet';
import { Rows } from './Rows';
import { Stow, useStow } from './Stow';
import { decides, downGives, leavesOpen, losesOn, samePlace, signed, sumLine } from './sums';
import { inRows, offerOf, useTaking } from './taking';
import { Top } from './Top';
import { Bar, Faces, PlaceButton, Words } from './Turn';
import { firstOf, yourTurn } from './turns';
import { Keys, LastMove } from './Under';

export interface TableProps {
  view: View;
  table: TableInfo;
  send: CastleClient['send'];
  /** What became of your own moves (client.ts). */
  own: Own;
  /** Go home. The seat is kept unless it was given up here first. */
  onLeave: () => void;
  /** Open the rules and all the cards. */
  onRules: () => void;
  /** Something lies over the table (States.tsx): it stays, takes no input, and closes what is open. */
  covered?: boolean;
}

/** Every move changes one of these. */
const mark = ({ turn, phase, seats, leftover }: View): string =>
  [
    turn,
    phase,
    ...seats.map((s) => `${s.keys}+${s.castle.filter((c) => c.key).length}`),
    'gold',
    ...(leftover?.seats ?? []),
  ].join(' ');

/**
 * The last move anybody made, and what it brought you. Later views may tell of none: then it is still the
 * last one, with what the decision that finished it brought you as well. But if the game has gone on
 * otherwise, moves were missed while there was no connection, and nobody can be named until the next one.
 * `forYou`: one of yours that comes now is the server's.
 */
function useLastMove(view: View, forYou: boolean): Move | null {
  const [seen, setSeen] = useState<View | null>(null),
    [last, setLast] = useState<Move | null>(null);
  if (view === seen) return last;
  const decided = (seen?.phase === 'choice' || seen?.phase === 'padlock') && view.happened.length > 0,
    missed = seen !== null && !decided && mark(view) !== mark(seen),
    now = lastMove(view.happened, view.seats),
    old = missed ? null : last,
    move = now
      ? { ...now, forYou, got: gainOf(view.happened, view.you) }
      : old && { ...old, got: gainOf(view.happened, view.you, old.got) };
  setSeen(view);
  setLast(move);
  return move;
}

/**
 * Gold or keys after the move, when that is the same on every spot. None where the card asks you first:
 * the outcomes have only the way with the most points, and you can decide otherwise.
 */
const agreed = (spots: Outcome[], of: 'gold' | 'keys', asks: Offer | undefined): number | undefined =>
  !(asks && leavesOpen(asks, of)) && spots.every((s) => s[of] === spots[0]?.[of]) ? spots[0]?.[of] : undefined;

/** A sum, its result in the colour of points. `most`: it is only the most there can be. */
function Sum({ of, limit, most }: { of: Outcome; limit: number; most: boolean }) {
  // Measured in the browser: the widest of the longer lines take a few px more than their letters tell.
  const line = sumLine(of, most ? limit - 1 : limit, most),
    result = signed(of.adds),
    at = line.indexOf(result);
  return (
    <>
      {line.slice(0, at)}
      <b>{result}</b>
      {line.slice(at + result.length)}
    </>
  );
}

/** The turn was over before you had moved, and the server moved for you. */
const FORCED = { seat: null, did: 'Time ran out. The table played for you.' };

/** What is open above the table: a card explained, or another player's castle. */
type Sheet = { card: CardId } | { seat: number } | null;

export function Table({ view, table, send, own, onLeave, onRules, covered = false }: TableProps) {
  const sizes = useSizes(view.seats.length),
    away = table.players[view.you]?.away === true,
    // Whoever is away has not made it either: any move of theirs ends that.
    forYou = own.forced || away,
    last = useLastMove(view, forYou),
    hand = useTaking(view, send, own),
    decision = useDecision(view, hand.busy),
    stowing = useStow(view, hand.busy),
    locks = useUnlock(view, hand.busy),
    [asking, setAsking] = useState(false),
    [sheet, setSheet] = useState<Sheet>(null),
    asked = useRef(false),
    { page: box, layer, stand, end } = useMotion(view),
    leave = useRef<HTMLButtonElement>(null);
  useOnePress();
  // Back from the question, the keyboard is where it was.
  useEffect(() => {
    if (asked.current && !asking) leave.current?.focus();
    asked.current = asking;
  }, [asking]);
  // A card that has left the rows is not explained any more.
  if (sheet && 'card' in sheet && !inRows(view, sheet.card)) setSheet(null);
  // A sheet is above everything the page draws, also above what covers the table.
  if (covered && sheet) setSheet(null);
  if (covered && asking) setAsking(false);

  const { picked, busy } = hand,
    // A card in your hand comes first: its spots are in your castle too.
    unlocking = locks && !decision && !picked ? locks : null,
    unlock = unlocking?.shown ? unlocking : null,
    turn = yourTurn(view),
    first = firstOf(view),
    yours = waitsFor(view, view.you),
    taking = yours && view.phase === 'turn',
    // Your spots are open to plan with on other players' turns, up to your last one.
    planning = !yours && turn.away !== null;

  const card = picked ? CARDS[picked.card] : undefined,
    offer = picked ? offerOf(view, picked.card) : undefined,
    // On your turn a card in the other row can stay picked from before. It has to come within reach.
    within = !taking || offer?.reach === true,
    spots = picked && offer ? (picked.up ? offer.spots : view.mine.down) : [],
    there = spots.find((s) => samePlace(s, picked?.spot ?? null)),
    // The card, if it will ask you for a decision. Face down none does.
    asks = picked?.up && offer && decides(offer) ? offer : undefined;

  // While the Messenger still walks, the row you take from is not known on the page yet.
  const walking = stand !== null && stand.messenger !== view.messenger;
  useFollow(
    box,
    decision || stowing || unlock ? 'choice' : taking && !walking ? 'rows' : null,
    view.turn,
    !decision && picked !== null,
  );

  // Escape puts the card back, wherever the keyboard is, unless something open above it takes the key. So it
  // does with a padlock.
  const back = unlock ? unlock.back : picked && hand.back,
    above = asking || sheet !== null || covered;
  useEffect(() => {
    if (!back || above) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) back();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [above, back]);

  // A pick or a move is over, and what the keyboard was on is gone with it (a spot, the button): it
  // goes to the card that was put back or, without one, to the line that says what comes next. On a
  // phone the words of a card that is picked stand in the place of the row out of reach, and of the
  // card itself if it lay there: then it goes to them. A picked card that is still there keeps it, and
  // where a tap gives no focus (Safari) nothing had it.
  // A padlock that is closed again gives it back to the button that opened one.
  const before = useRef({ card: picked?.card, busy, unlock: unlock !== null });
  useEffect(() => {
    const was = before.current,
      find = (selector: string) => box.current?.querySelector<HTMLElement>(selector),
      gone = picked && picked.card !== was.card && !find(`.ct-rows [data-card="${picked.card}"]`),
      shut = was.unlock && !unlock,
      over = (was.card !== undefined && !picked) || (was.busy && !busy) || shut;
    before.current = { card: picked?.card, busy, unlock: unlock !== null };
    if (!(over || gone) || busy || asking || sheet || document.activeElement !== document.body) return;
    const to = gone ? '.ct-words [data-rest]' : shut ? '[data-lock]' : `[data-card="${was.card}"]`;
    (find(to) ?? find('[data-rest]'))?.focus({ preventScroll: true });
  }, [picked, busy, asking, sheet, unlock]);

  // Whoever does something at the table while a move is still to be seen sees what is so now.
  const onCard = (id: CardId): void => {
    end();
    const near = view.rows[view.messenger].cards.includes(id);
    // The lifted card once more, one that can only be read about, or none that you need any more.
    if (id === picked?.card || (taking && !near) || !offerOf(view, id)) setSheet({ card: id });
    else hand.pick(id);
  };
  const explain = (id: CardId): void => {
    end();
    setSheet({ card: id });
  };
  const finger = useFinger(onCard, explain);
  /** From a card explained on to its spots. Null where there is none to choose, or one is chosen. */
  const goOn = (id: CardId): (() => void) | null => {
    const of = offerOf(view, id);
    if (!of || busy || (taking && !of.reach)) return null;
    if (picked?.card !== id) return () => hand.pick(id);
    return picked.spot ? null : () => undefined;
  };

  const rows = decision ? (
    <Choice key="rows" view={view} sizes={sizes} decision={decision} busy={busy} onDecide={hand.decide} />
  ) : stowing ? (
    <Stow key="rows" view={view} sizes={sizes} stowing={stowing} busy={busy} onStow={hand.stow} />
  ) : unlock ? (
    <Unlock
      key="rows"
      view={view}
      sizes={sizes}
      unlocking={unlock}
      busy={busy}
      onUnlock={hand.unlock}
      onEnd={hand.endTurn}
    />
  ) : (
    <Rows
      key="rows"
      view={stand ? { ...view, ...stand } : view}
      gone={stand?.gone}
      sizes={sizes}
      taking={taking && !stand}
      onCard={onCard}
      onHold={explain}
      picked={picked?.card}
      words={
        card &&
        picked &&
        offer && (
          <Words
            card={card}
            up={picked.up}
            gives={offer}
            down={downGives(view)}
            letters={sizes.words}
            onExplain={() => explain(card.id)}
          />
        )
      }
      under={
        picked && offer && within ? (
          <Faces
            up={picked.up}
            price={offer.price}
            payable={offer.payable}
            gold={view.seats[view.you]?.gold ?? 0}
            down={downGives(view)}
            onTurn={hand.turn}
          />
        ) : yours ? (
          <Keys
            uses={busy ? [] : view.keyUses}
            onUse={hand.spend}
            onLock={
              unlocking && !busy
                ? () => {
                    end();
                    unlocking.press(null);
                  }
                : undefined
            }
          />
        ) : (
          last && <LastMove move={last} name={table.players[last.seat]?.name ?? ''} yours={last.seat === view.you} />
        )
      }
      hints={
        taking
          ? [
              'One key a turn, before you take a card',
              unlocking
                ? 'One padlock a turn too, before you take a card or after it'
                : 'Or pick a card to see what it does and what each spot is worth',
            ]
          : planning
            ? ['Pick a card to see what it does and what each spot is worth']
            : []
      }
    />
  );

  const news = hand.said ?? (own.forced && !picked && !decision && !stowing && !unlock ? FORCED : null),
    whose = (
      <WhoseTurn
        view={view}
        table={table}
        sizes={sizes}
        messenger={(stand ?? view).messenger}
        picked={picked}
        unlocking={unlock !== null}
        last={last}
        said={news}
      />
    ),
    foot = (
      <Foot className={card && !away ? 'ct-placing' : ''} clock={yours ? table.deadline : null}>
        {away ? (
          <Away send={send} />
        ) : card && picked && offer ? (
          <Bar card={card} busy={busy} onBack={hand.back}>
            {taking && within ? (
              <PlaceButton
                card={card}
                up={picked.up}
                price={offer.price}
                ready={picked.spot !== null}
                busy={busy}
                onPlace={hand.place}
              />
            ) : (
              whose
            )}
          </Bar>
        ) : (
          whose
        )}
      </Foot>
    );

  const castle = (
      <Castle
        key="castle"
        view={view}
        sizes={sizes}
        choosing={
          card && picked
            ? {
                spots,
                chosen: picked.spot,
                card: picked.up ? card : null,
                most: asks !== undefined,
                onChoose: (spot) => {
                  // The same spot once more places the card, on your turn.
                  if (!samePlace(spot, picked.spot)) hand.choose(spot);
                  else if (taking && within) hand.place();
                },
              }
            : undefined
        }
        after={{
          points: there?.points ?? stowing?.after?.points,
          gold: stowing?.after?.gold ?? agreed(there ? [there] : spots, 'gold', asks),
          keys: agreed(there ? [there] : spots, 'keys', asks),
        }}
        falls={there ? losesOn(there, view) : picked?.up ? offer?.loses : undefined}
        asks={decision?.asks}
        purses={decision?.purses ?? stowing?.purses ?? unlock?.deciding?.purses}
        locks={
          unlocking && !unlock?.deciding?.purses
            ? { open: unlocking.open, chosen: unlock?.lock?.at ?? null, shown: unlock !== null, onTap: unlocking.press }
            : undefined
        }
        why={
          there ? (
            <Sum of={there} limit={sizes.line} most={asks !== undefined} />
          ) : (
            picked && <Says of={asks ? EACH.most : EACH.what} sizes={sizes} />
          )
        }
        foot={sizes.wide && foot}
      />
    ),
    rivals = <Rivals key="rivals" view={view} table={table} sizes={sizes} onOpen={(seat) => setSheet({ seat })} />;

  const rival = sheet && 'seat' in sheet ? view.seats[sheet.seat] : undefined;
  return (
    <>
      <div
        ref={box}
        {...finger}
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
        <div className="ct-in" inert={asking || covered}>
          <Top
            wide={sizes.wide}
            turn={turn}
            // Until your first turn is over the others can have a card more than you: this is why.
            begins={turn.number > 1 ? null : first === view.you ? 'you' : { name: table.players[first]?.name ?? '' }}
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
        <div className="ct-moves" ref={layer} aria-hidden="true" inert />
        <TableAloud view={view} table={table} forYou={forYou} />
        {asking && <Leave send={send} onLeave={onLeave} onStay={() => setAsking(false)} />}
      </div>
      {sheet && 'card' in sheet && (
        <CardSheet view={view} id={sheet.card} onSpot={goOn(sheet.card)} onClose={() => setSheet(null)} />
      )}
      {sheet && 'seat' in sheet && rival && (
        <RivalSheet
          full={turn.of}
          name={table.players[sheet.seat]?.name ?? ''}
          seat={sheet.seat}
          holds={rival}
          sizes={sizes}
          onClose={() => setSheet(null)}
        />
      )}
    </>
  );
}
