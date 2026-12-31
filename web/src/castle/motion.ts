/* What moves at the table after a move, as the design has it ("What moves"): the card flies from its row
   to its spot, gold and keys fly from the cards that earned them to the counters, the Messenger walks
   to the other row, and then the light follows him there, and the rows close up and fill while the numbers
   count to what they are now. The rows themselves stay where they are; on a phone, which has no room for
   two whole ones, the one he comes to opens and the other folds up.
   Nothing else moves, and with reduced motion nothing does.

   The view that brought the move is on the page before any of it starts, and nothing waits for the end:
   a flight is a copy over the table, and the card it lands as is only held transparent until then. The
   one thing that stands as it was is the rows, until the motion has come to them; whoever presses
   something there gets the truth at once (Table.tsx). A new view ends whatever still runs.

   Only transforms and opacity are animated. Boxes are read before a motion starts and never in it. */
import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { CardId, Deck, Happening, View } from '../protocol/generated/castle';
import { same } from './moves';

type Gain = Extract<Happening, { t: 'gain' }>;
export type Scene = {
  /** When it starts, in ms after the view came, and how long it takes. */
  at: number;
  ms: number;
} & (
  | { t: 'card'; seat: number; deck: Deck; slot: number; row: number; col: number; up: boolean }
  | { t: 'gains'; gains: Gain[] }
  | { t: 'messenger'; to: Deck }
  /** The rows close their gap and fill, the light comes to the Messenger's, and points, gold and keys count up. */
  | { t: 'rows' }
);

/** How long a card is on its way, as at Ocho. */
export const CARD_MS = 420;
const MS = { card: CARD_MS, gains: 300, messenger: 400, rows: 300 };
const EASE = 'cubic-bezier(0.2, 0.9, 0.3, 1)';
/** The last frame of the last scene is drawn before anything is put away. */
const SPARE = 40;

/** What a move did, as scenes in time. The sounds keep to the same times, also where nothing moves. */
export function timeline(happened: Happening[]): Scene[] {
  const list: Scene[] = [];
  let at = 0;
  const add = (scene: Scene): void => {
    list.push(scene);
    at += scene.ms;
  };
  const find = <T extends Happening['t']>(t: T): Extract<Happening, { t: T }>[] =>
    happened.filter((h): h is Extract<Happening, { t: T }> => h.t === t);
  if (!happened.length) return list;
  for (const { seat, deck, slot, row, col, up } of find('take'))
    add({ t: 'card', at, ms: MS.card, seat, deck, slot, row, col, up });
  const gains: Gain[] = [
    ...find('gain'),
    // The keys left on cards go home when all turns are played.
    ...find('keys').map(({ seat, from }): Gain => ({ t: 'gain', seat, gold: 0, keys: from.length, whose: seat, from })),
  ];
  if (gains.length) add({ t: 'gains', at, ms: MS.gains, gains });
  for (const { to } of find('messenger')) add({ t: 'messenger', at, ms: MS.messenger, to });
  add({ t: 'rows', at, ms: MS.rows });
  return list;
}

/** Whether the player has asked for less motion. */
const still = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What is to be seen of a move, in order; nothing with reduced motion. */
export const scenes = (happened: Happening[]): Scene[] => (still() ? [] : timeline(happened));

/** Whether anything can move now: the browser animates, and somebody can see it. */
const seen = (): boolean =>
  typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function' && !document.hidden;

/** The two rows as they stood before a move, with a gap where the card lay that it took. */
export interface Stand {
  rows: View['rows'];
  messenger: Deck;
  gone: CardId | null;
}

/**
 * The rows of `before`, for as long as the motion has not come to them. Null when `view` does not follow
 * from it step by step: a view between the two was missed, and what moved is not known.
 */
