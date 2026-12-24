/* The harness of the parity tests: it compares the table renderer with the legacy build itself.
   The same clicks, the same clock and the same stream of "random" numbers go into the legacy script
   (legacy/Skull King Tavern.html, run as it is in a document of its own) and into the port. After
   every step the two must show the same markup, hold the same localStorage, and have asked the page
   for the same effects at the same moment: animations, Web Audio calls, vibration, confetti.
   That covers what a reading of the code cannot: copy, class names, timing constants, sounds and
   stored shapes across whole games.

   The two builds no longer play alike: the port's bots follow the server's policy (src/game/bots.ts),
   the legacy page's its old power table. What is compared here is the table, not the players, so
   the port is handed the legacy bots for the run (openPort) and both sides play the same game.

   Nor do they hand out the same awards at the end: the port knows more than the legacy page's four
   and shows up to six (src/tableview/awards.ts). The run keeps the port to the legacy four, so their
   tiles and the time the finale takes to turn them over are still compared.

   The scenarios are in the test files next to this one, one file each so they run side by side. */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInThisContext } from 'node:vm';
import { expect, vi } from 'vite-plus/test';

/** mulberry32, so both sides can be handed the same stream of "random" numbers. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- what the builds do to the page besides drawing it ---------- */

/** Every effect either build asks for, in order: animations, Web Audio calls, vibration, confetti, warnings. */
const effects: string[] = [];

/* The legacy page flew every card that was new in the hand in from the middle of the trick: at
   the deal, when a table was come back to, and after the curtain. The port deals a round from the
   stack instead (deal.ts), and a hand that was not dealt just now is simply there. So that one
   animation, a hand card coming in faded, is left out of what the two builds are compared on. */
function dealtIn(el: Element, keyframes: unknown): boolean {
  const first: unknown = Array.isArray(keyframes) ? keyframes[0] : null;
  return (
    el.classList.contains('hslot') &&
    typeof first === 'object' &&
    first !== null &&
    'opacity' in first &&
    first.opacity === 0.2
  );
}

function stubAnimations(): void {
  Object.defineProperty(Element.prototype, 'animate', {
    configurable: true,
    value(this: Element, keyframes: unknown, options: unknown) {
      if (dealtIn(this, keyframes)) return { finished: Promise.resolve() };
      effects.push(`animate ${JSON.stringify({ on: this.className, keyframes, options })}`);
      return { finished: Promise.resolve() };
    },
  });
}

function stubVibration(): void {
  Object.defineProperty(navigator, 'vibrate', {
    configurable: true,
    value(ms: number) {
      effects.push(`vibrate ${ms}`);
      return true;
    },
  });
}

/* A stand-in for Web Audio that plays nothing and writes down everything: which nodes are made,
   how they are wired, and every value and ramp, with its time. Two builds that make the same
   calls make the same sound. */
const labels = new WeakMap<object, string>();
let audioNodes = 0;
const show = (v: unknown): string => {
  if (typeof v === 'number') return String(Math.round(v * 1e6) / 1e6);
  if ((typeof v === 'object' && v !== null) || typeof v === 'function') return labels.get(v) ?? 'data';
  return String(v);
};
/** A node, an AudioParam or a method, depending on how it is used: reading gives parts, writes and calls are logged. */
function part(label: string): object {
  const parts = new Map<string, object>();
  const proxy: object = new Proxy(() => {}, {
    get(_target, prop) {
      if (typeof prop !== 'string' || prop === 'then') return undefined;
      if (prop === 'currentTime') return 5;
      if (prop === 'sampleRate') return 200;
      if (prop === 'state') return 'running';
      const known = parts.get(prop);
      if (known) return known;
      const made = part(`${label}.${prop}`);
      parts.set(prop, made);
      return made;
    },
    set(_target, prop, value: unknown) {
      // The port watches the context so a tap can resume a silent graph. That
      // assignment is not part of a sound's recipe.
      if (prop === 'onstatechange') return true;
      effects.push(`${label}.${String(prop)} = ${show(value)}`);
      return true;
    },
    apply(_target, _self, args: unknown[]) {
      const method = label.slice(label.lastIndexOf('.') + 1);
      // resume() is how a tap unlocks audio. The legacy page does not call it
      // on a context that already says it is running, and the port does.
      if (method === 'resume') return Promise.resolve();
      effects.push(`${label}(${args.map(show).join(', ')})`);
      if (method === 'createBuffer') {
        const buffer = { getChannelData: () => new Float32Array(Number(args[1])) };
        labels.set(buffer, `buffer#${++audioNodes}`);
        return buffer;
      }
      if (method.startsWith('create')) return part(`${method.slice('create'.length)}#${++audioNodes}`);
      if (method === 'connect') return args[0];
      return undefined;
    },
  });
  labels.set(proxy, label);
  return proxy;
}
class RecordingAudioContext {
  constructor() {
    return part(`AudioContext#${++audioNodes}`);
  }
}

