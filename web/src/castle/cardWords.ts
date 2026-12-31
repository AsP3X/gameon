/* What a card would do for you, in the few words there is room for at the table. The rule is the
   card's own sentence (sentences.ts), shortened; the numbers behind it are the server's. The
   explained card (CardSheet.tsx) has the sentences whole. */
import type { CardInfo, Offer } from '../protocol/generated/castle';
import { endSentence, gainWords, nowSentence } from './sentences';
import { noun } from './words';

/** What the server says of an effect: what it gives now, and the most where you decide what. */
export type Gives = Pick<Offer, 'now' | 'upTo'>;

/** Its sentence leaves open how much it is. A plain "2 keys" doesn't, nor does a discount. */
const COUNTED = ['fillTwo', 'discard', 'purses'];
/**
 * What the effect comes to now: "2 keys", or "up to 4 gold" where the card lets you decide which
 * purses or which card. There `now` is only the option with the most points, and another can give more.
 */
function comesTo({ effects }: CardInfo, { now, upTo }: Gives): string | null {
  if (!effects.some((e) => COUNTED.includes(e.kind) || (e.kind === 'gain' && e.per !== null))) return null;
  const words = gainWords(upTo ? [upTo] : now);
  return upTo && words !== 'nothing' ? `up to ${words}` : words;
}
/** Other players gain something too: then the number is said to be yours. */
const forOthers = ({ effects }: CardInfo): boolean => effects.some((e) => e.kind === 'opponents');

const bare = (sentence: string): string => sentence.replace(/\.$/, '');

/** "1 key for each Faith shield: 2 keys". What a padlock does comes later, so it has no number yet. */
export function nowLine(card: CardInfo, gives: Gives): string {
  const rule = bare(nowSentence(card))
      .replaceAll(' in your castle', '')
      .replace(' from now on', '')
      .replace(/^Swap the three cards of a row you pick for new ones(, and gain)?/, (_, gains?: string) =>
        gains ? 'New cards in a row you pick,' : 'New cards in a row you pick',
      )
      .replace('you throw away', 'thrown away')
      .replace('all other players', 'the others'),
    worth = comesTo(card, gives);
  // That the gold goes onto purses is in the rule.
  return worth === null ? rule : `${rule}${forOthers(card) ? '. For you' : ''}: ${worth.replaceAll(' on purses', '')}`;
}
/** "2 points for each Peasantry shield in its row and column". */
export const endLine = (card: CardInfo): string =>
  bare(endSentence(card)).replace('its row and its column', 'its row and column');

/** After the whole sentence: "That is 2 keys." */
export function thatIs(card: CardInfo, gives: Gives): string | undefined {
  const worth = comesTo(card, gives);
  if (worth === null) return undefined;
  return `${forOthers(card) ? 'For you that' : 'That'} is ${worth}${worth === 'nothing' ? ' right now' : ''}.`;
}

/** What the card itself would score over your open spots: "On your open spots: 2 to 6 points." */
export function onSpots({ least, most }: Offer, open: number): string {
  const where = open === 1 ? 'On your open spot' : least === most ? 'On each of your open spots' : 'On your open spots',
    range = least === most ? `${most}` : `${least} to ${most}`;
  return `${where}: ${range} ${noun(most, 'point')}.`;
}
