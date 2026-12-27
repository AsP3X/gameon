/* What a new view says aloud, for whoever does not see it: whose card went where, what you have from
   it, and that it is your turn. The numbers and names are the ones the page shows. */
import type { TableInfo, View } from '../protocol/generated/castle';
import { lastMove, moverOf } from './moves';
import { DECK_NAME, gainWords } from './sentences';
import { yourTurn } from './turns';

/**
 * One sentence for each thing the view tells, in order. Names are text: another player typed them.
 * `called` is the turn that was told of already, if it was yours. `forYou`: a move of yours in this view is
 * one the server made for you.
 */
export function spoken(view: View, table: TableInfo, called = -1, forYou = false): string[] {
  const { you, happened } = view,
    says: string[] = [],
    move = lastMove(happened),
    mine = { gold: 0, keys: 0, purses: 0 };
  if (move) says.push(`${moverOf(move.seat, view, table, forYou)} ${move.did}.`);
  for (const h of happened) {
    if (h.t === 'gain' && h.seat === you) {
      mine.gold += h.gold;
      mine.keys += h.keys;
    }
    if (h.t === 'purse' && h.seat === you) mine.purses += h.gold;
  }
  if (mine.gold + mine.keys + mine.purses > 0) says.push(`${gainWords([mine])} for you.`);
  for (const h of happened) if (h.t === 'closed') says.push(`The ${DECK_NAME[h.deck]} row is closed.`);
  // A key of yours goes before your card: the turn is the same one. A card that asks has its own title.
  const still = happened.some((h) => h.t === 'key' && h.seat === you);
  if (view.active === you && view.phase === 'turn' && !still && view.turn !== called) {
    const { number, of } = yourTurn(view);
    says.push(`Your turn, ${number} of ${of}.`);
  }
  return says;
}