export function standing(before: View, view: View): Stand | null {
  if (!view.happened.length) return null;
  const now = { castle: [...before.rows.castle.cards], village: [...before.rows.village.cards] };
  let { messenger } = before,
    gone: CardId | null = null;
  for (const h of view.happened) {
    if (h.t === 'take') gone = now[h.deck][h.slot] ?? null;
    if (h.t === 'take' || h.t === 'discard') now[h.deck].splice(h.slot, 1);
    if (h.t === 'fill') now[h.deck].splice(h.slot, 0, h.card);
    if (h.t === 'closed') now[h.deck] = [];
    if (h.t === 'messenger') messenger = h.to;
  }
  const known =
    messenger === view.messenger &&
    same(now.castle, view.rows.castle.cards) &&
    same(now.village, view.rows.village.cards);
  return known ? { rows: before.rows, messenger: before.messenger, gone } : null;
}

/* ---------- on the page ---------- */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const middle = ({ x, y, w, h }: Box): [x: number, y: number] => [x + w / 2, y + h / 2];
const moved = (dx: number, dy: number, scale = 1): string => `translate(${dx}px, ${dy}px) scale(${scale})`;

/** A card as it lay in the rows. */
interface Lay {
  el: HTMLElement;
  box: Box;
}

/** A number that counts: its element, what it was and what it is. */
interface Counting {
  el: HTMLElement;
  from: number;
  to: number;
}
/** Writes into the text React put there; the last number written is always the view's own. */
function write(el: HTMLElement, n: number): void {
  const text = el.firstChild;
  if (text?.nodeType === Node.TEXT_NODE) text.nodeValue = String(n);
}

/** What the rows are made of, each by a name that it keeps when it is drawn anew. */
const PARTS = ['card', 'pile', 'head'] as const;

/**
 * The motion of one table. `page` is the table, `layer` an empty box over it in which the copies fly.
 * It finds its way by the classes and the `data-` names that Castle, Rivals and Rows put on their parts.
 */
class TableMotion {
  private running: Animation[] = [];
  private copies: HTMLElement[] = [];
  private counting: Counting[] = [];
  private timers: ReturnType<typeof setTimeout>[] = [];
  private frame = 0;
  /** The cards of the rows as they lay when they were last drawn: when one is gone, its copy still flies from there. */
  private lay = new Map<number, Lay>();
  /** The rows move just now. A box measured meanwhile is where its card is shown, and not where it lies. */
  private sliding = false;
  /** The rows on the page are still those from before the view, and `behind` were so when this one came. */
  private stands = false;
  private behind = false;
  /** Where the parts of the rows are on the screen, just before the rows are drawn anew. */
  private marks: Map<string, Box> | null = null;
  /** The card of the rows that last had the keyboard. On a small phone it is another button once its row opens or folds. */
  private focused: HTMLElement | null = null;
  private view: View | null = null;

  constructor(
    private page: HTMLElement,
    private layer: HTMLElement,
  ) {
    page.addEventListener('focusin', this.onFocus);
  }

  /** The table is gone, or is another one. */
  close(): void {
    this.stop();
    this.page.removeEventListener('focusin', this.onFocus);
  }
  private onFocus = ({ target }: Event): void => {
    this.focused = target instanceof HTMLElement ? target.closest<HTMLElement>('.ct-rows [data-card]') : null;
  };
  /** The keyboard stays on its card when that has become another button. */
  private refocus(): void {
    const { focused } = this;
    if (!focused || focused.isConnected || document.activeElement !== document.body) return;
    this.$(`.ct-rows [data-card="${focused.dataset.card}"]`)?.focus({ preventScroll: true });
  }

  /** Everything stands where the page has it, and says what the page says. */
  stop(): void {
    this.clear();
    for (const timer of this.timers) clearTimeout(timer);
    cancelAnimationFrame(this.frame);
    for (const { el } of this.counting) write(el, Number(el.dataset.n));
    this.timers = [];
    this.counting = [];
    this.marks = null;
  }

  private clear(): void {
    for (const animation of this.running) animation.cancel();
    for (const copy of this.copies) copy.remove();
    this.running = [];
    this.copies = [];
    this.sliding = false;
  }

