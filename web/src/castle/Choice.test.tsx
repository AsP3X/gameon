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
/** The lines that say why an option gives its points, and what a screen reader says in their place. */
const seen = (i: number): string[] =>
  [...(options()[i]?.querySelectorAll('.ct-stays > *') ?? [])].map((line) => says(line));
const heard = (i: number): string => says(options()[i]?.querySelector(':scope > .go-sr') ?? document.body);
const VICAR = `${NAME('vicar')} 6 to 10`,
  BANKER = `${NAME('banker')} 3 to 5`;
const chosen = (): number[] => options().flatMap((o, i) => (o.getAttribute('aria-pressed') === 'true' ? [i] : []));

describe('one of two gains', () => {
  it.each(SIZES)('has both with what they lead to, and none chosen (%i by %i)', (...size) => {
    show('choice-banker', size);
    expect(says(one('.ct-choice h2'))).toBe(`The ${NAME('banker')} offers a choice`);
    expect(options().map(says)).toEqual([
      `2 on It stays on your purse ${VICAR} ${BANKER} 2 gold on purses. It stays on your purse. ${VICAR}, ${BANKER}. 21 to 27 points`,
      '3 You would have 5 Each is worth 1 point at the end 3 keys. You would have 5. Each is worth 1 point at the end. 21 to 24 points',
    ]);
    // The signs and the short lines are for the eye, the sentences for the ear.
    for (const seen of all('.ct-option :is(.ct-brings, .ct-stays)'))
      expect(seen.ariaHidden ?? seen.getAttribute('aria-hidden')).toBe('true');
    expect(chosen()).toEqual([]);
    expect(main().disabled).toBe(true);
    expect(says(main())).toBe('Choose one');
    // Your castle stays in view, with the card that asks outlined, and the rows are gone.
    expect(says(one('.ct-points'))).toBe('21 points so far');
    expect(one('.ct-castle .ca-picked').getAttribute('aria-label')).toContain(NAME('banker'));
    expect(all('.ct-card, .ct-chip, .ct-keyed')).toEqual([]);
    expect(says(one('.ct-foot'))).toBe('You paid 6 gold. This finishes your turn.');
  });

  it('counts the cards that find no room, and names them all for screen readers', () => {
    const drawn = sample('choice-banker'),
      first = drawn.view.choice?.options?.[0];
    first?.changes.push({ at: 1, before: 3, after: 4 }, { at: 0, before: 7, after: 6 });
    show(drawn);
    expect(seen(0)).toEqual(['It stays on your purse', VICAR, 'and 3 more cards']);
    expect(heard(0)).toBe(
      `2 gold on purses. It stays on your purse. ${VICAR}, ${BANKER}, ${NAME('princess')} 3 to 4, ${NAME('farmer')} 7 to 6.`,
    );
  });

  it('says what you would hold with gold, and why cards of yours gain by it', () => {
    const drawn = sample('choice-banker'),
      [, second] = drawn.view.choice?.options ?? [];
    if (second) Object.assign(second, { gold: 4, keys: 0, have: { gold: 7, keys: 2 }, points: 27 });
    second?.changes.push({ at: 2, before: 6, after: 10 });
    show(drawn);
    expect(seen(1)).toEqual(['You would have 7', 'What is left at the end goes onto your purse', VICAR]);
    expect(heard(1)).toBe(`4 gold. You would have 7. What is left at the end goes onto your purse. ${VICAR}.`);
  });

  it.each<[string, Record<number, [string, number | null]>, string]>([
    ['no purse', { 2: ['monk', null] }, 'Gold left at the end needs a purse with room'],
    ['only a full one', { 2: ['vicar', 5] }, 'Gold left at the end needs a purse with room'],
    ['only full ones', { 1: ['farmhand', 5], 2: ['vicar', 5] }, 'Gold left at the end needs a purse with room'],
    ['one with room', { 2: ['vicar', 4] }, 'What is left at the end goes onto your purse'],
    ['two with room', { 1: ['farmhand', 0], 2: ['vicar', 4] }, 'What is left at the end goes onto your purses'],
    ['two, one of them full', { 1: ['farmhand', 5], 2: ['vicar', 4] }, 'What is left at the end goes onto your purses'],
  ])('says what becomes of gold at the end with %s', (_, cards, says) => {
    const drawn = sample('choice-banker'),
      [, second] = drawn.view.choice?.options ?? [];
    if (second) Object.assign(second, { gold: 4, keys: 0, have: { gold: 7, keys: 2 }, points: 21, changes: [] });
    for (const [at, [slug, purse]] of Object.entries(cards))
      Object.assign(drawn.view.seats[0]?.castle[Number(at)] ?? {}, { card: idOf(slug), purse });
    show(drawn);
    expect(seen(1)).toEqual(['You would have 7', says]);
    expect(heard(1)).toBe(`4 gold. You would have 7. ${says}.`);
  });

  it('says so when a gain is nothing', () => {
    const drawn = sample('choice-banker'),
      [, second] = drawn.view.choice?.options ?? [];
    if (second) Object.assign(second, { keys: 0, have: { gold: 3, keys: 2 }, points: 21 });
    show(drawn);
    expect(seen(1)).toEqual(['You gain nothing']);
    expect(heard(1)).toBe('You gain nothing.');
  });

  it('sends the one you chose, once', async () => {
    show('choice-banker');
    await press(button('2 on'));
    expect(says(main())).toBe('Put 2 gold on your purse');
    await press(button('3 You would'));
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
    await press(button('3 You would'));
    await press(main());
    expect(says(one('.ct-foot [role=alert]'))).toBe('Choose one of the options.');
    expect(chosen()).toEqual([1]);
    expect(main().disabled).toBe(false);
  });

  it('names what you paid only when it was you, and for this card', () => {
    // The connection was gone while you took the card: this view tells of no move, and the last one
    // anybody was seen to make was Calico's, for 5 gold.
    const before = sample('planning'),
      took = { t: 'take', seat: 1, deck: 'castle', slot: 0, up: true, row: 1, col: 0 } as const;
    before.view.happened = [{ ...took, card: idOf('knight'), paid: 5 }];
    const missed = sample('choice-banker');
    missed.view.happened = [];
    show(before);
    draw(missed);
    expect(says(one('.ct-foot'))).toBe('This finishes your turn.');
    // Or it was yours, a turn ago.
    before.view.happened = [{ ...took, seat: 0, card: idOf('vicar'), paid: 4 }];
    draw(structuredClone(before));
    draw(structuredClone(missed));
    expect(says(one('.ct-foot'))).toBe('This finishes your turn.');
    // Once seen, it stays while somebody goes away or comes back.
    draw(sample('choice-banker'));
    draw(structuredClone(missed));
    expect(says(one('.ct-foot'))).toBe('You paid 6 gold. This finishes your turn.');
  });

  it('says that there is no connection only until it is back', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    show('choice-banker');
    await press(button('3 You would'));
    await press(main());
    expect(says(one('.ct-foot [role=alert]'))).toBe('Not connected. Trying again…');
    // The decision had not arrived: the server asks again, and what you chose is still chosen.
    draw(sample('choice-banker'));
    expect(all('.ct-foot [role=alert]')).toEqual([]);
    expect(chosen()).toEqual([1]);
    expect(main().disabled).toBe(false);
  });

  it('has no way back: the card lies there already', async () => {
    show('choice-banker');
    await press(button('3 You would'));
    escape(document.body);
    expect(all('.ct-choice')).toHaveLength(1);
    expect(all('.ct-back')).toEqual([]);
  });

  it('is asked anew by the next card, with nothing chosen', async () => {
    show('choice-banker');
    await press(button('3 You would'));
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
    // Each card that changes, the biggest change first, whoever of them was tapped.
    const why = `${NAME('beekeeper')} 0 to 8, ${NAME('steward')} 0 to 6, ${NAME('vicar')} 8 to 10`;
    expect(says(one('.ct-filled'))).toBe(`8 on ${why} 8 gold on purses. ${why}. 21 to 37 points`);
    await press(main());
    // Purses 1 and 3 are the fifth option, whichever was tapped first.
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 4 }]]);
  });

  it('a third tap takes the place of the first, and a second tap on one takes it back', async () => {
    show('choice-steward');
    await press(purse(0));
    await press(purse(1));
    await press(purse(2));
    expect(says(one('.ct-filled'))).toContain('14 gold on purses.');
    expect(says(one('.ct-filled'))).toContain('21 to 47 points');
    await press(purse(1));
    expect(outlined()).toHaveLength(1);
    expect(says(main())).toBe('Choose one more');
    await press(purse(3));
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.choose', turn: 12, option: 5 }]]);
  });

  it('shows what lies on each purse, not what your loose gold would fill', async () => {
    // The Vicar scores 8 now, for 4 of your 9 loose gold. His purse is empty, and he is asked for.
    show('choice-steward');
    const full = (): (string | undefined)[] =>
      purses().map((b) => b.getAttribute('aria-label')?.match(/\d+ points? now\. \d+ of \d+ gold/)?.[0]);
    expect(full()).toEqual(
      expect.arrayContaining([
        '8 points now. 0 of 5 gold',
        '10 points now. 0 of 5 gold',
        '0 points now. 0 of 9 gold',
        '0 points now. 0 of 3 gold',
      ]),
    );
    expect(says(purse(1))).toContain('0 of 5');
    // Any other time the purse says what its card's points are made of.
    show('choice-banker');
    expect(says(one('.ct-castle'))).toContain('3 of 5');
  });

  it('has the reason for those points beside them, while you hold gold', () => {
    const drawn = show('choice-steward'),
      line = 'The gold you hold already counts on your purses.';
    expect(says(one('.ct-fill'))).toContain(line);
    Object.assign(drawn.view.seats[0] ?? {}, { gold: 0 });
    draw(structuredClone(drawn));
    expect(says(one('.ct-fill'))).not.toContain(line);
    for (const other of ['choice-banker', 'choice-gravedigger']) {
      show(other);
      expect(says(one('.ct-choice'))).not.toContain(line);
    }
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
      `Discard the ${cardName(view.rows.village.cards[0] ?? -1)}: 2 gold. You would have 8. ${NAME('gravedigger')} 2 to 6. 24 to 28 points`,
      `Discard the ${cardName(view.rows.village.cards[1] ?? -1)}: nothing. You gain nothing. 24 to 24 points`,
      `Discard the ${cardName(view.rows.village.cards[2] ?? -1)}: 4 gold. You would have 10. ${NAME('gravedigger')} 2 to 10. 24 to 32 points`,
    ]);
    expect([0, 1, 2].map((i) => seen(i).at(-1))).toEqual([
      `${NAME('gravedigger')} 2 to 6`,
      undefined,
      `${NAME('gravedigger')} 2 to 10`,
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
