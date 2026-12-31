import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Gain, Offer } from '../protocol/generated/castle';
import { endLine, nowLine, onSpots, thatIs } from './cardWords';
import { sample } from './fake';

const by = (slug: string): CardInfo => {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card;
};
const gain = (gold: number, keys = 0, purses = 0): Gain => ({ gold, keys, purses });
/** What an offer says of a card's effect: what it gives, and for a card that asks the most it can. */
const gives = (now: Gain[], upTo: Gain | null = null): Pick<Offer, 'now' | 'upTo'> => ({ now, upTo });

describe('what a picked card does, in one line', () => {
  it.each<[string, Gain[], string, Gain?]>([
    ['monk', [gain(0, 2)], '1 key for each Faith shield: 2 keys'],
    // It has nothing to count: the sentence has the number already.
    ['judge', [gain(0, 2)], '2 keys'],
    ['philosopher', [gain(0)], 'Castle cards cost you 1 gold less'],
    ['royal-guard', [gain(0, 1)], 'All players gain 1 key'],
    // Counted, and none there.
    [
      'barbarian',
      [gain(0), gain(0, 2)],
      '1 gold for each Scholarship shield of one neighbour, or 2 keys: nothing or 2 keys',
    ],
    ['banker', [gain(0, 0, 4), gain(0, 3)], '2 gold on each of your purses, or 3 keys: 4 gold or 3 keys'],
    // The most of what it lets you decide, which can be more than the option its points are for.
    ['steward', [gain(0, 0, 5)], 'Fill two of your purses to the top: up to 14 gold', gain(0, 0, 14)],
    ['gravedigger', [gain(0)], 'Discard a card from the Village row and gain its price in gold: up to 4 gold', gain(4)],
    ['gravedigger', [gain(0)], 'Discard a card from the Village row and gain its price in gold: nothing', gain(0)],
    // Nothing to decide: two purses have room, or one card is left there.
    ['steward', [gain(0, 0, 7)], 'Fill two of your purses to the top: 7 gold'],
    ['gravedigger', [gain(3)], 'Discard a card from the Village row and gain its price in gold: 3 gold'],
    ['innkeeper', [gain(0, 0, 4)], '2 gold on each of your purses, and the others gain 2 gold. For you: 4 gold'],
    // What a padlock does comes later, and is counted then.
    ['relic-guard', [], '2 gold for each Faith shield'],
    ['ambassador', [], 'New cards in a row you pick'],
    ['village-elder', [], 'New cards in a row you pick, 2 keys for each Scholarship shield thrown away'],
    ['puppeteer', [], 'Do what a card above, below, left or right of it does'],
  ])('%s', (slug, now, says, upTo) => {
    expect(nowLine(by(slug), gives(now, upTo))).toBe(says);
  });

  it('and what it scores', () => {
    expect(endLine(by('monk'))).toBe('2 points for each Peasantry shield in its row and column');
    expect(endLine(by('philosopher'))).toBe('10 points if you have no Military shield');
    // Where it counts stays: a card can count in its row only, too.
    expect(endLine(by('chaplain'))).toBe('2 points for each Village card in your castle');
  });

  it('for every card, without a full stop at the end', () => {
    for (const card of CARDS) {
      expect(nowLine(card, gives([gain(1)]))).toMatch(/[^.]$/);
      expect(endLine(card)).toMatch(/[^.]$/);
    }
  });
});

describe('the numbers behind an explained card', () => {
  it('say what its effect comes to, where the sentence does not', () => {
    expect(thatIs(by('monk'), gives([gain(0, 2)]))).toBe('That is 2 keys.');
    expect(thatIs(by('monk'), gives([gain(0)]))).toBe('That is nothing right now.');
    expect(thatIs(by('steward'), gives([gain(0, 0, 5)], gain(0, 0, 14)))).toBe('That is up to 14 gold on purses.');
    expect(thatIs(by('gravedigger'), gives([gain(0)], gain(4)))).toBe('That is up to 4 gold.');
    expect(thatIs(by('gravedigger'), gives([gain(3)]))).toBe('That is 3 gold.');
    expect(thatIs(by('innkeeper'), gives([gain(0, 0, 4)]))).toBe('For you that is 4 gold on purses.');
    expect(thatIs(by('judge'), gives([gain(0, 2)]))).toBeUndefined();
    expect(thatIs(by('philosopher'), gives([gain(0)]))).toBeUndefined();
    expect(thatIs(by('relic-guard'), gives([]))).toBeUndefined();
  });

  it('give the range over the open spots, never the best one alone', () => {
    const { view } = sample('turn-4'),
      offer = (slug: string): Offer => {
        const found = view.mine.offers.find((o) => o.card === by(slug).id);
        if (!found) throw new Error(`No offer for ${slug}`);
        return found;
      };
    expect(onSpots(offer('monk'), 6)).toBe('On your open spots: 2 to 6 points.');
    expect(onSpots(offer('philosopher'), 6)).toBe('On each of your open spots: 10 points.');
    expect(onSpots({ ...offer('monk'), least: 1, most: 1 }, 1)).toBe('On your open spot: 1 point.');
  });
});
