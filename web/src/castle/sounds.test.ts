/* What the table sounds like, without an audio graph: which sound each view plays, when, and that each
   plays once. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Happening, View } from '../protocol/generated/castle';
import { sample } from './fake';
import { CastleSounds } from './sounds';

type Heard = [name: string, at: number, arg?: number];
let heard: Heard[];
let began: number;
let hidden: boolean;
/** The sounds of a page. Its views are of one table, but where a test names another. */
function sounds() {
  const made = new CastleSounds(
    (name, arg) => heard.push(arg === undefined ? [name, Date.now() - began] : [name, Date.now() - began, arg]),
    () => hidden,
  );
  return {
    view: (view: View, table = 'one') => made.view(view, table),
    known: (view: View, table = 'one') => made.known(view, table),
    reset: () => made.reset(),
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  hidden = false;
  began = Date.now();
});
afterEach(() => vi.useRealTimers());

/** A view of the sample with the turn, the active seat and what happened changed. You are seat 0 of four. */
const at = (turn: number, happened: Happening[] = [], change: Partial<View> = {}): View => ({
  ...sample('turn-4').view,
  turn,
  active: turn % 4,
  happened,
  ...change,
});
const take = (seat: number): Happening => ({
  t: 'take',
  seat,
  deck: 'village',
  slot: 0,
  up: true,
  card: 40,
  row: 1,
  col: 0,
  paid: 2,
});
const gain = (seat: number, gold: number, keys: number): Happening => ({
  t: 'gain',
  seat,
  gold,
  keys,
  whose: seat,
  from: [0],
});
const pass = (ms = 2000): void => void vi.advanceTimersByTime(ms);

