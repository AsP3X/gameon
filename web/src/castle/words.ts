/* The small words that the game's sentences are made of, and what makes a player's name safe to say. */

/** "key" for one, "keys" for any other number. */
export const noun = (n: number, one: string): string => (n === 1 ? one : `${one}s`);
/** "1 key", "3 keys". */
export const amount = (n: number, one: string): string => `${n} ${noun(n, one)}`;

/** "a, b and c". */
export const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;

/** Words at the head of a sentence: "The Monk". */
export const capital = (words: string): string => `${words.charAt(0).toUpperCase()}${words.slice(1)}`;

/** Characters that turn the direction of a text, or end such a turn. None of them is to be seen. */
const TURNS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** A name without them. Letters that run the other way do so by themselves. */
export const plain = (name: string): string => name.replace(TURNS, '');
