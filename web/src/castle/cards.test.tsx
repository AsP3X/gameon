// @vitest-environment jsdom
/* The playing cards in the page: what stands on them at each size and in each state. How they look
   is compared with the drawings by eye; here is what must never go missing or be given away. */
import { statSync } from 'node:fs';
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Effect, Place, Placed, Score, Shield } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { CardBack, CardFront, CastleCard, SmallCastle } from './cards';
import { spokenCard } from './sentences';
import { PlaceSign, ShieldSign, WhereSign } from './signs';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const by = (slug: string): CardInfo => {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card;
};
const draw = (node: ReactNode): void => act(() => root.render(node));
const $ = (selector: string): HTMLElement | null => host.querySelector<HTMLElement>(selector);
const $$ = (selector: string): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>(selector));
const signs = (selector: string): string[] => $$(`${selector} [data-sign]`).map((el) => el.dataset.sign ?? '');

describe('a card in a row', () => {
  it('has one line for each effect, and one for what it scores', () => {
    draw(<CardFront card={by('monk')} width={100} />);
    expect($$('.ca-now')).toHaveLength(1);
    expect($$('.ca-end')).toHaveLength(1);
    draw(<CardFront card={by('witch')} width={100} />);
    expect($$('.ca-now')).toHaveLength(2);
    expect($$('.ca-end')).toHaveLength(1);
    // One or the other is one line with "or" in it.
    draw(<CardFront card={by('banker')} width={100} />);
    expect($$('.ca-now')).toHaveLength(1);
    expect($('.ca-now')?.textContent).toContain('or');
  });

  it('has the red coin only when you cannot pay for it', () => {
    draw(<CardFront card={by('captain')} width={100} />);
    expect($('.ca-price')?.textContent).toBe('5');
    expect($('.ca-price.ca-poor')).toBeNull();
    draw(<CardFront card={by('captain')} width={100} payable={false} />);
    expect($('.ca-price.ca-poor')?.textContent).toBe('5');
  });

  it('shows what your discounts take off, and only then', () => {
    draw(<CardFront card={by('jester')} width={100} price={3} />);
    expect($('.ca-off')).toBeNull();
    draw(<CardFront card={by('jester')} width={100} price={2} />);
    expect($('.ca-price')?.textContent).toBe('2');
    expect($('.ca-off')?.textContent).toBe('−1');
    draw(<CardFront card={by('jester')} width={100} price={1} />);
    expect($('.ca-off')?.textContent).toBe('−2');
  });

  it('has the ribbon with its name from 130 px on', () => {
    draw(<CardFront card={by('monk')} width={129} />);
    expect($('.ca-name')).toBeNull();
    expect(host.textContent).not.toContain(cardName(by('monk').id));
    draw(<CardFront card={by('monk')} width={130} />);
    expect($('.ca-name')?.textContent).toBe(cardName(by('monk').id));
  });

  it('sets a name too long for one line in two', () => {
    draw(<CardFront card={by('her-majesty-the-queen')} width={132} />);
    expect($('.ca-name.ca-long-name')?.textContent).toBe(cardName(by('her-majesty-the-queen').id));
    draw(<CardFront card={by('mother-superior')} width={132} />);
    expect($('.ca-long-name')).toBeNull();
  });

  it('shows its shields, and the hat only when the walk is on it', () => {
    draw(<CardFront card={by('monk')} width={100} />);
    expect(signs('.ca-shields')).toEqual(['faith', 'peasantry']);
    expect($('.ca-hat')).not.toBeNull();
    draw(<CardFront card={by('knight')} width={100} />);
    expect(signs('.ca-shields')).toEqual(['military']);
    expect($('.ca-hat')).toBeNull();
  });

  it('can be picked, and dimmed when it is out of reach', () => {
    draw(<CardFront card={by('monk')} width={100} />);
    expect($('.ca-picked, .ca-dim')).toBeNull();
    draw(<CardFront card={by('monk')} width={100} picked />);
    expect($('.ca-picked')).not.toBeNull();
    draw(<CardFront card={by('monk')} width={100} dim />);
    expect($('.ca-dim')).not.toBeNull();
  });

  it('is read aloud as one picture, with the price you pay', () => {
    draw(<CardFront card={by('jester')} width={100} price={2} />);
    const card = $('[role="img"]');
    expect(card?.getAttribute('aria-label')).toBe(spokenCard(by('jester'), 2));
  });
});

