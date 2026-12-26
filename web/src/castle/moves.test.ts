import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { Happening } from '../protocol/generated/castle';
import { sample } from './fake';
import { lastMove } from './moves';
import { cardName, MESSENGER } from './names';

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
    expect(lastMove([take(knight, 5)])).toEqual({ seat: 1, did: `took the ${cardName(knight)} for 5 gold` });
    expect(lastMove([take(knight)])).toEqual({ seat: 1, did: `took the ${cardName(knight)} for free` });
    // A title stands without "the".
    const majesty = idOf('his-majesty');
    expect(lastMove([take(majesty, 2)])?.did).toBe(`took ${cardName(majesty)} for 2 gold`);
  });

  it('tells no more of a card face down than everybody may know', () => {
    expect(lastMove([take(null)])).toEqual({ seat: 1, did: 'placed a card face down' });
    expect(lastMove(sample('closed-row').view.happened)).toEqual({ seat: 4, did: 'placed a card face down' });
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

  it('is none where nobody moved, and where a decision only finished a move', () => {
    expect(lastMove([])).toBeNull();
    expect(lastMove([{ t: 'gain', seat: 1, gold: 2, keys: 0, whose: 1, from: [] }])).toBeNull();
  });
});