  /**
   * The page has been drawn, and shows `view`. A new one ends what the last one started, and moves by itself
   * when it has a `stand`; `onRows` is called when that has had its time. Once it is gone, the rows move.
   */
  drawn(view: View, before: View | null, stand: Stand | null, onRows: () => void): void {
    const { stands } = this;
    this.stands = stand !== null;
    this.refocus();
    if (view !== this.view) {
      this.view = view;
      this.behind = stands;
      const { lay } = this;
      this.stop();
      this.remember();
      if (before && stand) this.play(before, view, lay.get(stand.gone ?? -1), onRows);
    } else if (this.marks && !stand) this.rows();
    else if (!this.sliding) this.remember();
  }

  /** Where the rows' cards lie, for a view to come. Nothing moves them now. */
  private remember(): void {
    this.lay = new Map();
    for (const el of this.page.querySelectorAll<HTMLElement>('.ct-rows [data-card]')) {
      const box = this.box(el);
      if (box) this.lay.set(Number(el.dataset.card), { el, box });
    }
  }

  private play(before: View, view: View, gone: Lay | undefined, onRows: () => void): void {
    const list = scenes(view.happened),
      // All that is measured is measured before any of it is changed: the browser lays the page out once.
      starts = list.map((scene) => {
        if (scene.t === 'card') return this.card(scene, view, gone);
        if (scene.t === 'gains') return this.gains(scene, before, view);
        return scene.t === 'messenger' ? this.walk(scene) : undefined;
      });
    this.count(before, view);
    for (const start of starts) start?.();
    for (const scene of list) {
      if (scene.t !== 'rows') continue;
      const start = (): void => {
        this.mark();
        this.countUp(scene.ms);
        onRows();
      };
      this.timers.push(
        setTimeout(start, scene.at),
        setTimeout(
          () => {
            this.stop();
            this.remember();
          },
          scene.at + scene.ms + SPARE,
        ),
      );
    }
  }

  private $(selector: string): HTMLElement | null {
    return this.page.querySelector<HTMLElement>(selector);
  }

  /** Relative to the table, whose size does not change while something flies. */
  private box(el: Element | null): Box | null {
    if (!el) return null;
    const { left, top, width, height } = el.getBoundingClientRect(),
      page = this.page.getBoundingClientRect();
    return width === 0 ? null : { x: left - page.left, y: top - page.top, w: width, h: height };
  }

  private animate(el: Element, frames: Keyframe[], timing: KeyframeAnimationOptions): void {
    this.running.push(el.animate(frames, { easing: EASE, ...timing }));
  }

  /** A card in a castle, yours or a small one of another player. */
  private placed(view: View, seat: number, at: number): HTMLElement | null {
    return this.$(seat === view.you ? `.ct-castle [data-at="${at}"]` : `[data-seat="${seat}"] [data-at="${at}"]`);
  }

  /** What a player holds, by its class: `ct-gold`, `ct-keys`. */
  private held(view: View, seat: number, what: 'gold' | 'keys'): string {
    return `${seat === view.you ? '.ct-held' : `[data-seat="${seat}"]`} .ct-${what}`;
  }