describe('a card whose picture does not load', () => {
  const fail = (): void =>
    act(() => {
      $('img')?.dispatchEvent(new Event('error'));
    });

  it('keeps its deck colour, price, shields and both lines', () => {
    draw(<CardFront card={by('monk')} width={164} />);
    expect($('img')?.getAttribute('src')).toBe('/cards/castle/monk.jpg');
    fail();
    expect($('img')).toBeNull();
    expect($('.ca-card.ca-village')).not.toBeNull();
    expect($('.ca-price')?.textContent).toBe('4');
    expect(signs('.ca-shields')).toEqual(['faith', 'peasantry']);
    expect($$('.ca-now, .ca-end')).toHaveLength(2);
    expect($('.ca-name')).not.toBeNull();
  });

  it('does not keep the next card in its place from showing its own', () => {
    draw(<CardFront card={by('general')} width={100} />);
    fail();
    draw(<CardFront card={by('monk')} width={100} />);
    expect($('img')?.getAttribute('src')).toBe('/cards/castle/monk.jpg');
  });
});

describe('a card standing in a castle', () => {
  it('shows today’s points and what it scores, not its price nor its effect', () => {
    draw(<CastleCard card={by('farmer')} width={67} points={7} purse={null} />);
    expect($('.ca-worth')?.textContent).toBe('7');
    expect($$('.ca-end')).toHaveLength(1);
    expect($('.ca-price, .ca-now, .ca-hat')).toBeNull();
  });

  it('shows how full its purse is instead of the sign', () => {
    draw(<CastleCard card={by('vicar')} width={67} points={6} purse={3} />);
    expect($('.ca-end')?.textContent).toBe('3 of 5');
  });

  it('shows in orange what its points are about to fall to', () => {
    draw(<CastleCard card={by('vicar')} width={67} points={10} purse={5} falls={{ before: 10, after: 6 }} />);
    expect($('.ca-worth.ca-falls')?.textContent).toBe('106');
    expect($('.ca-worth')?.getAttribute('data-falls')).toBe('10 to 6');
    expect($('.ca-long')).toBeNull();
    draw(<CastleCard card={by('vicar')} width={37} points={14} purse={5} falls={{ before: 14, after: 10 }} />);
    expect($('.ca-falls.ca-long')?.textContent).toBe('1410');
    draw(<CastleCard card={by('vicar')} width={67} points={10} purse={5} />);
    expect($('.ca-falls')).toBeNull();
  });

  it('has no badge while its points are nobody’s business', () => {
    draw(<CastleCard card={by('vicar')} width={84} points={null} purse={3} />);
    expect($('.ca-worth')).toBeNull();
    expect($('.ca-end')?.textContent).toBe('3 of 5');
  });

  it('leaves out the line of signs where nobody could read it, and keeps points and shields', () => {
    draw(<CastleCard card={by('monk')} width={50} points={6} purse={null} />);
    expect($$('.ca-end')).toHaveLength(1);
    draw(<CastleCard card={by('monk')} width={37} points={6} purse={null} />);
    expect($('.ca-end')).toBeNull();
    expect($('.ca-worth')?.textContent).toBe('6');
    expect(signs('.ca-shields')).toEqual(['faith', 'peasantry']);
  });
});

describe('a card face down', () => {
  it('is the back and says nothing about which card it is', () => {
    draw(<CardBack width={67} />);
    expect($$('img').map((img) => img.getAttribute('src'))).toEqual(['/cards/castle/back.jpg']);
    expect($('img')?.outerHTML).not.toMatch(/\d/);
    expect(host.textContent).toBe('');
  });

  it('is left out when the page is read aloud: the button around it says what it is', () => {
    draw(<CardBack width={67} />);
    expect($('.ca-card')?.getAttribute('aria-hidden')).toBe('true');
    expect($('[role], [aria-label]')).toBeNull();
  });
});

