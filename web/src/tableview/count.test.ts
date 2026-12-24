// @vitest-environment jsdom
/* Counting the tricks of a round played with real cards: the pool, the card of each pirate with the
   slider the bids are called with, and the sheets for a bid, the bonus cards and the round's extras.
   The renderer is mounted in a document and driven through its real listeners: clicks, keys and
   pointers. matchMedia answers "reduce motion", so a sheet that closes is gone at once. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountTavern } from './index';
import { publicBoard } from './display';
import { ui } from './state';
import type { TrackerConfig, TrackerState } from './state';
import { Tracker, trkCreate } from './tracker';

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(selector));
function the(selector: string): HTMLElement {
  const el = $(selector);
  if (!el) throw new Error(`Nothing matches ${selector}`);
  return el;
}
const click = (selector: string): void => {
  the(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
};
const key = (selector: string, k: string): void => {
  the(selector).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
};
/** A finger or the mouse on the open slider. The rail is laid out from x = 100 to x = 300. */
function pointer(type: string, x: number, y = 10): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: x,
    clientY: y,
  });
  the('.bid-panel:not([aria-hidden]) .bid-slider').dispatchEvent(
    Object.assign(event, { pointerId: 7, isPrimary: true }),
  );
}

const saved = (): TrackerState => {
  const t = Tracker.load();
  if (!t) throw new Error('No scoresheet is saved');
  return t;
};
const tricks = (): (number | null)[] => saved().log[saved().cur].tricks;
const shown = (): string[] => all('.won-card .bid-value').map((el) => el.textContent ?? '');
const pool = (): string => the('.pool-count').textContent ?? '';
const tiles = (kind = ''): string[] => all(`.pool-tile${kind}`).map((el) => el.textContent ?? '');
const check = (): HTMLButtonElement => the('.won-footer .btn') as HTMLButtonElement;
const preview = (i: number): string => all('.won-card .won-preview')[i]?.textContent ?? '';
const toggle = (i: number): string => `.won-toggle[data-i="${i}"]`;
const input = (i: number): string => `#won-input-${i}`;

