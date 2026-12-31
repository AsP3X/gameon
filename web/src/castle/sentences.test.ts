/* What each card says, against the approved wording: one row for every kind of effect, of thing that
   is counted and of score, and then all 90 cards. */
import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Effect, Tally } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { MESSENGER } from './names';
import { endSentence, gainWords, inFull, nowSentence, spokenCard, spokenPlaced } from './sentences';

const by = (slug: string): CardInfo => {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card;
};

describe('what a card does now', () => {
  it.each([
    // A gain, and each thing it can count.
    ['judge', '2 keys.'],
    ['monk', '1 key for each Faith shield in your castle.'],
    ['spice-merchant', '2 gold for each Crafts shield in your castle.'],
    ['glassblower', '1 gold for each Faith and each Crafts shield in your castle.'],
    ['professor', '1 gold for each different shield in your castle.'],
    ['carpenter', '1 key for each kind of shield missing from your castle.'],
    ['vicar', '1 gold for each Village card in your castle.'],
    ['knight', '1 gold for each Castle card in your castle.'],
    ['woodcutter', '1 gold for each filled spot in your castle.'],
    ['shepherd', '1 gold for each open spot in your castle.'],
    ['chaplain', '1 gold for each card with one shield in your castle.'],
    ['goldsmith', '1 key for each card with two shields in your castle.'],
    ['pawnbroker', '1 gold for each card with a printed price of 4 in your castle.'],
    ['traveler', '3 gold for each card with a printed price of 0 in your castle.'],
    ['miraculously-cured', '1 key for each card with a purse in your castle.'],
    ['brigand', '1 key for each Castle card of one neighbour.'],
    // The other effects.
    ['royal-guard', 'All players gain 1 key.'],
    ['patron', 'All other players gain 2 gold.'],
    ['beekeeper', '2 gold on each of your purses.'],
    ['steward', 'Fill two of your purses to the top.'],
    ['gravedigger', 'Discard a card from the Village row and gain its price in gold.'],
    ['guildmaster', 'Discard a card from the Village row and gain its price in keys.'],
    ['executioner', 'Discard a card from the Castle row and gain its price in gold.'],
    ['philosopher', 'Castle cards cost you 1 gold less from now on.'],
    ['captain', 'Village cards cost you 1 gold less from now on.'],
    ['squire', 'All cards cost you 1 gold less from now on.'],
    // Two effects, one of them or both.
    ['banker', '2 gold on each of your purses, or 3 keys.'],
    ['barbarian', '1 gold for each Scholarship shield of one neighbour, or 2 keys.'],
    ['baker', '1 gold for each Peasantry shield and 1 key for each Village card in your castle.'],
    ['witch', '1 gold for each Peasantry shield in your castle, and 1 key for each Faith shield of one neighbour.'],
    ['templar', '1 gold for each Faith shield of one neighbour, and 1 key for each Military shield in your castle.'],
    ['innkeeper', '2 gold on each of your purses, and all other players gain 2 gold.'],
    ['his-holiness', '3 keys, and all other players gain 1 key.'],
    // Behind a padlock.
    ['relic-guard', '2 gold for each Faith shield in your castle.'],
    ['night-watchman', '1 gold for each Castle card of one neighbour.'],
    ['ambassador', 'Swap the three cards of a row you pick for new ones.'],
    [
      'village-elder',
      'Swap the three cards of a row you pick for new ones, and gain 2 keys for each Scholarship shield you throw away.',
    ],
    [
      'tax-collector',
      'Swap the three cards of a row you pick for new ones, and gain 3 keys for each card with a purse you throw away.',
    ],
    ['puppeteer', 'Do what a card above, below, left or right of it does.'],
  ])('%s', (slug, sentence) => {
    expect(nowSentence(by(slug))).toBe(sentence);
  });
});