describe('a small castle', () => {
  const at = (row: number, col: number, card: number | null): Placed => ({ row, col, card, purse: null });
  /** The nine squares in reading order: a picture's name, `back`, or nothing. */
  const squares = (): (string | null)[] =>
    $$('.ca-square').map((el) => /castle\/([\w-]+)\.jpg/.exec(el.innerHTML)?.[1] ?? null);

  it('shows the pictures at their places, and the back for a card face down', () => {
    draw(<SmallCastle castle={[at(0, 0, by('monk').id), at(0, 1, null), at(-1, 0, by('judge').id)]} width={46} />);
    expect(squares()).toEqual([null, 'judge', null, null, 'monk', 'back', null, null, null]);
    // No square holds a card's number, only the place it was laid at, and the one face down gives nothing away.
    for (const square of $$('.ca-square')) expect(square.outerHTML.replace(/ data-at="\d"/, '')).not.toMatch(/\d/);
    expect($$('.ca-square')[5]?.textContent).toBe('');
  });

  it('names its cards when it is read aloud, and only counts those face down', () => {
    const label = (...castle: Placed[]): string | null => {
      draw(<SmallCastle castle={castle} width={46} />);
      return $('[role="img"]')?.getAttribute('aria-label') ?? null;
    };
    const [monk, judge] = [by('monk').id, by('judge').id];
    expect(label(at(0, 0, monk), at(0, 1, null), at(-1, 0, judge))).toBe(
      `Castle: ${cardName(monk)}, ${cardName(judge)}, a face-down card`,
    );
    expect(label(at(0, 0, null), at(0, 1, monk), at(1, 0, null))).toBe(`Castle: ${cardName(monk)}, 2 face-down cards`);
    expect(label()).toBe('Castle: no cards yet');
  });

  it.each([
    // Three in a row or a column settle where the castle lies.
    [
      [at(0, 0, 1), at(0, 1, 2), at(0, 2, 3)],
      [3, 4, 5],
    ],
    [
      [at(0, 0, 1), at(0, -1, 2), at(0, -2, 3)],
      [3, 4, 5],
    ],
    [
      [at(0, 0, 1), at(1, 0, 2), at(2, 0, 3)],
      [1, 4, 7],
    ],
    [
      [at(0, 0, 1), at(-1, 0, 2), at(-2, 0, 3)],
      [1, 4, 7],
    ],
    [[at(0, 0, 1)], [4]],
  ])('keeps every card inside its three by three', (castle, filled) => {
    draw(<SmallCastle castle={castle} width={46} />);
    expect($$('.ca-square')).toHaveLength(9);
    expect($$('.ca-square').flatMap((el, i) => (el.classList.contains('ca-open') ? [] : [i]))).toEqual(filled);
  });

  it('is only colours when it is too small for pictures', () => {
    draw(<SmallCastle castle={[at(0, 0, by('monk').id), at(0, 1, null)]} width={8} />);
    expect($('img')).toBeNull();
    expect($$('.ca-square.ca-village')).toHaveLength(1);
    expect($$('.ca-square.ca-down')).toHaveLength(1);
  });
});

/* The two lines of signs, written down from the list of the cards in the design (Appendix B), not from
   the page. A sign stands in brackets by its `data-sign`, with the number or mark that is on it. */
