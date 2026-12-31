// @vitest-environment jsdom
/* What opens above the table: a card explained with its numbers, and another player's castle. */
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { cardName } from './cardNames';
import { sample } from './fake';
import { MESSENGER } from './names';
import {
  all,
  atTable,
  button,
  DESK,
  draw,
  escape,
  idOf,
  one,
  PHONE,
  press,
  says,
  send,
  show,
  SIZES,
  SMALL,
} from './onTable';

atTable();
afterEach(() => void vi.useRealTimers());

const NAME = (slug: string): string => cardName(idOf(slug));
const card = (slug: string): HTMLElement => one(`.ct-rows [data-card="${idOf(slug)}"]`);
const pointer = (el: Element, type: string, more: Record<string, unknown> = {}): Event => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 50, ...more });
  Object.defineProperties(e, { isPrimary: { value: true }, pointerType: { value: more.pointerType ?? 'touch' } });
  act(() => void el.dispatchEvent(e));
  return e;
};
const wait = (ms: number): void => act(() => void vi.advanceTimersByTime(ms));
const title = (): string => says(one('dialog h2'));

describe('a card explained', () => {
  it.each(SIZES)('from the "i": both sentences with the numbers of this game (%i by %i)', async (...size) => {
    show('turn-4', size);
    await press(card('monk'));
    await press(button('Explain the'));
    expect(title()).toBe(NAME('monk'));
    const boxes = all('dialog section').map(says);
    expect(boxes[0]).toMatch(/included\. That is 2 keys\.$/);
    expect(boxes[1]).toMatch(/On your open spots: 2 to 6 points\.$/);
    expect(boxes[2]).toContain(MESSENGER);
    expect(says(one('dialog .ct-main'))).toBe('Choose a spot');
    await press(one('dialog .ct-main'));
    expect(all('dialog')).toEqual([]);
    expect(card('monk').getAttribute('aria-pressed')).toBe('true');
    expect(send).not.toHaveBeenCalled();
  });

  it('with the most that a card can bring which asks what to throw away', async () => {
    // The free card is as good as any for your points, because the Vicar's purse is full anyway.
    const { view } = show('asking'),
      offer = view.mine.offers.find((o) => o.card === idOf('executioner'));
    expect([offer?.now[0]?.gold, offer?.upTo?.gold]).toEqual([0, 7]);
    await press(card('executioner'));
    expect(says(one('.ct-words'))).toContain('gain its price in gold: up to 7 gold');
    await press(card('executioner'));
    expect(says(one('dialog'))).toContain('That is up to 7 gold.');
  });

  it('from a tap on the lifted card', async () => {
    show('turn-4');
    await press(card('monk'));
    await press(card('monk'));
    expect(title()).toBe(NAME('monk'));
  });

  it('from a long press, which picks nothing; its button does', async () => {
    vi.useFakeTimers();
    show('turn-4');
    pointer(card('monk'), 'pointerdown');
    wait(400);
    expect(all('dialog')).toEqual([]);
    wait(200);
    expect(title()).toBe(NAME('monk'));
    // The finger goes up: the browser makes a click of it, and would have opened its own menu.
    expect(pointer(card('monk'), 'contextmenu').defaultPrevented).toBe(true);
    pointer(card('monk'), 'pointerup');
    act(() => void card('monk').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
    expect(all('.ct-picked')).toEqual([]);
    await press(one('dialog .ct-main'));
    expect(all('.ct-picked')).toEqual([card('monk')]);
  });

  it('not from a short press, nor from a finger that moves on', () => {
    vi.useFakeTimers();
    show('turn-4');
    pointer(card('monk'), 'pointerdown');
    pointer(card('monk'), 'pointerup');
    wait(1000);
    pointer(card('monk'), 'pointerdown');
    pointer(card('monk'), 'pointermove', { clientX: 90 });
    wait(1000);
    pointer(card('monk'), 'pointerdown');
    pointer(card('monk'), 'pointercancel');
    wait(1000);
    expect(all('dialog')).toEqual([]);
  });

  it('a card out of reach on your turn is only read about', async () => {
    for (const size of [PHONE, SMALL, DESK]) {
      show('turn-4', size);
      await press(card('banker'));
      expect(title()).toBe(NAME('banker'));
      expect(says(one('dialog .ct-main'))).toBe('Back to the table');
      await press(one('dialog .ct-main'));
      expect(all('dialog, .ct-picked')).toEqual([]);
    }
  });

  it('has no numbers and no spot once your castle is full', async () => {
    const drawn = sample('planning');
    drawn.view.turn = 35;
    drawn.view.active = 3;
    drawn.view.mine.offers = [];
    drawn.view.mine.down = [];
    show(drawn);
    await press(card('monk'));
    expect(title()).toBe(NAME('monk'));
    expect(says(one('dialog'))).not.toMatch(/That is|On your open/);
    expect(says(one('dialog .ct-main'))).toBe('Back to the table');
  });

  it('follows the game: new numbers, and it closes when its card is gone', async () => {
    show('planning');
    await press(card('monk'));
    await press(button('Explain the'));
    const next = sample('turn-4'),
      offer = next.view.mine.offers.find((o) => o.card === idOf('monk'));
    if (!offer) throw new Error('No offer');
    offer.most = 8;
    draw(next);
    expect(says(one('dialog'))).toContain('On your open spots: 2 to 8 points.');
    const gone = sample('turn-4');
    gone.view.rows.village.cards.pop();
    gone.view.mine.offers = gone.view.mine.offers.filter((o) => o.card !== idOf('monk'));
    draw(gone);
    expect(all('dialog')).toEqual([]);
  });
});

describe("another player's castle", () => {
  const rival = (name: string): HTMLElement => {
    const found = all('.ct-rival').find((r) => says(one('.ct-name', r)) === name);
    if (!found) throw new Error(`Nobody is ${name}`);
    return found;
  };

  it.each(SIZES)('shows cards, gold, keys and discounts, and no points (%i by %i)', async (...size) => {
    const { view } = show('turn-4', size);
    await press(rival('Anne'));
    const sheet = one('dialog'),
      anne = view.seats[3];
    expect(title()).toBe('Anne’s castle');
    expect(says(sheet)).toContain(`${anne?.castle.length} cards placed, ${9 - (anne?.castle.length ?? 0)} to go`);
    expect(all('.ct-cell', sheet)).toHaveLength(9);
    expect(all('.ca-stood', sheet)).toHaveLength(anne?.castle.filter((c) => c.card !== null).length ?? 0);
    expect(all('.ca-down', sheet)).toHaveLength(anne?.castle.filter((c) => c.card === null).length ?? 0);
    expect(all('.ct-holds li', sheet).map(says).slice(0, 2)).toEqual([`${anne?.gold} gold`, `${anne?.keys} keys`]);
    // Not on a badge, not to a screen reader.
    expect(all('.ca-worth', sheet)).toEqual([]);
    expect(all('[aria-label]', sheet).filter((c) => /points? now/.test(c.getAttribute('aria-label') ?? ''))).toEqual(
      [],
    );
  });

  it('counts the cards to go by the turns the game has', async () => {
    const drawn = sample('turn-4');
    drawn.view.turns = 7 * drawn.view.seats.length;
    show(drawn);
    await press(rival('Anne'));
    const placed = drawn.view.seats[3]?.castle.length ?? 0;
    expect(says(one('dialog'))).toContain(`${placed} cards placed, ${7 - placed} to go`);
    expect(says(one('dialog'))).toContain('when all seven cards are down');
  });

  it('shows what is on their purses, not what they will count as', async () => {
    const drawn = sample('turn-4');
    drawn.view.seats[1]?.castle.splice(0, 9, { row: 0, col: 0, card: idOf('vicar'), purse: 2, key: false });
    show(drawn);
    await press(rival('Calico'));
    expect(one('dialog .ca-stood').getAttribute('aria-label')).toContain('2 of 5 gold on its purse');
    expect(says(one('dialog'))).toContain('1 card placed, 8 to go');
  });

  it('follows the game, closes with ✕ and Escape, and gives the keyboard back', async () => {
    show('turn-4');
    await press(card('monk'));
    await press(rival('Anne'));
    const next = sample('turn-4');
    if (next.view.seats[3]) next.view.seats[3].gold = 42;
    draw(next);
    expect(says(one('dialog .ct-holds'))).toContain('42 gold');
    escape(one('dialog'));
    expect(all('dialog')).toEqual([]);
    // Escape closed the sheet, and only that.
    expect(all('.ct-picked')).toHaveLength(1);
    await press(rival('Anne'));
    await press(one('dialog header button'));
    expect(all('dialog')).toEqual([]);
  });

  it('a name in it stays text', async () => {
    const drawn = sample('turn-4');
    if (drawn.table.players[1]) drawn.table.players[1].name = '<img src=x onerror=alert(1)>';
    show(drawn);
    await press(all('.ct-rival')[0] ?? document.body);
    expect(title()).toBe('<img src=x onerror=alert(1)>’s castle');
    expect(all('dialog img[src=x]')).toEqual([]);
    const given = all('*').flatMap((el) => [...el.attributes].map((a) => a.value));
    expect(given.filter((v) => v.includes('onerror'))).toEqual([]);
  });
});
