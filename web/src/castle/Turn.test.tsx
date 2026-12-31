// @vitest-environment jsdom
/* Taking a card: picking it, reading what each spot is worth, choosing one and placing it. The table
   is the real one, over the samples the server's own types write. */
import { act } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Happening } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import type { CastleResult } from './client';
import { MESSENGER } from './names';
import {
  all,
  atTable,
  button,
  DESK,
  draw,
  escape,
  idOf,
  key,
  one,
  PHONE,
  press,
  says,
  send,
  show,
  SIZES,
  SMALL,
} from './onTable';
import type { Drawn } from './onTable';
import { sample } from './fake';

atTable();

const NAME = (slug: string): string => cardName(idOf(slug));
/** The button of a card in a row. */
const card = (slug: string): HTMLButtonElement => {
  const found = all('.ct-rows button').find((b) => b.getAttribute('aria-label')?.startsWith(`${NAME(slug)},`));
  if (!(found instanceof HTMLButtonElement)) throw new Error(`No ${slug} in a row`);
  return found;
};
const pick = (slug: string): Promise<void> => press(card(slug));
/** The spots that can be pressed, in reading order, and one of them by its name. */
const spots = (): HTMLElement[] => all('.ct-castle .ct-put');
const spot = (name: string): HTMLElement => {
  const found = spots().find((s) => s.getAttribute('aria-label')?.startsWith(name));
  if (!found) throw new Error(`No spot is ${name}`);
  return found;
};
const numbers = (): string[] => spots().map((s) => says(s));
const chosen = (): HTMLElement[] => spots().filter((s) => s.getAttribute('aria-pressed') === 'true');
const place = (): HTMLButtonElement => {
  const found = one('.ct-foot .ct-main');
  if (!(found instanceof HTMLButtonElement)) throw new Error('No main button');
  return found;
};
const nothingPicked = (): void => {
  expect(all('.ct-picked')).toEqual([]);
  expect(spots()).toEqual([]);
  expect(all('.ct-words')).toEqual([]);
  expect(all('.ct-foot .ct-main')).toEqual([]);
};
/** An answer the test gives when it wants to. */
const answerLater = (): ((result: CastleResult) => Promise<void>) => {
  let give: (result: CastleResult) => void = () => {};
  send.mockImplementationOnce(() => new Promise((resolve) => (give = resolve)));
  return (result) =>
    act(async () => {
      give(result);
      await Promise.resolve();
    });
};
/** The table after your Monk of `view-turn-4` lies bottom left: the next seat plays. */
function placed(): Drawn {
  const next = sample('turn-4'),
    { view } = next;
  view.turn += 1;
  view.active = 1;
  view.keyUses = [];
  view.rows.village.cards = [idOf('philosopher'), idOf('woodcutter'), idOf('spy')];
  view.seats[0]?.castle.push({ row: 0, col: -1, card: idOf('monk'), purse: null, key: false });
  view.mine.offers = view.mine.offers.filter((o) => o.card !== idOf('monk'));
  view.happened = [
    { t: 'take', seat: 0, deck: 'village', slot: 2, up: true, card: idOf('monk'), row: 0, col: -1, paid: 4 },
    { t: 'fill', deck: 'village', slot: 2, card: idOf('spy') },
  ];
  return next;
}