let unmount: (() => void) | null = null;
/** A sheet of three with round one's bids in, on the screen that counts the tricks. */
function count(cfg: Partial<TrackerConfig> = {}, bids = [2, 1, 0], cards = 6): void {
  const t = trkCreate(['Sroyona', 'Niklas <b>', 'Oliver'], {
    scoring: 'classic',
    cannonball: false,
    loot: false,
    kraken: false,
    whale: false,
    abilities: false,
    format: 'classic',
    ...cfg,
  });
  t.firstDealer = 0;
  t.schedule[0] = cards;
  t.log[0].cards = cards;
  t.log[0].bids = bids;
  t.phase = 'tricks';
  localStorage.setItem(Tracker.KEY, JSON.stringify(t));
  mount();
}
function mount(): void {
  unmount?.();
  document.body.innerHTML = '<div id="root"><div id="app"></div><canvas id="fx" hidden></canvas></div>';
  unmount = mountTavern(the('#app'), the('#fx') as HTMLCanvasElement, { greet: false });
  click('[data-act="track"]');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  // jsdom has no layout and no pointer capture: the rail gets a box, and capture is a no-op.
  Object.defineProperty(Element.prototype, 'setPointerCapture', {
    configurable: true,
    value: () => {},
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const railed = this.classList.contains('bid-track');
    return new DOMRect(railed ? 100 : 0, 0, railed ? 200 : 0, railed ? 10 : 0);
  });
  localStorage.clear();
});
afterEach(() => {
  unmount?.();
  unmount = null;
  Reflect.deleteProperty(Element.prototype, 'setPointerCapture');
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the screen that counts the tricks', () => {
  it('shows the pool, a card for each pirate in seating order, and no row of chips or actions', () => {
    count();
    expect(the('h1').textContent).toBe('Count the tricks');
    expect(all('.won-card .pname').map((el) => el.innerHTML)).toEqual(['Sroyona', 'Niklas &lt;b&gt;', 'Oliver']);
    expect(all('.won-bid').map((el) => el.textContent)).toEqual(['Bid 2', 'Bid 1', 'Bid 0']);
    expect(shown()).toEqual(['–', '–', '–']);
    expect(all('.won-card .won-preview').map((el) => el.textContent)).toEqual(Array(3).fill('Not entered'));
    // Six tricks, nobody has one yet.
    expect(pool()).toBe('6 left');
    expect(tiles()).toHaveLength(6);
    expect(tiles('.free')).toHaveLength(6);
    // The dealer's gold D is on the dealer's card and nowhere else.
    expect(all('.pcard .tk-dealer').map((el) => [el.textContent, el.getAttribute('aria-label')])).toEqual([
      ['D', 'Dealer · Sroyona · Seat 1'],
    ]);
    expect(all('.won-card')[0].querySelector('.tk-dealer')).not.toBeNull();
    // The chips, and the row of Undo, Set zero and +1 of the study, are not there: the slider is.
    expect(all('[data-act="trkTrick"], .chip, .chips')).toEqual([]);
    expect(document.body.textContent).not.toMatch(/Undo|Set zero|\+1 trick/);
    expect(all('.won-card input[type="range"]')).toHaveLength(3);
    // No slider is open, and the way on is shut.
    expect(all('.won-toggle[aria-expanded="true"]')).toEqual([]);
    expect(all('.bid-panel:not([aria-hidden])')).toEqual([]);
    expect(check().disabled).toBe(true);
    expect(check().textContent?.trim()).toBe('Check');
    expect(the('.won-note').textContent).toBe('Waiting for Sroyona');
  });

  it('names every control, with a name another player typed escaped', () => {
    count();
    expect(the(toggle(1)).getAttribute('aria-label')).toBe('Tricks won by Niklas <b>, not entered');
    expect(the(toggle(1)).getAttribute('aria-controls')).toBe('won-panel-1');
    expect(the(input(1)).getAttribute('aria-label')).toBe('Tricks won by Niklas <b>');
    expect(the('.won-bid[data-i="1"]').getAttribute('aria-label')).toBe('Change bid for Niklas <b>, 1');
    expect(the('.won-bonus[data-i="1"]').getAttribute('aria-label')).toBe('Bonus cards for Niklas <b>');
    expect(all('.won-bid, .won-bonus').every((b) => b.getAttribute('aria-haspopup') === 'dialog')).toBe(true);
    expect(all('.won-card .pname *, .sheet .muted *')).toEqual([]);
    expect(the('.pool-tiles').getAttribute('aria-hidden')).toBe('true');
  });

  it('opens one slider at a time, with the range of the bids, and enters nothing by opening', () => {
    count();
    click(toggle(2));
    expect(ui.pick).toBe(2);
    expect(the(toggle(2)).getAttribute('aria-expanded')).toBe('true');
    expect(all('.bid-panel:not([aria-hidden])').map((p) => p.id)).toEqual(['won-panel-2']);
    expect(the('#won-panel-2').hasAttribute('aria-hidden')).toBe(false);
    expect(document.activeElement).toBe(the(input(2)));
    // 0 to the cards dealt, as the bid slider offers.
    expect([the(input(2)).getAttribute('min'), the(input(2)).getAttribute('max')]).toEqual(['0', '6']);
    expect(all('#won-panel-2 .bid-stops span').map((el) => el.textContent)).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    // Open is not zero.
    expect(the(input(2)).getAttribute('aria-valuetext')).toBe('Not entered');
    expect(the('#won-panel-2 .bid-slider').dataset.empty).toBe('true');
    expect(the('#won-panel-2 .bid-slider').classList.contains('set')).toBe(false);
    expect(the('#won-panel-2 .bid-out').textContent).toBe('Slide to set the tricks');
    expect(shown()).toEqual(['–', '–', '–']);
    expect(tricks()).toEqual([null, null, null]);

    // Another pirate: the first slider shuts, the second opens.
    click(toggle(0));
    expect(ui.pick).toBe(0);
    expect(all('.bid-panel:not([aria-hidden])').map((p) => p.id)).toEqual(['won-panel-0']);
    expect(the('#won-panel-2').getAttribute('aria-hidden')).toBe('true');
    expect(the(toggle(2)).getAttribute('aria-expanded')).toBe('false');
    // The same pirate again: it shuts, and the keyboard is on the card's button.
    click(toggle(0));
    expect(ui.pick).toBeNull();
    expect(all('.bid-panel:not([aria-hidden])')).toEqual([]);
    expect(document.activeElement).toBe(the(toggle(0)));
    expect(tricks()).toEqual([null, null, null]);
  });

  it('takes the keyboard: digits, a deliberate zero, the ends, the arrows and Escape', () => {
    count();
    click(toggle(2));
    key(input(2), 'Home');
    expect(shown()).toEqual(['–', '–', '0']);
    expect(tricks()).toEqual([null, null, 0]);
    expect(the(input(2)).getAttribute('aria-valuetext')).toBe('0');
    expect(the(toggle(2)).getAttribute('aria-label')).toBe('Tricks won by Oliver, 0');
    expect(preview(2)).toBe('Made it +60');
    key(input(2), 'End');
    expect(tricks()[2]).toBe(6);
    key(input(2), 'ArrowLeft');
    key(input(2), 'ArrowDown');
    expect(tricks()[2]).toBe(4);
    key(input(2), 'ArrowUp');
    key(input(2), 'ArrowRight');
    expect(tricks()[2]).toBe(6);
    key(input(2), 'ArrowRight'); // the end is the end
    expect(tricks()[2]).toBe(6);
    key(input(2), '3');
    expect(shown()).toEqual(['–', '–', '3']);
    key(input(2), '7'); // not a count of this round
    expect(tricks()[2]).toBe(3);
    expect(all('#won-panel-2 .bid-stops .on').map((el) => el.textContent)).toEqual(['3']);
    key(input(2), 'Escape');
    expect(ui.pick).toBeNull();
    expect(all('.bid-panel:not([aria-hidden])')).toEqual([]);
    expect(document.activeElement).toBe(the(toggle(2)));
    expect(tricks()).toEqual([null, null, 3]);
  });

  it('a pirate opened without a count gets one from Enter: the zero under the thumb', () => {
    count();
    click(toggle(1));
    key(input(1), 'Enter');
    expect(tricks()).toEqual([null, 0, null]);
  });

  it('keeps the pool, the verdicts and the foot live, counts what is over, and changes no other count', () => {
    count();
    click(toggle(0));
    key(input(0), '2');
    expect(pool()).toBe('4 left');
    expect(tiles()).toEqual(['S', 'S', '', '', '', '']);
    expect(all('.pool-tile')[0].getAttribute('style')).toBe('--seat:#1cb0f6');
    expect(preview(0)).toBe('Made it +40');
    expect(the('.won-footer .tk-msg b').textContent).toBe('2 / 6');
    expect(the('.won-note').textContent).toBe('Waiting for Niklas <b>');
    expect(check().disabled).toBe(true);

    click(toggle(1));
    key(input(1), '4');
    expect(pool()).toBe('All assigned');
    expect(tiles()).toEqual(['S', 'S', 'N', 'N', 'N', 'N']);
    expect(preview(1)).toBe('Off by 3 -30');
    // Everything is given out, and Oliver has no count yet: the way on stays shut.
    expect(check().disabled).toBe(true);
    expect(the('.won-note').textContent).toBe('Waiting for Oliver');

    // Any count can be set, whatever is left: four more than the round holds.
    click(toggle(2));
    key(input(2), '4');
    expect(tricks()).toEqual([2, 4, 4]);
    expect(pool()).toBe('4 over');
    expect(tiles()).toEqual(['S', 'S', 'N', 'N', 'N', 'N', 'O', 'O', 'O', 'O']);
    expect(tiles('.over')).toHaveLength(4);
    expect(the('.pool-count').classList.contains('over')).toBe(true);
    expect(the('.won-footer .tk-msg b').textContent).toBe('10 / 6');
    expect(the('.won-note .err').textContent).toBe('Tricks add up to 10, but 6 tricks were won this round.');
    expect(check().disabled).toBe(true);

    // Put right: nobody else's count moved on the way.
    key(input(2), '0');
    expect(tricks()).toEqual([2, 4, 0]);
    expect(shown()).toEqual(['2', '4', '0']);
    expect(pool()).toBe('All assigned');
    expect(the('.won-note').textContent).toBe('All 3 entered');
    expect(check().disabled).toBe(false);
  });

  it('draws at most twenty tiles and says how many more there are', () => {
    count({}, [10, 10, 10], 10);
    for (const i of [0, 1, 2]) {
      click(toggle(i));
      key(input(i), 'End');
    }
    expect(tricks()).toEqual([10, 10, 10]);
    expect(pool()).toBe('20 over');
    expect(tiles()).toHaveLength(20);
    expect(tiles().at(-1)).toBe('+11');
  });

  it('follows a finger between two counts, saves nothing until it lifts, and settles on the nearest', () => {
    count();
    click(toggle(0));
    const slider = the('#won-panel-0 .bid-slider'),
      range = the(input(0));
    click(toggle(0));
    click(toggle(0)); // shut and open again: the same slider, wired once more
    pointer('pointerdown', 100);
    expect(tricks()[0]).toBeNull(); // a finger down is not a count
    pointer('pointermove', 180); // 2.4 of 6
    expect(slider.classList.contains('dragging')).toBe(true);
    expect(slider.style.getPropertyValue('--v')).toBe('2.4');
    expect(shown()[0]).toBe('2');
    expect(preview(0)).toBe('Made it +40');
    expect(pool()).toBe('4 left');
    expect(tricks()[0]).toBeNull();
    pointer('pointermove', 250); // 4.5 of 6
    expect(slider.style.getPropertyValue('--v')).toBe('4.5');
    expect(shown()[0]).toBe('5');
    expect(pool()).toBe('1 left');
    pointer('pointermove', 900); // past the end of the rail
    expect(slider.style.getPropertyValue('--v')).toBe('6');
    expect(tricks()[0]).toBeNull();
    // The slider under the finger is the one that was there: nothing was drawn again.
    expect(the('#won-panel-0 .bid-slider')).toBe(slider);
    expect(the(input(0))).toBe(range);
    expect(all('.bid-panel:not([aria-hidden])')).toHaveLength(1);
    pointer('pointermove', 222); // 3.66 of 6
    pointer('pointerup', 222);
    expect(slider.classList.contains('dragging')).toBe(false);
    expect(slider.style.getPropertyValue('--v')).toBe('4');
    expect(tricks()).toEqual([4, null, null]);
    expect(the('#won-panel-0 .bid-slider')).toBe(slider);
    expect(ui.pick).toBe(0);

    pointer('pointermove', 100); // the finger is up: the slider no longer follows
    expect(tricks()[0]).toBe(4);
  });

  it('takes a tap on the rail, zero included, and gives a drag that is taken away back', () => {
    count();
    click(toggle(1));
    pointer('pointerdown', 101);
    pointer('pointerup', 101);
    expect(tricks()).toEqual([null, 0, null]);
    pointer('pointerdown', 233);
    pointer('pointerup', 233);
    expect(tricks()[1]).toBe(4);
    // A drag the browser cancels: the count is what it was.
    pointer('pointerdown', 233);
    pointer('pointermove', 120);
    expect(shown()[1]).toBe('1');
    pointer('pointercancel', 120);
    expect(shown()[1]).toBe('4');
    expect(pool()).toBe('2 left');
    expect(tricks()[1]).toBe(4);
    // Taken away from a pirate without a count: there is none again, which is not zero.
    click(toggle(2));
    pointer('pointerdown', 100);
    pointer('pointermove', 200);
    expect(the('#won-panel-2 .bid-out').textContent).toBe('3');
    pointer('pointercancel', 200);
    expect(shown()[2]).toBe('–');
    expect(the('#won-panel-2 .bid-slider').classList.contains('set')).toBe(false);
    expect(the('#won-panel-2 .bid-out').textContent).toBe('Slide to set the tricks');
    expect(all('#won-panel-2 .bid-stops .on')).toEqual([]);
    expect(tricks()[2]).toBeNull();
    click(toggle(1));
    // A swipe up the page is a scroll, not a count.
    pointer('pointerdown', 110);
    pointer('pointermove', 112, 70);
    pointer('pointerup', 112, 70);
    expect(tricks()[1]).toBe(4);
  });

  it('shows what a Loot alliance is worth to both pirates while one count moves', () => {
    count({ loot: true });
    const t = saved();
    t.log[0].loot = [{ from: 0, to: 1 }];
    t.log[0].tricks = [2, 1, 3];
    localStorage.setItem(Tracker.KEY, JSON.stringify(t));
    mount();
    expect([preview(0), preview(1)]).toEqual(['Made it +60', 'Made it +40']);
    click(toggle(0));
    key(input(0), '1'); // Sroyona misses: the alliance pays neither
    expect([preview(0), preview(1)]).toEqual(['Off by 1 -10', 'Made it +20']);
    key(input(0), '2');
    expect([preview(0), preview(1)]).toEqual(['Made it +60', 'Made it +40']);
  });

  it('keeps the counts through a reload, and the open slider through a sheet', () => {
    count();
    click(toggle(0));
    key(input(0), '2');
    mount();
    expect(shown()).toEqual(['2', '–', '–']);
    expect(tiles()).toEqual(['S', 'S', '', '', '', '']);

    click(toggle(1));
    click('.won-bid[data-i="2"]');
    expect(ui.sheet).toBe('trkBid');
    key('.sheet', 'Escape');
    expect(ui.sheet).toBeNull();
    // The screen was drawn again: Niklas's slider is still open, and still works.
    expect(the(toggle(1)).getAttribute('aria-expanded')).toBe('true');
    expect(all('.bid-panel:not([aria-hidden])').map((p) => p.id)).toEqual(['won-panel-1']);
    key(input(1), '4');
    expect(tricks()).toEqual([2, 4, null]);
    expect(pool()).toBe('All assigned');
  });
});

