// @vitest-environment jsdom
/* The table standing still, from the views the server's own types write (fixtures/protocol/castle).
   What only a real window can tell (sizes, scrolling, contrast) is not here. */
import { act } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { View } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import { prefs } from '../tableview/state';
import { cardName } from './cardNames';
import { CastlePage } from './CastlePage';
import { CastleClient } from './client';
import type { CastleResult } from './client';
import { fakeCastle, sample } from './fake';
import { GAME, MESSENGER } from './names';
import {
  all,
  atTable,
  button,
  DESK,
  draw,
  escape,
  fronts,
  idOf,
  one,
  onLeave,
  onRules,
  PHONE,
  press,
  put,
  resize,
  says,
  send,
  show,
  SIZES,
  SMALL,
} from './onTable';
import type { Drawn } from './onTable';

atTable();

describe.each([
  ['a phone', PHONE],
  ['a small phone', SMALL],
  ['a wide window', DESK],
])('your turn on %s', (_, size) => {
  it('says whose row it is and what to do, over three bright cards', () => {
    const { view } = show('turn-4', size),
      near = one('.ct-near');
    expect(says(one('.ct-head', near))).toBe(`Village row ${MESSENGER} is here: take a card`);
    expect(fronts(near)).toEqual(view.rows.village.cards.map(cardName));
    expect(all('.ca-front.ca-dim', near)).toEqual([]);
    expect(all('button.ct-card', near)).toHaveLength(3);
    expect(says(one('.ct-foot'))).toBe(`Your turn ${size === DESK ? 'Pick' : 'Tap'} a card in the Village row`);
  });

  it('shows what you have, and what your points are', () => {
    show('turn-4', size);
    const castle = one('.ct-castle');
    expect(says(one('.ct-gold', castle))).toBe('9 gold');
    expect(says(one('.ct-keys', castle))).toBe('3 keys');
    expect(says(one('.ct-points', castle))).toBe('23 points so far');
    // Beside wide numbers "so far" goes first, and only then the word they count.
    expect(all('.ct-points > span', castle).map(says)).toEqual(['23', 'points', 'so far']);
    // With 9 gold in hand and a purse with room.
    expect(says(one('.ct-why', castle))).toBe('Your score now if you put your gold on purses');
  });

  it('counts your turns, nine of them', () => {
    show('turn-4', size);
    expect(says(one('.ct-turn'))).toBe('Turn 4 of 9');
    expect(one('.ct-bar span').style.width).toBe(`${(3 / 9) * 100}%`);
  });

  it('marks the spots where a card can go, and no other', () => {
    const { view } = show('turn-4', size);
    expect(all('.ct-castle .ct-open')).toHaveLength(view.mine.down.length);
    expect(all('.ct-castle .ct-cell')).toHaveLength(9);
    show('planning', size);
    expect(all('.ct-castle .ct-open')).toHaveLength(0);
    expect(all('.ct-castle .ct-cell')).toHaveLength(9);
  });

  it('shows what each card is worth, and only the gold that lies on a purse', () => {
    show('turn-4', size);
    const vicar = all('.ct-castle .ca-stood').find((c) => c.querySelector('.ca-worth')?.textContent === '10');
    expect(vicar?.getAttribute('aria-label')).toContain('0 of 5 gold on its purse');
  });
});

