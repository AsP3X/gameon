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
import { PlaceSign, ShieldSign } from './signs';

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
    expect($$('.ca-scroll')).toHaveLength(1);
    draw(<CardFront card={by('witch')} width={100} />);
    expect($$('.ca-now')).toHaveLength(2);
    expect($$('.ca-scroll')).toHaveLength(1);
    // One or the other: the second line begins with "or".
    draw(<CardFront card={by('banker')} width={100} />);
    expect($$('.ca-now')).toHaveLength(2);
    expect($$('.ca-now')[0]?.textContent).not.toMatch(/^or/);
    expect($$('.ca-now')[1]?.textContent).toMatch(/^or/);
  });

  it('keeps its gold coin when you cannot pay for it, with a cross on it', () => {
    draw(<CardFront card={by('captain')} width={100} />);
    expect($('.ca-price')?.textContent).toBe('5');
    expect($('.ca-cannot')).toBeNull();
    const coin = $('.ca-price')?.className;
    draw(<CardFront card={by('captain')} width={100} payable={false} />);
    expect($('.ca-price')?.textContent).toBe('5');
    expect($('.ca-price')?.className).toBe(coin);
    expect($$('.ca-price > .ca-cannot')).toHaveLength(1);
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

  it('has its name on the banner from 95 px on, as a phone shows the rows, and an empty banner below', () => {
    draw(<CardFront card={by('monk')} width={94} />);
    expect($('.ca-hangs')).not.toBeNull();
    expect($('.ca-name')).toBeNull();
    expect(host.textContent).not.toContain(cardName(by('monk').id));
    draw(<CardFront card={by('monk')} width={95} />);
    expect($('.ca-hangs .ca-name')?.textContent).toBe(cardName(by('monk').id));
  });

  it('tells the banner how many letters it has to find room for', () => {
    for (const slug of ['nun', 'her-majesty-the-queen']) {
      draw(<CardFront card={by(slug)} width={100} />);
      expect($('.ca-hangs')?.style.getPropertyValue('--letters')).toBe(`${cardName(by(slug).id).length}`);
    }
  });

  it('stands before a panel in the colours of its shields', () => {
    const panel = (slug: string): (string | undefined)[] => {
      draw(<CardFront card={by(slug)} width={100} />);
      const el = $('.ca-panel');
      return [el?.dataset.colours, el?.style.getPropertyValue('--one'), el?.style.getPropertyValue('--two')];
    };
    // Three are stripes. No other card has the class or the third colour.
    const third = (): (boolean | string | undefined)[] => [
      $('.ca-panel')?.classList.contains('ca-striped'),
      $('.ca-panel')?.style.getPropertyValue('--three'),
    ];
    expect(panel('village-elder')).toEqual(['military crafts peasantry', 'var(--c-military)', 'var(--c-crafts)']);
    expect(third()).toEqual([true, 'var(--c-peasantry)']);
    expect(panel('knight')).toEqual(['military', 'var(--c-military)', 'var(--c-military)']);
    // Two shields: quartered in both colours, or in one when they are the same.
    expect(panel('monk')).toEqual(['faith peasantry', 'var(--c-faith)', 'var(--c-peasantry)']);
    expect(panel('duchess')).toEqual(['nobility', 'var(--c-nobility)', 'var(--c-nobility)']);
    expect(third()).toEqual([false, '']);
  });

  it('shows its shields, and the hat only when the walk is on it', () => {
    draw(<CardFront card={by('monk')} width={100} />);
    expect(signs('.ca-shields')).toEqual(['faith', 'peasantry']);
    expect($('.ca-hat')).not.toBeNull();
    draw(<CardFront card={by('knight')} width={100} />);
    expect(signs('.ca-shields')).toEqual(['military']);
    expect($('.ca-hat, .ca-walks')).toBeNull();
  });

  it('points to the row the walk goes to: down to Village, up to Castle, in that row’s colour', () => {
    // The y of the arrow's point, which it begins with, and of its flat side.
    const arrow = (slug: string): [deck: string, points: string] => {
      draw(<CardFront card={by(slug)} width={100} />);
      const ground = $('.ca-walks .ca-hat .ca-hat-ground'),
        [, tip, , side] = (ground?.getAttribute('d')?.match(/[\d.]+/g) ?? []).map(Number);
      return [
        ground?.classList.contains('ca-village') ? 'village' : 'castle',
        (tip ?? 0) > (side ?? 0) ? 'down' : 'up',
      ];
    };
    expect(by('jester').deck).toBe('castle');
    expect(arrow('jester')).toEqual(['village', 'down']);
    expect(by('monk').deck).toBe('village');
    expect(arrow('monk')).toEqual(['castle', 'up']);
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
    expect($('img')?.getAttribute('src')).toBe('/cards/castle/monk.webp');
    fail();
    expect($('img')).toBeNull();
    expect($('.ca-card.ca-village')).not.toBeNull();
    expect($('.ca-price')?.textContent).toBe('4');
    expect(signs('.ca-shields')).toEqual(['faith', 'peasantry']);
    expect($$('.ca-now, .ca-scroll')).toHaveLength(2);
    expect($('.ca-name')).not.toBeNull();
  });

  it('does not keep the next card in its place from showing its own', () => {
    draw(<CardFront card={by('general')} width={100} />);
    fail();
    draw(<CardFront card={by('monk')} width={100} />);
    expect($('img')?.getAttribute('src')).toBe('/cards/castle/monk.webp');
  });
});