/* ---------- the two builds ---------- */

/** One of the two builds, in a document, ready to be used. */
interface Stage {
  doc: Document;
  app: HTMLElement;
  fx: HTMLCanvasElement;
  /** Where the build listens for what it does not hear on the document: pointer moves, resize. */
  win: EventTarget;
  /** What the build has saved, by key. */
  stored: () => Record<string, string>;
  /** Has anything in the document changed since this was last asked? */
  changed: () => boolean;
  /** The build's own sound module. */
  sounds: () => string[];
  play: (name: string, arg?: number) => void;
  close: () => void;
}

const PAGE = '<div id="app"></div><canvas id="fx" hidden></canvas>';
function elements(doc: Document): Pick<Stage, 'doc' | 'app' | 'fx' | 'changed'> {
  const app = doc.querySelector<HTMLElement>('#app'),
    fx = doc.querySelector<HTMLCanvasElement>('#fx');
  if (!app || !fx) throw new Error('The page has no #app or #fx');
  const watch = new MutationObserver(() => {});
  watch.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
  return { doc, app, fx, changed: () => watch.takeRecords().length > 0 };
}
const byKey = (a: [string, string], b: [string, string]): number => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

interface LegacySound {
  play: (name: string, arg?: number) => void;
  names: () => string[];
}
/** What the legacy script reads from, and leaves on, `window`. */
interface LegacyWindow {
  scrollTo: () => void;
  AudioContext: unknown;
  SKT?: { Sound: LegacySound };
}
type LegacyPage = (
  document: Document,
  window: LegacyWindow,
  localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void },
  addEventListener: EventTarget['addEventListener'],
) => void;

// Not `new URL(…, import.meta.url)`: in this environment URL is the page's, and Node wants its own.
const LEGACY_PATH = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../legacy/Skull King Tavern.html');

/** The whole legacy script, with the page globals it touches turned into parameters. */
function loadLegacy(): LegacyPage {
  const html = readFileSync(LEGACY_PATH, 'utf8');
  const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));
  // The legacy script is the reference itself, read from this repo.
  const source = `(function (document, window, localStorage, addEventListener) {${script}\n})`;
  return runInThisContext(source, { filename: 'Skull King Tavern.html' }) as LegacyPage;
}
const legacyPage = loadLegacy();

/**
 * The legacy bots on their own: sections 1–4 of the script (utilities, Rules, Engine, Bots), which
 * touch no DOM. They read the state and draw from Math.random, as they do inside the legacy page.
 */
function loadLegacyBots(): object {
  const html = readFileSync(LEGACY_PATH, 'utf8');
  const from = html.indexOf('/* ---------- 1. Utilities ---------- */');
  const to = html.indexOf('/* ---------- 5. Local table (transport) ---------- */');
  if (from < 0 || to < from) throw new Error('The legacy script has no engine sections');
  // The legacy script is the reference itself, read from this repo.
  const source = `(function () { "use strict";${html.slice(from, to)}\nreturn Bots; })`;
  return (runInThisContext(source, { filename: 'Skull King Tavern.html' }) as () => object)();
}
const legacyBots = loadLegacyBots();

async function openLegacy(): Promise<Stage> {
  const doc = document.implementation.createHTMLDocument('legacy');
  doc.body.innerHTML = PAGE;
  const saved = new Map<string, string>();
  const win = new EventTarget();
  const legacyWindow: LegacyWindow = { scrollTo: () => {}, AudioContext: RecordingAudioContext };
  legacyPage(
    doc,
    legacyWindow,
    { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v) },
    win.addEventListener.bind(win),
  );
  const sound = legacyWindow.SKT?.Sound;
  if (!sound) throw new Error('The legacy script did not start');
  return Promise.resolve({
    ...elements(doc),
    win,
    stored: () => Object.fromEntries([...saved].sort(byKey)),
    sounds: () => sound.names(),
    play: (name, arg) => sound.play(name, arg),
    close: () => {},
  });
}

/** The awards of the legacy page, by title. */
const LEGACY_AWARDS = ['Sharpshooter', 'Hot streak', 'Bounty hunter', 'Biggest haul'];

