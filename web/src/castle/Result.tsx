/* The result, as the frames `Castle-Result` and `Castle-Phone-Count` draw it: who won, the places,
   a castle with what every card scored, and the awards. The castle is yours until another player is
   picked. What is shown is the server's, and "Play again" is asked of it. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useTitle } from '../gameon/Frame';
import { Icon } from '../gameon/icons';
import type { AwardGiven, CastleCount, Count, TableInfo, View } from '../protocol/generated/castle';
import { Avatar, seatColor } from './Avatar';
import { cardName } from './cardNames';
import type { CastleClient } from './client';
import { CastleOf, CountedCastle, Crown, many, nameAt, useMedia, WIDE } from './Counted';
import { Name, Names, TileName } from './Name';
import { GAME, SHIELD_NAME } from './names';
import { CoinSign, KeySign } from './signs';
import { amount, list, noun } from './words';

/** Who won, and by how much. Only names are cut when the line is too short for all of it. */
function winLine(count: Count, you: number, name: (seat: number) => string): { long: boolean; line: ReactNode } {
  const first = count.castles.filter((c) => c.place === 1),
    seats = first.map((c) => c.seat).sort((a, b) => Number(b === you) - Number(a === you) || a - b),
    [one = you, two = you] = seats;
  // "You" is never what gives way.
  const cut = (seat: number): ReactNode =>
    seat === you ? (
      'You'
    ) : (
      <Name className="cc-name" hugs>
        {name(seat)}
      </Name>
    );
  const say = (words: string, line: ReactNode) => ({ long: words.length > 20, line });
  if (seats.length > 2) {
    const words = seats.includes(you)
      ? `You and ${seats.length - 1} others share the win`
      : `${seats.length} players share the win`;
    return say(words, words);
  }
  if (seats.length === 2)
    return say(
      `${name(one)} and ${name(two)} share the win`,
      <>
        {cut(one)} and {cut(two)} share the win
      </>,
    );
  const behind = Math.max(0, ...count.castles.filter((c) => c.place > 1).map((c) => c.total)),
    by = (first[0]?.total ?? 0) - behind,
    how = `${one === you ? 'win' : 'wins'} ${by ? `by ${by}` : 'with more gold'}`;
  return say(
    `${name(one)} ${how}`,
    <>
      {cut(one)}
      {/* One text: a space of its own is not drawn in this line. */}
      {` ${how}`}
    </>,
  );
}

const AWARD: Record<AwardGiven['award'], string> = {
  strongestRow: 'Strongest row',
  bestCard: 'Best single card',
  fullestPurses: 'Fullest purses',
  mostKeys: 'Most keys left',
  cheapest: 'Cheapest castle',
  mostOfOneShield: 'Most shields of one kind',
};

/** Which row of a castle is worth `value`: the server names the points, and the row that has them. */
function rowWorth(castle: CastleCount | undefined, value: number): string | null {
  const row = [0, 3, 6].findIndex(
    (from) => castle?.cards.slice(from, from + 3).reduce((n, c) => n + c.points, 0) === value,
  );
  return ['top row', 'middle row', 'bottom row'][row] ?? null;
}

/**
 * What an award was won with: "27 points, bottom row", "6 keys". Two who are equal have it each; beside
 * their names there is no room for a row, two cards or two kinds of shield as well.
 */
function wonWith({ award, value, winners }: AwardGiven, castles: CastleCount[]): string {
  const each = winners.length > 1 ? ' each' : '';
  const some = <T,>(of: (winner: AwardGiven['winners'][number]) => T | null): T[] => [
    ...new Set(winners.map(of).filter((x) => x !== null)),
  ];
  const points = `${amount(value, 'point')}${each}`;
  switch (award) {
    case 'strongestRow': {
      const rows = some((w) => rowWorth(castles[w.seat], value));
      return rows.length === 1 && !each ? `${points}, ${rows[0] ?? ''}` : points;
    }
    case 'bestCard': {
      const cards = some((w) => w.card);
      return cards.length === 1 ? `${cards.map(cardName).join('')}, ${points}` : points;
    }
    case 'fullestPurses':
      return each ? `${value} gold each` : `${value} gold on purses`;
    case 'mostKeys':
      return `${amount(value, 'key')}${each}`;
    case 'cheapest':
      return `${value} gold${each}`;
    case 'mostOfOneShield': {
      const kinds = some((w) => w.shield).map((s) => SHIELD_NAME[s]);
      const kind = kinds.length === 1 ? ` ${kinds[0] ?? ''}` : '';
      return `${value}${kind} ${noun(value, 'shield')}${each}`;
    }
  }
}

const Medal = () => (
  <span className="cc-medal" aria-hidden="true">
    <svg viewBox="0 0 24 24">
      <path d="m15.477 12.89 1.515 8.526a.5.5 0 0 1-.81.47l-3.58-2.687a1 1 0 0 0-1.197 0l-3.586 2.686a.5.5 0 0 1-.81-.469l1.514-8.526" />
      <circle cx="12" cy="8" r="6" />
    </svg>
  </span>
);

export function Result(p: {
  view: View;
  table: TableInfo;
  send: CastleClient['send'];
  /** Gives the seat up and goes to the home: the page around this does both. */
  onLeave: () => void;
  /** Somebody plays again already, and the table waits: the way there, instead of asking for it. */
  onWaiting?: () => void;
  /** Nothing can be asked of the server for now. */
  offline?: boolean;
}) {
  const { view, table, send, onLeave, onWaiting, offline = false } = p;
  const wide = useMedia(WIDE),
    title = useTitle(`GameOn · ${GAME.name} · The result`);
  const [picked, setPicked] = useState(view.you);
  const [asked, setAsked] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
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
  /** Equal points, and gold decided. */
  const byGold = ({ seat, total, place }: CastleCount): boolean =>
    count.castles.some((c) => c.seat !== seat && c.total === total && c.place !== place);

  const again = async (): Promise<void> => {
    setAsked(true);
    setRefused(null);
    const answer = await send({ t: 'castle.again' });
    // Accepted, the lobby of the next game takes this page's place.
    if (answer.ok) return;
    setAsked(false);
    setRefused(answer.message);
  };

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
                  onClick={() => setPicked(seat)}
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
                    {byGold(theirs) && (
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
        {count.awards.length > 0 && (
          <ul className="cc-awards" aria-label="Awards">
            {count.awards.slice(0, wide ? 4 : 2).map((given) => {
              const who = given.winners.map((w) => name(w.seat));
              return (
                <li key={given.award} className={list(who).length > 10 ? 'cc-award cc-crowd' : 'cc-award'}>
                  <Medal />
                  <small>{AWARD[given.award]}</small>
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
        <div className="cc-actions">
          {offline ? (
            <p className="cc-refused" role="status">
              Not connected. Trying again…
            </p>
          ) : (
            refused !== null && (
              <p className="cc-refused" role="alert">
                {refused}
              </p>
            )
          )}
          <button type="button" className="cc-chip" onClick={onLeave}>
            Leave
          </button>
          {onWaiting ? (
            <button type="button" className="cc-again" onClick={onWaiting}>
              To the waiting room
            </button>
          ) : (
            <button type="button" className="cc-again" disabled={asked || offline} onClick={() => void again()}>
              Play again
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
