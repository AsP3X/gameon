import { describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { Outcome, Part } from '../protocol/generated/castle';
import { cardName, theCard } from './cardNames';
import { sample } from './fake';
import { measure } from './measures';
import { addsWords, beside, changeWords, few, signed, spotName, sumLine } from './sums';

const idOf = (slug: string): number => CARDS.find((c) => c.slug === slug)?.id ?? -1;
const name = (slug: string): string => cardName(idOf(slug));
const the = (slug: string): string => theCard(idOf(slug));
const up = (slug: string, points: number): Part => ({ kind: 'card', card: idOf(slug), points, spent: null });
const down: Part = { kind: 'down', card: null, points: 0, spent: null };
const keys = (points: number): Part => ({ kind: 'keys', card: null, points, spent: null });
const other = (slug: string, points: number, spent: number | null = null): Part => ({
  kind: 'other',
  card: idOf(slug),
  points,
  spent,
});
const sum = (...parts: Part[]): { adds: number; parts: Part[] } => ({
  adds: parts.reduce((n, p) => n + p.points, 0),
  parts,
});

describe('what a choice changes', () => {
  it('names each card with its points before and after, as the server orders them', () => {
    const { view } = sample('choice-steward'),
      castle = view.seats[0]?.castle ?? [],
      [, both] = view.choice?.options ?? [];
    expect(changeWords(both?.changes ?? [], castle)).toEqual([
      `${name('beekeeper')} 0 to 18`,
      `${name('steward')} 0 to 6`,
      `${name('vicar')} 8 to 10`,
    ]);
    expect(changeWords([{ at: 0, before: 4, after: 0 }], castle)).toEqual([`${name('farmhand')} 4 to 0`]);
  });

  it('has a line for each, and the last one counts those that find no room', () => {
    const [a, b, c] = ['A 6 to 10', 'B 3 to 5', 'C 0 to 2'];
    expect(few([], 2)).toEqual([]);
    expect(few([a, b], 2)).toEqual([a, b]);
    expect(few([a, b, c], 2)).toEqual([a, 'and 2 more cards']);
    expect(few([a, b, c, a], 3)).toEqual([a, b, 'and 2 more cards']);
  });

  it('counts a card whose line would be too long, and leaves one alone, which may take two lines', () => {
    const [short, long] = ['A 6 to 10', 'A long name 6 to 10'];
    expect(few([long], 2, 12)).toEqual([long]);
    expect(few([short, long], 2, 12)).toEqual([short, 'and 1 more card']);
    expect(few([long, short], 2, 12)).toEqual(['2 cards change']);
  });
});

describe('what a number is made of', () => {
  it('is the card, the keys and every other card whose points change', () => {
    expect(sumLine(sum(up('monk', 6), keys(2)))).toBe(`+8 = ${name('monk')} 6 + 2 keys`);
    expect(sumLine(sum(up('baker', 0), keys(1)))).toBe(`+1 = ${name('baker')} 0 + 1 key`);
    expect(sumLine(sum(up('jester', 4), other('farmer', 7)))).toBe(
      `+11 = ${name('jester')} 4 + 7 from ${the('farmer')}`,
    );
  });

  it('says that gold spent is why a purse holds less, and gold gained why it holds more', () => {
    expect(sumLine(sum(up('philosopher', 10), other('vicar', -4, 2)))).toBe(
      `+6 = ${name('philosopher')} 10 − 4 from ${the('vicar')} (2 gold spent)`,
    );
    expect(sumLine(sum(up('jester', 2), other('vicar', 4, -2)))).toBe(
      `+6 = ${name('jester')} 2 + 4 from ${the('vicar')} (2 gold gained)`,
    );
  });

  it('gives a reason that two cards share once, and never lends it to a third', () => {
    const vicar = other('vicar', 4, -2),
      banker = other('banker', 2, -2);
    expect(sumLine(sum(up('jester', 2), vicar, banker), 99)).toBe(
      `+8 = ${name('jester')} 2 + 4 from ${the('vicar')} + 2 from ${the('banker')} (2 gold gained)`,
    );
    expect(sumLine(sum(up('jester', 4), other('princess', 3), vicar), 99)).toBe(
      `+11 = ${name('jester')} 4 + 3 from ${the('princess')} + 4 from ${the('vicar')} (2 gold gained)`,
    );
    expect(sumLine(sum(up('jester', 4), vicar, other('princess', 3)), 99)).toBe(
      `+11 = ${name('jester')} 4 + 4 from ${the('vicar')} (2 gold gained) + 3 from ${the('princess')}`,
    );
  });

  it('is the most that a card can bring which leaves you a decision', () => {
    const barbarian = sum(up('barbarian', 10), keys(2));
    expect(sumLine(barbarian, 60, true)).toBe(`Up to +12 = ${name('barbarian')} 10 + 2 keys`);
    expect(sumLine(sum(up('executioner', 0)), 60, true)).toBe(`Up to 0 = ${name('executioner')} 0`);
    // The two words take their room from the reasons.
    const long = sum(up('steward', 4), other('vicar', 4, -2));
    expect(sumLine(long, 52)).toContain('(2 gold gained)');
    expect(sumLine(long, 52, true)).toBe(`Up to +8 = ${name('steward')} 4 + 4 from ${the('vicar')}`);
  });

  it('tells of a card face down that it scores nothing', () => {
    // Without the "1 point each" it looks as if the card scored after all.
    expect(sumLine(sum(down, keys(2)))).toBe('+2 = 2 keys, 1 point each. The card scores 0');
    expect(sumLine(sum(down, keys(1)))).toBe('+1 = 1 key, 1 point. The card scores 0');
    expect(sumLine(sum(down, keys(2), other('vicar', 4)))).toBe(
      `+6 = 2 keys + 4 from ${the('vicar')}. Face down, the card scores 0`,
    );
    expect(sumLine(sum(down))).toBe('0 = Face down, the card scores 0');
  });

  it('has no plus before nothing, and a minus before a loss', () => {
    expect(sumLine(sum(up('knight', 0)))).toBe(`0 = ${name('knight')} 0`);
    expect(sumLine(sum(up('knight', 0), other('vicar', -4, 2)))).toBe(
      `−4 = ${name('knight')} 0 − 4 from ${the('vicar')} (2 gold spent)`,
    );
  });

  it('drops the reasons before it drops a card', () => {
    const long = sum(up('philosopher', 10), other('vicar', -4, 2), other('banker', -2, 2));
    expect(sumLine(long)).toBe(`+4 = ${name('philosopher')} 10 − 4 from ${the('vicar')} − 2 from ${the('banker')}`);
  });

  it('too long for the line, names the two biggest parts and the rest', () => {
    const long = sum(up('jester', 4), keys(1), other('princess', 2), other('vicar', 10, -5));
    expect(sumLine(long)).toBe(`+17 = ${name('jester')} 4 + 10 from ${the('vicar')} + 3 from the rest`);
    // A loss is as big as a gain, and what is left can be one.
    expect(sumLine(sum(up('jester', 1), keys(2), other('princess', -3), other('vicar', -6, 2)), 62)).toBe(
      `−6 = −3 from ${the('princess')} − 6 from ${the('vicar')} + 3 from the rest`,
    );
  });

  it('names only the biggest where even two are too long', () => {
    const long = sum(up('miraculously-cured', 8), keys(2), other('her-majesty-the-queen', 10));
    expect(sumLine(long, 55)).toBe(`+20 = 10 from ${the('her-majesty-the-queen')} + 10 from the rest`);
  });
});

describe('the longest line there can be', () => {
  const asks = CARDS.filter((c) => c.either || c.effects.some((e) => e.kind === 'discard' || e.kind === 'fillTwo'));

  it.each([
    [360, 664],
    [390, 844],
    [1024, 768],
    [1440, 900],
  ])('has room with "Up to" before it, whichever card changes (%i by %i)', (w, h) => {
    const { line } = measure(w, h, 4);
    expect(asks).toHaveLength(9);
    for (const { slug } of asks)
      for (const changed of CARDS) {
        if (changed.slug === slug) continue;
        const most = sum(up(slug, 10), keys(3), other(changed.slug, 14, -4), other('princess', -2)),
          said = sumLine(most, line, true);
        expect(said.length, said).toBeLessThanOrEqual(line);
        expect(total(said), said).toBe(25);
      }
  });

  it('names the card you place where another has too long a name', () => {
    const long = sum(up('barbarian', 10), keys(2), other('her-majesty-the-queen', 12));
    expect(sumLine(long, 49, true)).toBe(`Up to +24 = ${name('barbarian')} 10 + 14 from the rest`);
  });
});

/** What the numbers in a line come to, right of the "=". */
function total(line: string): number {
  const said = line
    .slice(line.indexOf('=') + 1)
    .replace(/\([^)]*\)/g, '')
    .replace(/(\.|, 1 point each\.)? ?(Face down, t|T)he card scores 0/, '')
    .trim();
  return (said.match(/(^|[+−] ?)[^+−]*\d+/g) ?? []).reduce((n, term) => {
    const points = Number(/\d+/.exec(term)?.[0]);
    return n + (term.startsWith('−') ? -points : points);
  }, 0);
}
const SAMPLES = ['first', 'turn-4', 'turn-5', 'planning', 'five', 'closed-row', 'choice-banker', 'choice-steward'];
const outcomes = (which: string): Outcome[] => {
  const { mine } = sample(which).view;
  return [...mine.offers.flatMap((o) => o.spots), ...mine.down];
};

