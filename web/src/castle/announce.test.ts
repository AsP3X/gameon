/* What a view says aloud for whoever does not see it. */
import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { Happening, View } from '../protocol/generated/castle';
import { opening, spoken } from './announce';
import { cardName } from './cardNames';
import { sample } from './fake';
import { MESSENGER } from './names';

const { table } = sample('turn-4');
const at = (turn: number, happened: Happening[], change: Partial<View> = {}): string[] =>
  spoken({ ...sample('turn-4').view, turn, active: turn % 4, happened, ...change }, table);
const knight = CARDS.findIndex((card) => card.slug === 'knight');
const take = (seat: number, card: number | null = knight, paid = 5): Happening => ({
  t: 'take',
  seat,
  deck: 'castle',
  slot: 0,
  up: card !== null,
  card,
  row: 1,
  col: 0,
  paid,
});
const gain = (seat: number, gold: number, keys: number): Happening => ({
  t: 'gain',
  seat,
  gold,
  keys,
  whose: 1,
  from: [0],
});

describe('what is said aloud when the game starts', () => {
  const starts = (active: number, change: Partial<View> = {}): string[] =>
    opening({ ...sample('first').view, turn: 0, active, happened: [], ...change }, table);

  it('is who begins', () => {
    expect(starts(1)).toEqual(['Calico begins.']);
    expect(starts(0)).toEqual(['You begin.']);
  });

  it('is nothing once somebody has done something', () => {
    expect(starts(1, { happened: [{ t: 'key', seat: 1, use: 'cards' }] })).toEqual([]);
    expect(starts(2, { turn: 1 })).toEqual([]);
  });

  it('is one line of text whatever a player is called', () => {
    const other = structuredClone(table),
      [, calico] = other.players;
    if (calico) calico.name = '\u202eevil\u2066';
    expect(opening({ ...sample('first').view, active: 1 }, other)).toEqual(['evil begins.']);
  });
});

describe('what is said aloud', () => {
  it('is the table’s move, and not yours, when the server made it for you', () => {
    const says = (happened: Happening[], table_ = true): string[] =>
      spoken({ ...sample('turn-4').view, turn: 13, active: 1, happened }, table, -1, table_);
    expect(says([{ t: 'key', seat: 0, use: 'move' }])).toEqual([`The table moved the ${MESSENGER}.`]);
    expect(says([take(0), gain(0, 7, 0)])).toEqual([
      `The table took the ${cardName(knight)} for 5 gold.`,
      '7 gold for you.',
    ]);
    // Of others the page can't tell, and needs not.
    expect(says([take(1)])).toEqual([`Calico took the ${cardName(knight)} for 5 gold.`]);
    expect(says([take(0)], false)).toEqual([`You took the ${cardName(knight)} for 5 gold.`]);
  });

  it('is whose card went where, what it brought you, and your turn', () => {
    expect(at(12, [])).toEqual(['Your turn, 4 of 9.']);
    expect(at(10, [take(1)])).toEqual([`Calico took the ${cardName(knight)} for 5 gold.`]);
    expect(at(10, [take(1), gain(1, 3, 0), gain(0, 0, 2)])).toEqual([
      `Calico took the ${cardName(knight)} for 5 gold.`,
      '2 keys for you.',
    ]);
    expect(at(12, [take(3, null, 0), gain(3, 6, 2)])).toEqual(['Anne placed a card face down.', 'Your turn, 4 of 9.']);
  });

  it('is your own move too, with all it gave in one line', () => {
    expect(at(13, [take(0), gain(0, 3, 0), gain(0, 1, 1), { t: 'purse', seat: 0, at: 1, gold: 2 }])).toEqual([
      `You took the ${cardName(knight)} for 5 gold.`,
      '4 gold, 1 key and 2 gold on purses for you.',
    ]);
  });

  it('is where the last gold went, and once that yours is to be placed', () => {
    const { view } = sample('purses'),
      spoke = (happened: Happening[], change: Partial<View> = {}): string[] =>
        spoken({ ...view, happened, ...change }, table);
    const asks = 'All turns are played. Say where your gold goes.';
    expect(spoke([take(3, null, 0)])).toEqual(['Anne placed a card face down.', asks]);
    // Somebody went away or came back: nothing happened.
    expect(spoke([])).toEqual([]);
    expect(
      spoke([
        { t: 'stow', seat: 1, gold: 3, left: 2 },
        { t: 'purse', seat: 1, at: 0, gold: 3 },
      ]),
    ).toEqual(['Calico put 3 gold on purses and kept 2.']);
    const leftover = { seats: [1], purses: null };
    expect(
      spoke(
        [
          { t: 'stow', seat: 0, gold: 3, left: 0 },
          { t: 'purse', seat: 0, at: 2, gold: 3 },
        ],
        { leftover },
      ),
    ).toEqual(['You put 3 gold on purses.']);
    expect(spoke([{ t: 'stow', seat: 0, gold: 0, left: 1 }], { leftover })).toEqual(['You kept 1 gold.']);
  });

  it('tells of a key and of a row that closes, and does not call the turn again after your key', () => {
    expect(
      at(13, [
        { t: 'key', seat: 1, use: 'move' },
        { t: 'messenger', to: 'castle' },
      ]),
    ).toEqual([`Calico moved the ${MESSENGER}.`]);
    expect(at(12, [{ t: 'key', seat: 0, use: 'cards' }])).toEqual(['You brought new cards.']);
    expect(at(13, [take(0, null, 0), { t: 'closed', deck: 'castle' }])).toEqual([
      'You placed a card face down.',
      'The Castle row is closed.',
    ]);
  });

  it('tells of a padlock, what it brought and what became of the keys on cards', () => {
    const { view } = sample('new-row'),
      spoke = (happened: Happening[], change: Partial<View> = {}): string[] =>
        spoken({ ...view, happened, ...change }, table),
      guard = `You used the ${cardName(CARDS.findIndex((card) => card.slug === 'relic-guard'))}’s padlock.`;
    const used: Happening = { t: 'unlock', seat: 0, at: 3, beside: null };
    // Your turn goes on, and is not called again.
    expect(spoke([used, { ...gain(0, 2, 0), whose: 0 } as Happening])).toEqual([guard, '2 gold for you.']);
    expect(spoke([{ t: 'keys', seat: 0, from: [0, 3] }], { phase: 'purses' })).toContain(
      '2 keys from your cards are yours again.',
    );
    expect(spoke([{ t: 'keys', seat: 0, from: [3] }], { phase: 'purses' })).toContain(
      '1 key from your cards is yours again.',
    );
    // What others get back is on the table to see.
    expect(spoke([{ t: 'keys', seat: 2, from: [3] }], { phase: 'purses' }).join(' ')).not.toContain('yours again');
  });

  it('calls no turn while your card asks you something: that has a title of its own', () => {
    expect(at(12, [take(0)], { phase: 'choice' })).toEqual([`You took the ${cardName(knight)} for 5 gold.`]);
  });

  it('is one line of text whatever a player is called: nothing in a name turns what follows it', () => {
    const other = structuredClone(table),
      [, calico] = other.players;
    if (calico) calico.name = '\u202eevil\u2066 \u0623\u062d\u0645\u062f';
    expect(spoken({ ...sample('turn-4').view, turn: 10, active: 2, happened: [take(1)] }, other)).toEqual([
      `evil \u0623\u062d\u0645\u062f took the ${cardName(knight)} for 5 gold.`,
    ]);
  });

  it('is nothing for a view that tells nothing new to you', () => {
    expect(at(13, [])).toEqual([]);
  });
});
