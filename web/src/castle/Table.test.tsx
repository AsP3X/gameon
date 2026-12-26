// @vitest-environment jsdom
/* The table standing still, from the views the server's own types write (fixtures/protocol/castle).
   What only a real window can tell (sizes, scrolling, contrast) is not here. */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { TableInfo, View } from '../protocol/generated/castle';
import { AT } from '../router/addresses';
import { prefs } from '../tableview/state';
import { CastlePage } from './CastlePage';
import { CastleClient } from './client';
import { fakeCastle, sample } from './fake';
import { cardName, GAME, MESSENGER } from './names';
import { Table } from './Table';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let box: HTMLElement;
const onLeave = vi.fn<() => void>();
const onRules = vi.fn<() => void>();
const send = vi.fn<CastleClient['send']>();

beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  onLeave.mockReset();
  onRules.mockReset();
  send.mockReset().mockResolvedValue({ ok: true });
  prefs.muted = false;
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

interface Drawn {
  view: View;
  table: TableInfo;
}
type Size = [width: number, height: number];
const PHONE: Size = [390, 844];
const SMALL: Size = [360, 664];
const DESK: Size = [1440, 900];
const SIZES: Size[] = [PHONE, SMALL, DESK];

function draw({ view, table }: Drawn): void {
  act(() => root.render(<Table view={view} table={table} send={send} onLeave={onLeave} onRules={onRules} />));
}
/** The table of a sample, or of a view made from one, in a window of this size. */
function show(which: string | Drawn, [width, height]: Size = PHONE): Drawn {
  window.innerWidth = width;
  window.innerHeight = height;
  act(() => void window.dispatchEvent(new Event('resize')));
  const drawn = typeof which === 'string' ? sample(which) : which;
  draw(drawn);
  return drawn;
}

const one = (selector: string, from: ParentNode = box): HTMLElement => {
  const found = from.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Nothing is ${selector}`);
  return found;
};
const all = (selector: string, from: ParentNode = box): HTMLElement[] => [
  ...from.querySelectorAll<HTMLElement>(selector),
];
const says = (el: Element): string => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
/** A button by the start of what it reads. */
const button = (text: string): HTMLButtonElement => {
  const found = all('button').find((b) => says(b).startsWith(text));
  if (!(found instanceof HTMLButtonElement)) throw new Error(`No button reads ${text}`);
  return found;
};
const press = async (el: HTMLElement): Promise<void> => {
  await act(async () => {
    el.click();
    await Promise.resolve();
  });
};
const escape = (el: HTMLElement): void =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
/** The card fronts of a part of the page, by name, in order. */
const fronts = (from: ParentNode): string[] =>
  all('.ca-front', from).map((c) => (c.getAttribute('aria-label') ?? '').split(',')[0] ?? '');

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
    expect(says(one('.ct-why', castle))).toBe('What you would score if the game ended now');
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

  it('shows what each card is worth and how full a purse counts', () => {
    show('turn-4', size);
    const vicar = all('.ct-castle .ca-stood').find((c) => c.querySelector('.ca-worth')?.textContent === '10');
    expect(vicar?.getAttribute('aria-label')).toContain('5 of 5 gold on its purse');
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
        const drawn = sample('choice-banker');
        drawn.view.messenger = messenger;
        show(drawn, size);
        const row = one(messenger === 'castle' ? '.ct-near' : '.ct-far');
        expect(all('.ct-cards button', row)).toHaveLength(2);
        expect(all('.ct-cards > *', row)).toHaveLength(3);
      }
  });

  it('tells how many cards are left on each pile', () => {
    const { view } = show('turn-4', DESK);
    expect(says(one('.ct-far .ct-pile'))).toBe(`${view.rows.castle.deck} left`);
    expect(says(one('.ct-near .ct-pile'))).toBe(`${view.rows.village.deck} left`);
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

describe("another player's turn", () => {
  it.each(SIZES)('says who is choosing, who comes next and what was done last (%i by %i)', (...size) => {
    const { view } = show('planning', size),
      took = view.happened.find((h) => h.t === 'take');
    if (!took || took.card === null) throw new Error('Nobody took a card');
    expect(says(one('.ct-foot'))).toMatch(/^Anne is choosing Then you/);
    expect(says(one('.ct-last > :last-child'))).toBe(`Morgan took the ${cardName(took.card)} for free`);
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

  it('has the ring of their clock and marks their seat', () => {
    show('planning');
    const [active, ...more] = all('.ct-rival.ct-active');
    expect(more).toEqual([]);
    expect(says(active ?? box)).toContain('Anne');
    expect(one('.ct-ring-left', active).getAttribute('stroke-dasharray')).toBe(`${47 / 60} 1`);
    show('turn-4');
    expect(all('.ct-active')).toEqual([]);
    expect(all('.ct-rival .ct-ring')).toEqual([]);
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
      expect(says(one('.ct-keys', rival))).toBe(`${seat?.keys} keys`);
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

  it('Escape goes back to the table', async () => {
    show('turn-4');
    await press(button('Leave the table'));
    escape(button('Keep my seat'));
    expect(all('[role=alertdialog]')).toEqual([]);
    expect(onLeave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button('Leave the table'));
  });
});

describe('nothing here makes a move', () => {
  it('whatever is pressed on the table', async () => {
    for (const size of SIZES) {
      show('turn-4', size);
      for (const b of all('.ct-rows button, .ct-castle button, .ct-rival')) await press(b);
    }
    expect(send).not.toHaveBeenCalled();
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
      root.render(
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
