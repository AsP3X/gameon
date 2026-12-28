/* "You win by 9": the title of the winning screen, and of every castle that is looked at from there. And
   whether gold had to decide. */
import type { ReactNode } from 'react';
import type { CastleCount, Count } from '../protocol/generated/castle';
import { Name } from './Name';

/** Who won, and by how much. Only names are cut when the line is too short for all of it. */
export function winLine(count: Count, you: number, name: (seat: number) => string): { long: boolean; line: ReactNode } {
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

/** Somebody has as many points and another place: gold decided between them. */
export const byGold = (count: Count, { seat, total, place }: CastleCount): boolean =>
  count.castles.some((c) => c.seat !== seat && c.total === total && c.place !== place);
