/* The castles of a finished game, as the frames `Castle-Result` and `Castle-Phone-Count` draw them: one
   castle with what every card scored, what its player won with it, and everybody's place. It is looked at
   from the winning screen (Victory.tsx), and there is a way back. */
import type { ReactNode } from 'react';
import { useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { awardName, Badge, wonBy, wonWith } from './Awards';
import { CastleOf, CountedCastle, Crown, many, nameAt, useMedia, WIDE } from './Counted';
import { Names, TileName } from './Name';
import { GAME } from './names';
import { CoinSign, KeySign } from './signs';
import { byGold, winLine } from './winLine';
import { list, noun } from './words';

export function Castles(p: {
  view: View;
  table: TableInfo;
  /** Whose castle it is. */
  picked: number;
  onPick: (seat: number) => void;
  /** What can be done from here (Result.tsx). */
  actions: ReactNode;
}) {
  const { view, table, picked, onPick } = p;
  const wide = useMedia(WIDE),
    title = useTitle(`GameOn · ${GAME.name} · The result`);
  const count = view.count,
    castle = count?.castles[picked],
    placed = view.seats[picked]?.castle;
  if (!count || !castle || !placed) return null;

  const name = (seat: number): string => nameAt(table, view.you, seat),
    names = table.players.map((player) => player.name);
  const { long, line } = winLine(count, view.you, name);
  const seats = wide ? [...count.order].reverse() : count.order;
  // Those who share a place come in the order of play, whichever way the list runs.
  const placeOf = (seat: number): number => count.castles[seat]?.place ?? 0;
  const inOrder = [...seats].sort((a, b) => (wide ? 1 : -1) * (placeOf(a) - placeOf(b)) || a - b);
  /** What this player won. The list has room for so many. */
  const awards = count.awards.filter(({ winners }) => winners.some((w) => w.seat === picked)).slice(0, wide ? 4 : 2);

  return (
    <main className="cc-page cc-result">
      <div className="cc-top">
        <p className="logo cc-logo">
          {GAME.first} <span>{GAME.second}</span>
        </p>
      </div>
      <div className="cc-head">
        <Crown className="cc-won" />
        <h1 className={long ? 'cc-title cc-long' : 'cc-title'} tabIndex={-1} ref={title}>
          <span className="cc-line">{line}</span>
        </h1>
      </div>
      <h2 className="cc-title cc-whose">
        <CastleOf name={name(picked)} yours={picked === view.you} />
      </h2>
      <div className="cc-stand">
        <CountedCastle castle={placed} count={castle} />
      </div>
      <p className="cc-made">
        <span>Cards {castle.total - castle.keys}</span> <span className="cc-soft">+</span>{' '}
        <span className="cc-key">
          <KeySign light />
        </span>
        <span>
          <span className="cc-keys">Keys </span>
          {castle.keys}
        </span>
        <span className="cc-sum">
          {' '}
          <span className="cc-soft">=</span> <b>{castle.total}</b>
        </span>
      </p>
      <div className="cc-side">
        <ul className="cc-players" aria-label="Places" style={many(seats.length)}>
          {inOrder.map((seat) => {
            const theirs = count.castles[seat];
            if (!theirs) return null;
            return (
              <li key={seat}>
                <button
                  type="button"
                  data-seat={seat}
                  className={seat === picked ? 'cc-player cc-on' : 'cc-player'}
                  aria-pressed={seat === picked}
                  onClick={() => onPick(seat)}
                >
                  <span className="cc-place">
                    <span className="cc-sr">Place </span>
                    {theirs.place}
                  </span>
                  <span className="cc-face">
                    <Avatar name={name(seat)} color={seatColor(seat)} size={wide ? 44 : 32} />
                    {theirs.place === 1 && <Crown className="cc-crown" />}
                  </span>
                  <TileName className="cc-who" among={names}>
                    {name(seat)}
                  </TileName>
                  <span className="cc-end">
                    {byGold(count, theirs) && (
                      <span className="cc-gold">
                        <CoinSign />
                        {theirs.gold}
                        <span className="cc-sr"> gold left</span>
                      </span>
                    )}
                    <span className="cc-score">
                      {theirs.total}
                      <span className="cc-sr"> {noun(theirs.total, 'point')}</span>
                    </span>
                  </span>
                  <Icon name="chevronRight" />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="cc-next">Pick a player to see how their castle scored</p>
        {awards.length > 0 && (
          <ul className="cc-awards" aria-label="Achievements">
            {awards.map((given) => {
              const who = wonBy(given, view.you).map(name);
              return (
                <li key={given.award} className={list(who).length > 10 ? 'cc-award cc-crowd' : 'cc-award'}>
                  <Badge award={given.award} className="cc-medal" />
                  <small>{awardName(given.award)}</small>
                  <span className="cc-how">
                    <b>
                      <Names of={who} you={name(view.you)} className="cc-name" />
                    </b>
                    <span className="cc-dot"> · </span>
                    <span className="cc-with">{wonWith(given, count.castles)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {p.actions}
      </div>
    </main>
  );
}