  /** A copy that flies from `from` to `to`, and is gone when it has landed. */
  private fly(copy: HTMLElement, from: Box, to: Box, size: number, scene: Scene, turning?: HTMLElement): void {
    const { at, ms } = scene,
      [fx, fy] = middle(from),
      [tx, ty] = middle(to),
      dx = fx - tx,
      dy = fy - ty,
      ends = to.w / size,
      flight = document.createElement('div');
    flight.className = 'ct-flight';
    flight.style.width = `${from.w}px`;
    flight.style.height = `${from.h}px`;
    flight.style.left = `${tx - from.w / 2}px`;
    flight.style.top = `${ty - from.h / 2}px`;
    flight.append(copy);
    this.layer.append(flight);
    this.copies.push(flight);
    this.animate(
      flight,
      [
        // What a card earns comes out of it, and is not there before.
        ...(scene.t === 'gains'
          ? [
              { transform: moved(dx, dy, from.w / size), opacity: 0 },
              { opacity: 1, offset: 0.1 },
            ]
          : [{ transform: moved(dx, dy, from.w / size), opacity: 1 }]),
        // It is lifted a little on its way, and gives way to what it lands as.
        { transform: moved(dx * 0.45, dy * 0.45 - 14, (from.w / size + ends) / 2 + 0.05), opacity: 1, offset: 0.3 },
        { opacity: 1, offset: 0.8 },
        { transform: moved(0, 0, ends), opacity: 0 },
      ],
      { delay: at, duration: ms, fill: 'both' },
    );
    if (!turning) return;
    // Half way it turns over.
    flight.append(turning);
    this.animate(
      copy,
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)', offset: 0.25 }, { transform: 'scaleX(0)' }],
      {
        delay: at,
        duration: ms,
        fill: 'both',
        easing: 'linear',
      },
    );
    this.animate(
      turning,
      [
        { transform: 'scaleX(0)' },
        { transform: 'scaleX(0)', offset: 0.25 },
        { transform: 'scaleX(1)', offset: 0.5 },
        { transform: 'scaleX(1)' },
      ],
      { delay: at, duration: ms, fill: 'both', easing: 'linear' },
    );
  }

  /** Where a card that has just left the rows lay in them. `from` its box when it was last drawn. */
  private origin(from: Box): Box {
    // When a view follows so fast that the rows of the last one were never drawn, it lay there only by the
    // rules. The gap it leaves is in that place.
    const gap = this.behind ? this.box(this.$('.ct-rows [data-gap]')) : null;
    if (!gap) return from;
    const [x, y] = middle(gap);
    return { ...from, x: x - from.w / 2, y: y - from.h / 2 };
  }

  private card(scene: Extract<Scene, { t: 'card' }>, view: View, lay: Lay | undefined): (() => void) | undefined {
    const at = view.seats[scene.seat]?.castle.findIndex((c) => c.row === scene.row && c.col === scene.col) ?? -1,
      lands = this.placed(view, scene.seat, at),
      // Four players on a phone have no castle to show: the card goes to the player.
      to = this.box(lands ?? this.$(`[data-seat="${scene.seat}"] .ct-dot`));
    if (!lay || !to) return;
    const from = this.origin(lay.box);
    return () => {
      const copy = lay.el.cloneNode(true) as HTMLElement;
      copy.classList.remove('ct-picked');
      // It is no card of the rows any more: neither a press nor the keyboard finds it.
      copy.removeAttribute('data-card');
      for (const el of copy.querySelectorAll('.ca-picked, .ca-dim')) el.classList.remove('ca-picked', 'ca-dim');
      const back = scene.up ? null : this.back(from.w);
      this.fly(copy, from, to, from.w, scene, back ?? undefined);
      if (lands)
        this.animate(lands, [{ opacity: 0 }, { opacity: 0, offset: 0.8 }, { opacity: 1 }], {
          delay: scene.at,
          duration: scene.ms,
          easing: 'linear',
        });
    };
  }

  /** The back of a card, this wide, as it lies in a castle. Every pile shows some, until it is used up: they
      have their deck's colour and a sash besides. */
  private back(width: number): HTMLElement | null {
    const back = this.$('.ct-backs .ca-down, .ct-castle .ca-down')?.cloneNode(true);
    if (!(back instanceof HTMLElement)) return null;
    back.classList.remove('ca-pile', 'ca-castle', 'ca-village');
    back.querySelector('.ca-sash')?.remove();
    back.style.setProperty('--w', `${width}px`);
    return back;
  }

  /** One coin and one key from every card that earned some. Where none did, the card just placed is it, or the
      one whose padlock was used. */
  private gains(scene: Extract<Scene, { t: 'gains' }>, before: View, view: View): () => void {
    const flights: [sign: HTMLElement, from: Box, to: Box][] = [];
    const last = (seat: number): number => {
      const castle = view.seats[seat]?.castle ?? [],
        { choice } = before,
        used = view.happened.find((h) => h.t === 'unlock');
      if (used?.t === 'unlock' && used.seat === seat) return used.beside ?? used.at;
      return choice?.seat === seat ? castle.findIndex((c) => c.card === choice.card) : castle.length - 1;
    };
    for (const { seat, gold, keys, whose, from } of scene.gains)
      for (const what of [gold ? 'gold' : null, keys ? 'keys' : null] as const) {
        const sign = what && this.$(`${this.held(view, seat, what)} :is(.ca-coin, .ca-key)`),
          to = this.box(sign);
        if (!sign || !to) continue;
        for (const at of from.length ? from : [last(whose)]) {
          const box = this.box(this.placed(view, whose, at));
          if (!box) continue;
          const [x, y] = middle(box),
            w = to.w * 1.5,
            h = to.h * 1.5,
            // Gold and a key from one card start next to each other.
            aside = gold && keys ? (what === 'gold' ? -w / 2 : w / 2) : 0;
          flights.push([sign, { x: x - w / 2 + aside, y: y - h / 2, w, h }, to]);
        }
      }
    return () => {
      for (const [sign, from, to] of flights) this.fly(sign.cloneNode(true) as HTMLElement, from, to, from.w, scene);
    };
  }

  /** The Messenger walks over to the other row, and stays there until it comes to him. */
  private walk({ at, ms }: Scene): (() => void) | undefined {
    const he = this.$('.ct-near .ct-messenger'),
      from = this.box(he),
      to = this.box(this.$('.ct-far :is(.ct-vacant, .ct-pile)') ?? this.$('.ct-far-line > .go-icon'));
    if (!he || !from || !to) return;
    const [fx, fy] = middle(from),
      [tx, ty] = middle(to),
      step = (share: number, up: number): Keyframe => ({
        transform: moved((tx - fx) * share, (ty - fy) * share - up),
      });
    return () =>
      this.animate(he, [step(0, 0), step(0.25, 5), step(0.5, 0), step(0.75, 5), step(1, 0)], {
        delay: at,
        duration: ms,
        fill: 'forwards',
        easing: 'ease-in-out',
      });
  }

  /** The parts of the rows, by name. */
  private *parts(): Generator<[name: string, el: HTMLElement]> {
    for (const part of PARTS)
      for (const el of this.page.querySelectorAll<HTMLElement>(`.ct-rows [data-${part}]`))
        yield [`${part} ${el.dataset[part] ?? ''}`, el];
    // There is one of each, whichever row they are at.
    for (const name of ['messenger', 'lit']) {
      const el = this.$(`.ct-${name}`);
      if (el) yield [name, el];
    }
  }

  private mark(): void {
    this.marks = new Map();
    for (const [name, el] of this.parts()) {
      const box = this.box(el);
      if (box) this.marks.set(name, box);
    }
  }

  /** The rows are drawn as they are now: every part comes from where it was, and a new card from its pile. */
  private rows(): void {
    const { marks } = this;
    this.marks = null;
    if (!marks) return;
    const timing = { duration: MS.rows };
    // What flew has landed. The Messenger is drawn where he went.
    this.clear();
    // Before any of them moves: where they lie, for the view that comes next.
    this.remember();
    this.sliding = true;
    const all = [...this.parts()].map(([name, el]) => ({ el, was: marks.get(name), now: this.box(el), name }));
    for (const { el, was, now, name } of all) {
      if (!now) continue;
      if (!was) {
        const pile = name.startsWith('card')
          ? this.box(el.closest('.ct-line')?.querySelector('.ct-backs') ?? null)
          : null;
        if (!pile) this.animate(el, [{ opacity: 0 }, { opacity: 1 }], timing);
        else {
          const [px, py] = middle(pile),
            [nx, ny] = middle(now);
          this.animate(
            el,
            [
              { transform: moved(px - nx, py - ny, pile.w / now.w), opacity: 0 },
              { opacity: 1, offset: 0.4 },
              { transform: 'none', opacity: 1 },
            ],
            timing,
          );
        }
        continue;
      }
      // A line on a small phone and a card are nothing alike: there it only comes into view.
      if (Math.abs(was.h / was.w - now.h / now.w) > 0.2) {
        this.animate(el, [{ opacity: 0 }, { opacity: 1 }], timing);
        continue;
      }
      const [wx, wy] = middle(was),
        [nx, ny] = middle(now);
      if (Math.abs(wx - nx) < 1 && Math.abs(wy - ny) < 1) continue;
      this.animate(el, [{ transform: moved(wx - nx, wy - ny, was.w / now.w) }, { transform: 'none' }], timing);
    }
  }

  /** Points, gold and keys that change keep their old number until they count. */
  private count(before: View, view: View): void {
    const add = (selector: string, from: number | undefined, to: number | undefined): void => {
      const el = this.$(`${selector} [data-n]`);
      if (!el || from === undefined || to === undefined || from === to) return;
      this.counting.push({ el, from, to });
      write(el, from);
    };
    view.seats.forEach((now, seat) => {
      const was = before.seats[seat];
      add(this.held(view, seat, 'gold'), was?.gold, now.gold);
      add(this.held(view, seat, 'keys'), was?.keys, now.keys);
    });
    add('.ct-points', before.mine.points, view.mine.points);
  }

  private countUp(ms: number): void {
    if (!this.counting.length) return;
    const began = performance.now(),
      draw = (): void => {
        const part = Math.min(1, (performance.now() - began) / ms);
        for (const { el, from, to } of this.counting) {
          const n = String(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
          if (el.textContent !== n) write(el, Number(n));
        }
        if (part < 1) this.frame = requestAnimationFrame(draw);
      };
    this.frame = requestAnimationFrame(draw);
  }
}