describe('the row out of reach', () => {
  it('stands dimmed behind, with your prices, on a phone and on a wide window', () => {
    for (const size of [PHONE, DESK]) {
      const { view } = show('turn-4', size),
        far = one('.ct-far');
      expect(says(one('.ct-head', far))).toBe('Castle row 1 gold off for you');
      expect(all('.ca-front.ca-dim', far)).toHaveLength(3);
      expect(all('.ca-price', far).map((p) => Number(p.textContent))).toEqual(
        view.mine.offers.slice(0, 3).map((o) => o.price),
      );
    }
  });

  it('is one line on a small phone: price, shields and name', () => {
    const { view } = show('turn-4', SMALL),
      far = one('.ct-far');
    expect(all('.ca-card', far)).toEqual([]);
    expect(all('button', far).map(says)).toEqual(
      view.rows.castle.cards.map((id, i) => `${view.mine.offers[i]?.price} gold ${cardName(id)}`),
    );
  });

  it.each(SIZES)('says when it has left the game, and the other row plays on (%i by %i)', (...size) => {
    const { view } = show('closed-row', size),
      far = one('.ct-far');
    expect(says(far)).toContain('Castle row');
    expect(says(far)).toContain('No cards left here');
    expect(all('button', far)).toEqual([]);
    expect(fronts(one('.ct-near'))).toEqual(view.rows.village.cards.map(cardName));
    expect(button(`Move ${MESSENGER}`).disabled).toBe(true);
    expect(button('New cards').disabled).toBe(false);
  });

  it('keeps three places with two cards in it, wherever it stands', () => {
    for (const size of SIZES)
      for (const messenger of ['castle', 'village'] as const) {
        const drawn = sample('turn-4');
        drawn.view.rows.castle.cards.pop();
        drawn.view.messenger = messenger;
        show(drawn, size);
        const row = one(messenger === 'castle' ? '.ct-near' : '.ct-far');
        expect(all('.ct-cards button', row)).toHaveLength(2);
        expect(all('.ct-cards > *', row)).toHaveLength(3);
      }
  });

  it('has a draw pile of its own deck beside each row', () => {
    show('turn-4', DESK);
    expect(all('.ct-far .ct-backs .ca-pile.ca-castle')).toHaveLength(3);
    expect(all('.ct-near .ct-backs .ca-pile.ca-village')).toHaveLength(3);
  });

  it('tells how many cards are left on each pile', () => {
    const { view } = show('turn-4', DESK);
    expect(says(one('.ct-far .ct-pile .ct-left'))).toBe(`${view.rows.castle.deck} left`);
    expect(says(one('.ct-near .ct-pile .ct-left'))).toBe(`${view.rows.village.deck} left`);
  });
});

describe('the keys', () => {
  it('are offered as the server offers them', () => {
    show('turn-4');
    expect(button(`Move ${MESSENGER}`).disabled).toBe(false);
    expect(button('New cards').disabled).toBe(false);
    const spent = sample('turn-4');
    spent.view.keyUses = [];
    show(spent);
    expect(button(`Move ${MESSENGER}`).disabled).toBe(true);
    expect(button('New cards').disabled).toBe(true);
  });
});

describe('who begins', () => {
  /** The game of four at this turn, which seat 1 began, or `first`. */
  const at = (turn: number, first = 1, name?: string): Drawn => {
    const { view, table } = sample('first'),
      [, calico] = table.players;
    if (calico && name) calico.name = name;
    return { view: { ...view, turn, active: (first + turn) % 4 }, table };
  };
  const line = (): string[] => all('.ct-top .ct-begins').map(says);

  it.each(SIZES)('stands with your turns until your first one is over (%i by %i)', (...size) => {
    // Calico, Morgan and Anne, and then you.
    for (const turn of [0, 1, 2, 3]) {
      show(at(turn), size);
      expect(line(), `turn ${turn}`).toEqual(['Calico begins']);
      expect(says(one('.ct-turn'))).toBe('Turn 1 of 9');
    }
    show(at(4), size);
    expect(says(one('.ct-turn'))).toBe('Turn 2 of 9');
    expect(line()).toEqual([]);
  });

  it('can be you', () => {
    show(at(0, 0));
    expect(line()).toEqual(['You begin']);
    show(at(1, 0));
    expect(line()).toEqual([]);
  });

  it('is text, whatever a player is called', () => {
    show(at(0, 1, '<img src=x onerror=alert(1)>'));
    expect(line()).toEqual(['<img src=x onerror=alert(1)> begins']);
    expect(all('.ct-top img')).toEqual([]);
  });
});

