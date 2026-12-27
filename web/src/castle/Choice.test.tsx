// @vitest-environment jsdom
/* A card that asks for a decision: what each option leads to, and that nothing is chosen for you. */
import { describe, expect, it } from 'vite-plus/test';
import { sample } from './fake';
import { cardName } from './names';
import { all, atTable, button, draw, escape, idOf, one, press, says, send, show, SIZES } from './onTable';

atTable();

const NAME = (slug: string): string => cardName(idOf(slug));
const main = (): HTMLButtonElement => {
  const found = one('.ct-choice .ct-main');
  if (!(found instanceof HTMLButtonElement)) throw new Error('No main button');
  return found;
};
const options = (): HTMLElement[] => all('.ct-option');
const chosen = (): number[] => options().flatMap((o, i) => (o.getAttribute('aria-pressed') === 'true' ? [i] : []));

describe('one of two gains', () => {
  it.each(SIZES)('has both with what they lead to, and none chosen (%i by %i)', (...size) => {
    show('choice-banker', size);
    expect(says(one('.ct-choice h2'))).toBe(`The ${NAME('banker')} offers a choice`);
    expect(options().map(says)).toEqual([
      '2 on 2 gold on purses. It stays on your purse 21 to 27 points',
      '3 3 keys. Each is worth 1 point at the end 21 to 24 points',
    ]);
    expect(chosen()).toEqual([]);
    expect(main().disabled).toBe(true);
    expect(says(main())).toBe('Choose one');
    // Your castle stays in view, with the card that asks outlined, and the rows are gone.
    expect(says(one('.ct-points'))).toBe('21 points so far');
    expect(one('.ct-castle .ca-picked').getAttribute('aria-label')).toContain(NAME('banker'));
    expect(all('.ct-card, .ct-chip, .ct-keyed')).toEqual([]);
    expect(says(one('.ct-foot'))).toBe('You paid 6 gold. This finishes your turn.');
  });

  it('sends the one you chose, once', async () => {
    show('choice-banker');
    await press(button('2 on'));
    expect(says(main())).toBe('Put 2 gold on your purse');
    await press(button('3 3 keys'));
    expect(chosen()).toEqual([1]);
    expect(says(main())).toBe('Take 3 keys');
    expect(send).not.toHaveBeenCalled();
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 1 }]]);
    // Accepted, and waiting for the view: nothing changes any more.
    expect(main().disabled).toBe(true);
    await press(main());
    await press(button('2 on'));
    expect(chosen()).toEqual([1]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a refusal says why and keeps what you chose', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'ILLEGAL_MOVE', message: 'Choose one of the options.' });
    show('choice-banker');
    await press(button('3 3 keys'));
    await press(main());
    expect(says(one('.ct-foot [role=alert]'))).toBe('Choose one of the options.');
    expect(chosen()).toEqual([1]);
    expect(main().disabled).toBe(false);
  });

  it('has no way back: the card lies there already', async () => {
    show('choice-banker');
    await press(button('3 3 keys'));
    escape(document.body);
    expect(all('.ct-choice')).toHaveLength(1);
    expect(all('.ct-back')).toEqual([]);
  });

  it('is asked anew by the next card, with nothing chosen', async () => {
    show('choice-banker');
    await press(button('3 3 keys'));
    const next = sample('choice-banker');
    next.view.turn += 4;
    draw(next);
    expect(chosen()).toEqual([]);
  });
});

describe('two purses to fill', () => {
  /** The castle of the sample: cards 0 to 3, each with a purse. */
  const purses = (): HTMLElement[] => all('.ct-castle .ct-put');
  const purse = (at: number): HTMLElement => {
    const { view } = sample('choice-steward'),
      id = view.seats[0]?.castle[at]?.card,
      found = purses().find((b) => b.getAttribute('aria-label')?.includes(`: ${cardName(id ?? -1)},`));
    if (!found) throw new Error(`No purse ${at}`);
    return found;
  };
  const outlined = (): (string | undefined)[] =>
    purses().flatMap((b) =>
      b.getAttribute('aria-pressed') === 'true' ? [b.getAttribute('aria-label')?.split(',')[0]] : [],
    );

  it.each(SIZES)('are tapped in your castle, and the option of the two is sent (%i by %i)', async (...size) => {
    show('choice-steward', size);
    expect(purses()).toHaveLength(4);
    expect(outlined()).toEqual([]);
    expect(says(main())).toBe('Choose two purses');
    await press(purse(3));
    expect(says(main())).toBe('Choose one more');
    expect(main().disabled).toBe(true);
    await press(purse(1));
    expect(says(main())).toBe('Fill both purses');
    expect(says(one('.ct-filled'))).toBe('8 on 8 gold on purses. 21 to 37 points');
    await press(main());
    // Purses 1 and 3 are the fifth option, whichever was tapped first.
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 4 }]]);
  });

  it('a third tap takes the place of the first, and a second tap on one takes it back', async () => {
    show('choice-steward');
    await press(purse(0));
    await press(purse(1));
    await press(purse(2));
    expect(says(one('.ct-filled'))).toBe('14 on 14 gold on purses. 21 to 47 points');
    await press(purse(1));
    expect(outlined()).toHaveLength(1);
    expect(says(main())).toBe('Choose one more');
    await press(purse(3));
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 5 }]]);
  });

  it('a purse that is not offered cannot be tapped', () => {
    const drawn = sample('choice-steward');
    if (drawn.view.choice?.options)
      drawn.view.choice.options = drawn.view.choice.options.filter((o) => !o.fill.includes(3));
    show(drawn);
    expect(purses()).toHaveLength(3);
    expect(all('.ct-castle .ca-stood.ca-dim')).toHaveLength(1);
  });
});

describe('a card to throw away', () => {
  it.each(SIZES)('is one of the other row, each with what it gives (%i by %i)', async (...size) => {
    const { view } = show('choice-gravedigger', size);
    expect(options().map((o) => says(o).replace(/^.*?Discard/, 'Discard'))).toEqual([
      `Discard the ${cardName(view.rows.village.cards[0] ?? -1)}: 2 gold. 2 24 to 28 points`,
      `Discard the ${cardName(view.rows.village.cards[1] ?? -1)}: nothing. Nothing 24 to 24 points`,
      `Discard the ${cardName(view.rows.village.cards[2] ?? -1)}: 4 gold. 4 24 to 32 points`,
    ]);
    expect(says(main())).toBe('Choose one');
    await press(options()[2] ?? document.body);
    expect(says(main())).toBe(`Discard the ${cardName(view.rows.village.cards[2] ?? -1)}`);
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 2 }]]);
  });
});

describe("another seat's choice", () => {
  it.each(SIZES)('says whose it is and offers nothing (%i by %i)', async (...size) => {
    const drawn = sample('choice-banker');
    drawn.view.active = 2;
    drawn.view.turn = 10;
    drawn.view.choice = { seat: 2, card: idOf('banker'), options: null };
    show(drawn, size);
    expect(all('.ct-choice, .ct-option, .ct-main')).toEqual([]);
    expect(says(one('.ct-foot'))).toBe(`Morgan is choosing The ${NAME('banker')} offers a choice`);
    // You can go on planning.
    const [first] = all('.ct-near .ct-card');
    if (first) await press(first);
    expect(all('.ct-put').length).toBeGreaterThan(0);
  });
});