describe.each([...SAMPLES, 'choice-gravedigger'])('every number the server sends in %s', (which) => {
  it.each([60, 52, 46])('has a line of at most %i letters that adds up to it', (limit) => {
    const all = outcomes(which);
    expect(all.length).toBeGreaterThan(0);
    for (const one of all) {
      const line = sumLine(one, limit);
      expect(line.length, line).toBeLessThanOrEqual(limit);
      expect(line.startsWith(`${signed(one.adds)} = `), line).toBe(true);
      expect(total(line), line).toBe(one.adds);
      const most = sumLine(one, limit + 6, true);
      expect(most.length, most).toBeLessThanOrEqual(limit + 6);
      expect(most.startsWith(`Up to ${signed(one.adds)} = `), most).toBe(true);
    }
  });
});

describe('a change of points', () => {
  it('has its sign, and nothing has none', () => {
    expect([8, 0, -4].map(signed)).toEqual(['+8', '0', '−4']);
  });
  it('is said in words', () => {
    expect([8, 1, 0, -1, -4].map((n) => addsWords(n))).toEqual([
      'adds 8 points',
      'adds 1 point',
      'adds nothing',
      'takes 1 point away',
      'takes 4 points away',
    ]);
    // Where you decide later: other ways can only bring less.
    expect([8, 1, 0, -1, -4].map((n) => addsWords(n, true))).toEqual([
      'adds up to 8 points',
      'adds up to 1 point',
      'adds up to 0 points',
      'takes at least 1 point away',
      'takes at least 4 points away',
    ]);
  });
});