describe('what a card scores at the end', () => {
  it.each([
    // Points for each thing counted: where, and what.
    ['monk', '2 points for each Peasantry shield in its row and its column.'],
    ['princess', '3 points for each Nobility shield in its row.'],
    ['nun', '3 points for each Faith shield in its column.'],
    ['architect', '2 points for each different shield in your castle.'],
    ['lookout', '4 points for each different shield in its column.'],
    ['his-holiness', '6 points for each kind of shield missing from your castle.'],
    ['chaplain', '2 points for each Village card in your castle.'],
    ['executioner', '1 point for each Castle card in your castle.'],
    ['blacksmith', '2 points for each card with two shields in your castle.'],
    ['pawnbroker', '3 points for each card with a printed price of 4 in your castle.'],
    ['patron', '5 points for each card with a printed price of 5 or more in your castle.'],
    ['alchemist', '4 points for each card with a discount in your castle.'],
    // Sets, pairs and threes.
    ['doctor', '4 points for each set of one Scholarship and one Peasantry shield.'],
    ['mercenary', '7 points for each set of one Faith, one Military and one Peasantry shield.'],
    ['judge', '3 points for each pair of one Castle and one Village card.'],
    ['general', '6 points for every three shields of the same kind.'],
    ['brigand', '7 points for every three Village cards.'],
    // Where it lies.
    ['duchess', '8 points if it lies in the top row.'],
    ['spice-merchant', '5 points if it lies in the middle row.'],
    ['farmer', '7 points if it lies in the bottom row.'],
    ['astronomer', '8 points if it lies in the left column.'],
    ['spy', '6 points if it lies in the middle column.'],
    ['captain', '8 points if it lies in the right column.'],
    ['fisherman', '4 points if it lies in a corner.'],
    ['baker', '3 points if it lies in the middle of an edge.'],
    // The rest.
    ['philosopher', '10 points if you have no Military shield.'],
    ['carpenter', '8 points if you have a face-down card.'],
    ['locksmith', '1 point for each key you have left.'],
    ['vicar', 'Its purse holds up to 5 gold. Each gold on it is worth 2 points.'],
    ['banker', '1 point for each gold on all your purses.'],
    // Only on the extra cards.
    ['relic-guard', '5 points if there is a Faith shield in its row.'],
    ['seal-cutter', '5 points if there is a Scholarship shield in its column.'],
    ['bell-ringer', '8 points if you have no card with a discount.'],
    ['tax-collector', '10 points if you have no card with a purse.'],
    ['village-elder', '12 points if you have no face-down card.'],
    ['ambassador', '1 point for each gold of the printed prices in its row.'],
    ['auctioneer', '1 point for each gold of the printed prices in its column.'],
    ['grand-archivist', '3 points for each different printed price in your castle.'],
    ['night-watchman', '4 points for each card with a padlock in your castle.'],
  ])('%s', (slug, sentence) => {
    expect(endSentence(by(slug))).toBe(sentence);
  });
});