describe('a card standing in a castle', () => {
  it('shows today’s points and what it scores, not its price nor its effect', () => {
    draw(<CastleCard card={by('farmer')} width={67} points={7} purse={null} />);
    expect($('.ca-worth')?.textContent).toBe('7');
    expect($$('.ca-scroll')).toHaveLength(1);
    expect($('.ca-price, .ca-now, .ca-hat')).toBeNull();
  });

  it('has the banner with its name where that can be read, and more of its figure where it cannot', () => {
    draw(<CastleCard card={by('farmer')} width={136} points={7} purse={null} />);
    expect($('.ca-name')?.textContent).toBe(cardName(by('farmer').id));
    draw(<CastleCard card={by('farmer')} width={84} points={7} purse={null} />);
    expect($('.ca-hangs')).toBeNull();
  });

  it('shows how full its purse is instead of the sign', () => {
    draw(<CastleCard card={by('vicar')} width={67} points={6} purse={3} />);
    expect($('.ca-scroll')?.textContent).toBe('3 of 5');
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
    expect($('.ca-scroll')?.textContent).toBe('3 of 5');
  });

  it('leaves out the line of signs where nobody could read it, and keeps points and shields', () => {
    draw(<CastleCard card={by('monk')} width={50} points={6} purse={null} />);
    expect($$('.ca-scroll')).toHaveLength(1);
    draw(<CastleCard card={by('monk')} width={37} points={6} purse={null} />);
    expect($('.ca-scroll, .ca-hangs')).toBeNull();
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

  it('shows on a draw pile which deck it is, and what a card placed like this brings', () => {
    for (const deck of ['castle', 'village'] as const) {
      draw(<CardBack width={84} deck={deck} />);
      expect($(`.ca-pile.ca-${deck}`)).not.toBeNull();
      expect(signs('.ca-sash')).toEqual(['gold', 'keys', 'keys']);
      expect($('.ca-sash')?.textContent.trim()).toBe('6');
    }
    // Where the signs could not be read there is no sash either, only the deck's colour.
    draw(<CardBack width={38} deck="village" />);
    expect($('.ca-pile.ca-village')).not.toBeNull();
    expect($('.ca-sash')).toBeNull();
    // In a castle nobody is told which deck it came from.
    draw(<CardBack width={84} />);
    expect($('.ca-pile, .ca-sash, .ca-castle, .ca-village')).toBeNull();
  });
});

describe('a small castle', () => {
  const at = (row: number, col: number, card: number | null): Placed => ({ row, col, card, purse: null, key: false });
  /** The nine squares in reading order: a picture's name, `back`, or nothing. */
  const squares = (): (string | null)[] =>
    $$('.ca-square').map((el) => /castle\/([\w-]+)\.(?:webp|jpg)/.exec(el.innerHTML)?.[1] ?? null);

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

  it('can be told to have its pictures however small it is', () => {
    draw(<SmallCastle castle={[at(0, 0, by('monk').id)]} width={15} pictured />);
    expect(squares()[4]).toBe('monk');
  });
});

/* The two lines of signs, written down from the list of the cards in the design (Appendix B), not from
   the page. A sign stands in brackets by its `data-sign`, with the number or mark that is on it. */
const LINES: [slug: string, now: string[], end: string][] = [
  // What you gain, and each thing it counts.
  ['judge', ['[keys] [keys]'], '[points 3] per [pair]'],
  ['mother-superior', ['[keys] [keys] [keys] [keys]'], '[points 5] if [topRow]'],
  ['monk', ['[keys] per [faith]'], '[points 2] per [peasantry cross]'],
  ['spice-merchant', ['[gold 2] per [crafts]'], '[points 5] if [middleRow]'],
  ['glassblower', ['[gold 1] per [faith]', '[gold 1] per [crafts]'], '[points 4] per [set of faith crafts]'],
  ['professor', ['[gold 1] per [any]'], '[points 3] per [scholarship row]'],
  ['carpenter', ['[keys] per missing [any]'], '[points 8] if any [faceDown]'],
  ['knight', ['[gold 1] per [castle card]'], '[points 3] per [nobility cross]'],
  ['vicar', ['[gold 1] per [village card]'], '[points 2] per [purse 5]'],
  ['woodcutter', ['[gold 1] per full [placed]'], '[points 5] if [rightColumn]'],
  ['shepherd', ['[gold 1] per empty [empty]'], '[points 3] per [peasantry row]'],
  ['chaplain', ['[gold 1] per [oneShield]'], '[points 2] per [village card]'],
  ['usurper', ['[keys] per [oneShield]'], '[points 2] per [castle card]'],
  ['goldsmith', ['[keys] per [twoShields]'], '[points 6] if [leftColumn]'],
  ['pawnbroker', ['[gold 1] per [cost 4]'], '[points 3] per [cost 4]'],
  ['traveler', ['[gold 3] per [cost 0]'], '[points 2] per [cost 0]'],
  ['miraculously-cured', ['[keys] per [purseCards]'], '[points 2] per [purse 4]'],
  // A neighbour's castle, on the one line that means it, and one or the other.
  ['spy', ['[gold 1] per [scholarship]', '[keys] per [military] of [neighbour]'], '[points 6] if [middleColumn]'],
  ['templar', ['[gold 1] per [faith] of [neighbour]', '[keys] per [military]'], '[points 1] per [keys]'],
  ['brigand', ['[keys] per [castle card] of [neighbour]'], '[points 7] per [three village cards]'],
  [
    'barbarian',
    ['[gold 1] per [scholarship] of [neighbour]', 'or [keys] [keys]'],
    '[points 10] if [scholarship] missing',
  ],
  ['blacksmith', ['[gold 1] per [nobility] of [neighbour]', 'or [keys] [keys]'], '[points 2] per [twoShields]'],
  ['banker', ['[gold 2] on each [purseCards]', 'or [keys] [keys] [keys]'], '[points 1] per [allPurses]'],
  // Everyone, or everyone but you.
  ['royal-guard', ['all gain [keys]'], '[points 3] per [nobility column]'],
  ['patron', ['others gain [gold 2]'], '[points 5] per [costFrom 5+]'],
  ['his-majesty', ['others gain [gold 1]'], '[points 4] per [nobility column]'],
  ['his-holiness', ['[keys] [keys] [keys]', 'others gain [keys]'], '[points 6] per missing [any]'],
  // Purses.
  ['potter', ['[gold 2] on each [purseCards]'], '[points 2] per [purse 4]'],
  ['innkeeper', ['[gold 2] on each [purseCards]', 'others gain [gold 2]'], '[points 2] per [purse 6]'],
  ['steward', ['fill 2 [purseCards]'], '[points 2] per [purse 3]'],
  // A card thrown away for its price.
  ['executioner', ['[discard a castle card]', 'cost of [thrown] as [gold]'], '[points 1] per [castle card]'],
  ['gravedigger', ['[discard a village card]', 'cost of [thrown] as [gold]'], '[points 2] per [purse 8]'],
  ['guildmaster', ['[discard a village card]', 'cost of [thrown] as [keys]'], '[points 5] if [bottomRow]'],
  // Discounts.
  ['princess', ['[discount castle −1]'], '[points 3] per [nobility row]'],
  ['captain', ['[discount village −1]'], '[points 8] if [rightColumn]'],
  ['alchemist', ['[discount castle village −1]'], '[points 4] per [discountCards −1]'],
  // What is left of the scores.
  ['nun', ['[gold 1] per [castle card]'], '[points 3] per [faith column]'],
  ['architect', ['[discount village −1]'], '[points 2] per [any]'],
  ['chatelaine', ['[discount castle −1]'], '[points 2] per [any row]'],
  ['winemaker', ['[gold 1] per [village card]'], '[points 2] per [any column]'],
  ['her-majesty-the-queen', ['[keys] per [nobility]'], '[points 10] per [set of nobility scholarship crafts]'],
  ['mercenary', ['[gold 1] per [any]'], '[points 7] per [set of faith military peasantry]'],
  ['general', ['[keys] per [any]'], '[points 6] per [threeSame]'],
  ['duchess', ['[keys] [keys]'], '[points 8] if [topRow]'],
  ['fisherman', ['[discount castle −1]'], '[points 4] if [corner]'],
  ['baker', ['[gold 1] per [peasantry]', '[keys] per [village card]'], '[points 3] if [edgeMiddle]'],
  // Behind a padlock.
  ['relic-guard', ['[padlock] [gold 2] per [faith]'], '[points 5] if [faith row]'],
  ['cartographer', ['[padlock] [gold 1] per [castle card]'], '[points 2] per [oneShield]'],
  ['night-watchman', ['[padlock] [gold 1] per [castle card] of [neighbour]'], '[points 4] per [padlockCards]'],
  ['bell-ringer', ['[padlock] [gold 2] per [military]'], '[points 8] if [discountCards −1] missing'],
  [
    'tax-collector',
    ['[padlock] [newRow]', '[keys] [keys] [keys] per [purseCards]'],
    '[points 10] if [purseCards] missing',
  ],
  [
    'seal-cutter',
    ['[padlock] [newRow]', '[keys] [keys] [keys] per [discountCards −1]'],
    '[points 5] if [scholarship column]',
  ],
  ['ambassador', ['[padlock] [newRow]'], '[points 1] per [prices row]'],
  ['auctioneer', ['[padlock] [newRow]'], '[points 1] per [prices column]'],
  ['grand-archivist', ['[padlock] [newRow]', '[keys] [keys] per [crafts]'], '[points 3] per [differentPrices]'],
  ['village-elder', ['[padlock] [newRow]', '[keys] [keys] per [scholarship]'], '[points 12] if [faceDown] missing'],
  ['puppeteer', ['[padlock] use [beside]'], '[points 7] if [military row]'],
  ['matchmaker', ['[padlock] use [beside]'], '[points 3] if [nobility column]'],
];

describe('the signs on a card', () => {
  /** Each line of signs as it stands in `LINES`. */
  const lines = (selector: string): string[] =>
    $$(selector).map((line) =>
      Array.from(line.querySelectorAll<HTMLElement>('.ca-word, [data-sign]'), (el) => {
        const { sign } = el.dataset,
          text = el.textContent.trim();
        return sign === undefined ? text : `[${[sign, text].filter(Boolean).join(' ')}]`;
      }).join(' '),
    );

  it.each(LINES)('of the %s say what it does and scores', (slug, now, end) => {
    draw(<CardFront card={by(slug)} width={100} />);
    expect(lines('.ca-now')).toEqual(now);
    expect(lines('.ca-scroll')).toEqual([end]);
    // In a castle only the score is left. Without a purse's gold it is the same line.
    draw(<CastleCard card={by(slug)} width={67} points={0} purse={null} />);
    expect(lines('.ca-now')).toEqual([]);
    expect(lines('.ca-scroll')).toEqual([end]);
  });

  it('are checked above for every kind of effect and of score there is', () => {
    const effect = (e: Effect): string =>
      e.kind === 'gain'
        ? `gain ${e.per?.kind ?? 'once'}${e.neighbour ? ' beside you' : ''}`
        : e.kind === 'discount'
          ? `discount ${e.castle} ${e.village}`
          : e.kind === 'discard'
            ? `discard ${e.from} ${e.unit}`
            : e.kind === 'newRow'
              ? `new row ${e.per?.kind}`
              : e.kind;
    const score = (s: Score): string =>
      s.kind === 'per' || s.kind === 'any'
        ? `${s.kind} ${s.tally.kind} ${s.area}`
        : s.kind === 'at'
          ? `at ${s.place}`
          : s.kind === 'three'
            ? `three ${s.village}`
            : s.kind;
    const kinds = (cards: readonly CardInfo[]): string[] =>
      [
        ...new Set(
          cards.flatMap((c) => [
            ...c.effects.map(effect),
            ...(c.padlock ? [`padlock ${effect(c.padlock)}`] : []),
            score(c.score),
            `either ${c.either}`,
          ]),
        ),
      ].sort();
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
    const at = (el: Element, name: string): number => Math.floor(Number(el.getAttribute(name)) / 12);
    const spots = Array.from({ length: 3 }, () => ['', '', '']);
    for (const spot of $$('rect'))
      spots[at(spot, 'y')]?.splice(at(spot, 'x'), 1, spot.classList.contains('ca-spot-on') ? '#' : '.');
    expect(spots.map((row) => row.join('')).join(' ')).toBe(filled);
  });

  it('have arrow heads on the sides a row and a column go to, in the colour of the shield', () => {
    // Each head is a closed shape of its own: left and right, above and below, or all four.
    const heads = (area: 'castle' | 'row' | 'column' | 'cross'): number => {
      draw(<ShieldSign of="faith" area={area} />);
      expect($('g.ca-of-faith')).not.toBeNull();
      const path = $('.ca-heads.ca-of-faith')?.getAttribute('d') ?? '';
      return path.split('Z').length - 1;
    };
    expect(heads('castle')).toBe(0);
    expect(heads('row')).toBe(2);
    expect(heads('column')).toBe(2);
    expect(heads('cross')).toBe(4);
  });

  it('give each of the six shields a colour and a picture of its own', () => {
    const shields: Shield[] = ['nobility', 'faith', 'scholarship', 'military', 'crafts', 'peasantry'];
    const icons = shields.map((of) => {
      draw(<ShieldSign of={of} />);
      expect($(`g.ca-of-${of}`)).not.toBeNull();
      return $('.ca-emblem')?.getAttribute('d');
    });
    expect(new Set(icons).size).toBe(6);
  });

  it('are drawn with whole paths: a browser leaves out what follows a wrong number', () => {
    // How many numbers each step takes.
    const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 },
      wrong = new Set<string>();
    for (const card of CARDS) {
      draw(<CardFront card={card} width={164} />);
      for (const path of $$('path'))
        for (const [step, letter = '', rest = ''] of (path.getAttribute('d') ?? '').matchAll(/([a-z])([^a-z]*)/gi)) {
          const takes = TAKES[letter.toUpperCase()] ?? NaN,
            // The two flags of an arc could be written without a space after them. None of ours is.
            numbers = rest.match(/-?(?:\d*\.\d+|\d+)/g)?.length ?? 0;
          if (takes ? numbers === 0 || numbers % takes : numbers) wrong.add(step);
        }
    }
    expect([...wrong]).toEqual([]);
  });

  it('are on every card, in a row and in a castle, with nothing missing', () => {
    for (const card of CARDS) {
      draw(
        <>
          <CardFront card={card} width={164} />
          <CastleCard card={card} width={136} points={0} purse={card.purse === null ? null : 0} />
        </>,
      );
      for (const line of $$('.ca-now, .ca-scroll')) {
        expect(line.querySelector('[data-sign]')).not.toBeNull();
        expect(line.textContent).not.toMatch(/undefined|null|NaN/);
      }
    }
  });
});

it('has a picture of at most 120 KB for each of the 90 cards', () => {
  expect(CARDS).toHaveLength(90);
  const large = CARDS.filter((card) => statSync(`public/cards/castle/${card.slug}.webp`).size > 120 * 1024);
  expect(large.map((card) => card.slug)).toEqual([]);
});