describe("another player's turn", () => {
  it.each(SIZES)('says who is choosing, who comes next and what was done last (%i by %i)', (...size) => {
    const { view } = show('planning', size),
      took = view.happened.find((h) => h.t === 'take');
    if (!took || took.card === null) throw new Error('Nobody took a card');
    expect(says(one('.ct-foot'))).toMatch(/^Anne is choosing Then you/);
    expect(says(one('.ct-told'))).toBe(`Morgan took the ${cardName(took.card)} for free`);
    expect(says(one('.ct-near .ct-head'))).toBe(`Village row The ${MESSENGER} is here`);
    expect(all('button').filter((b) => says(b).startsWith('Move'))).toEqual([]);
  });

  it('names the next one, and how far off you are', () => {
    const { view, table } = sample('five');
    const at = (turn: number, active: number): string => {
      show({ view: { ...view, turn, active }, table });
      return says(one('.ct-foot'));
    };
    expect(at(22, 2)).toBe('Morgan is choosing Then Anne, you in 3 turns');
    expect(at(23, 3)).toBe('Anne is choosing Then Flint, then you. Tap a card to plan ahead');
    // After your last turn there is none to wait for, and nothing to plan.
    expect(at(43, 3)).toBe('Anne is choosing Your castle is finished');
    expect(one('.ct-bar span').style.width).toBe('100%');
  });

  it('keeps the last move while later views tell of none', () => {
    const { view, table } = show('planning');
    draw({ view: { ...view, happened: [] }, table });
    expect(says(one('.ct-last'))).toContain('Morgan took');
  });

  it.each<[string, (view: View) => void]>([
    ['the turn', (view) => Object.assign(view, { turn: 15 })],
    ['a key', (view) => Object.assign(view.seats[2] ?? {}, { keys: 0 })],
    ['a card that asks', (view) => Object.assign(view, { phase: 'choice' })],
  ])('names no older move as the last one after a view was missed: %s', (_, went) => {
    const { view, table } = show('planning'),
      back = structuredClone({ ...view, happened: [] });
    went(back);
    draw({ view: back, table });
    expect(all('.ct-last')).toEqual([]);
    // Nor when somebody goes away then.
    draw({ view: structuredClone(back), table });
    expect(all('.ct-last')).toEqual([]);
    draw({ view: { ...back, turn: back.turn + 1, happened: [{ t: 'key', seat: 3, use: 'move' }] }, table });
    expect(says(one('.ct-last'))).toContain(`Anne moved the ${MESSENGER}`);
  });

  it.each(SIZES)('says nothing under the row when no move is known yet, as after a reload (%i by %i)', (...size) => {
    const drawn = sample('planning');
    drawn.view.happened = [];
    show(drawn, size);
    expect(says(one('.ct-under'))).toBe('');
    expect(all('.ct-under *')).toEqual([]);
  });

  it('has what the last move brought you behind it, and a full stop only then', () => {
    const { view, table } = sample('planning'),
      mine = { t: 'gain' as const, seat: 0, gold: 0, keys: 2, whose: 2, from: [] };
    show({ view: { ...view, happened: [...view.happened, mine] }, table });
    expect(says(one('.ct-did'))).toMatch(/^Morgan took .* for free\.$/);
    expect(says(one('.ct-told'))).toMatch(/ for free\. You got 2 keys\.$/);
    // Your own move too.
    const took = { ...sample('choice-banker').view.happened[0], seat: 0 } as (typeof view.happened)[number];
    draw({ view: { ...view, turn: 13, active: 1, happened: [took, { ...mine, keys: 1 }] }, table });
    expect(says(one('.ct-told'))).toBe(`You took the ${cardName(idOf('banker'))} for 6 gold. You got 1 key.`);
  });

  it('adds what the decision that finished the move brought you', () => {
    const { view, table } = sample('planning'),
      gain = (gold: number) => ({ t: 'gain' as const, seat: 0, gold, keys: 0, whose: 2, from: [] });
    show({ view: { ...view, turn: 10, active: 2, phase: 'choice', happened: [...view.happened, gain(1)] }, table });
    expect(says(one('.ct-got'))).toBe('You got 1 gold.');
    draw({ view: { ...view, happened: [gain(2)] }, table });
    expect(says(one('.ct-told'))).toMatch(/^Morgan took .*\. You got 3 gold\.$/);
    // Without the first half of it nobody knows whose move that was.
    show({ view: { ...view, turn: 14, happened: [gain(2)] }, table });
    expect(all('.ct-last')).toEqual([]);
  });

  it('has the ring of their clock and marks their seat', () => {
    show('planning');
    const [active, ...more] = all('.ct-rival.ct-active');
    expect(more).toEqual([]);
    expect(says(active ?? document.body)).toContain('Anne');
    expect(one('.ct-clock', active).style.getPropertyValue('--left')).toBe('47000ms');
    show('turn-4');
    expect(all('.ct-active')).toEqual([]);
    expect(all('.ct-rival .ct-ring')).toEqual([]);
  });
});

