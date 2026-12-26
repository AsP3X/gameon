// @vitest-environment jsdom
/* The playing cards in the page: what stands on them at each size and in each state. How they look
   is compared with the drawings by eye; here is what must never go missing or be given away. */
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Placed } from '../protocol/generated/castle';
import { CardBack, CardFront, CastleCard, SmallCastle } from './cards';
import { cardName } from './names';
import { spokenCard } from './sentences';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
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
    expect(host.innerHTML).toContain('/cards/castle/back.jpg');
    expect(host.textContent).toBe('');
    expect($('[data-card]')).toBeNull();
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
    // Nothing on a square names a card's number, and the one face down gives nothing away.
    expect($('[data-card]')).toBeNull();
    expect($$('.ca-square')[5]?.textContent).toBe('');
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

describe('every card', () => {
  it('can be drawn in a row and in a castle, with a sign for all it says', () => {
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
