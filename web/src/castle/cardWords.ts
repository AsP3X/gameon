/* What a card would do for you, in the few words there is room for at the table. The rule is the
   card's own sentence (sentences.ts), shortened; the numbers behind it are the server's. The
   explained card (CardSheet.tsx) has the sentences whole. */
import type { CardInfo, Gain, Offer } from '../protocol/generated/castle';
import { endSentence, gainWords, nowSentence } from './sentences';

/**
 * What the effect comes to now: "2 keys", or "up to 4 gold" where the card lets you decide which
 * purses or which card. None where its sentence says it all: "2 keys", or a discount.
 */
function comesTo({ effects }: CardInfo, gains: Gain[]): string | null {
  const decides = effects.some((e) => e.kind === 'fillTwo' || e.kind === 'discard');
  if (!decides && !effects.some((e) => e.kind === 'purses' || (e.kind === 'gain' && e.per !== null))) return null;
  const words = gainWords(gains);
  return decides && words !== 'nothing' ? `up to ${words}` : words;
}
/** Other players gain something too: then the number is said to be yours. */
const forOthers = ({ effects }: CardInfo): boolean => effects.some((e) => e.kind === 'opponents');

const bare = (sentence: string): string => sentence.replace(/\.$/, '');

/** "1 key for each Faith shield: 2 keys". */
export function nowLine(card: CardInfo, gains: Gain[]): string {
  const rule = bare(nowSentence(card))
      .replaceAll(' in your castle', '')
      .replace(' from now on', '')
      .replace('all other players', 'the others'),
    worth = comesTo(card, gains);
  // That the gold goes onto purses is in the rule.
  return worth === null ? rule : `${rule}${forOthers(card) ? '. For you' : ''}: ${worth.replaceAll(' on purses', '')}`;
}
/** "2 points for each Peasantry shield in its row and column". */
export const endLine = (card: CardInfo): string =>
  bare(endSentence(card)).replace('its row and its column', 'its row and column');

/** After the whole sentence: "That is 2 keys." */
export function thatIs(card: CardInfo, gains: Gain[]): string | undefined {
  const worth = comesTo(card, gains);
  if (worth === null) return undefined;
  return `${forOthers(card) ? 'For you that' : 'That'} is ${worth}${worth === 'nothing' ? ' right now' : ''}.`;
}

/** What the card itself would score over your open spots: "On your open spots: 2 to 6 points." */
export function onSpots({ least, most }: Offer, open: number): string {
  const where = open === 1 ? 'On your open spot' : least === most ? 'On each of your open spots' : 'On your open spots',
    range = least === most ? `${most}` : `${least} to ${most}`;
  return `${where}: ${range} ${most === 1 ? 'point' : 'points'}.`;
}
