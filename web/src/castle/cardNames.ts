/* A card's name by the card's id, alone and in a sentence. No name stands here: to change one, change
   names.ts, which has them all. This file is apart from it for the cards' data, which only the game's own
   pages load. */
import { CARDS } from '../protocol/generated/castle';
import { CARD_NAME } from './names';

/** The card with this id, as the page writes it: "Queen Mother". */
export const cardName = (id: number): string => CARD_NAME[CARDS[id]?.slug ?? ''] ?? '';

/** A card in the middle of a sentence: "the Monk", but "His Majesty", who is a title already. */
export function theCard(id: number | null): string {
  if (id === null) return 'a face-down card';
  const name = cardName(id);
  return /^(His|Her) /.test(name) ? name : `the ${name}`;
}