const LINES: [slug: string, now: string[], end: string][] = [
  // What you gain, and each thing it counts.
  ['judge', ['+2 [keys]'], '[points 3] × [pair]'],
  ['monk', ['+1 [keys] × [faith]'], '[points 2] × [peasantry] [cross]'],
  ['spice-merchant', ['+2 [gold] × [crafts]'], '[points 5] [middleRow]'],
  ['glassblower', ['+1 [gold] × [faith] [crafts]'], '[points 4] × [set of faith crafts]'],
  ['professor', ['+1 [gold] × [types]'], '[points 3] × [scholarship] [row]'],
  ['carpenter', ['+1 [keys] × [missingTypes ?]'], '[points 8] if [faceDown]'],
  ['knight', ['+1 [gold] × [castle card]'], '[points 3] × [nobility] [cross]'],
  ['vicar', ['+1 [gold] × [village card]'], '[points 2] × [gold] in [purse 5]'],
  ['woodcutter', ['+1 [gold] × [placed]'], '[points 5] [rightColumn]'],
  ['shepherd', ['+1 [gold] × [empty]'], '[points 3] × [peasantry] [row]'],
  ['chaplain', ['+1 [gold] × [oneShield]'], '[points 2] × [village card]'],
  ['usurper', ['+1 [keys] × [oneShield]'], '[points 2] × [castle card]'],
  ['goldsmith', ['+1 [keys] × [twoShields]'], '[points 6] [leftColumn]'],
  ['pawnbroker', ['+1 [gold] × [cost 4]'], '[points 3] × [cost 4]'],
  ['traveler', ['+3 [gold] × [cost 0]'], '[points 2] × [cost 0]'],
  ['miraculously-cured', ['+1 [keys] × [purseCards]'], '[points 2] × [gold] in [purse 4]'],
  // A neighbour's castle, on the one line that means it, and one or the other.
  ['spy', ['+1 [gold] × [scholarship]', '+1 [keys] × [neighbour] [military]'], '[points 6] [middleColumn]'],
  ['templar', ['+1 [gold] × [neighbour] [faith]', '+1 [keys] × [military]'], '[points 1] × [keys]'],
  ['brigand', ['+1 [keys] × [neighbour] [castle card]'], '[points 7] × [three village cards]'],
  ['barbarian', ['+1 [gold] × [neighbour] [scholarship] or +2 [keys]'], '[points 10] if no [scholarship]'],
  ['blacksmith', ['+1 [gold] × [neighbour] [nobility] or +2 [keys]'], '[points 2] × [twoShields]'],
  ['banker', ['+2 [gold] [purse] or +3 [keys]'], '[points 1] × [gold] in [purse]'],
  // Everyone, or everyone but you.
  ['royal-guard', ['all +1 [keys]'], '[points 3] × [nobility] [column]'],
  ['patron', ['others +2 [gold]'], '[points 5] × [costFrom 5+]'],
  ['his-majesty', ['others +1 [gold]'], '[points 4] × [nobility] [column]'],
  ['his-holiness', ['+3 [keys]', 'others +1 [keys]'], '[points 6] × [missingTypes ?]'],
  // Purses.
  ['potter', ['+2 [gold] each [purse]'], '[points 2] × [gold] in [purse 4]'],
  ['innkeeper', ['+2 [gold] each [purse]', 'others +2 [gold]'], '[points 2] × [gold] in [purse 6]'],
  ['steward', ['fill [purse] [purse]'], '[points 2] × [gold] in [purse 3]'],
  // A card thrown away for its price.
  ['executioner', ['[discard a castle card ?] [then] +? [gold]'], '[points 1] × [castle card]'],
  ['gravedigger', ['[discard a village card ?] [then] +? [gold]'], '[points 2] × [gold] in [purse 8]'],
  ['guildmaster', ['[discard a village card ?] [then] +? [keys]'], '[points 5] [bottomRow]'],
  // Discounts.
  ['princess', ['[castle card] −1 [gold]'], '[points 3] × [nobility] [row]'],
  ['captain', ['[village card] −1 [gold]'], '[points 8] [rightColumn]'],
  ['alchemist', ['[castle card] [village card] −1 [gold]'], '[points 4] × [discountCards −1]'],
  // What is left of the scores.
  ['nun', ['+1 [gold] × [castle card]'], '[points 3] × [faith] [column]'],
  ['architect', ['[village card] −1 [gold]'], '[points 2] × [types]'],
  ['chatelaine', ['[castle card] −1 [gold]'], '[points 2] × [types] [row]'],
  ['winemaker', ['+1 [gold] × [village card]'], '[points 2] × [types] [column]'],
  ['her-majesty-the-queen', ['+1 [keys] × [nobility]'], '[points 10] × [set of nobility scholarship crafts]'],
  ['mercenary', ['+1 [gold] × [types]'], '[points 7] × [set of faith military peasantry]'],
  ['general', ['+1 [keys] × [types]'], '[points 6] × [threeSame =]'],
  ['duchess', ['+2 [keys]'], '[points 8] [topRow]'],
  ['fisherman', ['[castle card] −1 [gold]'], '[points 4] [corner]'],
  ['baker', ['+1 [gold] × [peasantry]', '+1 [keys] × [village card]'], '[points 3] [edgeMiddle]'],
];

