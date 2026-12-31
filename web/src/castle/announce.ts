/* What a new view says aloud, for whoever does not see it: whose card went where, what you have from
   it, and that it is your turn. The numbers and names are the ones the page shows. */
import type { TableInfo, View } from '../protocol/generated/castle';
import { atItsPrice, gainOf, isGain, lastMove, moverOf } from './moves';
import { DECK_NAME } from './names';
import { gainWords } from './sentences';
import { yourTurn } from './turns';
import { amount } from './words';

/** Who begins, for the start of a game: nobody has done anything yet. */
export const opening = (view: View, table: TableInfo): string[] =>
  view.turn > 0 || view.happened.length
    ? []
    : [`${moverOf(view.active, view, table, false)} ${view.active === view.you ? 'begin' : 'begins'}.`];

/**
 * One sentence for each thing the view tells, in order. Names are text: another player typed them.
 * `called` is the turn that was told of already, if it was yours. `forYou`: a move of yours in this view is
 * one the server made for you.
 */
export function spoken(view: View, table: TableInfo, called = -1, forYou = false): string[] {
  const { you, happened } = view,
    says: string[] = [],
    move = lastMove(happened, view.seats),
    mine = gainOf(happened, you);
  if (move) says.push(`${moverOf(move.seat, view, table, forYou)} ${atItsPrice(move)}.`);
  if (isGain(mine)) says.push(`${gainWords([mine])} for you.`);
  for (const h of happened) if (h.t === 'closed') says.push(`The ${DECK_NAME[h.deck]} row is closed.`);
  for (const h of happened)
    if (h.t === 'keys' && h.seat === you)
      says.push(`${amount(h.from.length, 'key')} from your cards ${h.from.length === 1 ? 'is' : 'are'} yours again.`);
  // The last card has been placed, by whomever, and there is gold of yours to place.
  if (view.leftover?.purses && happened.some((h) => !['stow', 'purse', 'keys'].includes(h.t)))
    says.push('All turns are played. Say where your gold goes.');
  // A key or a padlock of yours goes before your card: the turn is the same one. A card that asks has its own title.
  const still = happened.some((h) => (h.t === 'key' || h.t === 'unlock') && h.seat === you);
  if (view.active === you && view.phase === 'turn' && !still && view.turn !== called) {
    const { number, of } = yourTurn(view);
    says.push(`Your turn, ${number} of ${of}.`);
  }
  return says;
}