async function openPort(): Promise<Stage> {
  // Fresh modules: the port keeps its state (and its audio graph) in them, as the legacy page kept it in a closure.
  vi.resetModules();
  // The same players on both sides: the port's table is run by the legacy bots.
  vi.doMock('../../game/bots', () => legacyBots);
  // The same awards on both sides: of all the port's, the ones the legacy page hands out too.
  vi.doMock('../awards', async () => {
    const port = await vi.importActual<typeof import('../awards')>('../awards');
    const awards: typeof port.awards = (v) => port.awards(v, Infinity).filter((a) => LEGACY_AWARDS.includes(a.t));
    return { ...port, awards };
  });
  const { mountTavern } = await import('../index');
  const { Sound } = await import('../../sound/sound');
  localStorage.clear();
  document.body.innerHTML = PAGE;
  const page = elements(document);
  const close = mountTavern(page.app, page.fx);
  const stored = (): Record<string, string> => {
    const out: [string, string][] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k != null) out.push([k, withoutBotMemory(k, localStorage.getItem(k) ?? '')]);
    }
    return Object.fromEntries(out.sort(byKey));
  };
  const play = (name: string, arg?: number): void => {
    const known = Sound.names().find((n) => n === name);
    if (!known) throw new Error(`The port has no sound called ${name}`);
    Sound.play(known, arg);
  };
  return { ...page, win: window, stored, sounds: () => Sound.names(), play, close };
}

/* The port's saved game also holds what its bots remember of the round (GameState.roundPlays and
   .peeked), which the legacy build never kept. They are the last two keys of the save, and are
   taken off before the two saves are compared. */
const GAME_KEY = 'skullking-tavern.game.v2';
function withoutBotMemory(key: string, value: string): string {
  // Legacy edits lived directly in the log. Compare the same in-progress values.
  if (key === 'skullking-tavern.tracker.v1') {
    const sheet = JSON.parse(value) as Record<string, unknown> | null;
    if (sheet) {
      delete sheet.firstDealer;
      if (sheet.draft && Array.isArray(sheet.log) && typeof sheet.edit === 'number') {
        sheet.log[sheet.edit] = sheet.draft;
        delete sheet.draft;
      }
    }
    return JSON.stringify(sheet);
  }
  const saved = key === GAME_KEY ? (JSON.parse(value) as Record<string, unknown> | null) : null;
  if (!saved) return value; // another key, or the `null` a finished game leaves behind
  const { roundPlays: _roundPlays, peeked: _peeked, ...legacyShape } = saved;
  return JSON.stringify(legacyShape);
}

/* ---------- the places the port is drawn differently on purpose ---------- */

/**
 * What the scenario has open while the tricks are counted: one pirate's bonus cards (by seat), or
 * the round's extras (tricks a beast destroyed, Loot alliances). The legacy page shows all of them
 * in the page at once; the port shows one at a time, on a sheet. The one the scenario is looking at
 * is compared control by control, on both pages.
 */
type Looking = { bonus: number } | 'extras' | null;

const said = (el: Element | null | undefined): string | null => el?.textContent?.replace(/\s+/gu, ' ').trim() ?? null;

/** Every control under the roots, with what it does, what it shows and whether it can be pressed. */
function controlsOf(roots: (Element | null)[]): unknown {
  const all = roots.filter((root) => root != null);
  return {
    said: all.flatMap((root) => Array.from(root.querySelectorAll('.grow, p, .label'), said)),
    controls: all.flatMap((root) =>
      Array.from(
        root.querySelectorAll<HTMLElement>('[data-act]:not([data-act="closeSheet"]), select, output'),
        (el): unknown => {
          if (el instanceof HTMLSelectElement)
            return [
              el.id,
              el.dataset,
              Array.from(el.options, (o) => [o.value, o.innerHTML, o.hasAttribute('selected')]),
            ];
          if (el.tagName === 'OUTPUT') return said(el);
          return [el.dataset, el.getAttribute('aria-pressed'), el.hasAttribute('disabled'), said(el)];
        },
      ),
    ),
  };
}

/* The legacy page counts the tricks with a row of chips in every pirate's card, a stepper for the
   bid, the bonus cards folded into the card, and the round's extras as cards of their own above.
   The port has a pool of the round's tricks, a compact card for each pirate with the slider the
   bids are called with, and sheets for a bid, the bonus cards and the extras (tracker.ts,
   trkTricksView). The two are compared on what the screen says, not on how it is drawn: the
   round and its progress, each pirate's name, bid, tricks, verdict, points and bonus, the load,
   how many tricks the slider or the chips offer, the extras, the count at the foot, the mistake it
   names, and what the button reads and whether it can be pressed. What the scenario has open is
   compared control by control. Sheets both pages draw (the results, the scoreboard) stay markup. */
