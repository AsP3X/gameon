// @vitest-environment jsdom
/* The shared sheet: its markup, and the table options of a scoresheet, which are drawn with it.
   The renderer is mounted in a document and driven through its real listeners. matchMedia answers
   "reduce motion", so a sheet that closes is gone at once. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { mountTavern } from './index';
import { sheet, sheetFoot } from './sheet';
import { prefs, session, ui } from './state';
import { Store } from './store';
import { Tracker, trkCancelSheet, trkCreate, trkOptionsSheet, trkResultsSheet, trkRound } from './tracker';

const $ = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
function click(selector: string): void {
  const el = $(selector);
  if (!el) throw new Error(`Nothing to click: ${selector}`);
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
}
/** The dialog and its scrim without what the dialog holds: what every sheet has in common. */
function shell(html: string): string {
  const box = document.createElement('div');
  box.innerHTML = html;
  const inner = box.querySelector('.sheet > .in');
  if (!inner || box.children.length !== 2) throw new Error('Not a sheet');
  inner.textContent = '';
  for (const el of Array.from(box.querySelectorAll('*')))
    for (const name of ['aria-label', 'aria-labelledby', 'aria-describedby', 'aria-modal']) el.removeAttribute(name);
  box.querySelector('.sheet')?.classList.remove('good', 'mid', 'bad');
  return box.innerHTML;
}

describe('sheet', () => {
  it('is a scrim that closes it and a dialog named in words', () => {
    expect(sheet({ name: 'Scoreboard', body: '<h2>Scoreboard</h2>' })).toBe(
      '<div class="sheet-scrim" data-act="closeSheet"></div><div class="sheet" role="dialog" aria-label="Scoreboard"><div class="in">\n' +
        '    <h2>Scoreboard</h2>\n' +
        '  </div></div>',
    );
  });

  it('takes a tone, a layout of its own, a heading to be named by and another way out', () => {
    const html = sheet({
      name: { title: 'a', info: 'b' },
      modal: true,
      tone: 'mid',
      inner: 'rules',
      dismiss: 'seerDone',
      body: sheetFoot('<button class="btn">Done</button>'),
    });
    expect(html).toContain('<div class="sheet-scrim" data-act="seerDone"></div>');
    expect(html).toContain(
      '<div class="sheet mid" role="dialog" aria-modal="true" aria-labelledby="a" aria-describedby="b"><div class="in rules">',
    );
    expect(html).toContain('<div class="sheet-foot"><button class="btn">Done</button></div>');
    expect(sheet({ name: { title: 'a' }, body: '' })).not.toContain('aria-describedby');
    expect(sheet({ name: 'Welcome back', dismiss: null, body: '' })).toContain('<div class="sheet-scrim"></div>');
  });

  it('is the one element behind the round results, the cancel question and the table options', () => {
    session.trk = trkCreate(['Anne', 'Bo'], {
      scoring: 'classic',
      cannonball: false,
      loot: false,
      kraken: false,
      whale: false,
      abilities: false,
      format: 'classic',
    });
    try {
      const R = trkRound();
      R.bids = [1, 0];
      R.tricks = [1, 0];
      const plain = shell(sheet({ name: 'x', body: '' }));
      const results = trkResultsSheet();
      expect(results).toContain('<div class="sheet good" role="dialog" aria-label="Round results">');
      expect(shell(results)).toBe(plain);
      expect(shell(trkCancelSheet())).toBe(plain);
      expect(shell(trkOptionsSheet())).toBe(plain);
    } finally {
      session.trk = null;
    }
  });
});