describe.each([
  ['a phone', PHONE],
  ['a small phone', SMALL],
  ['a wide window', DESK],
])('a picked card on %s', (_, size) => {
  it('shows what every spot is worth, and both sentences, and chooses none', async () => {
    show('turn-4', size);
    await pick('monk');
    expect(numbers()).toEqual(['+4', '+4', '+4', '+4', '+8', '+8']);
    expect(chosen()).toEqual([]);
    expect(says(one('.ct-words'))).toContain('Now 1 key for each Faith shield: 2 keys');
    expect(says(one('.ct-words'))).toContain('End 2 points for each Peasantry shield in its row and column');
    expect(says(one('.ct-why'))).toBe('Each number is what your whole score gains there');
    expect(says(one('.ct-points'))).toBe('23 points so far');
    expect(card('monk').getAttribute('aria-pressed')).toBe('true');
    expect(all('.ct-picked')).toEqual([card('monk')]);
    // The other two in reach stay bright, to go on comparing.
    expect(all('.ct-near .ca-dim')).toEqual([]);
    expect(place().disabled).toBe(true);
    expect(says(place())).toBe('Choose a spot');
    expect(send).not.toHaveBeenCalled();
  });

  it('on a chosen spot shows before and after, the sum, and the price on the button', async () => {
    show('turn-4', size);
    await pick('monk');
    await press(spot('Bottom left'));
    expect(says(one('.ct-points'))).toBe('23 to 31 points');
    expect(says(one('.ct-castle .ct-gold'))).toBe('9 to 5 gold');
    expect(says(one('.ct-castle .ct-keys'))).toBe('3 to 5 keys');
    expect(says(one('.ct-why'))).toBe(`+8 = ${NAME('monk')} 6 + 2 keys`);
    // The card stands there with its own points; the other numbers stay.
    expect(chosen()).toEqual([spot('Bottom left')]);
    expect(one('.ca-stood.ca-picked .ca-worth', spot('Bottom left')).textContent).toBe('6');
    expect(numbers().filter((n) => n.startsWith('+'))).toEqual(['+4', '+4', '+4', '+4', '+8']);
    expect(says(place())).toBe(`Place ${NAME('monk')} for 4 gold`);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('placing the card', () => {
  const TAKE = { t: 'castle.take', turn: 12, card: idOf('monk'), row: 0, col: -1, up: true };

  it('sends one move', async () => {
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(place());
    expect(send.mock.calls).toEqual([[TAKE]]);
  });

  it('a second tap on the same spot does the same', async () => {
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(spot('Top right'));
    expect(send).not.toHaveBeenCalled();
    await press(spot('Bottom left'));
    await press(spot('Bottom left'));
    expect(send.mock.calls).toEqual([[TAKE]]);
  });

  it('is sent once while it is on its way, however often it is pressed', async () => {
    const answer = answerLater();
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    // Twice before the page had time to draw anything.
    await act(async () => {
      place().click();
      place().click();
      await Promise.resolve();
    });
    expect(place().disabled).toBe(true);
    await press(place());
    await press(spot('Bottom left'));
    // Nor can the card be taken back, or changed for another.
    escape(document.body);
    await press(button('Put the'));
    await pick('philosopher');
    await press(button('Face down'));
    expect(says(place())).toBe(`Place ${NAME('monk')} for 4 gold`);
    expect(send).toHaveBeenCalledTimes(1);
    // Accepted, but the table has not moved on yet: still nothing goes out.
    await answer({ ok: true });
    expect(place().disabled).toBe(true);
    await press(place());
    expect(send).toHaveBeenCalledTimes(1);
    // A view that tells of something else changes nothing about that.
    const away = sample('turn-4');
    if (away.table.players[2]) away.table.players[2].away = true;
    draw(away);
    expect(place().disabled).toBe(true);
    draw(placed());
    nothingPicked();
    expect(all('.ct-foot [role=alert]')).toEqual([]);
  });

  it('a refusal puts the card back and says why', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'ILLEGAL_MOVE', message: "That card can't go there." });
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(place());
    nothingPicked();
    expect(says(one('.ct-foot [role=alert]'))).toBe("That card can't go there.");
    // The next card picked is a new start.
    await pick('monk');
    expect(all('.ct-foot [role=alert]')).toEqual([]);
    expect(chosen()).toEqual([]);
    await press(spot('Bottom left'));
    expect(place().disabled).toBe(false);
  });

  it.each([
    ['had not arrived', () => sample('turn-4'), ['Your move got lost. Try again.']],
    ['had arrived', () => placed(), []],
    ['had arrived, and its card asks', () => sample('choice-banker'), []],
  ])('says that there is no connection only until it is back, when the move %s', async (_, then, news) => {
    send.mockResolvedValueOnce({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(place());
    expect(says(one('.ct-foot [role=alert]'))).toBe('Not connected. Trying again…');
    draw(then());
    expect(all('.ct-foot [role=alert]').map(says)).toEqual(news);
  });

  it('a refusal that comes late leaves alone what you picked since', async () => {
    const answer = answerLater();
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(place());
    // The time ran out first: the server played, and the table went on.
    const next = placed();
    next.view.seats[0]?.castle.pop();
    draw(next);
    await pick('philosopher');
    await answer({ ok: false, code: 'STALE', message: 'That turn has passed.' });
    expect(all('.ct-picked')).toEqual([card('philosopher')]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('face down pays nothing and says so', async () => {
    show('turn-4');
    await pick('monk');
    await press(button('Face down'));
    expect(button('Face down').getAttribute('aria-pressed')).toBe('true');
    expect(numbers()).toEqual(['+2', '+2', '+2', '+2', '+2', '+2']);
    expect(says(one('.ct-words'))).toBe(
      `${NAME('monk')}, face down Now 6 gold and 2 keys. It costs nothing End No points or shields. 1 point per key Explain the ${NAME('monk')}`,
    );
    // The points are the keys', and every spot shows it.
    expect(spots().map((s) => s.querySelector('.ct-open .ca-key') !== null)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(spots()[0]?.getAttribute('aria-label')).toMatch(/, adds 2 points, all from keys$/);
    await press(spot('Bottom left'));
    expect(says(one('.ct-why'))).toBe('+2 = 2 keys, 1 point each. The card scores 0');
    expect(says(one('.ct-castle .ct-gold'))).toBe('9 to 15 gold');
    expect(all('.ca-down.ca-picked', spot('Bottom left'))).toHaveLength(1);
    expect(says(place())).toBe('Place it face down');
    // The spot stays while the card is turned.
    await press(button('Face up'));
    expect(chosen()).toEqual([spot('Bottom left')]);
    await press(button('Face down'));
    await press(place());
    expect(send.mock.calls).toEqual([[{ ...TAKE, up: false }]]);
  });

  it('face down gives what the server says it gives', async () => {
    const other = sample('turn-4');
    for (const down of other.view.mine.down) Object.assign(down, { gold: 9 + 7, keys: 3 + 1 });
    show(other);
    await pick('monk');
    expect(says(button('Face down'))).toBe('Face down Free, +7 gold +1 key, scores 0');
    await press(button('Face down'));
    expect(says(one('.ct-words'))).toContain('Now 7 gold and 1 key. It costs nothing');
  });

  it('a card you cannot pay goes face down', async () => {
    const poor = sample('turn-4'),
      offer = poor.view.mine.offers.find((o) => o.card === idOf('monk'));
    if (!offer) throw new Error('No offer');
    Object.assign(offer, { payable: false, spots: [] });
    show(poor);
    await pick('monk');
    expect(button('Face up').disabled).toBe(true);
    expect(says(button('Face up'))).toBe('Face up 4 gold, you have 9');
    expect(all('.ca-coin + .ca-cannot', button('Face up'))).toHaveLength(1);
    expect(button('Face down').getAttribute('aria-pressed')).toBe('true');
    expect(numbers()).toHaveLength(6);
  });

  it('a card that costs nothing says so', async () => {
    show('turn-4');
    await pick('woodcutter');
    expect(says(button('Face up'))).toBe('Face up Free');
    await press(spot('Top left'));
    expect(says(place())).toBe(`Place ${NAME('woodcutter')} for free`);
    expect(says(one('.ct-why'))).toBe(`0 = ${NAME('woodcutter')} 0`);
    expect(says(one('.ct-points'))).toBe('23 to 23 points');
  });

  it('the one spot there is, is chosen already: for the first card and for the last', async () => {
    show('first');
    await pick('baker');
    expect(chosen()).toEqual([spot('Middle')]);
    expect(says(place())).toBe(`Place ${NAME('baker')} for free`);
    show('closed-row');
    await pick('monk');
    expect(chosen()).toHaveLength(1);
    expect(place().disabled).toBe(false);
  });
});

describe('putting the card back', () => {
  it.each([
    ['✕', () => press(button('Put the'))],
    ['Escape, wherever the keyboard is', () => Promise.resolve(escape(document.body))],
  ])('%s', async (_, back) => {
    show('turn-4');
    card('monk').focus();
    await pick('monk');
    await press(spot('Bottom left'));
    spot('Bottom left').focus();
    await back();
    nothingPicked();
    expect(says(one('.ct-castle .ct-gold'))).toBe('9 gold');
    // The keyboard is not lost with the spot it was on.
    expect(document.activeElement).toBe(card('monk'));
    expect(send).not.toHaveBeenCalled();
  });

  it('another card takes its place, with numbers of its own', async () => {
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await pick('philosopher');
    expect(all('.ct-picked')).toEqual([card('philosopher')]);
    expect(chosen()).toEqual([]);
    expect(numbers()).toEqual(['+10', '+10', '+10', '+10', '+10', '+10']);
    expect(send).not.toHaveBeenCalled();
  });

  it('Escape first closes what is open above the card', async () => {
    show('turn-4', PHONE);
    await pick('monk');
    await press(button('Menu'));
    escape(button('Sound'));
    expect(button('Menu').getAttribute('aria-expanded')).toBe('false');
    expect(all('.ct-picked')).toHaveLength(1);
    await press(button('Explain the'));
    escape(one('dialog'));
    expect(all('dialog')).toEqual([]);
    expect(all('.ct-picked')).toHaveLength(1);
    await press(button('Leave the table'));
    escape(button('Keep my seat'));
    expect(all('[role=alertdialog]')).toEqual([]);
    expect(all('.ct-picked')).toHaveLength(1);
    escape(document.body);
    nothingPicked();
  });
});

describe('what you would hold', () => {
  const held = (): string[] => ['.ct-gold', '.ct-keys'].map((of) => says(one(`.ct-castle ${of}`)));

  it.each<[string, string[]]>([
    // What it throws away is open: 0, 5 or 7 gold.
    ['executioner', ['9 gold', '3 keys']],
    // 2 gold or 2 keys.
    ['barbarian', ['9 gold', '3 keys']],
    ['monk', ['9 to 5 gold', '3 to 5 keys']],
  ])('has only what is certain: %s', async (slug, after) => {
    const drawn = sample('asking'),
      offer = drawn.view.mine.offers.find((o) => o.card === idOf('executioner'));
    // The way with the most points gives 5 gold here.
    for (const spot of offer?.spots ?? []) spot.gold = 9 + 5;
    show(drawn);
    await pick(slug);
    expect(held()).toEqual(after);
    const [first] = all('.ct-castle .ct-put');
    await press(first ?? document.body);
    expect(all('.ct-castle .ct-put[aria-pressed="true"]')).toHaveLength(1);
    expect(held()).toEqual(after);
    // Face down no card asks.
    await press(button('Face down'));
    expect(held()).toEqual(['9 to 15 gold', '3 to 5 keys']);
  });

  it('is certain where you decide about something else', async () => {
    // Which purses are filled changes neither your gold nor your keys.
    const drawn = sample('asking'),
      offer = drawn.view.mine.offers.find((o) => o.card === idOf('monk'));
    Object.assign(offer ?? {}, { now: [{ gold: 0, keys: 0, purses: 5 }], upTo: { gold: 0, keys: 0, purses: 8 } });
    show(drawn);
    await pick('monk');
    await press(one('.ct-castle .ct-put'));
    expect(held()).toEqual(['9 to 5 gold', '3 to 5 keys']);
  });
});

describe('the sentence under your points', () => {
  const now = 'Your score now if you put your gold on purses',
    what = 'Each number is what your whole score gains there',
    most = 'Each number is the most your whole score gains there';
  /** What is seen of it, how large its letters are where they are smaller than usual, and what is read aloud. */
  const sentence = () => {
    const heard = says(one('.ct-why > :not([aria-hidden])')),
      seen = one('.ct-why > :last-child');
    return { heard, seen: says(seen), size: parseFloat(seen.style.fontSize) || null };
  };

  it('is seen in full, in the letters of the design, where there is room', () => {
    for (const size of [...SIZES, [1366, 768] as const]) {
      show('turn-4', [...size]);
      expect(sentence()).toEqual({ heard: now, seen: now, size: null });
    }
  });

  it('gets smaller letters in a low window, but none below 13 px', () => {
    show('turn-4', [1366, 641]);
    const { size, ...words } = sentence();
    expect(words).toEqual({ heard: now, seen: now });
    expect(size).toBeGreaterThanOrEqual(13);
    expect(size).toBeLessThan(14.6);
  });

  it('is seen in fewer words where that is not enough, and still read aloud in full', async () => {
    for (const size of [
      [1024, 600],
      [1280, 585],
    ] as const) {
      show('turn-4', [...size]);
      expect(sentence()).toMatchObject({ heard: now, seen: 'If you put your gold on purses' });
      await pick('monk');
      expect(sentence()).toMatchObject({ heard: what, seen: 'What your whole score gains there' });
      show('asking', [...size]);
      await pick('executioner');
      expect(sentence()).toMatchObject({ heard: most, seen: 'The most your whole score gains there' });
      expect(sentence().size ?? 13).toBeGreaterThanOrEqual(13);
    }
  });
});

describe('the button that places a card', () => {
  it.each([
    ['woodcutter', false],
    ['queen-mother', true],
    ['her-majesty-the-queen', true],
  ])('may take two lines for a long name: %s', async (slug, long) => {
    const drawn = sample('turn-4'),
      { rows, mine } = drawn.view,
      old = idOf('woodcutter');
    rows.village.cards = rows.village.cards.map((c) => (c === old ? idOf(slug) : c));
    for (const offer of mine.offers) if (offer.card === old) offer.card = idOf(slug);
    show(drawn);
    await pick(slug);
    await press(one('.ct-castle .ct-put'));
    expect(says(place())).toBe(`Place ${NAME(slug)} for free`);
    expect(place().classList.contains('ct-long-name')).toBe(long);
  });
});

describe('a card that leaves you a decision', () => {
  const labels = (): (string | null)[] => all('.ct-castle .ct-put').map((s) => s.getAttribute('aria-label'));

  it.each(['executioner', 'barbarian'])('has the most it can bring on each spot, and says so: %s', async (slug) => {
    const { view } = show('asking'),
      spots = view.mine.offers.find((o) => o.card === idOf(slug))?.spots ?? [];
    await pick(slug);
    expect(says(one('.ct-why'))).toBe('Each number is the most your whole score gains there');
    // The numbers to look at stay as short as they are.
    expect(numbers()).toEqual(spots.map((s) => `+${s.adds}`));
    for (const label of labels()) expect(label).toMatch(/, adds up to \d+ points?$/);
    await press(spot('Bottom left'));
    expect(says(one('.ct-why'))).toMatch(new RegExp(`^Up to \\+\\d+ = ${NAME(slug)} \\d+`));
    // The number has its colour, the words before it have not.
    expect(says(one('.ct-why b'))).toMatch(/^\+\d+$/);
    // Face down there is nothing to decide.
    await press(button('Face down'));
    expect(says(one('.ct-why'))).toMatch(/^\+\d+ = /);
    for (const label of labels()) expect(label).toMatch(/, adds \d+ points?(, all from keys)?$/);
  });

  it('has nothing of it where only one way is left', async () => {
    const drawn = sample('asking');
    Object.assign(drawn.view.mine.offers.find((o) => o.card === idOf('executioner')) ?? {}, { upTo: null });
    show(drawn);
    for (const slug of ['executioner', 'monk']) {
      await pick(slug);
      for (const label of labels()) expect(label).toMatch(/, adds \d+ points?$/);
      await press(spot('Bottom left'));
      expect(says(one('.ct-why'))).toMatch(/^\+\d+ = /);
    }
  });
});

describe('cards that lose points', () => {
  it('say so on their badge as soon as it is certain, and only for the side it is true for', async () => {
    show('turn-5');
    const falls = (): string[] => all('.ct-castle [data-falls]').map((f) => f.dataset.falls ?? '');
    expect(falls()).toEqual([]);
    await pick('philosopher');
    expect(falls()).toEqual(['10 to 6']);
    expect(all('.ct-castle .ca-stood').some((c) => c.getAttribute('aria-label')?.includes('0 of 5 gold'))).toBe(true);
    // Two wide: four columns to choose from, and the gold is the same on all of them.
    expect(all('.ct-castle .ct-cell')).toHaveLength(12);
    expect(says(one('.ct-castle .ct-gold'))).toBe('5 to 3 gold');
    expect(says(one('.ct-castle .ct-keys'))).toBe('5 keys');
    await press(spot('Bottom far left'));
    expect(says(one('.ct-why'))).toMatch(/^\+6 = .* 10 − 4 from /);
    await press(button('Face down'));
    expect(falls()).toEqual([]);
  });

  it('on a chosen spot say what the sum says', async () => {
    // Certain is only that the Vicar falls to 6. On this spot he falls further, and the Princess too.
    const drawn = sample('turn-5'),
      offer = drawn.view.mine.offers.find((o) => o.card === idOf('philosopher')),
      there = offer?.spots.find((s) => s.row === 0 && s.col === -2),
      other = (slug: string, points: number) => ({ kind: 'other', card: idOf(slug), points, spent: null }) as const;
    if (!there?.parts[0]) throw new Error('No spot');
    Object.assign(there, { adds: 1, parts: [there.parts[0], other('vicar', -8), other('princess', -1)] });
    show(drawn, DESK);
    await pick('philosopher');
    const falls = (): string[] => all('.ct-castle [data-falls]').map((f) => f.dataset.falls ?? '');
    expect(falls()).toEqual(['10 to 6']);
    await press(spot('Bottom far left'));
    expect(says(one('.ct-why'))).toMatch(/^\+1 = .* 10 − 8 from .* − 1 from /);
    expect(falls().sort()).toEqual(['10 to 2', '3 to 2']);
    await press(spot('Bottom far right'));
    expect(falls()).toEqual(['10 to 6']);
  });

  it('and a spot that costs you points has its minus', async () => {
    show('turn-5');
    await pick('spy');
    expect(new Set(numbers())).toEqual(new Set(['−4']));
    expect(spot('Top left').getAttribute('aria-label')).toBe('Top left, takes 4 points away');
  });
});

describe('planning on the turn of another', () => {
  it.each(SIZES)('works for all six cards, and nothing can be placed (%i by %i)', async (...size) => {
    const { view } = show('planning', size),
      cards = [...view.rows.castle.cards, ...view.rows.village.cards];
    expect(cards).toHaveLength(6);
    for (const id of cards) {
      const slug = view.mine.offers.find((o) => o.card === id),
        found = all('.ct-rows button').find((b) => b.getAttribute('aria-label')?.startsWith(`${cardName(id)},`));
      if (!found || !slug) throw new Error(`No ${cardName(id)}`);
      await press(found);
      expect(says(one('.ct-words')), cardName(id)).toContain(cardName(id));
      expect(numbers()).toHaveLength(6);
      await press(spot('Bottom left'));
      await press(spot('Bottom left'));
      expect(chosen()).toHaveLength(1);
      expect(all('.ct-foot .ct-main')).toEqual([]);
      expect(says(one('.ct-foot'))).toContain('Anne is choosing');
      await press(button('Put the'));
      nothingPicked();
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('goes on into your own turn, with the button', async () => {
    show('planning');
    await pick('monk');
    await press(spot('Bottom left'));
    draw(sample('turn-4'));
    expect(chosen()).toEqual([spot('Bottom left')]);
    await press(place());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it(`a card the ${MESSENGER} is not at shows the keys that can bring him there`, async () => {
    show('planning');
    await pick('knight');
    draw(sample('turn-4'));
    expect(says(one('.ct-words'))).toContain(NAME('knight'));
    expect(numbers()).toHaveLength(6);
    expect(all('.ct-foot .ct-main')).toEqual([]);
    expect(says(one('.ct-foot'))).toBe(
      `Put the ${NAME('knight')} back Your turn Move the ${MESSENGER} to take the ${NAME('knight')}`,
    );
    await press(button(`Move ${MESSENGER}`));
    expect(send.mock.calls).toEqual([[{ t: 'castle.key', turn: 12, use: 'move' }]]);
    // He is there: the same card can be placed now.
    const moved = sample('turn-4');
    moved.view.messenger = 'castle';
    moved.view.keyUses = [];
    for (const offer of moved.view.mine.offers) offer.reach = !offer.reach;
    draw(moved);
    expect(all('.ct-near .ct-picked')).toEqual([card('knight')]);
    await press(spot('Middle left'));
    expect(says(place())).toBe(`Place ${NAME('knight')} for 4 gold`);
  });

  it('without a key it says that the card is out of reach', async () => {
    show('planning');
    await pick('knight');
    const without = sample('turn-4');
    without.view.keyUses = [];
    draw(without);
    expect(says(one('.ct-foot'))).toContain(`The ${NAME('knight')} is out of reach this turn`);
  });
});

describe('a card that is gone', () => {
  const [KNIGHT, JESTER, BANKER] = ['knight', 'jester', 'banker'].map(idOf) as [number, number, number];
  const comes = (slot: number, card: number): Happening => ({ t: 'fill', deck: 'castle', slot, card });
  /** Your turn after the one of `view-planning`: the Castle row has these cards now. */
  const after = (castle: number[], happened: Happening[], turn = 12): Drawn => {
    const next = sample('turn-4');
    next.view.turn = turn;
    next.view.rows.castle.cards = castle;
    next.view.mine.offers = next.view.mine.offers.filter((o) => o.card !== KNIGHT);
    next.view.happened = happened;
    return next;
  };
  const take = (slot: number, card: number): Happening => ({
    t: 'take',
    seat: 1,
    deck: 'castle',
    slot,
    up: true,
    card,
    row: 1,
    col: 0,
    paid: 5,
  });
  /** Calico took the Knight, and card 5 came. */
  const taken = (happened: Happening[] = [take(0, KNIGHT), comes(2, 5)], turn = 12): Drawn =>
    after([JESTER, BANKER, 5], happened, turn);

  it('is put back, with one line that says who took it, and no old number stays', async () => {
    show('planning');
    await pick('knight');
    await press(spot('Middle left'));
    draw(taken());
    nothingPicked();
    expect(says(one('.ct-foot [role=alert]'))).toBe(`Calico took the ${NAME('knight')}.`);
    expect(says(one('.ct-points'))).toBe('23 points so far');
    expect(says(one('.ct-castle .ct-gold'))).toBe('9 gold');
    expect(says(one('.ct-why'))).toBe('Your score now if you put your gold on purses');
    // It is still your turn that the foot tells of.
    expect(says(one('.ct-now'))).toBe('Your turn');
  });

  it('says what is true when nobody took it', async () => {
    const swept: Happening[] = [
      { t: 'key', seat: 3, use: 'cards' },
      { t: 'discard', seat: null, deck: 'castle', slot: 2 },
      { t: 'discard', seat: null, deck: 'castle', slot: 1 },
      { t: 'discard', seat: null, deck: 'castle', slot: 0 },
      comes(0, 5),
      comes(1, 13),
      comes(2, 14),
    ];
    for (const [castle, happened, line] of [
      [[5, 13, 14], swept, `Anne brought new cards, and the ${NAME('knight')} is gone.`],
      [
        [BANKER, 5, 13],
        [take(1, JESTER), { t: 'discard', seat: 2, deck: 'castle', slot: 0 }, comes(1, 5), comes(2, 13)],
        `Morgan threw away the ${NAME('knight')}.`,
      ],
      [[5, 13, 14], [], `The ${NAME('knight')} is gone from the row.`],
    ] satisfies [number[], Happening[], string][]) {
      show('planning');
      await pick('knight');
      draw(after(castle, happened));
      expect(says(one('.ct-foot [role=alert]'))).toBe(line);
    }
  });

  it('is forgotten when the next turn comes, and when you pick another', async () => {
    show('planning');
    await pick('knight');
    draw(taken());
    // The same turn, only somebody went away.
    draw(taken([]));
    expect(all('.ct-foot [role=alert]')).toHaveLength(1);
    draw(taken([], 13));
    expect(all('.ct-foot [role=alert]')).toEqual([]);
    show('planning');
    await pick('knight');
    draw(taken());
    await pick('monk');
    escape(document.body);
    expect(all('.ct-foot [role=alert]')).toEqual([]);
  });

  /** The view of your own move was missed, and the next one tells of Calico's. */
  const missed = (): Drawn => {
    const next = placed();
    next.view.turn += 1;
    next.view.active = 2;
    Object.assign(next.view.seats[0]?.castle.at(-1) ?? {}, { card: null });
    next.view.happened = [{ t: 'key', seat: 1, use: 'move' }];
    return next;
  };

  it('is not said of a card that you placed face down yourself', async () => {
    show('turn-4');
    await pick('monk');
    await press(button('Face down'));
    await press(spot('Bottom left'));
    await press(place());
    draw(missed());
    nothingPicked();
    expect(all('.ct-foot [role=alert]')).toEqual([]);
  });

  it('nor when the connection was gone in between and you picked it again meanwhile', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'OFFLINE', message: 'Not connected. Trying again…' });
    show('turn-4');
    await pick('monk');
    await press(button('Face down'));
    await press(spot('Bottom left'));
    await press(place());
    await pick('monk');
    draw(missed());
    nothingPicked();
    expect(all('.ct-foot [role=alert]')).toEqual([]);
  });

  it('is said of one that was refused and that you picked again', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'ILLEGAL_MOVE', message: "That card can't go there." });
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    await press(place());
    await pick('monk');
    draw(missed());
    expect(says(one('.ct-foot [role=alert]'))).toBe(`The ${NAME('monk')} is gone from the row.`);
  });

  it('a name in that line stays text', async () => {
    show('planning');
    await pick('knight');
    const drawn = taken();
    if (drawn.table.players[1]) drawn.table.players[1].name = '<img src=x onerror=alert(1)>';
    draw(drawn);
    expect(says(one('.ct-foot [role=alert]'))).toBe(`<img src=x onerror=alert(1)> took the ${NAME('knight')}.`);
    expect(all('.ct-foot img')).toEqual([]);
  });

  it('one that is still there stays picked, with the new numbers', async () => {
    show('planning');
    await pick('monk');
    await press(spot('Bottom left'));
    const next = sample('turn-4'),
      offer = next.view.mine.offers.find((o) => o.card === idOf('monk')),
      there = offer?.spots.find((s) => s.row === 0 && s.col === -1);
    if (!offer || !there) throw new Error('No offer');
    offer.price = 3;
    Object.assign(there, { adds: 9, points: 32, gold: 6, parts: [{ ...there.parts[0], points: 7 }, there.parts[1]] });
    draw(next);
    expect(chosen()).toEqual([spot('Bottom left')]);
    expect(says(one('.ct-points'))).toBe('23 to 32 points');
    expect(says(one('.ct-why'))).toBe(`+9 = ${NAME('monk')} 7 + 2 keys`);
    expect(says(place())).toBe(`Place ${NAME('monk')} for 3 gold`);
  });

  it('one that is still there is without its spot when that is no longer open', async () => {
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    const next = sample('turn-4'),
      { mine } = next.view,
      open = (s: { row: number; col: number }): boolean => s.row !== 0 || s.col !== -1;
    mine.down = mine.down.filter(open);
    for (const offer of mine.offers) offer.spots = offer.spots.filter(open);
    draw(next);
    expect(card('monk').getAttribute('aria-pressed')).toBe('true');
    expect(chosen()).toEqual([]);
    expect(says(place())).toBe('Choose a spot');
    expect(place().disabled).toBe(true);
    expect(says(one('.ct-points'))).toBe('23 points so far');
  });

  it('one you can no longer pay is turned face down, and never up again by itself', async () => {
    show('planning');
    await pick('monk');
    await press(spot('Bottom left'));
    const poor = sample('turn-4'),
      offer = poor.view.mine.offers.find((o) => o.card === idOf('monk'));
    if (!offer) throw new Error('No offer');
    Object.assign(offer, { payable: false, spots: [] });
    draw(poor);
    expect(says(place())).toBe('Place it face down');
    draw(sample('turn-4'));
    expect(says(place())).toBe('Place it face down');
    expect(button('Face up').disabled).toBe(false);
  });
});

describe('spending a key', () => {
  it.each([
    [`Move ${MESSENGER}`, 'move'],
    ['New cards', 'cards'],
  ])('%s', async (label, use) => {
    const answer = answerLater();
    show('turn-4');
    await press(button(label));
    expect(send.mock.calls).toEqual([[{ t: 'castle.key', turn: 12, use }]]);
    // One key a turn: both are off while it is on its way.
    expect(button(`Move ${MESSENGER}`).disabled).toBe(true);
    expect(button('New cards').disabled).toBe(true);
    await answer({ ok: true });
    const spent = sample('turn-4');
    spent.view.keyUses = [];
    draw(spent);
    expect(button('New cards').disabled).toBe(true);
    // The turn goes on: a card can be taken.
    await pick('monk');
    await press(spot('Bottom left'));
    expect(place().disabled).toBe(false);
  });

  it('only what the server offers can be pressed', async () => {
    const drawn = sample('turn-4');
    drawn.view.keyUses = ['cards'];
    show(drawn);
    expect(button(`Move ${MESSENGER}`).disabled).toBe(true);
    expect(button('New cards').disabled).toBe(false);
  });

  it('a refusal says why, and the keys are back', async () => {
    send.mockResolvedValueOnce({ ok: false, code: 'ILLEGAL_MOVE', message: 'You have no key left.' });
    show('turn-4');
    await press(button('New cards'));
    expect(says(one('.ct-foot [role=alert]'))).toBe('You have no key left.');
    expect(button('New cards').disabled).toBe(false);
  });
});

describe('the spots with the keyboard', () => {
  it('are one stop in a grid, and the arrows go from one to the next', async () => {
    show('turn-4');
    await pick('monk');
    const grid = one('.ct-castle [role=grid]');
    expect(all('[role=row]', grid)).toHaveLength(3);
    expect(all('[role=row] > [role=gridcell]', grid)).toHaveLength(9);
    expect(spots().every((s) => s instanceof HTMLButtonElement && s.closest('[role=gridcell]') !== null)).toBe(true);
    expect(spots().map((s) => s.getAttribute('aria-label'))).toEqual([
      'Top left, adds 4 points',
      'Top right, adds 4 points',
      'Middle left, adds 4 points',
      'Middle right, adds 4 points',
      'Bottom left, adds 8 points',
      'Bottom right, adds 8 points',
    ]);
    const stops = (): (string | null)[] =>
      spots()
        .filter((s) => s.tabIndex === 0)
        .map((s) => s.getAttribute('aria-label'));
    expect(stops()).toEqual(['Top left, adds 4 points']);
    spot('Top left').focus();
    for (const [arrow, to] of [
      ['ArrowDown', 'Middle left'],
      ['ArrowDown', 'Bottom left'],
      ['ArrowDown', 'Bottom left'],
      ['ArrowRight', 'Bottom right'],
      ['ArrowUp', 'Middle right'],
      ['ArrowLeft', 'Middle left'],
    ] as const) {
      key(document.activeElement ?? document.body, arrow);
      expect(document.activeElement).toBe(spot(to));
      expect(stops()).toEqual([spot(to).getAttribute('aria-label')]);
    }
    // Looking is not choosing.
    expect(chosen()).toEqual([]);
  });

  it('a key held down does not choose and place in one go', async () => {
    show('turn-4');
    await pick('monk');
    const held = new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true });
    act(() => void spot('Bottom left').dispatchEvent(held));
    // The browser presses the button for every repeat that nobody stops.
    expect(held.defaultPrevented).toBe(true);
    const first = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    act(() => void spot('Bottom left').dispatchEvent(first));
    expect(first.defaultPrevented).toBe(false);
  });

  it('a key held down on a card picks it, and does not open and close what explains it', async () => {
    const press = (on: Element, repeat: boolean): boolean => {
      const down = new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
      act(() => void on.dispatchEvent(down));
      return down.defaultPrevented;
    };
    show('turn-4');
    // Enter presses the button for every repeat that nobody stops.
    expect(press(card('monk'), false)).toBe(false);
    expect(press(card('monk'), true)).toBe(true);
    await pick('monk');
    await pick('monk');
    expect(press(one('dialog .ct-main'), true)).toBe(true);
    expect(press(one('dialog .ct-main'), false)).toBe(false);
  });

  it.each([
    ['a phone', PHONE],
    ['a small phone', SMALL],
  ])('goes to the words of a card whose row they take the place of, on %s', async (_, size) => {
    show('planning', size);
    // The Castle row is the far one: its card is gone from the page once it is picked.
    card('knight').focus();
    await pick('knight');
    expect(document.activeElement).toBe(one('.ct-words h3'));
    expect(says(one('.ct-words h3'))).toBe(NAME('knight'));
    // In the near row it stays where it is.
    card('monk').focus();
    await pick('monk');
    expect(document.activeElement).toBe(card('monk'));
  });

  it('stays where it is while the picked card is still there', async () => {
    // Safari takes the focus from the title at a tap, and gives none to the button: nothing had it, so
    // nothing lost it.
    show('planning');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await pick('monk');
    expect(document.activeElement).toBe(document.body);
    await pick('philosopher');
    expect(document.activeElement).toBe(document.body);
  });

  it('is not lost when the card is placed', async () => {
    show('turn-4');
    await pick('monk');
    await press(spot('Bottom left'));
    place().focus();
    await press(place());
    draw(placed());
    expect(document.activeElement).toBe(one('.ct-foot'));
    expect(says(one('.ct-foot'))).toContain('Calico is choosing');
  });
});

describe('a place in words', () => {
  it('every spot and every card in your castle has it', async () => {
    show('turn-4');
    const cells = (): string[] => all('.ct-castle [data-place]').map((c) => c.dataset.place ?? '');
    expect(all('.ct-castle .ct-cell').map((c) => says(one('.go-sr', c)))).toEqual([
      'Top left, open',
      'Top middle',
      'Top right, open',
      'Middle left, open',
      'Middle',
      'Middle right, open',
      'Bottom left, open',
      'Bottom middle',
      'Bottom right, open',
    ]);
    expect(cells()).toEqual([]);
    await pick('monk');
    expect(all('.ct-castle .ct-cell .go-sr').map(says)).toEqual(['Top middle', 'Middle', 'Bottom middle']);
  });
});

describe('a view that comes in the middle of it', () => {
  it('leaves an open question about leaving open', async () => {
    vi.useRealTimers();
    show('planning');
    await press(button('Leave the table'));
    draw(sample('turn-4'));
    expect(all('[role=alertdialog]')).toHaveLength(1);
  });
});