describe('the name of a spot', () => {
  it('is its place in three by three, wherever the first card lies', () => {
    const s = { rows: [-2, -1, 0], cols: [-1, 0, 1] };
    expect(s.rows.map((row) => s.cols.map((col) => spotName(row, col, s)))).toEqual([
      ['Top left', 'Top middle', 'Top right'],
      ['Middle left', 'Middle', 'Middle right'],
      ['Bottom left', 'Bottom middle', 'Bottom right'],
    ]);
  });

  it('is another for each spot also where four stand beside or above each other', () => {
    const s = { rows: [-1, 0, 1, 2], cols: [-2, -1, 0, 1] },
      names = s.rows.flatMap((row) => s.cols.map((col) => spotName(row, col, s)));
    expect(new Set(names).size).toBe(16);
    expect(names.slice(0, 4)).toEqual(['Top far left', 'Top left', 'Top right', 'Top far right']);
    expect(s.rows.map((row) => spotName(row, -1, s))).toEqual(['Top left', 'Upper left', 'Lower left', 'Bottom left']);
  });
});

describe('the spot beside a spot', () => {
  // A castle one wide and three high, as in view-turn-4: spots only left and right of it.
  const { down: spots } = sample('turn-4').view.mine;
  const from = (row: number, col: number, key: string): number[] | null => {
    const to = beside(spots, { row, col }, key);
    return to && [to.row, to.col];
  };

  it('is the next one in that direction, over the cards between', () => {
    expect(from(-2, -1, 'ArrowDown')).toEqual([-1, -1]);
    expect(from(-2, -1, 'ArrowRight')).toEqual([-2, 1]);
    expect(from(0, 1, 'ArrowLeft')).toEqual([0, -1]);
    expect(from(0, 1, 'ArrowUp')).toEqual([-1, 1]);
  });

  it('is none past the edge, and none for another key', () => {
    expect(from(0, 1, 'ArrowDown')).toBeNull();
    expect(from(0, 1, 'ArrowRight')).toBeNull();
    expect(from(0, 1, 'a')).toBeNull();
  });

  it('is found also where none lies straight ahead, so that the arrows reach every spot', () => {
    for (const which of SAMPLES) {
      const all = sample(which).view.mine.down,
        [start] = all;
      if (!start) throw new Error(`No spot in ${which}`);
      const reached = new Set([start]);
      for (const at of reached)
        for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
          const to = beside(all, at, key),
            found = all.find((s) => s.row === to?.row && s.col === to.col);
          if (found) reached.add(found);
        }
      expect(reached.size, which).toBe(all.length);
    }
    // Round one card, its four neighbours: left of the one above lies the one on its left.
    const cross = [
      { row: -1, col: 0 },
      { row: 0, col: -1 },
      { row: 0, col: 1 },
      { row: 1, col: 0 },
    ];
    expect(beside(cross, { row: -1, col: 0 }, 'ArrowLeft')).toEqual({ row: 0, col: -1 });
    expect(beside(cross, { row: -1, col: 0 }, 'ArrowDown')).toEqual({ row: 1, col: 0 });
  });
});