describe('table options of a scoresheet', () => {
  let unmount: (() => void) | null = null;
  const open = '[data-act="trkOptions"]';
  const loot = '[data-act="trkTog"][data-k="loot"]';
  const saved = (): { loot?: boolean } =>
    (JSON.parse(localStorage.getItem(Store.PREFS) ?? '{}') as { track?: { loot?: boolean } }).track ?? {};

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
    vi.stubGlobal('scrollTo', () => {});
    localStorage.clear();
    document.body.innerHTML = '<div id="root"><div id="app"></div><canvas id="fx" hidden></canvas></div>';
    const app = $('#app'),
      fx = document.querySelector<HTMLCanvasElement>('#fx');
    if (!app || !fx) throw new Error('No page');
    unmount = mountTavern(app, fx, { greet: false });
    click('[data-act="track"]');
  });
  afterEach(() => {
    unmount?.();
    unmount = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('is not on the setup screen until it is asked for, and is no native dialog', () => {
    expect($('.quick-setup')).not.toBeNull();
    expect($('dialog')).toBeNull();
    expect($('.sheet')).toBeNull();
    expect($('[data-act="trkTog"]')).toBeNull();
    expect($(open)?.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('opens as the shared sheet, takes the keyboard and puts the screen behind it out of reach', () => {
    click(open);
    const dialog = $('.sheet');
    expect(ui.sheet).toBe('trkOptions');
    expect(dialog?.getAttribute('role')).toBe('dialog');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect($('#' + dialog?.getAttribute('aria-labelledby'))?.textContent).toBe('Table options');
    expect($('#' + dialog?.getAttribute('aria-describedby'))?.textContent).toBe('Changes save automatically.');
    expect(document.activeElement).toBe(dialog);
    expect($('.quick-setup')?.inert).toBe(true);
    expect($('.sheet-scrim')?.inert).toBe(false);
    expect(dialog?.inert).toBe(false);
    expect($('.sheet .sheet-foot [data-act="closeSheet"]')?.textContent).toBe('Done');
    // Classic scoring has no cannonball to choose: four switches.
    expect(document.querySelectorAll('.sheet [data-act="trkTog"]')).toHaveLength(4);
  });

  it('offers the cannonball with Rascal scoring only', () => {
    click('[data-act="trkScoring"][data-v="rascal"]');
    click(open);
    expect(document.querySelectorAll('.sheet [data-act="trkTog"]')).toHaveLength(5);
    expect($('[data-act="trkTog"][data-k="cannonball"]')).not.toBeNull();
  });

  it('saves a switch as it is pressed without drawing the sheet again', () => {
    click(open);
    const dialog = $('.sheet'),
      button = $(loot),
      before = prefs.track.loot;
    button?.focus();
    click(loot);
    expect(prefs.track.loot).toBe(!before);
    expect(saved().loot).toBe(!before);
    expect($('.sheet')).toBe(dialog);
    expect($(loot)).toBe(button);
    expect(button?.getAttribute('aria-pressed')).toBe(String(!before));
    expect(document.activeElement).toBe(button);
    click(loot);
    expect(saved().loot).toBe(before);
    expect(button?.getAttribute('aria-pressed')).toBe(String(before));
  });

  it.each([
    ['Escape', () => $('.sheet')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))],
    ['Done', () => click('.sheet .btn[data-act="closeSheet"]')],
    ['a tap on the scrim', () => click('.sheet-scrim')],
  ])('closes on %s, keeps what was switched and hands the keyboard back', (_, close) => {
    const count = (): string =>
      $(open + ' small')
        ?.textContent?.trim()
        .split(/\s/u)[0] ?? '';
    const on = (): number => ['loot', 'kraken', 'whale', 'abilities'].filter((k) => prefs.track[k as 'loot']).length;
    const said = (n: number): string => (n ? String(n) : 'All');
    expect(count()).toBe(said(on()));
    // A tap does not give a button the keyboard in every browser: the sheet must not count on it.
    $('#tcrew-0')?.focus();
    click(open);
    const before = on();
    click(loot);
    expect(on()).not.toBe(before);
    close();
    expect($('.sheet')).toBeNull();
    expect($('.sheet-scrim')).toBeNull();
    expect(ui.sheet).toBeNull();
    expect($('.quick-setup')?.inert).toBe(false);
    expect(document.activeElement).toBe($(open));
    expect(count()).toBe(said(on()));
    click(open);
    expect($(loot)?.getAttribute('aria-pressed')).toBe(String(prefs.track.loot));
  });

  it('starts the scoresheet with what was switched on', () => {
    click(open);
    const want = !prefs.track.loot;
    click(loot);
    click('.sheet .btn[data-act="closeSheet"]');
    click('[data-act="trkStart"]');
    expect(Tracker.load()?.cfg.loot).toBe(want);
  });
});
