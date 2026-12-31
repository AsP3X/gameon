// @vitest-environment jsdom
/* A padlock of your castle: where it is offered, the steps to use it, and the end of a turn. */
import { act } from 'react';
import { describe, expect, it } from 'vite-plus/test';
import type { View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { sample } from './fake';
import { all, atTable, button, draw, escape, idOf, one, PHONE, press, says, send, show, SIZES } from './onTable';
import type { Drawn } from './onTable';

atTable();

const NAME = (slug: string): string => cardName(idOf(slug)),
  PUPPETEER = NAME('puppeteer'),
  ELDER = NAME('village-elder'),
  GUARD = NAME('relic-guard'),
  NUN = NAME('nun');
/** The cards in your castle whose padlock can be pressed, by name. */
const locked = (): string[] =>
  all('.ct-castle .ct-locked').map(
    (b) => /: use the (.+)’s padlock\./.exec(b.getAttribute('aria-label') ?? '')?.[1] ?? '',
  );
const card = (name: string): HTMLElement => {
  const found = all('.ct-castle .ct-locked').find((b) => b.getAttribute('aria-label')?.includes(`use the ${name}’s`));
  if (!found) throw new Error(`No padlock of the ${name}`);
  return found;
};
const opener = (): HTMLElement => one('[data-lock]');
const title = (): string => says(one('.ct-choice h2'));
const main = (): HTMLButtonElement => {
  const found = one('.ct-choice .ct-main');
  if (!(found instanceof HTMLButtonElement)) throw new Error('No main button');
  return found;
};
const options = (): HTMLElement[] => all('.ct-choice .ct-option');
const option = (i: number): HTMLElement => {
  const found = options()[i];
  if (!found) throw new Error(`No option ${i}`);
  return found;
};
const chosen = (): number[] => options().flatMap((o, i) => (o.getAttribute('aria-pressed') === 'true' ? [i] : []));
const turnedInto = (change: (view: View) => void, name = 'padlocks'): Drawn => {
  const drawn = sample(name);
  change(drawn.view);
  return drawn;
};

describe('a padlock you can use', () => {
  it.each(SIZES)('is a button on its card, and one under the rows (%i by %i)', (...size) => {
    show('padlocks', size);
    expect(locked()).toEqual([PUPPETEER, ELDER, GUARD]);
    expect(says(opener())).toBe('Use a padlock');
    expect(opener().closest('.ct-keyed')).not.toBeNull();
    // Nothing is open yet: the rows are there, and what you came for is a card.
    expect(all('.ct-choice')).toEqual([]);
    expect(card(GUARD).hasAttribute('aria-pressed')).toBe(false);
  });

  it('shows the key that lies there, and an open padlock once it is used', () => {
    show('padlocks');
    expect(all('.ct-castle .ca-stood')).toHaveLength(5);
    // In reading order: the two at the top, the card without a padlock left out, and the two below.
    expect(all('.ct-castle .ca-holds [data-sign]').map((sign) => sign.dataset.sign)).toEqual([
      'keys',
      'keys',
      'keys',
      'open padlock',
    ]);
    const cartographer = all('.ct-castle .ca-stood').find((c) =>
      c.getAttribute('aria-label')?.startsWith(NAME('cartographer')),
    );
    expect(cartographer?.getAttribute('aria-label')).toContain('Its padlock is used.');
  });

  it('is not offered on another player’s turn, nor with a card in your hand', async () => {
    show(turnedInto((view) => Object.assign(view, { active: 1, padlocks: [] })));
    expect(locked()).toEqual([]);
    expect(all('[data-lock]')).toEqual([]);
    show('padlocks');
    await press(one('.ct-near [data-card]'));
    expect(locked()).toEqual([]);
    expect(all('[data-lock]')).toEqual([]);
  });

  it('is not offered in a game that has none', () => {
    show('turn-4');
    expect(all('[data-lock], .ct-locked, .ca-holds')).toEqual([]);
  });
});

describe('the panel of a padlock', () => {
  it('asks which, when there are several, and goes on with the one you press', async () => {
    show('padlocks');
    await press(opener());
    expect(title()).toBe('Use a padlock?');
    expect(document.activeElement).toBe(one('.ct-choice h2'));
    expect(all('.ct-choice .ct-main')).toEqual([]);
    expect(says(one('.ct-foot'))).toContain('You still take a card after it');
    await press(card(GUARD));
    expect(title()).toBe(`The ${GUARD}’s padlock`);
    expect(card(GUARD).getAttribute('aria-pressed')).toBe('true');
    expect(card(ELDER).getAttribute('aria-pressed')).toBe('false');
    expect(send).not.toHaveBeenCalled();
  });

  it('has nothing to choose where there is one way, and says what that costs', async () => {
    show('padlocks');
    await press(card(GUARD));
    expect(chosen()).toEqual([0]);
    expect(says(one('.ct-ask-for'))).toBe('Its key is used up. That was 1 point');
    expect(says(option(0))).toContain('2 gold');
    expect(says(main())).toBe('Take 2 gold');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.unlock', turn: 20, at: 3, option: 0 }]]);
  });

  it.each(SIZES)('shows both rows with the cards that go and what each brings (%i by %i)', async (...size) => {
    const { view } = show('padlocks', size);
    await press(card(ELDER));
    expect(options()).toHaveLength(2);
    // Nothing is chosen for you.
    expect(chosen()).toEqual([]);
    expect(main().disabled).toBe(true);
    const names = view.rows.castle.cards.map((id) => cardName(id));
    for (const name of names) expect(says(option(0))).toContain(name);
    expect(says(option(0))).toContain('New cards in the Castle row.');
    expect(says(option(0))).toContain('6 keys.');
    expect(says(option(0))).toContain('39 points');
    expect(says(option(1))).toContain('37 points');
    expect(all('.ca-front', option(1))).toHaveLength(3);
    await press(option(1));
    expect(chosen()).toEqual([1]);
    expect(says(main())).toBe('Swap the Village row');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.unlock', turn: 20, at: 1, option: 1 }]]);
  });

  it('lets you pick a card beside it first, and names the way by its place among all of them', async () => {
    show('padlocks');
    await press(card(PUPPETEER));
    expect(says(one('.ct-ask-for'))).toBe('Do what one of these cards does');
    expect(options().map((o) => says(one('.go-sr', o)))).toEqual([`The ${ELDER}.`, `The ${GUARD}.`, `The ${NUN}.`]);
    expect(says(option(0))).toContain('up to 39 points');
    // One that asks nothing is used from here.
    await press(option(2));
    expect(says(main())).toBe('Take 3 gold');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.unlock', turn: 20, at: 0, option: 3 }]]);
  });

  it('goes on to the rows for a card beside it that swaps one, and back again', async () => {
    show('padlocks');
    await press(card(PUPPETEER));
    await press(option(0));
    expect(all('.ct-swap')).toHaveLength(2);
    expect(document.activeElement).toBe(one('.ct-choice h2'));
    await press(option(1));
    expect(says(main())).toBe('Swap the Village row');
    await press(button('Back'));
    expect(says(one('.ct-ask-for'))).toBe('Do what one of these cards does');
    expect(chosen()).toEqual([]);
    await press(option(0));
    await press(option(1));
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.unlock', turn: 20, at: 0, option: 1 }]]);
  });

  it('closes with Back and with Escape, and gives the keyboard to the button that opened it', async () => {
    show('padlocks');
    await press(opener());
    await press(button('Back'));
    expect(all('.ct-choice')).toEqual([]);
    expect(document.activeElement).toBe(opener());
    await press(card(GUARD));
    escape(document.body);
    expect(all('.ct-choice')).toEqual([]);
    expect(all('.ct-near [data-card]').length).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('is gone with the key, and the rows are back for a card', async () => {
    show('padlocks');
    await press(card(ELDER));
    await press(option(0));
    await press(main());
    act(() => draw(sample('new-row')));
    expect(all('.ct-choice, .ct-locked, [data-lock]')).toEqual([]);
    expect(all('.ct-near [data-card]')).toHaveLength(3);
  });

  it('sends one move at a time', async () => {
    send.mockReturnValue(new Promise(() => undefined));
    show('padlocks');
    await press(card(GUARD));
    await press(main());
    expect(main().disabled).toBe(true);
    await press(main());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('lets you choose the purses for a card beside it that fills two', async () => {
    const fill = (at: number[], points: number) => ({
      gold: 0,
      keys: 0,
      purses: 3,
      fill: at,
      discard: null,
      adds: 5,
      points,
      changes: [],
      have: { gold: 6, keys: 1 },
      beside: 4,
      row: null,
    });
    show(
      turnedInto((view) => {
        const { castle } = view.seats[0] ?? { castle: [] };
        castle.splice(4, 1, { row: 0, col: -1, card: idOf('steward'), purse: 0, key: false });
        castle.push({ row: -1, col: 0, card: idOf('vicar'), purse: 0, key: false });
        castle.push({ row: -1, col: 1, card: idOf('potter'), purse: 0, key: false });
        view.padlocks = [{ at: 0, options: [fill([4, 5], 40), fill([4, 6], 41), fill([5, 6], 42)] }];
      }),
    );
    await press(opener());
    // The purses are the buttons now, and no padlock is.
    expect(locked()).toEqual([]);
    const purses = (): HTMLElement[] => all('.ct-castle .ct-put[aria-pressed]');
    expect(purses()).toHaveLength(3);
    const purse = (name: string): HTMLElement => {
      const found = purses().find((b) => b.getAttribute('aria-label')?.includes(`: ${name},`));
      if (!found) throw new Error(`No purse of the ${name}`);
      return found;
    };
    await press(purse(NAME('vicar')));
    expect(says(main())).toBe('Choose one more');
    await press(purse(NAME('potter')));
    expect(says(main())).toBe('Fill both purses');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.unlock', turn: 20, at: 0, option: 2 }]]);
  });
});

describe('the end of a turn with a padlock left', () => {
  it.each(SIZES)('asks by itself, and lets you go without (%i by %i)', async (...size) => {
    const { view } = show('padlock-end', size);
    expect(title()).toBe('Use a padlock?');
    expect(locked()).toEqual([PUPPETEER, ELDER, GUARD]);
    expect(says(one('.ct-foot'))).toContain('finishes your turn');
    // It came by itself: whoever types is left where they are.
    expect(document.activeElement).not.toBe(one('.ct-choice h2'));
    await press(button('End turn'));
    expect(send.mock.calls).toEqual([[{ t: 'castle.endTurn', turn: view.turn }]]);
  });

  it('has the way out beside a padlock that is chosen, and Escape does not close it', async () => {
    show('padlock-end');
    await press(card(GUARD));
    expect(says(main())).toBe('Take 2 gold');
    escape(document.body);
    expect(all('.ct-choice')).toHaveLength(1);
    await press(button('End turn'));
    expect(send.mock.calls.map(([move]) => move.t)).toEqual(['castle.endTurn']);
  });

  it('is told of another player, who has nothing for you to press', () => {
    show(
      turnedInto((view) => Object.assign(view, { active: 1, padlocks: [] }), 'padlock-end'),
      PHONE,
    );
    expect(all('.ct-choice')).toEqual([]);
    expect(says(one('.ct-foot'))).toContain('They can still use a padlock');
  });
});