describe('the signs on a card', () => {
  /** Each line of signs as it stands in `LINES`. */
  const lines = (selector: string): string[] =>
    $$(selector).map((line) =>
      Array.from(line.querySelectorAll<HTMLElement>('.ca-part'), (part) => {
        const sign = part.querySelector<HTMLElement>('[data-sign]')?.dataset.sign,
          text = part.textContent.trim();
        return sign === undefined ? text : `[${[sign, text].filter(Boolean).join(' ')}]`;
      }).join(' '),
    );

  it.each(LINES)('of the %s say what it does and scores', (slug, now, end) => {
    draw(<CardFront card={by(slug)} width={100} />);
    expect(lines('.ca-now')).toEqual(now);
    expect(lines('.ca-end')).toEqual([end]);
    // In a castle only the score is left. Without a purse's gold it is the same line.
    draw(<CastleCard card={by(slug)} width={67} points={0} purse={null} />);
    expect(lines('.ca-now')).toEqual([]);
    expect(lines('.ca-end')).toEqual([end]);
  });

  it('are checked above for every kind of effect and of score there is', () => {
    const effect = (e: Effect): string =>
      e.kind === 'gain'
        ? `gain ${e.per?.kind ?? 'once'}${e.neighbour ? ' beside you' : ''}`
        : e.kind === 'discount'
          ? `discount ${e.castle} ${e.village}`
          : e.kind === 'discard'
            ? `discard ${e.from} ${e.unit}`
            : e.kind;
    const score = (s: Score): string =>
      s.kind === 'per'
        ? `per ${s.tally.kind} ${s.area}`
        : s.kind === 'at'
          ? `at ${s.place}`
          : s.kind === 'three'
            ? `three ${s.village}`
            : s.kind;
    const kinds = (cards: readonly CardInfo[]): string[] =>
      [...new Set(cards.flatMap((c) => [...c.effects.map(effect), score(c.score), `either ${c.either}`]))].sort();
    expect(kinds(LINES.map(([slug]) => by(slug)))).toEqual(kinds(CARDS));
  });

  it.each<[Place, string]>([
    ['topRow', '### ... ...'],
    ['middleRow', '... ### ...'],
    ['bottomRow', '... ... ###'],
    ['leftColumn', '#.. #.. #..'],
    ['middleColumn', '.#. .#. .#.'],
    ['rightColumn', '..# ..# ..#'],
    ['corner', '#.# ... #.#'],
    ['edgeMiddle', '.#. #.# .#.'],
  ])('fill the right spots for %s', (place, filled) => {
    draw(<PlaceSign place={place} />);
    const at = (el: Element, name: string): number => Math.floor(Number(el.getAttribute(name)) / 35);
    const spots = Array.from({ length: 3 }, () => ['', '', '']);
    for (const spot of $$('rect'))
      spots[at(spot, 'y')]?.splice(at(spot, 'x'), 1, spot.classList.contains('ca-spot-on') ? '#' : '.');
    expect(spots.map((row) => row.join('')).join(' ')).toBe(filled);
  });

  it('point along the row, along the column, or both ways', () => {
    // Every arrow is one long line across the sign, and its heads.
    const ways = (area: 'row' | 'column' | 'cross'): string => {
      draw(<WhereSign area={area} />);
      const path = $('path')?.getAttribute('d') ?? '';
      return [path.includes('h20') && 'across', path.includes('v20') && 'down'].filter(Boolean).join(' ');
    };
    expect(ways('row')).toBe('across');
    expect(ways('column')).toBe('down');
    expect(ways('cross')).toBe('across down');
  });

  it('give each of the six shields a colour and an icon of its own', () => {
    const shields: Shield[] = ['nobility', 'faith', 'scholarship', 'military', 'crafts', 'peasantry'];
    const icons = shields.map((of) => {
      draw(<ShieldSign of={of} />);
      expect($(`.ca-shield.ca-of-${of}`)).not.toBeNull();
      return $('.ca-icon')?.getAttribute('d');
    });
    expect(new Set(icons).size).toBe(6);
  });

  it('are on every card, in a row and in a castle, with nothing missing', () => {
    for (const card of CARDS) {
      draw(
        <>
          <CardFront card={card} width={164} />
          <CastleCard card={card} width={136} points={0} purse={card.purse === null ? null : 0} />
        </>,
      );
      for (const line of $$('.ca-now, .ca-end')) {
        expect(line.querySelector('[data-sign]')).not.toBeNull();
        expect(line.textContent).not.toMatch(/undefined|null|NaN/);
      }
    }
  });
});

it('has a picture under 160 KB for each of the 78 cards', () => {
  expect(CARDS).toHaveLength(78);
  const large = CARDS.filter((card) => statSync(`public/cards/castle/${card.slug}.jpg`).size >= 160_000);
  expect(large.map((card) => card.slug)).toEqual([]);
});