function countSummary(copy: HTMLElement, looking: Looking): void {
  const wrap = copy.querySelector('.wrap'),
    footer = copy.querySelector('.footbar'),
    send = footer?.querySelector<HTMLButtonElement>('[data-act="trkCheck"], [data-act="trkSave"]');
  if (!wrap || !footer || !send) return;
  const port = wrap.classList.contains('counting');
  const cards = Array.from(wrap.querySelectorAll('.pcard'));
  const seats = cards.map((card) => {
    const preview = card.querySelector(port ? '.won-preview' : '.row .grow > .pill');
    return {
      name: card.querySelector('.pname')?.innerHTML,
      verdict: port ? said(preview?.querySelector('.won-label')) : (said(preview)?.split(' · ')[0] ?? null),
      points: said(preview?.querySelector('.num')),
      kind: ['hit', 'glance', 'miss'].find((k) => (port ? preview : card)?.classList.contains(k)) ?? null,
      load: said(card.querySelector(port ? '.won-load' : '.row > .pill.red')),
      bid: said(card.querySelector(port ? '.won-bid b' : '.stepper output')),
      won: port
        ? said(card.querySelector('.bid-value'))
        : (card.querySelector('.chip[aria-pressed="true"]')?.getAttribute('data-v') ?? '–'),
      offered: card.querySelectorAll(port ? '.bid-stops span' : '.chip').length,
      bonus: said(card.querySelector(port ? '.won-bonus b' : '.disclose b')),
    };
  });
  const destroyed = port
    ? said(wrap.querySelector('.x-lost b'))
    : said(wrap.querySelector('[data-k="destroyed"]')?.closest('.stepper')?.querySelector('output'));
  const lootOn = wrap.querySelector(port ? '.x-loot' : '[data-act="trkLootAdd"], [data-tloot]') != null;
  const loot = !lootOn
    ? null
    : port
      ? Number(said(wrap.querySelector('.x-loot b')))
      : wrap.querySelectorAll('[data-tloot][data-f="from"]').length;
  const sheet = copy.querySelector('.trk-detail')?.closest('.sheet');
  const open =
    looking == null
      ? null
      : looking === 'extras'
        ? controlsOf(Array.from((port ? sheet : wrap)?.querySelectorAll('.card-box') ?? []))
        : controlsOf([(port ? sheet : cards[looking.bonus])?.querySelector('.bonus') ?? null]);
  const bar = wrap.querySelector('.bar'),
    sum = footer.querySelector('.tk-msg b');
  const summary = {
    pills: Array.from(wrap.querySelectorAll('.g-info .pill'), said),
    // Where the bar is going. Where it is on the way depends on how often the screen was drawn:
    // the legacy page draws it again for every chip, the port moves its slider without a redraw.
    bar: [
      bar?.getAttribute('aria-valuenow'),
      bar?.getAttribute('aria-valuemax'),
      bar?.firstElementChild?.getAttribute('data-to'),
    ],
    title: said(wrap.querySelector('h1')),
    back: wrap.querySelector('[data-act="trkBackBids"]') != null,
    seats,
    destroyed,
    loot,
    looking,
    open,
  };
  const foot = {
    tricks: said(sum),
    adds: sum?.classList.contains('okc') ?? false,
    mistake: said(footer.querySelector('.err')),
    button: [said(send), send.dataset.act, send.disabled, send.classList.contains('blue')],
  };
  // The port's sheet for a bid, the bonus cards or the extras: what it holds is in the summary.
  sheet?.previousElementSibling?.remove();
  sheet?.remove();
  wrap.className = 'wrap';
  wrap.textContent = JSON.stringify(summary);
  footer.className = 'footbar';
  footer.textContent = JSON.stringify(foot);
}

/* The port looks after the keyboard where the legacy page does not (render.ts, keepFocus): what
   is behind an open sheet or the curtain is `inert`, and the dialog itself can take the focus.
   Neither changes what is shown, so both attributes are taken off before the two are compared. */