describe('the sounds of the table', () => {
  it('are a card for every take, and the bell for your turn once it has been played', () => {
    const table = sounds();
    table.view(at(9));
    table.view(at(10, [take(1)]));
    pass();
    expect(heard).toEqual([['cardPlay', 0, 1]]);
    heard = [];
    began = Date.now();
    table.view(at(12, [take(3)]));
    pass();
    expect(heard).toEqual([
      ['cardPlay', 0, 3],
      ['yourTurn', 420],
    ]);
  });

  it('are coins and keys when they are yours, with the gains and not before', () => {
    const table = sounds();
    table.view(at(12));
    pass();
    heard = [];
    began = Date.now();
    table.view(at(13, [take(0), gain(0, 3, 2), { t: 'purse', seat: 0, at: 0, gold: 2 }]));
    pass();
    expect(heard).toEqual([
      ['cardPlay', 0, 0],
      ['coins', 420],
      ['key', 420],
    ]);
    // What others earn is theirs to hear, except where it gives you something too.
    heard = [];
    began = Date.now();
    table.view(at(14, [take(1), gain(1, 5, 1), gain(0, 0, 1)]));
    pass();
    expect(heard).toEqual([
      ['cardPlay', 0, 1],
      ['key', 420],
    ]);
  });

  it('are the bell when your last gold is yours to place, and coins when you have placed it', () => {
    const table = sounds(),
      { view } = sample('purses'),
      leftover = { seats: [1], purses: null };
    table.view({ ...view, happened: [take(3)] });
    pass();
    expect(heard).toEqual([
      ['cardPlay', 0, 3],
      ['yourTurn', 420],
    ]);
    heard = [];
    // Another one has decided. You still have to, and have been called.
    table.view({ ...view, happened: [{ t: 'stow', seat: 3, gold: 0, left: 1 }] });
    pass();
    expect(heard).toEqual([]);
    began = Date.now();
    const yours: Happening[] = [
      { t: 'stow', seat: 0, gold: 3, left: 0 },
      { t: 'purse', seat: 0, at: 2, gold: 3 },
    ];
    table.view({ ...view, leftover, happened: yours });
    pass();
    expect(heard).toEqual([['coins', 0]]);
  });

  it('are a key when anybody opens a padlock', () => {
    const table = sounds();
    table.view(at(13));
    table.view(at(13, [{ t: 'unlock', seat: 1, at: 0, beside: null }]));
    pass();
    expect(heard).toEqual([['key', 0]]);
  });

  it('are a key when anybody spends one', () => {
    const table = sounds();
    table.view(at(13));
    table.view(
      at(13, [
        { t: 'key', seat: 1, use: 'move' },
        { t: 'messenger', to: 'castle' },
      ]),
    );
    pass();
    expect(heard).toEqual([['key', 0]]);
  });

  it('sound once for a view that is drawn twice, and once for a turn that is told of twice', () => {
    const table = sounds(),
      view = at(12, [take(3)]);
    table.view(view);
    table.view(view);
    pass();
    expect(heard.map(([name]) => name)).toEqual(['cardPlay', 'yourTurn']);
    // Somebody goes away in the middle of it, and your key is spent in it.
    table.view(at(12));
    table.view(at(12, [{ t: 'key', seat: 0, use: 'cards' }]));
    pass();
    expect(heard.map(([name]) => name)).toEqual(['cardPlay', 'yourTurn', 'key']);
  });

  it('do not lose your turn to a view that comes before its bell, and hear no older gains after it', () => {
    const table = sounds();
    table.view(at(11));
    table.view(at(12, [take(3), gain(0, 2, 0)]));
    pass(100);
    table.view(at(12));
    pass();
    expect(heard).toEqual([
      ['cardPlay', 0, 3],
      ['yourTurn', 100],
    ]);
  });

  it('ring for a turn of a new game, whatever its number', () => {
    const table = sounds();
    table.view(at(0));
    pass();
    table.view(at(34, [take(1)]));
    pass();
    heard = [];
    table.view(at(0));
    pass();
    expect(heard.map(([name]) => name)).toEqual(['yourTurn']);
  });

  it('ring at another table also when both games are in the same turn, and something happened in it already', () => {
    const table = sounds(),
      moved: Happening[] = [{ t: 'key', seat: 0, use: 'cards' }];
    table.view(at(12, moved));
    pass();
    expect(heard.map(([name]) => name)).toEqual(['key', 'yourTurn']);
    heard = [];
    // Somebody goes away.
    table.view(at(12));
    pass();
    expect(heard).toEqual([]);
    table.view(at(12, moved), 'two');
    pass();
    expect(heard.map(([name]) => name)).toEqual(['key', 'yourTurn']);
  });

  it('do not ring for a turn the page has come back to, but at the next table', () => {
    const table = sounds(),
      view = at(12);
    table.known(view);
    table.view(view);
    table.view(at(12));
    pass();
    expect(heard).toEqual([]);
    table.view(at(12, [take(3)]), 'two');
    pass();
    expect(heard.map(([name]) => name)).toEqual(['cardPlay', 'yourTurn']);
  });

  it('ring when the same table plays again, also when the last game was left on its first turn', () => {
    const table = sounds(),
      first = sample('first').view,
      next = structuredClone(first);
    next.rows.village.cards = [70, 71, 72];
    table.view(first);
    pass();
    expect(heard.map(([name]) => name)).toEqual(['yourTurn']);
    // The same game once more, as after a lost connection: also with a key that was spent meanwhile.
    table.view(structuredClone(first));
    const spent = structuredClone(first),
      you = spent.seats[spent.you];
    if (you) you.keys--;
    spent.rows.village.cards = [60, 61, 62];
    table.view(spent);
    pass();
    expect(heard).toHaveLength(1);
    table.reset();
    table.view(first);
    table.view(next);
    pass();
    expect(heard).toHaveLength(3);
  });

  it('are only the bell in a hidden tab, and nothing is made up for afterwards', () => {
    const table = sounds();
    table.view(at(11));
    hidden = true;
    table.view(at(12, [take(3), gain(0, 2, 1)]));
    expect(heard).toEqual([['yourTurn', 0]]);
    hidden = false;
    pass();
    expect(heard).toHaveLength(1);
    // Hidden between the card and what it earned.
    heard = [];
    table.view(at(13, [take(0), gain(0, 2, 1)]));
    hidden = true;
    pass();
    expect(heard.map(([name]) => name)).toEqual(['cardPlay']);
  });

  it('end with the table: nothing plays after reset, and no timer is left', () => {
    const table = sounds();
    table.view(at(12, [take(3), gain(0, 2, 1)]));
    table.reset();
    expect(vi.getTimerCount()).toBe(0);
    pass();
    expect(heard.map(([name]) => name)).toEqual(['cardPlay']);
  });

  it('leave the end of the game to the count', () => {
    const table = sounds();
    table.view(at(35));
    table.view(sample('over').view);
    pass();
    expect(heard).toEqual([]);
  });
});
