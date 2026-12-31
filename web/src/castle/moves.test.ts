import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { Happening, View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { sample } from './fake';
import { atItsPrice, briefly, gainOf, lastMove, whereTo } from './moves';
import type { Gone } from './moves';
import { MESSENGER } from './names';
import { capital } from './words';

const idOf = (slug: string): number => CARDS.find((c) => c.slug === slug)?.id ?? -1;
const take = (card: number | null, paid = 0): Happening => ({
  t: 'take',
  seat: 1,
  deck: 'castle',
  slot: 0,
  up: card !== null,
  card,
  row: 0,
  col: 0,
  paid,
});

describe('the last move in words', () => {
  it('names the card and what was paid', () => {
    const knight = idOf('knight');
    const full = (card: number, paid?: number): string | null => {
      const move = lastMove([take(card, paid)]);
      return move && atItsPrice(move);
    };
    expect(lastMove([take(knight, 5)])).toEqual({
      seat: 1,
      did: `took the ${cardName(knight)}`,
      paid: 5,
      card: knight,
    });
    expect(full(knight, 5)).toBe(`took the ${cardName(knight)} for 5 gold`);
    expect(full(knight)).toBe(`took the ${cardName(knight)} for free`);
    // A title stands without "the".
    const majesty = idOf('his-majesty');
    expect(full(majesty, 2)).toBe(`took ${cardName(majesty)} for 2 gold`);
  });

  it('tells no more of a card face down than everybody may know', () => {
    const down = { did: 'placed a card face down', paid: 0, card: null };
    expect(lastMove([take(null)])).toEqual({ seat: 1, ...down });
    expect(atItsPrice({ seat: 1, ...down })).toBe(down.did);
    expect(lastMove(sample('closed-row').view.happened)).toEqual({ seat: 4, ...down });
  });

  it('has fewer words for a card face down, and none for a card with its name or a key', () => {
    expect(briefly({ seat: 1, did: 'placed a card face down', paid: 0, card: null })).toBe('played face down');
    for (const happened of [take(3), { t: 'key', seat: 2, use: 'cards' }] satisfies Happening[]) {
      const move = lastMove([happened]);
      expect(move && briefly(move)).toBeUndefined();
    }
  });

  it('says what a key was spent on', () => {
    expect(
      lastMove([
        { t: 'key', seat: 2, use: 'move' },
        { t: 'messenger', to: 'castle' },
      ]),
    ).toEqual({ seat: 2, did: `moved the ${MESSENGER}` });
    expect(lastMove([{ t: 'key', seat: 2, use: 'cards' }])).toEqual({ seat: 2, did: 'brought new cards' });
  });

  it('says whose padlock was used, and nothing for a turn that ended without one', () => {
    const { view } = sample('new-row'),
      used: Happening = { t: 'unlock', seat: 0, at: 1, beside: null };
    const did = `used the ${cardName(idOf('village-elder'))}’s padlock`;
    expect(lastMove([used], view.seats)).toEqual({ seat: 0, did });
    // What another card does is still done with this one's padlock.
    expect(lastMove([{ ...used, beside: 0 }], view.seats)).toEqual({ seat: 0, did });
    expect(lastMove([{ ...used, at: 40 }], view.seats)).toEqual({ seat: 0, did: 'used a padlock' });
    expect(lastMove([{ t: 'endTurn', seat: 0 }], view.seats)).toBeNull();
  });

  it('is none where nobody moved, and where a decision only finished a move', () => {
    expect(lastMove([])).toBeNull();
    expect(lastMove([{ t: 'gain', seat: 1, gold: 2, keys: 0, whose: 1, from: [] }])).toBeNull();
  });
});

describe('what a move brought you', () => {
  it('is the sum of all it gave to your seat, with what the first half of it gave', () => {
    const gain = (seat: number, gold: number, keys: number): Happening => ({
      t: 'gain',
      seat,
      gold,
      keys,
      whose: 1,
      from: [],
    });
    const happened: Happening[] = [
      take(3),
      gain(1, 5, 0),
      gain(0, 2, 0),
      gain(0, 1, 1),
      { t: 'purse', seat: 0, at: 1, gold: 2 },
      { t: 'purse', seat: 1, at: 1, gold: 3 },
    ];
    expect(gainOf(happened, 0)).toEqual({ gold: 3, keys: 1, purses: 2 });
    expect(gainOf([gain(0, 0, 2)], 0, { gold: 3, keys: 1, purses: 2 })).toEqual({ gold: 3, keys: 3, purses: 2 });
    expect(gainOf([], 0)).toEqual({ gold: 0, keys: 0, purses: 0 });
    // Your own gold that you put on a purse is no gain.
    const stowed: Happening[] = [
      { t: 'stow', seat: 0, gold: 2, left: 0 },
      { t: 'purse', seat: 0, at: 1, gold: 2 },
    ];
    expect(gainOf(stowed, 0)).toEqual({ gold: 0, keys: 0, purses: 0 });
  });
});

describe('what became of a card that is gone from the rows', () => {
  const knight = idOf('knight'),
    jester = idOf('jester'),
    banker = idOf('banker');
  const the = (id: number): string => `the ${cardName(id)}`;
  /** The rows of view-turn-4: Knight, Jester and Banker lie in the Castle row. */
  const rows = (castle?: number[]): View['rows'] => {
    const { rows: drawn } = sample('turn-4').view;
    return castle ? { ...drawn, castle: { ...drawn.castle, cards: castle } } : drawn;
  };
  const after = (card: number, castle: number[], happened: Happening[]): Gone =>
    whereTo(card, rows(), { rows: rows(castle), happened });
  const away = (slot: number, seat: number | null = null): Happening => ({ t: 'discard', seat, deck: 'castle', slot });
  const comes = (slot: number, card: number): Happening => ({ t: 'fill', deck: 'castle', slot, card });

  it('somebody took it', () => {
    expect(after(knight, [jester, banker, 5], [take(knight, 5), comes(2, 5)])).toEqual({
      seat: 1,
      did: `took ${the(knight)}`,
    });
  });

  it('somebody placed it face down: the server names no card, but it lay there for all to see', () => {
    const down: Happening[] = [{ ...take(null), slot: 1 } as Happening, comes(2, 5)];
    expect(after(jester, [knight, banker, 5], down)).toEqual({ seat: 1, did: `placed ${the(jester)} face down` });
  });

  it('somebody spent a key on new cards', () => {
    const swept: Happening[] = [
      { t: 'key', seat: 2, use: 'cards' },
      away(2),
      away(1),
      away(0),
      comes(0, 5),
      comes(1, 13),
      comes(2, 14),
    ];
    for (const card of [knight, jester, banker])
      expect(after(card, [5, 13, 14], swept)).toEqual({
        seat: 2,
        did: `brought new cards, and ${the(card)} is gone`,
      });
  });

  it("somebody's card threw it away", () => {
    // The slots are those of the moment: with the Knight gone, the Banker lies at 1.
    const thrown = [take(knight), away(1, 3), comes(1, 5), comes(2, 13)];
    expect(after(banker, [jester, 5, 13], thrown)).toEqual({ seat: 3, did: `threw away ${the(banker)}` });
  });

  it('its row left the game', () => {
    expect(after(banker, [], [take(knight), { t: 'closed', deck: 'castle' }])).toEqual({
      seat: null,
      did: `The Castle row is closed, and ${the(banker)} is out of the game`,
    });
  });

  it('nobody knows, when a view in between was missed: then nobody is named', () => {
    const gone = { seat: null, did: `${capital(the(jester))} is gone from the row` };
    expect(after(jester, [5, 13, 14], [])).toEqual(gone);
    // A key swept the row in the view that was missed. The Jester lay at slot 1 before, not any more.
    const down: Happening[] = [{ ...take(null), slot: 1 } as Happening, comes(2, 14)];
    expect(after(jester, [5, 13, 14], down)).toEqual(gone);
    // A card that is named was taken all the same.
    expect(after(jester, [5, 13, 14], [take(jester)]).did).toBe(`took ${the(jester)}`);
    // A title stands without "the" here too.
    const majesty = idOf('his-majesty');
    expect(after(majesty, [], []).did).toBe(`${cardName(majesty)} is gone from the row`);
  });
});