function withoutKeyboardMarks(app: HTMLElement, looking: Looking): HTMLElement {
  const copy = app.cloneNode(true) as HTMLElement;
  // Compare the same bids, points, players, loads and lock state across the
  // original rows and the new cards with an inline slider.
  // Quick setup moves the optional rules onto a sheet that is only drawn while it is open
  // (tableOption opens it). Compare the complete set of seats, actions and selections
  // independently of their grouping. The switches are compared by what they saved: the
  // preferences in localStorage are part of every record.
  if (copy.querySelector('[data-act="trkStart"]')) {
    const controls = Array.from(
      copy.querySelectorAll<HTMLElement>('input,[data-act]:not([data-act="trkOptions"]):not([data-act="trkTog"])'),
      (el) =>
        JSON.stringify([
          el.dataset,
          el.getAttribute('aria-pressed'),
          el.getAttribute('maxlength'),
          el.getAttribute('value'),
          el.getAttribute('placeholder'),
          el.hasAttribute('disabled'),
        ]),
    );
    copy.textContent = JSON.stringify(controls.sort());
  }
  if (copy.querySelector('[data-act="trkLock"]')) {
    const summary = Array.from(copy.querySelectorAll('.pcard'), (card) => ({
      name: card.querySelector('.pname')?.textContent,
      points: card.querySelector('.bid-score,.muted.num')?.textContent,
      leader: card.querySelector('.bid-facts,.row .grow .row')?.textContent?.includes('Leader') ?? false,
      streak: card.querySelector('.flame,.bid-facts span:last-child')?.textContent?.match(/\d+/)?.[0],
      options: Array.from(
        card.querySelectorAll('[data-act="trkBid"],.bid-stops span,[data-act="trkCannon"]'),
        (b, n) =>
          b.matches('.bid-stops span')
            ? [card.querySelector('.bid-toggle')?.getAttribute('data-i'), String(n), String(b.classList.contains('on'))]
            : [b.getAttribute('data-i'), b.getAttribute('data-v'), b.getAttribute('aria-pressed')],
      ),
    }));
    const lock = copy.querySelector<HTMLButtonElement>('[data-act="trkLock"]');
    const wrap = copy.querySelector('.wrap');
    wrap?.classList.remove('bidding');
    const round = wrap?.querySelector('.bid-head,.g-info .pill')?.textContent?.match(/Round [0-9]+ of [0-9]+/u)?.[0];
    const total = copy
      .querySelector('.bid-progress strong,.tk-msg')
      ?.textContent?.match(/[0-9]+/gu)
      ?.slice(0, 2);
    if (wrap) wrap.textContent = JSON.stringify({ round, total, summary });
    const footer = copy.querySelector('.footbar');
    footer?.classList.remove('bid-footer');
    if (footer) footer.textContent = String(lock?.disabled);
  }
  for (const name of copy.querySelectorAll('.tk-name')) name.replaceWith(name.textContent ?? '');
  for (const badge of copy.querySelectorAll('.tk-dealer, .tk-dealer-mark')) badge.remove();
  countSummary(copy, looking);
  for (const child of Array.from(copy.children)) child.removeAttribute('inert');
  for (const dialog of Array.from(copy.querySelectorAll('.sheet, .curtain'))) dialog.removeAttribute('tabindex');
  return copy;
}

/* A count-up figure (a round's points on the results) is drawn as 0 and counted to its value
   (motion.ts, countUp). The legacy page left the 0 on any later redraw of the same sheet: after an
   ability that ends the round offline, or when another seat readies online. The port shows the
   value there (render.ts). So the figures are compared by the value they count to, `data-count`,
   and their text is taken off both pages. */
function withoutCounts(app: HTMLElement): HTMLElement {
  for (const el of Array.from(app.querySelectorAll('[data-count]'))) el.textContent = '';
  return app;
}

/* The port draws the deck where the legacy page had none (views.ts, pileView and seatPile, and
   deal.ts): what is left of it lies on the felt, every other seat has its hand as one back and a
   count, and a round that starts is dealt from the stack. The legacy page named the trick as the
   place new hand cards came from, and gave each a delay. All of that is taken off both pages
   before they are compared: the pile, the seats' piles, where a hand card comes from, and the
   marks a deal that is being shown leaves on the hand and on the felt's words. */
function withoutDeal(app: HTMLElement): HTMLElement {
  for (const el of Array.from(app.querySelectorAll('.pile, .spile, .hslot .cover'))) el.remove();
  for (const el of Array.from(app.querySelectorAll('.hslot, .hand, .trick, .trick .empty')))
    for (const name of ['data-deal', 'data-delay', 'data-anchor', 'data-from']) el.removeAttribute(name);
  return app;
}

/* The volume is a bare range on the legacy page and the shared slider in the port (slider.ts), with
   the same native range in it. The two are compared on what the control is and says: its name, the
   volume beside it, the range and its value, and whether it is shut. */
function withoutVolume(app: HTMLElement): HTMLElement {
  const vol = app.querySelector('.vol'),
    input = vol?.querySelector('input');
  if (!vol || !input) return app;
  const line = app.ownerDocument.createElement('div');
  line.textContent = JSON.stringify([
    vol.classList.contains('off'),
    said(vol.querySelector('.label')),
    said(vol.querySelector('#vol-out')),
    ['type', 'id', 'min', 'max', 'step', 'value'].map((name) => input.getAttribute(name)),
    input.hasAttribute('disabled'),
  ]);
  vol.replaceWith(line);
  return app;
}

/* The legacy page asks for a bid with a row of chips; the port asks with a slider on a sheet
   (views.ts, bidSheet). Both end in the same button. So the two are compared on what a bid control
   says, not on how it is drawn: how many bids it offers, and what its button reads and whether it
   can be pressed. Everything around it is still compared as markup. */