describe('the sheets over the count', () => {
  const dialog = (): HTMLElement => the('.sheet');
  const named = (): (string | null | undefined)[] => [
    dialog().getAttribute('role'),
    dialog().getAttribute('aria-modal'),
    $('#' + dialog().getAttribute('aria-labelledby'))?.textContent,
    $('#' + dialog().getAttribute('aria-describedby'))?.textContent,
  ];
  const step = (k: string, i: number, d: number): void =>
    click(`.sheet [data-act="trkStep"][data-k="${k}"][data-i="${i}"][data-d="${d}"]`);

  it('corrects a bid on the shared sheet and hands the keyboard back', () => {
    count();
    click(toggle(0));
    key(input(0), '3');
    expect(preview(0)).toBe('Off by 1 -10');
    click('.won-bid[data-i="0"]');
    expect(named()).toEqual(['dialog', 'true', 'Change bid', 'Sroyona']);
    expect(the('.sheet-scrim').getAttribute('data-act')).toBe('closeSheet');
    expect(the('.wrap').inert).toBe(true);
    expect(dialog().classList.contains('settled')).toBe(false);
    step('bids', 0, 1);
    expect(saved().log[0].bids).toEqual([3, 1, 0]);
    expect(the('.sheet .stepper output').textContent).toBe('3');
    // Drawn again where it was: it does not rise a second time.
    expect(dialog().classList.contains('settled')).toBe(true);
    expect(the('.sheet .won-preview').textContent).toBe('Made it +60');
    for (let i = 0; i < 5; i++) step('bids', 0, 1);
    expect(saved().log[0].bids[0]).toBe(6); // not past the cards dealt
    expect((the('.sheet [data-act="trkStep"][data-d="1"]') as HTMLButtonElement).disabled).toBe(true);
    for (let i = 0; i < 3; i++) step('bids', 0, -1);
    click('.sheet [data-act="closeSheet"]');
    expect($('.sheet')).toBeNull();
    expect(the('.won-bid[data-i="0"]').textContent).toBe('Bid 3');
    expect(preview(0)).toBe('Made it +60');
    expect(document.activeElement).toBe(the('.won-bid[data-i="0"]'));
    expect(tricks()).toEqual([3, null, null]);
  });

  it('enters the bonus cards and a bet on the shared sheet, and marks the card', () => {
    count({ abilities: true });
    click(toggle(0));
    key(input(0), '2');
    expect(the('.won-bonus[data-i="0"]').classList.contains('on')).toBe(false);
    click('.won-bonus[data-i="0"]');
    expect(ui.sheet).toBe('trkBonus');
    expect(named()).toEqual(['dialog', 'true', 'Bonus cards', 'Sroyona']);
    expect(all('.sheet .bonus .brow')).toHaveLength(6);
    step('b14', 0, 1);
    step('b14', 0, 1);
    click('.sheet [data-act="trkRadio"][data-k="black14"][data-i="0"]');
    step('mp', 0, 1);
    step('ps', 0, 1);
    click('.sheet [data-act="trkWager"][data-i="0"][data-v="20"]');
    const R = saved().log[0];
    expect([R.b14[0], R.black14, R.mp[0], R.ps[0], R.wager[0]]).toEqual([2, 0, 1, 1, 20]);
    expect(the('.sheet .won-preview').textContent).toBe('Made it +150');
    expect(dialog().classList.contains('settled')).toBe(true);
    // A Mermaid caught the King: the count is all there, so the foot behind the sheet says what is wrong.
    click('.sheet [data-act="trkRadio"][data-k="sm"][data-i="0"]');
    click('.sheet [data-act="closeSheet"]');
    expect(the('.won-bonus[data-i="0"]').textContent).toBe('+130');
    expect(the('.won-bonus[data-i="0"]').getAttribute('aria-label')).toBe('Bonus cards for Sroyona, +130');
    expect(the('.won-bonus[data-i="0"]').classList.contains('on')).toBe(true);
    expect(document.activeElement).toBe(the('.won-bonus[data-i="0"]'));
    for (const [i, n] of [
      [1, '4'],
      [2, '0'],
    ] as const) {
      click(toggle(i));
      key(input(i), n);
    }
    expect(the('.won-note .err').textContent).toBe(
      'If a Mermaid caught the Skull King, he never won a trick, so no Pirate bonuses.',
    );
    expect(check().disabled).toBe(true);
    // Another pirate's bonus cards: a sheet of their own.
    click('.won-bonus[data-i="1"]');
    expect(named()[3]).toBe('Niklas <b>');
    expect(the('.sheet .stepper output').textContent).toBe('0');
  });

  it('keeps destroyed tricks and Loot alliances on a sheet, and the pool follows', () => {
    count({ kraken: true, loot: true });
    expect(the('.won-extras').textContent?.replace(/\s+/g, ' ').trim()).toBe('Round extras Lost tricks 0Loot 0');
    click('.won-extras');
    expect(ui.sheet).toBe('trkExtras');
    expect(named().slice(0, 3)).toEqual(['dialog', 'true', 'Round extras']);
    step('destroyed', -1, 1);
    expect(saved().log[0].destroyed).toBe(1);
    click('.sheet [data-act="trkLootAdd"]');
    expect(all('.sheet select')).toHaveLength(2);
    expect(all('.sheet label').map((l) => $('#' + l.getAttribute('for'))?.tagName)).toEqual(['SELECT', 'SELECT']);
    const from = the('#tloot-from-0') as HTMLSelectElement;
    expect(Array.from(from.options, (o) => o.innerHTML)).toEqual(['Choose…', 'Sroyona', 'Niklas &lt;b&gt;', 'Oliver']);
    from.value = '0';
    from.dispatchEvent(new Event('change', { bubbles: true }));
    expect(saved().log[0].loot).toEqual([{ from: 0, to: -1 }]);
    expect(dialog().classList.contains('settled')).toBe(true);
    key('.sheet', 'Escape');
    expect($('.sheet')).toBeNull();
    expect(the('.won-extras').textContent?.replace(/\s+/g, ' ').trim()).toBe('Round extras Lost tricks 1Loot 1');
    // One trick of the six went to the Kraken: five to give out, and a tile that says so.
    expect(pool()).toBe('5 left');
    expect(tiles('.free')).toHaveLength(5);
    expect(tiles('.lost')).toEqual(['×']);
    expect(the('.won-footer .tk-msg b').textContent).toBe('0 / 5');
  });

  it('has no extras when the table plays without them, and shows the load a pirate chose', () => {
    count({ scoring: 'rascal', cannonball: true });
    expect($('.won-extras')).toBeNull();
    expect(all('.won-load')).toEqual([]);
    const t = saved();
    t.log[0].cannon = [false, true, false];
    localStorage.setItem(Tracker.KEY, JSON.stringify(t));
    mount();
    expect(all('.won-card').map((c) => c.querySelector('.won-load')?.textContent ?? null)).toEqual([
      null,
      'Cannonball',
      null,
    ]);
  });
});