describe('all 90 cards', () => {
  it('say two whole sentences', () => {
    expect(CARDS).toHaveLength(90);
    for (const card of CARDS)
      for (const sentence of [nowSentence(card), endSentence(card)]) {
        expect(sentence).toMatch(/^[A-Z0-9].*\.$/);
        expect(sentence).not.toMatch(/undefined|null|NaN|\[object| {2}|\.\.|,,/);
      }
  });

  it('say the same only when they do the same', () => {
    const seen = new Map<string, string>();
    for (const card of CARDS) {
      const says = `${nowSentence(card)}|${endSentence(card)}`,
        does = JSON.stringify([card.effects, card.either, card.padlock, card.score, card.purse]);
      expect(seen.get(says) ?? does).toBe(does);
      seen.set(says, does);
    }
  });
});

/* A card that has just been placed counts itself (Appendix A of the design, turn 4). The rule is
   written here a second time, as a castle with nothing but the card in it: what counts more than
   nothing there counts the card. */
describe('a card that counts itself says so', () => {
  const it_ = (card: CardInfo): string => {
    const name = cardName(card.id);
    return name.startsWith('His ') || name.startsWith('Her ') ? name : `the ${name}`;
  };
  /** How many a castle holds that has only this card, or null where the card is not what is counted. */
  const alone: { [K in Tally['kind']]: (tally: Extract<Tally, { kind: K }>, card: CardInfo) => number | null } = {
    shields: ({ of }, card) => card.shields.filter((s) => of.includes(s)).length,
    types: (_, card) => new Set(card.shields).size,
    missingTypes: () => null,
    cards: ({ deck }, card) => (card.deck === deck ? 1 : 0),
    placed: () => 1,
    empty: () => null,
    oneShield: (_, card) => (card.shields.length === 1 ? 1 : 0),
    twoShields: (_, card) => (card.shields.length === 2 ? 1 : 0),
    cost: ({ is }, card) => (card.cost === is ? 1 : 0),
    costFrom: ({ least }, card) => (card.cost >= least ? 1 : 0),
    purseCards: (_, card) => (card.purse === null ? 0 : 1),
    discountCards: (_, card) => card.effects.filter((e) => e.kind === 'discount').length,
    prices: (_, card) => card.cost,
    differentPrices: () => 1,
    padlocks: (_, card) => (card.padlock ? 1 : 0),
  };
  const countsItself = (tally: Tally, card: CardInfo): boolean =>
    ((alone[tally.kind] as (tally: Tally, card: CardInfo) => number | null)(tally, card) ?? 0) > 0;
  const does = (card: CardInfo): Effect[] => (card.padlock ? [card.padlock] : card.effects);
  /** Which of its effects count it, one answer for each. */
  const now = (card: CardInfo): boolean[] =>
    does(card).map((e) =>
      e.kind === 'purses' || e.kind === 'fillTwo'
        ? card.purse !== null
        : e.kind === 'gain' && e.per !== null && !e.neighbour && countsItself(e.per, card),
    );
  const atEnd = (card: CardInfo): boolean => {
    const { score } = card;
    if (score.kind === 'per' || score.kind === 'any') return countsItself(score.tally, card);
    if (score.kind === 'set') return score.of.some((s) => card.shields.includes(s));
    if (score.kind === 'three') return !score.village || card.deck === 'village';
    if (score.kind === 'allPurses') return card.purse !== null;
    return score.kind === 'pair';
  };
  /** Two purses out of several are chosen, so its own is only one that can be. */
  const chosen = (card: CardInfo): boolean => does(card).some((e, i) => e.kind === 'fillTwo' && now(card)[i]);
  /** What stands in the sentence for it: the card, or its purse. */
  const told = (card: CardInfo): RegExp =>
    new RegExp(`, ${it_(card)}${chosen(card) ? '’s may be one' : '(’s)? included'}(?=[,.])`, 'g');

  it('in both sentences of all 90 cards, where the rule says so and nowhere else', () => {
    for (const card of CARDS) {
      const full = inFull(card);
      expect([card.slug, told(card).test(full.now)]).toEqual([card.slug, now(card).includes(true)]);
      expect([card.slug, told(card).test(full.end)]).toEqual([card.slug, atEnd(card)]);
      // Nothing else is said differently.
      expect(full.now.replace(told(card), '')).toBe(nowSentence(card));
      expect(full.end.replace(told(card), '')).toBe(endSentence(card));
    }
    expect(CARDS.filter((card) => now(card).includes(true)).length).toBeGreaterThan(25);
    expect(CARDS.filter(atEnd).length).toBeGreaterThan(25);
  });

  it.each([
    // What it counts now, and what at the end: both, one, neither.
    [
      'monk',
      '1 key for each Faith shield in your castle, @.',
      '2 points for each Peasantry shield in its row and its column, @.',
    ],
    ['knight', '1 gold for each Castle card in your castle, @.', null],
    ['executioner', null, null],
    ['scribe', '1 gold for each Faith shield in your castle, @.', null],
    // Spots and prices, open spots and missing kinds.
    ['woodcutter', '1 gold for each filled spot in your castle, @.', null],
    ['shepherd', null, '3 points for each Peasantry shield in its row, @.'],
    ['carpenter', null, null],
    ['his-holiness', null, null],
    ['patron', null, '5 points for each card with a printed price of 5 or more in your castle, @.'],
    // A neighbour's castle holds none of your cards, and the words stand with the effect they are about.
    ['brigand', null, '7 points for every three Village cards, @.'],
    ['barbarian', null, null],
    [
      'witch',
      '1 gold for each Peasantry shield in your castle, @, and 1 key for each Faith shield of one neighbour.',
      null,
    ],
    [
      'templar',
      '1 gold for each Faith shield of one neighbour, and 1 key for each Military shield in your castle, @.',
      null,
    ],
    // Two gains from the same castle say it once.
    ['baker', '1 gold for each Peasantry shield and 1 key for each Village card in your castle, @.', null],
    // Sets and pairs.
    [
      'doctor',
      '1 gold for each Scholarship and each Peasantry shield in your castle, @.',
      '4 points for each set of one Scholarship and one Peasantry shield, @.',
    ],
    ['judge', null, '3 points for each pair of one Castle and one Village card, @.'],
    // Its purse is filled only if the player picks it.
    ['steward', `Fill two of your purses to the top, the ${cardName(by('steward').id)}’s may be one.`, null],
    // Behind a padlock: used once it lies there.
    [
      'cartographer',
      '1 gold for each Castle card in your castle, @.',
      '2 points for each card with one shield in your castle, @.',
    ],
    ['night-watchman', null, '4 points for each card with a padlock in your castle, @.'],
    ['ambassador', null, '1 point for each gold of the printed prices in its row, @.'],
    // A title needs no "the".
    ['his-majesty', null, '4 points for each Nobility shield in its column, @.'],
  ])('%s', (slug, sayNow, sayEnd) => {
    const card = by(slug),
      say = (words: string): string => words.replace('@', `${it_(card)} included`);
    expect(inFull(card)).toEqual({
      now: sayNow === null ? nowSentence(card) : say(sayNow),
      end: sayEnd === null ? endSentence(card) : say(sayEnd),
    });
  });

  it('names its purse where the purse is what is filled', () => {
    const innkeeper = by('innkeeper'),
      banker = by('banker');
    expect(inFull(innkeeper).now).toBe(
      `2 gold on each of your purses, the ${cardName(innkeeper.id)}’s included, and all other players gain 2 gold.`,
    );
    // This one has none of its own.
    expect(inFull(banker)).toEqual({ now: nowSentence(banker), end: endSentence(banker) });
  });
});

describe('what a gain brings, in words', () => {
  it.each([
    [[{ gold: 0, keys: 2, purses: 0 }], '2 keys'],
    [[{ gold: 0, keys: 1, purses: 0 }], '1 key'],
    [
      [
        { gold: 3, keys: 0, purses: 0 },
        { gold: 0, keys: 2, purses: 0 },
      ],
      '3 gold or 2 keys',
    ],
    [[{ gold: 0, keys: 0, purses: 2 }], '2 gold on purses'],
    [[{ gold: 2, keys: 1, purses: 0 }], '2 gold and 1 key'],
    [[{ gold: 1, keys: 2, purses: 4 }], '1 gold, 2 keys and 4 gold on purses'],
    [
      [
        { gold: 0, keys: 0, purses: 0 },
        { gold: 0, keys: 3, purses: 0 },
      ],
      'nothing or 3 keys',
    ],
    [[{ gold: 0, keys: 0, purses: 0 }], 'nothing'],
    [[], 'nothing'],
  ])('%j is %s', (gains, words) => {
    expect(gainWords(gains)).toBe(words);
  });
});

describe('a card read aloud', () => {
  it('has its name, deck, price, shields and both sentences', () => {
    const monk = by('monk');
    expect(spokenCard(monk, 4)).toBe(
      `${cardName(monk.id)}, Village card, costs 4 gold, Faith and Peasantry shields, moves the ${MESSENGER}. ` +
        'Now: 1 key for each Faith shield in your castle. ' +
        'At the end: 2 points for each Peasantry shield in its row and its column.',
    );
  });

  it('says one shield, two of a kind and no price as people would', () => {
    const knight = by('knight'),
      duchess = by('duchess'),
      baker = by('baker');
    expect(spokenCard(knight, 4)).toContain(
      `${cardName(knight.id)}, Castle card, costs 4 gold, Military shield. Now: `,
    );
    expect(spokenCard(duchess, 5)).toContain('costs 5 gold, two Nobility shields. Now: ');
    expect(spokenCard(baker, 0)).toContain('Village card, costs nothing, Peasantry shield. Now: ');
  });

  it('says of three shields all three, and of a padlock when it can be used', () => {
    const elder = by('village-elder');
    expect(spokenCard(elder, 5)).toBe(
      `${cardName(elder.id)}, Village card, costs 5 gold, Military, Crafts and Peasantry shields, moves the ${MESSENGER}. ` +
        'Once, with the key on it: Swap the three cards of a row you pick for new ones, and gain 2 keys for each ' +
        'Scholarship shield you throw away. At the end: 12 points if you have no face-down card.',
    );
  });

  it('says in a castle whether its key is there, where that is told', () => {
    const guard = by('relic-guard'),
      start = `${cardName(guard.id)}, Castle card, printed price 0, Military shield. 5 points now. `,
      end = 'At the end: 5 points if there is a Faith shield in its row.';
    expect(spokenPlaced(guard, 5, null, { key: true })).toBe(
      `${start}Once, with the key on it: 2 gold for each Faith shield in your castle. ${end}`,
    );
    expect(spokenPlaced(guard, 5, null, { key: false })).toBe(`${start}Its padlock is used. ${end}`);
    // In the count nobody can use it any more.
    expect(spokenPlaced(guard, 5, null)).toBe(start + end);
    // A card without a padlock has none that could be used.
    expect(spokenPlaced(by('knight'), 1, null, { key: false })).toBe(spokenPlaced(by('knight'), 1, null));
  });

  it('says of a price that it is more than you have, as the cross on its coin shows it', () => {
    expect(spokenCard(by('monk'), 4, false)).toContain('Village card, costs 4 gold, more than you have, Faith and');
    expect(spokenCard(by('monk'), 4, true)).toBe(spokenCard(by('monk'), 4));
  });

  it('says in a castle what it is worth and scores, and its printed price, which other cards count', () => {
    const vicar = by('vicar'),
      knight = by('knight');
    expect(spokenPlaced(vicar, 6, 3)).toBe(
      `${cardName(vicar.id)}, Village card, printed price 0, Faith shield. 6 points now. 3 of 5 gold on its purse. ` +
        'At the end: Its purse holds up to 5 gold. Each gold on it is worth 2 points.',
    );
    expect(spokenPlaced(knight, 1, null)).toContain('printed price 5, Military shield. 1 point now. At the end: ');
    expect(spokenPlaced(vicar, 10, 5, { after: 6 })).toContain(
      'Faith shield. 10 points now, about to fall to 6. 5 of 5 gold',
    );
    // Nobody is told what a rival's card is worth.
    expect(spokenPlaced(knight, null, null)).toContain('Military shield. At the end: ');
  });
});