function pageHtml(page: HTMLElement, looking: Looking): string {
  const app = withoutVolume(withoutCounts(withoutDeal(withoutKeyboardMarks(page, looking))));
  // Only the new spectator action has no legacy equivalent. Its behavior is covered in display.e2e.ts.
  app.querySelector('button.share-display[data-act=shareDisplay]')?.remove();
  // The port's home screen offers "Play online" next to "Play", in a row the legacy page does not
  // have. What is compared is the button both builds share.
  const row = app.querySelector('.play-row'),
    shared = row?.querySelector('[data-act="setup"]');
  const html = row && shared ? app.innerHTML.replace(row.outerHTML, shared.outerHTML) : app.innerHTML,
    actions = app.querySelector('.actions'),
    send = actions?.querySelector<HTMLButtonElement>('[data-act="bid"]');
  if (!actions || !send) return html;
  const slider = actions.querySelector('#bid');
  const offered = slider
    ? Number(slider.getAttribute('aria-valuemax')) + 1
    : actions.querySelectorAll('[data-act="bidPick"]').length;
  const drawn = actions.innerHTML,
    at = html.indexOf(drawn);
  const said = `[bid control: ${offered} bids, "${send.textContent}"${send.disabled ? ', disabled' : ''}]`;
  return at < 0 ? html : html.slice(0, at) + said + html.slice(at + drawn.length);
}

/* ---------- driving a build ---------- */

/** Where a pointer is, for the swipe gesture. */
interface Point {
  x: number;
  y?: number;
}

/** Drives one build and writes down what it looks like whenever that changes. */
export class Run {
  readonly log: string[] = [];
  private tick = 0;
  private last = '';
  /** The page changed since playToEnd() last decided what to do. */
  private fresh = true;
  /** What the scenario has open while the tricks are counted. */
  private looking: Looking = null;
  constructor(readonly stage: Stage) {
    this.note('boot', stage.doc.body.firstElementChild?.outerHTML);
  }

  /** Record the page if it changed since the last look. `what` says which step led here. */
  note(what: string, extra?: string): void {
    const s = this.stage;
    const shot = JSON.stringify({
      html: pageHtml(s.app, this.looking),
      enter: s.app.hasAttribute('data-enter'),
      cls: s.app.className,
      banners: Array.from(s.doc.querySelectorAll('.banner'), (b) => b.outerHTML),
      fxHidden: s.fx.hidden,
      stored: s.stored(),
      effects: effects.splice(0),
      extra,
    });
    if (shot === this.last) return;
    this.log.push(`${this.tick} ${what} ${shot}`);
    this.last = shot;
    this.fresh = true;
  }

