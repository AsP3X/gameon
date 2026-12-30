// @vitest-environment jsdom
/* After the last turn: gold goes on a purse only when its owner puts it there. */
import { describe, expect, it } from 'vite-plus/test';
import { cardName } from './cardNames';
import { sample } from './fake';
import { all, atTable, DESK, draw, idOf, one, PHONE, press, says, send, show, SIZES } from './onTable';

atTable();

const NAME = (slug: string): string => cardName(idOf(slug)),
  VICAR = NAME('vicar'),
  QUEEN = NAME('queen-mother');
const main = (): HTMLButtonElement => {
  const found = one('.ct-stow .ct-main');
  if (!(found instanceof HTMLButtonElement)) throw new Error('No main button');
  return found;
};
const options = (): HTMLElement[] => all('.ct-stow .ct-option');
const chosen = (): number[] => options().flatMap((o, i) => (o.getAttribute('aria-pressed') === 'true' ? [i] : []));
/** The purses that can be tapped, by their cards' names. */
const purse = (name: string): HTMLElement => {
  const found = all('.ct-castle .ct-put').find((b) => b.getAttribute('aria-label')?.includes(`: ${name},`));
  if (!found) throw new Error(`No purse of the ${name}`);
  return found;
};
/** Points and gold of a purse's card, as they are read aloud. */
const lies = (name: string): string | undefined =>
  /\d+ points? now\. \d+ of \d+ gold/.exec(purse(name).getAttribute('aria-label') ?? '')?.[0];
const held = (): string => says(one('.ct-castle .ct-gold')),
  points = (): string => says(one('.ct-castle .ct-points'));

describe('your last gold', () => {
  it.each(SIZES)('lies on no purse until you put it there (%i by %i)', (...size) => {
    show('purses', size);
    expect(says(one('.ct-stow h2'))).toBe('Where does your gold go?');
    expect([lies(VICAR), lies(QUEEN)]).toEqual(['4 points now. 2 of 5 gold', '4 points now. 2 of 5 gold']);
    expect([held(), points()]).toEqual(['3 gold', '75 points so far']);
    expect(says(one('.ct-why'))).toBe('What your castle scores as it lies');
    expect(chosen()).toEqual([]);
    expect(says(main())).toBe('Choose one');
    expect(main().disabled).toBe(true);
    expect(send).not.toHaveBeenCalled();
  });

  it('goes on a purse one by one, and what that is worth is seen at once', async () => {
    show('purses');
    await press(purse(VICAR));
    expect(lies(VICAR)).toBe('6 points now. 3 of 5 gold');
    expect([held(), points()]).toEqual(['3 to 2 gold', '75 to 77 points']);
    await press(purse(QUEEN));
    expect(lies(QUEEN)).toBe('6 points now. 3 of 5 gold');
    expect([held(), points()]).toEqual(['3 to 1 gold', '75 to 79 points']);
    // Neither all of it nor none.
    expect(chosen()).toEqual([]);
    expect(says(main())).toBe('Put 2 gold on your purses');
    expect(send).not.toHaveBeenCalled();
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.stow', turn: 36, gold: [0, 0, 1, 0, 0, 0, 0, 0, 1] }]]);
  });

  it('comes back from a purse that is full, or when none is left to put there', async () => {
    show('purses');
    for (let i = 0; i < 3; i++) await press(purse(VICAR));
    expect(lies(VICAR)).toBe('10 points now. 5 of 5 gold');
    // That is as much as fits, however you got there.
    expect(chosen()).toEqual([0]);
    await press(purse(QUEEN));
    expect(lies(QUEEN)).toBe('4 points now. 2 of 5 gold');
    await press(purse(VICAR));
    expect(lies(VICAR)).toBe('4 points now. 2 of 5 gold');
    expect(held()).toBe('3 gold');
    expect(main().disabled).toBe(true);
  });

  it.each(SIZES)('goes there all at once if you say so (%i by %i)', async (...size) => {
    show('purses', size);
    const why = `${VICAR} 4 to 10`;
    expect(says(options()[0] ?? document.body)).toBe(
      `3 on All you have left ${why} Put 3 gold on your purses. All you have left. ${why}. 75 to 81 points`,
    );
    await press(options()[0] ?? document.body);
    expect(chosen()).toEqual([0]);
    expect([held(), points()]).toEqual(['3 to 0 gold', '75 to 81 points']);
    expect(says(main())).toBe('Put 3 gold on your purses');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.stow', turn: 36, gold: [0, 0, 3, 0, 0, 0, 0, 0, 0] }]]);
  });

  it('can stay with you', async () => {
    show('purses');
    expect(says(options()[1] ?? document.body)).toContain('It scores nothing. It only breaks a tie. 75 to 75 points');
    await press(options()[1] ?? document.body);
    expect(chosen()).toEqual([1]);
    expect(says(main())).toBe('Keep your 3 gold');
    await press(main());
    expect(send.mock.calls).toEqual([[{ t: 'castle.stow', turn: 36, gold: Array(9).fill(0) }]]);
  });

  it('is never more than you hold or than fits', async () => {
    const drawn = sample('purses');
    Object.assign(drawn.view.seats[0] ?? {}, { gold: 8 });
    show(drawn);
    expect(says(options()[0] ?? document.body)).toContain('Put 6 gold on your purses. All that fits, of your 8.');
    await press(options()[0] ?? document.body);
    expect([lies(VICAR), lies(QUEEN)]).toEqual(['10 points now. 5 of 5 gold', '10 points now. 5 of 5 gold']);
    expect([held(), points()]).toEqual(['8 to 2 gold', '75 to 87 points']);
  });

  it('counts for every card that the server names, not only for the purse’s own', async () => {
    const drawn = sample('purses');
    // As beside a Banker, who counts the gold on all purses.
    for (const room of drawn.view.leftover?.purses ?? []) room.gives.push({ at: 3, points: 1 });
    show(drawn);
    await press(options()[0] ?? document.body);
    expect(points()).toBe('75 to 84 points');
  });

  it('stays where you have put it while the others decide', async () => {
    const drawn = show('purses');
    await press(purse(QUEEN));
    const next = structuredClone(drawn);
    next.view.leftover?.seats.pop();
    next.view.happened = [{ t: 'stow', seat: 3, gold: 0, left: 12 }];
    draw(next);
    expect(lies(QUEEN)).toBe('6 points now. 3 of 5 gold');
    expect(says(main())).toBe('Put 1 gold on your purses');
  });

  it('is sent once, and the panel makes way when the server has it', async () => {
    show('purses');
    await press(options()[0] ?? document.body);
    await press(main());
    await press(main());
    expect(send).toHaveBeenCalledTimes(1);
    draw(sample('purses-waiting'));
    expect(all('.ct-stow')).toEqual([]);
    expect(all('.ct-castle .ct-put')).toEqual([]);
    expect([held(), points()]).toEqual(['0 gold', '81 points so far']);
  });

  it('shows why the server refused it, and lets you decide again', async () => {
    show('purses');
    await press(options()[0] ?? document.body);
    send.mockResolvedValue({ ok: false, code: 'ILLEGAL_MOVE', message: 'That purse has no room for so much gold.' });
    await press(main());
    expect(says(one('.ct-foot [role=alert]'))).toBe('That purse has no room for so much gold.');
    expect(main().disabled).toBe(false);
  });
});