describe('the move just before your turn', () => {
  const card = idOf('knight');
  /** Your fourth turn, after Anne's move, which brought you `keys`. */
  const after = (keys: number, change: Partial<View> = {}): Drawn => {
    const { view, table } = sample('turn-5'),
      took = { t: 'take', seat: 3, deck: 'village', slot: 0, up: true, card, row: -1, col: 0, paid: 4 } as const,
      gain = { t: 'gain', seat: 0, gold: 0, keys, whose: 3, from: [] as number[] } as const;
    return { view: { ...view, happened: keys ? [took, gain] : [took], ...change }, table };
  };
  const foot = (): string => says(one('.ct-foot'));

  it.each(SIZES)('stands under "Your turn" with what it brought you (%i by %i)', (...size) => {
    show(after(1), size);
    expect(foot()).toBe(`Your turn Anne took the ${cardName(card)}. You got 1 key.`);
    expect(says(one('.ct-foot .ct-did'))).toBe(`Anne took the ${cardName(card)}.`);
    expect(says(one('.ct-foot .ct-got'))).toBe('You got 1 key.');
    show(after(0), size);
    expect(foot()).toBe(`Your turn Anne took the ${cardName(card)}.`);
  });

  it('gives way to what to do: on your first turn, once a card is picked and after your own key', async () => {
    const what = 'Your turn Tap a card in the Village row';
    show(after(1, { turn: 0 }));
    expect(foot()).toBe(what);
    const { view, table } = show(after(1));
    await press(one('.ct-near [data-card]'));
    expect(foot()).not.toContain('Anne took');
    await press(button('Put'));
    expect(foot()).toContain('Anne took');
    draw({ view: { ...view, keyUses: [], happened: [{ t: 'key', seat: 0, use: 'cards' }] }, table });
    expect(foot()).toBe(what);
  });

  it('is told only where it is known', () => {
    show(after(0, { happened: [] }));
    expect(foot()).toBe('Your turn Tap a card in the Village row');
  });

  it('is said aloud once: the line at the foot is none that a voice reads by itself', () => {
    show(after(1));
    const line = one('.ct-foot .ct-told');
    expect(line.closest('[role="status"], [role="alert"], [aria-live]')).toBeNull();
  });
});