  has(selector: string): boolean {
    return this.stage.app.querySelector(selector) != null;
  }
  private find(selector: string): HTMLElement {
    const el = this.stage.app.querySelector<HTMLElement>(selector);
    if (!el) throw new Error(`Step ${this.tick}: nothing matches ${selector}`);
    return el;
  }
  click(selector: string, what = `click ${selector}`): void {
    this.find(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    this.note(what);
  }
  /**
   * Switch an optional rule of the scoresheet: a switch on the legacy setup screen, and one on the
   * port's options sheet, which is opened for it and closed again. One step on either page.
   */
  tableOption(k: string): void {
    const selector = `[data-act="trkTog"][data-k="${k}"]`;
    if (!this.has('[data-act="trkOptions"]')) return this.click(selector);
    this.find('[data-act="trkOptions"]').click();
    this.find(`.sheet ${selector}`).click();
    this.find('.sheet').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    this.note(`click ${selector}`);
  }
  physicalBid(i: number, v: number): void {
    const selector = `[data-act="trkBid"][data-i="${i}"][data-v="${v}"]`;
    if (!this.has('.bid-toggle')) return this.click(selector);
    const button = this.find(`.bid-toggle[data-i="${i}"]`);
    if (button.getAttribute('aria-expanded') !== 'true') button.click();
    const input = this.find(`#bid-panel-${i} input`);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: v === 10 ? 'End' : String(v), bubbles: true }));
    this.note(`click ${selector}`);
  }
  /** The port's count of the tricks is on stage, not the legacy page's. */
  private get counting(): boolean {
    return this.has('.wrap.counting');
  }
  /** Close the port's sheet over the count, the way a player does without a sound: with Escape. */
  private closeDetail(): void {
    if (this.has('.sheet .trk-detail'))
      this.find('.sheet').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }
  /**
   * Enter the tricks a pirate won: a chip on the legacy page; in the port the pirate's card is
   * picked, which opens its slider, and a digit key sets it in one step, as one tap on a chip did.
   */
  physicalTricks(i: number, v: number): void {
    const selector = `[data-act="trkTrick"][data-i="${i}"][data-v="${v}"]`;
    if (!this.counting) return this.click(selector);
    const button = this.find(`.won-toggle[data-i="${i}"]`);
    if (button.getAttribute('aria-expanded') !== 'true') button.click();
    const input = this.find(`#won-panel-${i} input`);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: v === 10 ? 'End' : String(v), bubbles: true }));
    this.note(`click ${selector}`);
  }
  /**
   * Correct a pirate's bid by one while the tricks are counted: the stepper in the legacy card; in
   * the port the card's bid button opens a sheet with that stepper, which is closed again.
   */
  bidFix(i: number, d: number): void {
    const selector = `[data-act="trkStep"][data-k="bids"][data-i="${i}"][data-d="${d}"]`;
    if (!this.counting) return this.click(selector);
    this.find(`[data-act="trkBidFix"][data-i="${i}"]`).click();
    this.find(`.sheet ${selector}`).click();
    this.closeDetail();
    this.note(`click ${selector}`);
  }
  /**
   * Look at a pirate's bonus cards, or put them away with null. The legacy page unfolds them in
   * the card and leaves them there; the port shows one pirate's at a time on a sheet, so the one
   * that was open is closed first.
   */
  bonus(i: number | null): void {
    if (i == null) {
      if (this.counting) this.closeDetail();
      this.looking = null;
      return this.note('put the bonus cards away');
    }
    const selector = `[data-act="trkOpen"][data-i="${i}"]`;
    if (this.counting) {
      this.closeDetail();
      this.find(selector).click();
    } else if (this.find(selector).getAttribute('aria-expanded') !== 'true') this.find(selector).click();
    this.looking = { bonus: i };
    this.note(`click ${selector}`);
  }
  /**
   * Look at what happened to the round as a whole, or put it away: always in the page on the
   * legacy build, on a sheet in the port.
   */
  extras(open: boolean): void {
    if (this.counting) {
      this.closeDetail();
      if (open) this.find('[data-act="trkExtras"]').click();
    }
    this.looking = open ? 'extras' : null;
    this.note(open ? 'look at the round extras' : 'put the round extras away');
  }
  /**
   * Bid the way the build on stage asks for it: a chip on the legacy page, the slider in the port
   * (a digit key sets it in one step, as one tap on a chip did). `i` picks which bid.
   */
  bid(i: number): void {
    const slider = this.stage.app.querySelector('.actions #bid');
    if (slider) {
      const bid = i % (Number(slider.getAttribute('aria-valuemax')) + 1);
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: bid > 9 ? 'End' : String(bid), bubbles: true }));
      this.note('pick a bid');
    } else {
      const chips = this.stage.app.querySelectorAll('.actions [data-act="bidPick"]').length;
      this.click(`.actions [data-act="bidPick"][data-v="${i % chips}"]`, 'pick a bid');
    }
    this.click('.actions [data-act="bid"]', 'send the bid');
  }
  type(selector: string, value: string): void {
    const el = this.find(selector);
    if (!(el instanceof HTMLInputElement)) throw new Error(`${selector} is not a text field`);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    this.note(`type ${selector}`);
  }
  /** A range input reports while it is dragged (input) and once it is let go (change). */
  slide(selector: string, value: string): void {
    const el = this.find(selector);
    if (!(el instanceof HTMLInputElement)) throw new Error(`${selector} is not a slider`);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    this.note(`slide ${selector}`);
  }
  choose(selector: string, value: string): void {
    const el = this.find(selector);
    if (!(el instanceof HTMLSelectElement)) throw new Error(`${selector} is not a select`);
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    this.note(`choose ${selector}`);
  }
  key(selector: string, key: string): void {
    this.find(selector).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    this.note(`key ${key} on ${selector}`);
  }
  /** A finger or the mouse goes down on an element. The first one of a page also unlocks its audio. */
  press(selector: string, at: Point): void {
    const init = { bubbles: true, pointerId: 1, button: 0, clientX: at.x, clientY: at.y ?? 0 };
    this.stage.win.dispatchEvent(new MouseEvent('pointerdown', init));
    this.find(selector).dispatchEvent(Object.assign(new MouseEvent('pointerdown', init), { pointerId: 1 }));
    this.note(`press ${selector}`);
  }
  /** The pointer moves, lifts or is taken away. Both builds listen for these on the window. */
  pointer(type: 'pointermove' | 'pointerup' | 'pointercancel', at: Point): void {
    const event = new MouseEvent(type, { clientX: at.x, clientY: at.y ?? 0 });
    this.stage.win.dispatchEvent(Object.assign(event, { pointerId: 1 }));
    this.note(`${type} ${at.x},${at.y ?? 0}`);
  }
  resize(): void {
    this.stage.win.dispatchEvent(new Event('resize'));
    this.note('resize');
  }
  /** Ask the build's sound module for a sound, as its own code would. */
  sound(name: string, arg?: number): void {
    this.stage.play(name, arg);
    this.note(`sound ${name}`);
  }
  sounds(): string[] {
    const names = this.stage.sounds();
    this.note('sounds', names.join(' '));
    return names;
  }
  /**
   * Let the clock run, 10 ms at a time, so a changed timing constant shows up as a different tick.
   * After each step everything that was waiting on a timer gets to finish (setImmediate is left real).
   */
  async wait(ms: number): Promise<void> {
    for (let t = 0; t < ms; t += 10) {
      vi.advanceTimersByTime(10);
      await new Promise((done) => setImmediate(done));
      this.tick++;
      if (this.stage.changed() || effects.length) this.note('wait');
    }
    this.note('waited');
  }

  /**
   * Play the game on screen to its end the way a player could: by what the page offers.
   * Every human seat is played, so this also walks through the pass-and-play handoffs.
   */
  async playToEnd(): Promise<void> {
    for (let i = 0; i < 6000 && !this.has('.end'); i++) {
      // Nothing new on the page means nothing new to do; look again once a second all the same.
      if (!this.fresh && i % 10) {
        await this.wait(100);
        continue;
      }
      this.fresh = false;
      if (this.has('.curtain')) this.click('[data-act="reveal"]');
      else if (this.has('.sheet [data-act="next"]')) this.click('.sheet [data-act="next"]');
      else if (this.has('.sheet button[data-act="seerDone"]')) this.click('.sheet button[data-act="seerDone"]');
      else if (this.has('.actions [data-act="results"]')) this.click('.actions [data-act="results"]');
      else if (this.has('.actions [data-act="bid"]')) this.bid(i);
      else if (this.has('.actions [data-act="peek"]')) this.click('.actions [data-act="peek"]');
      else if (this.has('.actions .seatpick button')) this.click('.actions .seatpick button:last-child');
      else if (this.has('.actions [data-act="ability"][disabled]')) this.click('.hand .hslot:not(.discard)'); // Smuggler: one more card to throw back
      else if (this.has('.actions [data-act="ability"]')) this.click('.actions [data-act="ability"]:last-child');
      else if (this.has('.actions [data-act="play"]'))
        this.click(`.actions [data-act="play"]:nth-child(${1 + (i % 2)})`);
      else if (this.has('.hand.myturn .hslot.locked')) {
        this.click('.hand .hslot.locked'); // "must follow suit": refused with a shake
        this.click(this.has('.hand .hslot.sel:not(.locked)') ? '.hand .hslot.sel' : '.hand .hslot:not(.locked)');
      } else if (this.has('.hand.myturn'))
        this.click(this.has('.hand .hslot.sel') ? '.hand .hslot.sel' : '.hand .hslot');
      else if (this.has('.lastbtn') && i % 7 === 0) {
        this.click('.lastbtn');
        this.click('.sheet [data-act="closeSheet"]');
      }
      await this.wait(100);
    }
    if (!this.has('.end')) throw new Error('The game did not end');
  }
}

