/* The count, as the frame `Castle-Count` draws it: the castle that is being counted, what the card
   gave and why beside the running total, and every player's bar. On a phone it stands in the layout
   of the result (`Castle-Phone-Count`), with the reason where the awards come later. */
import { useTitle } from '../gameon/Frame';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Aloud } from './Aloud';
import { Avatar, seatColor } from './Avatar';
import { theCard } from './cardNames';
import { CastleOf, CountedCastle, many, nameAt, useMedia, WIDE } from './Counted';
import type { CountStep } from './countSteps';
import { TileName } from './Name';
import { GAME } from './names';
import { amount, capital, list, plain } from './words';

const NUMBERS = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
/** A bar is full at this many points, or at the most anybody has. */
const FULL = 90;

/** Up to three cards by name. More than one that is face down are told by their number. */
function named(cards: (number | null)[]): string[] {
  const down = cards.filter((card) => card === null).length;
  if (down < 2) return cards.map(theCard);
  const names = cards.map((card, i) => (card !== null ? theCard(card) : cards.indexOf(null) === i ? null : undefined));
  return names.filter((name) => name !== undefined).map((name) => name ?? `${COUNTED[down] ?? down} face-down cards`);
}
const COUNTED: Record<number, string> = { 2: 'two', 3: 'three' };

export function Count(p: {
  view: View;
  table: TableInfo;
  steps: CountStep[];
  /** Which step it is, and how far the total has counted up in it. */
  at: number;
  shown: number;
  onSkip: () => void;
}) {
  const { view, table, steps, at, shown } = p;
  const wide = useMedia(WIDE),
    title = useTitle(`GameOn · ${GAME.name} · The count`);
  const step = steps[at],
    count = view.count;
  const castle = step && count?.castles[step.seat],
    placed = step && view.seats[step.seat]?.castle;
  if (!count || !step || !castle || !placed) return null;

  const name = (seat: number): string => nameAt(table, view.you, seat),
    names = table.players.map((player) => player.name);
  /** A castle's points when its last step is over: the total of a castle that is behind us. */
  const counted = (seat: number): number | null =>
    steps.findLast((s, i) => s.seat === seat && i < at && steps[i + 1]?.seat !== seat)?.total ?? null;
  const full = Math.max(FULL, ...count.castles.map((c) => c.total));
  // In the order of play and you last, as at the table. By places it would tell the end beforehand.
  const seats = view.seats.map((_, i) => (view.you + 1 + i) % view.seats.length);

  const place = castle.cards.findIndex((c) => c.at === step.scores),
    done = step.scores === 'purses' ? 0 : place < 0 ? castle.cards.length : place + 1;
  const yours = step.seat === view.you,
    behind = count.order.indexOf(step.seat);

  return (
    <main className="cc-page cc-count">
      <div className="cc-top">
        <p className="logo cc-logo">
          {GAME.first} <span>{GAME.second}</span>
        </p>
        <button type="button" className="cc-chip" onClick={p.onSkip}>
          Skip the count
        </button>
      </div>
      <h1 className={name(step.seat).length > 5 ? 'cc-title cc-long' : 'cc-title'} tabIndex={-1} ref={title}>
        <CastleOf before="Counting" name={name(step.seat)} yours={yours} />
      </h1>
      {/* What is said aloud is each castle once, when it is counted: the cards go by too quickly. */}
      <div className="cc-stand" aria-hidden="true">
        <CountedCastle castle={placed} count={castle} step={step} />
      </div>
      <div className="cc-side">
        <div className="cc-panel">
          <div className="cc-now">
            <b className="cc-total">{shown}</b>
            <p className="cc-says">{step.says}</p>
          </div>
          <div className="cc-reason">
            <p className="cc-why">{step.why}</p>
            <div className="cc-far">
              <span className="cc-dashes" aria-hidden="true">
                {castle.cards.map((c, i) => (
                  <span key={c.at} className={i < done ? 'cc-dash cc-on' : 'cc-dash'} />
                ))}
              </span>
              <span className="cc-of">{done ? `${NUMBERS[done] ?? done} of nine cards` : 'Before the cards'}</span>
            </div>
          </div>
        </div>
        <ul className="cc-players" aria-label="Points" style={many(seats.length)}>
          {seats.map((seat) => {
            const now = seat === step.seat,
              total = now ? step.total : counted(seat);
            return (
              <li key={seat} data-seat={seat} className={now ? 'cc-player cc-on' : 'cc-player'}>
                <Avatar name={name(seat)} color={seatColor(seat)} size={wide ? 52 : 32} />
                <TileName className="cc-who" among={names}>
                  {name(seat)}
                </TileName>
                <span className="cc-bar" aria-hidden="true">
                  <i style={{ width: `${((total ?? 0) / full) * 100}%` }} />
                </span>
                <span className="cc-score">
                  {total === null ? (
                    <>
                      <span aria-hidden="true">–</span>
                      <span className="cc-sr">not counted yet</span>
                    </>
                  ) : now ? (
                    shown
                  ) : (
                    total
                  )}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="cc-next">
          {next(
            step,
            castle.cards.slice(done).map((c) => placed[c.at]?.card ?? null),
          )}
        </p>
      </div>
      {/* A castle that is counted when the page is drawn, as with reduced motion, is said a moment later. */}
      <Aloud className="cc-sr" words={said()} of={said()} />
    </main>
  );

  /** What is still to come: in this castle, and after it. */
  function next({ scores }: CountStep, cards: (number | null)[]): string {
    const more = count ? count.order.length - behind - 1 : 0;
    if (scores === 'keys' || scores === 'castle')
      return more
        ? `${NUMBERS[more] ?? more} ${more === 1 ? 'castle is' : 'castles are'} still to come`
        : 'That was the last castle';
    const few = cards.length > 3 ? [`${NUMBERS[cards.length] ?? cards.length} cards`] : named(cards);
    if (yours) return capital(`${list([...few, 'your keys'])} are still to come`);
    return capital(`${list([...few, 'the keys'])} are still to come`);
  }

  function said(): string {
    const ended =
      step?.scores === 'keys' || step?.scores === 'castle'
        ? step
        : steps.findLast((s, i) => i < at && s.scores === 'keys');
    return ended ? `${plain(name(ended.seat))}: ${amount(ended.total, 'point')}` : '';
  }
}