describe('the other players', () => {
  const LONG = 'Maximiliane Wolkensteins',
    HOSTILE = '<img src=x onerror=alert(1)>';

  it.each(SIZES)('show name, gold and keys, and never points (%i by %i)', (...size) => {
    const { view, table } = show('five', size),
      rivals = all('.ct-rival');
    expect(rivals).toHaveLength(4);
    rivals.forEach((rival, i) => {
      const seat = view.seats[i + 1];
      expect(says(one('.ct-name', rival))).toBe(table.players[i + 1]?.name);
      expect(says(one('.ct-gold', rival))).toBe(`${seat?.gold} gold`);
      expect(says(one('.ct-keys', rival))).toBe(`${seat?.keys} ${seat?.keys === 1 ? 'key' : 'keys'}`);
      expect(says(rival)).not.toMatch(/point/i);
    });
    // Four of them have no room for their castles on a phone.
    expect(all('.ct-rival .ca-small')).toHaveLength(size[0] === DESK[0] ? 4 : 0);
  });

  it('have their small castle on a phone while there are no more than three', () => {
    show('turn-4');
    expect(all('.ct-rival .ca-small')).toHaveLength(3);
  });

  it.each(SIZES)('may be called anything: a name stays text (%i by %i)', (...size) => {
    const drawn = sample('five'),
      [, first, second] = drawn.table.players;
    if (!first || !second) throw new Error('Too few players');
    first.name = LONG;
    second.name = HOSTILE;
    drawn.view.active = 2;
    drawn.view.turn = 22;
    drawn.view.happened = [{ t: 'key', seat: 1, use: 'move' }];
    show(drawn, size);
    const names = all('.ct-rival .ct-name').map(says);
    expect(names[0]).toHaveLength(24);
    expect(names[1]).toBe(HOSTILE);
    expect(says(one('.ct-foot'))).toContain(`${HOSTILE} is choosing`);
    expect(says(one('.ct-last'))).toContain(`${LONG} moved the ${MESSENGER}`);
    expect(all('img').filter((i) => !(i.getAttribute('src') ?? '').startsWith('/cards/castle/'))).toEqual([]);
    // No attribute has any of it.
    const given = all('*').flatMap((el) => [...el.attributes].map((a) => a.value));
    expect(given.filter((v) => v.includes('onerror') || v.includes('Maximiliane'))).toEqual([]);
  });

  it('are cut at the end of their names, and turn nothing around them, whichever way they are written', () => {
    const drawn = sample('five'),
      [, first, second] = drawn.table.players;
    if (!first || !second) throw new Error('Too few players');
    first.name = '\u202eevil';
    second.name = '\u0623\u062d\u0645\u062f';
    drawn.view.active = 2;
    drawn.view.turn = 22;
    drawn.view.happened = [{ t: 'key', seat: 1, use: 'move' }];
    show(drawn, DESK);
    for (const name of ['evil', second.name]) {
      const shown = all('*').filter((el) => !el.children.length && el.textContent?.includes(name));
      expect(shown.length).toBeGreaterThan(1);
      expect(shown.filter((el) => el.tagName !== 'BDI' || el.getAttribute('dir') !== 'auto')).toEqual([]);
    }
    expect(all('.ct-rival .avatar').map(says).slice(0, 2)).toEqual(['E', '\u0623']);
  });

  it('are marked when they are away', () => {
    const drawn = sample('turn-4'),
      morgan = drawn.table.players[2];
    if (!morgan) throw new Error('No third player');
    morgan.away = true;
    for (const size of SIZES) {
      show(drawn, size);
      expect(all('.ct-rival').map((r) => says(r).includes('Away'))).toEqual([false, true, false]);
    }
  });
});