describe('the way on from the count', () => {
  it('opens only when the existing checks pass, then shows the results and the next round', () => {
    count();
    for (const [i, n] of [
      [0, '2'],
      [1, '1'],
      [2, '2'],
    ] as const) {
      click(toggle(i));
      key(input(i), n);
      expect(check().disabled).toBe(true);
    }
    click('.won-footer .btn'); // shut: nothing happens
    expect(ui.sheet).toBeNull();
    key(input(2), '3');
    expect(check().disabled).toBe(false);
    expect(check().getAttribute('data-act')).toBe('trkCheck');
    click('.won-footer .btn');
    expect(ui.sheet).toBe('trkResults');
    expect(all('.sheet .res')).toHaveLength(3);
    click('.sheet [data-act="closeSheet"]'); // "Fix something"
    expect(the(toggle(2)).getAttribute('aria-expanded')).toBe('true');
    key(input(2), '3');
    click('.won-footer .btn');
    click('[data-act="trkNext"]');
    expect(saved().cur).toBe(1);
    expect(saved().log[0]).toMatchObject({ done: true, tricks: [2, 1, 3] });
    expect(ui.pick).toBeNull();
    expect($('.bidding')).not.toBeNull();
  });

  it('goes back to the bids and comes back with the counts kept', () => {
    count();
    click(toggle(0));
    key(input(0), '2');
    click('[data-act="trkBackBids"]');
    expect($('.bidding')).not.toBeNull();
    expect(saved().phase).toBe('bid');
    for (const i of [1, 2]) expect(all('.bid-value')[i].textContent).not.toBe('–');
    click('[data-act="trkLock"]');
    expect(shown()).toEqual(['2', '–', '–']);
    expect(all('.won-toggle[aria-expanded="true"]')).toEqual([]);
  });

  it('corrects a finished round with the same slider, under a button that saves', () => {
    count();
    for (const [i, n] of [
      [0, '2'],
      [1, '1'],
      [2, '3'],
    ] as const) {
      click(toggle(i));
      key(input(i), n);
    }
    click('.won-footer .btn');
    click('[data-act="trkNext"]');
    click('[data-act="trkBoard"]');
    click('tr.editable[data-r="0"]');
    expect(the('h1').textContent).toBe('Fix round 1');
    expect($('[data-act="trkBackBids"]')).toBeNull();
    expect(shown()).toEqual(['2', '1', '3']);
    expect(check().getAttribute('data-act')).toBe('trkSave');
    click(toggle(0));
    key(input(0), '3');
    expect(check().disabled).toBe(true);
    mount();
    expect(shown()).toEqual(['3', '1', '3']);
    click('[data-act="trkBoard"]');
    expect(all('.lb .total').map((el) => el.textContent)).toEqual(['40', '20', '-60']);
    expect(the('.lb .tk-dealer').getAttribute('aria-label')).toContain('Seat 2');
    expect(saved().log[0].tricks).toEqual([2, 1, 3]);
    click('.sheet [data-act="closeSheet"]');
    click(toggle(2));
    key(input(2), '2');
    expect(check().disabled).toBe(false);
    click('.won-footer .btn');
    expect(saved().edit).toBeNull();
    expect(saved().log[0].tricks).toEqual([3, 1, 2]);
    expect(ui.sheet).toBe('trkBoard');
    expect(all('.lb .total').map((el) => el.textContent)).toEqual(['20', '-10', '-60']);
    expect(the('.lb .li:first-child .tk-dealer').getAttribute('aria-label')).toContain('Seat 2');
    const board = publicBoard(saved(), false, true);
    expect(board.dealer).toBe(1);
    expect(board.scoreboard?.[0].dealer).toBe(0);
    expect(board.seats.map((s) => s.total)).toEqual([-10, 20, -60]);
    expect(board.scoreboard?.[0].cells.map((s) => s.points)).toEqual([-10, 20, -60]);
  });
});