/** A list of steps to run on a build. Both builds get the very same one. */
export type Scenario = (run: Run) => Promise<void>;

const CLOCK = {
  now: new Date(2026, 4, 17, 20, 30),
  toFake: [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'Date',
    'performance',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ],
} satisfies Parameters<typeof vi.useFakeTimers>[0];

async function record(open: () => Promise<Stage>, scenario: Scenario, seed: number): Promise<string[]> {
  vi.useFakeTimers(CLOCK);
  vi.spyOn(Math, 'random').mockImplementation(seeded(seed));
  effects.length = 0;
  audioNodes = 0;
  const stage = await open();
  try {
    const run = new Run(stage);
    await scenario(run);
    return run.log;
  } finally {
    stage.close();
    vi.clearAllTimers();
    vi.useRealTimers();
  }
}

export interface ParityOptions {
  /** What `prefers-reduced-motion` answers. The two settings take different paths through the code. */
  reducedMotion: boolean;
  seed: number;
  /** Text the legacy build must have shown, or effects it must have asked for: what this scenario is there to exercise. */
  covers: string[];
}

/** Run the scenario on the legacy page, then on the port, and hold the two records against each other. */
export async function expectParity(scenario: Scenario, { reducedMotion, seed, covers }: ParityOptions): Promise<void> {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reducedMotion, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('AudioContext', RecordingAudioContext);
  // The swipe rows read their width from the stylesheet, which the test page does not load.
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (name: string) => (name === '--del' ? '56px' : '') }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    effects.push('confetti asks for the canvas');
    return null;
  });
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    effects.push(`warn ${JSON.stringify(args)}`);
  });
  stubAnimations();
  stubVibration();
  try {
    const legacy = await record(openLegacy, scenario, seed);
    const port = await record(openPort, scenario, seed);
    expect(covers.filter((text) => !legacy.some((shot) => shot.includes(text)))).toEqual([]);
    const firstDifference = legacy.findIndex((shot, i) => shot !== port[i]);
    if (firstDifference >= 0) expect(port[firstDifference]).toBe(legacy[firstDifference]);
    expect(port).toHaveLength(legacy.length);
  } finally {
    vi.doUnmock('../../game/bots');
    Reflect.deleteProperty(Element.prototype, 'animate');
    Reflect.deleteProperty(navigator, 'vibrate');
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
}