export interface Motion {
  /** The table, and the empty box over it. */
  page: RefObject<HTMLDivElement | null>;
  layer: RefObject<HTMLDivElement | null>;
  /** The rows as they are to be drawn for now; null once they are the view's own. */
  stand: Stand | null;
  /** Show everything as it is. */
  end: () => void;
}

/** The motion of the table that shows `view`. */
export function useMotion(view: View): Motion {
  const page = useRef<HTMLDivElement>(null),
    layer = useRef<HTMLDivElement>(null),
    table = useRef<TableMotion>(null);
  const [kept, setKept] = useState<{ view: View; before: View | null; stand: Stand | null }>({
    view,
    before: null,
    stand: null,
  });
  let now = kept;
  if (kept.view !== view) {
    const moves = seen() && scenes(view.happened).length > 0;
    now = { view, before: kept.view, stand: moves ? standing(kept.view, view) : null };
    setKept(now);
  }
  const { before, stand } = now;
  const [end] = useState(() => (): void => {
    table.current?.stop();
    setKept((was) => (was.stand ? { ...was, stand: null } : was));
  });

  useLayoutEffect(() => {
    if (page.current && layer.current) table.current = new TableMotion(page.current, layer.current);
    const hide = (): void => {
      if (document.hidden) end();
    };
    document.addEventListener('visibilitychange', hide);
    // Whatever flies was measured in the window as it was.
    window.addEventListener('resize', end);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('resize', end);
      table.current?.close();
    };
  }, [end]);
  // Each time the page is drawn: a pick, too, can move the cards that the next view flies.
  useLayoutEffect(() => {
    table.current?.drawn(view, before, stand, () =>
      setKept((was) => (was.view === view ? { ...was, stand: null } : was)),
    );
  });
  return { page, layer, stand, end };
}