describe('the others’ last gold', () => {
  it.each([PHONE, DESK])('is waited for, and you see who still has some (%i by %i)', (...size) => {
    show('purses-waiting', size);
    expect(says(one('.ct-now'))).toBe('2 players are choosing');
    expect(says(one('.ct-foot'))).toContain('Then the castles are counted');
    // Each of them is marked, and not only the first.
    expect(all('.ct-rival.ct-active').map((b) => says(one('.ct-name', b)))).toEqual(['Calico', 'Anne']);
    const last = sample('purses-waiting');
    if (last.view.leftover) last.view.leftover.seats = [3];
    last.view.active = 3;
    draw(last);
    expect(says(one('.ct-now'))).toBe('Anne is choosing');
  });

  it('has a clock of yours only while you decide', () => {
    show('purses');
    expect(all('.ct-foot .ct-mine')).toHaveLength(1);
    show('purses-waiting');
    expect(all('.ct-foot .ct-mine')).toEqual([]);
  });
});

describe('a purse during the game', () => {
  it('holds only what was put on it, however much gold you have', () => {
    show('turn-4');
    const vicar = all('.ct-castle .ca-stood').find((c) => c.getAttribute('aria-label')?.startsWith(VICAR));
    expect(held()).toBe('9 gold');
    expect(vicar?.getAttribute('aria-label')).toContain('0 of 5 gold on its purse');
    // His points count that you will put it there, and the line under them says so.
    expect(says(one('.ct-why > :not([aria-hidden])'))).toBe('Your score now if you put your gold on purses');
  });

  it('says nothing about gold where you have none, or no purse with room', () => {
    const usual = 'What you would score if the game ended now',
      drawn = show('turn-4'),
      why = (): string => says(one('.ct-why > :not([aria-hidden])'));
    const poor = structuredClone(drawn);
    Object.assign(poor.view.seats[0] ?? {}, { gold: 0 });
    draw(poor);
    expect(why()).toBe(usual);
    const full = structuredClone(drawn);
    Object.assign(full.view.seats[0]?.castle[2] ?? {}, { purse: 5 });
    draw(full);
    expect(why()).toBe(usual);
  });
});