describe('the rules, the sound and the way out', () => {
  it('have an icon each on a wide window', async () => {
    show('turn-4', DESK);
    expect(says(one('h1'))).toBe(GAME.name);
    await press(button('Rules and all the cards'));
    expect(onRules).toHaveBeenCalledTimes(1);
    const sound = button('Sound');
    expect(sound.getAttribute('aria-checked')).toBe('true');
    await press(sound);
    expect(sound.getAttribute('aria-checked')).toBe('false');
    expect(prefs.muted).toBe(true);
    expect(all('button').some((b) => says(b) === 'Menu')).toBe(false);
  });

  it('are in one menu on a phone', async () => {
    show('turn-4', PHONE);
    expect(all('button').some((b) => /^(Rules|Sound)/.test(says(b)))).toBe(false);
    const menu = button('Menu');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    await press(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    await press(button('Sound'));
    expect(prefs.muted).toBe(true);
    await press(button('Rules and all the cards'));
    expect(onRules).toHaveBeenCalledTimes(1);
  });

  it('the menu closes with Escape and gives the keyboard back, and closes on a press beside it', async () => {
    show('turn-4', PHONE);
    const menu = button('Menu');
    await press(menu);
    escape(button('Sound'));
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
    await press(menu);
    act(() => void one('.ct-castle').dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes when the keyboard leaves it, and with Escape wherever that is', async () => {
    show('turn-4');
    const menu = button('Menu'),
      list = (): string | null => menu.getAttribute('aria-expanded');
    await press(menu);
    act(() => button('Rules').focus());
    expect(list()).toBe('true');
    act(() => one('.ct-rival').focus());
    expect(list()).toBe('false');
    expect(document.activeElement).toBe(one('.ct-rival'));
    // A press on nothing takes the keyboard off every button. The card stays picked: the key is used up.
    await press(one('.ct-near [data-card]'));
    await press(menu);
    act(() => (document.activeElement as HTMLElement).blur());
    escape(document.body);
    expect(list()).toBe('false');
    expect(document.activeElement).toBe(menu);
    expect(all('.ct-picked')).toHaveLength(1);
    escape(document.body);
    expect(all('.ct-picked')).toEqual([]);
  });

  it('a solo game is left without a question, and is kept', async () => {
    show('first');
    await press(button('Leave the table'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('a game with others asks first: the seat can be kept', async () => {
    show('turn-4');
    await press(button('Leave the table'));
    expect(onLeave).not.toHaveBeenCalled();
    expect(one('[role=alertdialog]').contains(document.activeElement)).toBe(true);
    expect(one('.ct-in').hasAttribute('inert')).toBe(true);
    await press(button('Keep my seat'));
    expect(onLeave).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalled();
  });

  it('or given up, and only then is anything sent', async () => {
    show('turn-4');
    await press(button('Leave the table'));
    await press(button('Give up my seat'));
    expect(send).toHaveBeenCalledWith({ t: 'castle.leave' });
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it('says so when the seat could not be given up, and stays', async () => {
    send.mockResolvedValue({ ok: false, code: 'OFFLINE', message: 'Not connected.' });
    show('turn-4');
    await press(button('Leave the table'));
    await press(button('Give up my seat'));
    expect(onLeave).not.toHaveBeenCalled();
    expect(says(one('[role=alertdialog] [role=alert]'))).toBe('Not connected.');
    expect(button('Give up my seat').disabled).toBe(false);
  });

  it('while the seat is being given up nothing else can be done, and the answer finds nobody who has gone', async () => {
    let answer: (result: CastleResult) => void = () => {};
    send.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    show('turn-4');
    await press(button('Leave the table'));
    button('Give up my seat').focus();
    await press(button('Give up my seat'));
    const question = one('[role=alertdialog]');
    expect(all('button', question).every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    // The keyboard stays in the question: a button that is switched off would lose it.
    expect(question.contains(document.activeElement)).toBe(true);
    for (const b of all('button', question)) await press(b);
    escape(button('Give up my seat'));
    escape(document.body);
    await press(question);
    expect(all('[role=alertdialog]')).toEqual([question]);
    expect(onLeave).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    // The page has gone somewhere else before the answer comes.
    act(() => put(null));
    await act(async () => {
      answer({ ok: true });
      await Promise.resolve();
    });
    expect(onLeave).not.toHaveBeenCalled();
  });

  it('Escape goes back also after a press on the words of the question', async () => {
    show('turn-4');
    await press(button('Leave the table'));
    // That takes the keyboard off every button.
    act(() => button('Keep my seat').blur());
    escape(document.body);
    expect(all('[role=alertdialog]')).toEqual([]);
  });

  it('Escape goes back to the table', async () => {
    show('turn-4');
    await press(button('Leave the table'));
    escape(button('Keep my seat'));
    expect(all('[role=alertdialog]')).toEqual([]);
    expect(onLeave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Leave the table'));
  });
});

describe('looking makes no move', () => {
  it.each(SIZES)('whatever card, player or spot is pressed, once (%i by %i)', async (...size) => {
    show('turn-4', size);
    for (const at of ['.ct-rows .ct-card, .ct-rows .ct-chip', '.ct-rival']) {
      for (let i = 0; i < all(at).length; i++) {
        const b = all(at)[i];
        if (b) await press(b);
        for (const open of all('dialog')) escape(open);
      }
    }
    for (const spot of all('.ct-put')) await press(spot);
    expect(all('.ct-put').length).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('what a price you cannot pay looks like', () => {
  /** `view-turn-4` with gold for nothing but what is free. */
  const poor = (): Drawn => {
    const drawn = sample('turn-4');
    for (const offer of drawn.view.mine.offers)
      if (offer.price > 0) Object.assign(offer, { payable: false, spots: [] });
    return drawn;
  };

  it.each(SIZES)('is marked and said, in both rows, and only there (%i by %i)', (...size) => {
    const { view } = show(poor(), size);
    for (const { card, price } of view.mine.offers) {
      const [at] = all(`[data-card="${card}"]`);
      expect(all('.ca-cannot', at), cardName(card)).toHaveLength(price > 0 ? 1 : 0);
      // It is a price in gold like any other.
      expect(all('.ca-price, .ca-coin', at), cardName(card)).toHaveLength(1);
      const label = at?.getAttribute('aria-label') ?? '';
      expect(label).toContain(price > 0 ? `costs ${price} gold, more than you have, ` : 'costs nothing, ');
    }
    show('turn-4', size);
    expect(all('.ct-rows .ca-cannot')).toEqual([]);
    expect(all('[data-card]').filter((c) => c.getAttribute('aria-label')?.includes('more than'))).toEqual([]);
  });
});

describe('your castle', () => {
  it.each(SIZES)('shows the back of a card you placed face down, and what it is (%i by %i)', (...size) => {
    const drawn = sample('turn-4'),
      { castle } = drawn.view.seats[0] ?? {};
    castle?.push({ row: 0, col: -1, card: null, purse: null, key: false });
    drawn.view.mine.cards.push({ at: 3, points: 0 });
    show(drawn, size);
    expect(all('.ct-castle .ca-down')).toHaveLength(1);
    const cell = one('.ct-cell:has(.ca-down)');
    expect(all('.go-sr', cell).map(says)).toEqual(['Bottom left', 'A face-down card']);
    expect(all('.ct-castle .ca-stood')).toHaveLength(3);
  });
});

describe('another size of the window', () => {
  it('alone changes the layout, and keeps what you have picked', async () => {
    show('turn-4', PHONE);
    await press(one(`[data-card="${idOf('monk')}"]`));
    const looks = (): (string | boolean)[] => {
      const table = one('.ct-table');
      return ['ct-phone', 'ct-tight', 'ct-wide'].filter((c) => table.classList.contains(c));
    };
    expect(looks()).toEqual(['ct-phone']);
    const width = one('.ct-table').style.getPropertyValue('--row');
    resize(DESK);
    expect(looks()).toEqual(['ct-wide']);
    expect(one('.ct-table').style.getPropertyValue('--row')).not.toBe(width);
    expect(all('.ct-far .ct-card')).toHaveLength(3);
    resize(SMALL);
    expect(looks()).toEqual(['ct-phone', 'ct-tight']);
    expect(all('.ct-put')).toHaveLength(6);
    resize(PHONE);
    expect(one('.ct-table').style.getPropertyValue('--row')).toBe(width);
  });
});

describe("the table on the castle game's page", () => {
  it.each([
    ['the book on a wide window', DESK, false],
    ['the menu on a phone', PHONE, true],
  ])('opens the rules from %s', async (_, size, inMenu) => {
    const server = fakeCastle(),
      castle = new CastleClient(server.transport),
      go = vi.fn<(path: string) => void>(),
      nothing = (): void => {};
    show('turn-4', size);
    castle.open();
    await act(async () => {
      put(
        <CastlePage
          castle={castle}
          who={{ is: 'visitor' }}
          page="castleTable"
          go={go}
          up={nothing}
          back={nothing}
          onAgain={nothing}
        />,
      );
      await Promise.resolve();
      server.push({ t: 'castle.view', ...sample('turn-4') });
    });
    if (inMenu) await press(button('Menu'));
    await press(button('Rules and all the cards'));
    expect(go.mock.calls).toEqual([[AT.castleRules]]);
    castle.close();
  });
});
