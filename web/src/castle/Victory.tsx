/* The winning screen, as the frames `Castle-Win` and `Castle-Phone-Win` draw it, after Skull King's: the
   winner under a crown, the scoreboard from first to last, and the achievements of the game. Each player on
   the scoreboard leads to their castle. */
import type { ReactNode } from 'react';
import { useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { TableInfo, View } from '../protocol/generated/castle';
import { Sound } from '../sound/sound';
import { Avatar, seatColor } from './Avatar';
import { awardName, Badge, wonBy, wonWith } from './Awards';
import { Crown, many, nameAt, nth, useMedia, WIDE } from './Counted';
import { Names, TileName } from './Name';
import { GAME } from './names';
import { CoinSign } from './signs';
import { byGold, winLine } from './winLine';
import { amount, noun } from './words';

/** How large the winners' pictures are, in px: one, two, or more of them. */
const FACES = { wide: [136, 108, 72], phone: [80, 72, 48] };

export function Victory(p: {
  view: View;
  table: TableInfo;
  /** It comes in step by step: the crown, the scoreboard, the achievements. Otherwise it just stands. */
  live: boolean;
  onPick: (seat: number) => void;
  /** What can be done from here (Result.tsx). */
  actions: ReactNode;
}) {
  const { view, table, live, onPick } = p;
  const wide = useMedia(WIDE),
    title = useTitle(`GameOn · ${GAME.name} · The result`);
  const count = view.count;
  if (!count) return null;

  const name = (seat: number): string => nameAt(table, view.you, seat),
    names = table.players.map((player) => player.name);
  const { long, line } = winLine(count, view.you, name);
  // Those who share a place come in the order of play, and you before them among the winners.
  const places = [...count.castles].sort((a, b) => a.place - b.place || a.seat - b.seat),
    winners = places
      .filter((c) => c.place === 1)
      .sort((a, b) => Number(b.seat === view.you) - Number(a.seat === view.you) || a.seat - b.seat);
  const [one, two, more] = FACES[wide ? 'wide' : 'phone'],
    size = [one, two][winners.length - 1] ?? more;

  return (
    <main className={live ? 'cc-page cw-page cw-live' : 'cc-page cw-page'}>
      <div className="cc-top">
        <p className="logo cc-logo">
          {GAME.first} <span>{GAME.second}</span>
        </p>
      </div>
      <div className="cw-hero">
        <span className="cw-rays" aria-hidden="true" />
        <div className="cw-champions" aria-hidden="true">
          {winners.map(({ seat }) => (
            <span key={seat} className="cw-champion">
              <Crown className="cw-crown" />
              <Avatar name={name(seat)} color={seatColor(seat)} size={size ?? 72} />
            </span>
          ))}
        </div>
        <p className="cw-realm">{winners.length > 1 ? 'Rulers of the realm' : 'Ruler of the realm'}</p>
        <h1 className={long ? 'cc-title cw-title cw-long' : 'cc-title cw-title'} tabIndex={-1} ref={title}>
          <span className="cc-line cw-line">{line}</span>
        </h1>
        <p className="cw-points">{amount(winners[0]?.total ?? 0, 'point')}</p>
      </div>
      <h2 className="cc-title cw-final">Final scores</h2>
      <div className="cw-side">
        <ul className="cw-places" aria-label="Places" style={many(places.length)}>
          {places.map((theirs, i) => {
            const { seat, place, keys, total, gold } = theirs;
            return (
              // They come in from the last place to the first.
              <li key={seat} style={nth(places.length - 1 - i)}>
                <button
                  type="button"
                  data-seat={seat}
                  className={seat === view.you ? 'cw-row cw-you' : 'cw-row'}
                  onClick={() => onPick(seat)}
                >
                  <span className="cw-place" data-place={place}>
                    <span className="cc-sr">Place </span>
                    {place}
                  </span>
                  <Avatar name={name(seat)} color={seatColor(seat)} size={wide ? 44 : 32} />
                  <TileName className="cw-who" among={names}>
                    {name(seat)}
                  </TileName>
                  <span className="cw-made">
                    Cards {total - keys} + keys {keys}
                  </span>
                  {byGold(count, theirs) && (
                    <span className="cw-gold">
                      <CoinSign />
                      {gold}
                      <span className="cc-sr"> gold left</span>
                    </span>
                  )}
                  <span className="cw-score">
                    {total}
                    <span className="cc-sr"> {noun(total, 'point')}</span>
                  </span>
                  <Icon name="chevronRight" />
                </button>
              </li>
            );
          })}
        </ul>
        <p className="cw-hint">Pick a player to see how their castle scored</p>
        {count.awards.length > 0 && (
          <ul className="cw-tiles" aria-label="Achievements">
            {count.awards.map((given, i) => (
              <li
                key={given.award}
                className="cw-tile"
                style={nth(i)}
                // Where nothing moves, nothing rings.
                onAnimationStart={(e) => {
                  if (e.target === e.currentTarget) Sound.play('chime', i);
                }}
              >
                <Badge award={given.award} className="cw-badge" />
                <b className="cw-what">{awardName(given.award)}</b>
                <span className="cw-by">
                  <Names of={wonBy(given, view.you).map(name)} you={name(view.you)} className="cc-name" />
                </span>
                <span className="cw-with">{wonWith(given, count.castles)}</span>
              </li>
            ))}
          </ul>
        )}
        {p.actions}
      </div>
    </main>
  );
}
