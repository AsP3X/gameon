/* The one slider of GameOn: a bid on the table, a bid and the tricks won on the scoresheet, the
   volume, and the players of an Ocho table. It is drawn by `.bidslider` in tavern.css, from the
   markup below, and placed by two custom properties on its root: `--v`, where the thumb is, of
   `--max`. `--v` is a fraction while the thumb is dragged and a stop when it rests.

   The bid on the table is its own ARIA slider and is driven in events.ts, because the table is
   redrawn under the finger. Every other one holds a native range, unseen, for the keyboard and for
   screen readers, and takes the pointer through driveSlider(). */
import { clamp } from '../game/util';
import { $, $$ } from './dom';

/** Every whole number from 0 to `max`: the stops of a slider that counts. */
export const upTo = (max: number): number[] => Array.from({ length: max + 1 }, (_, n) => n);

/** The `style` attribute that puts the thumb at `at`. */
export const sliderStyle = (at: number, max: number): string => `--v:${at};--max:${max}`;

/** What is inside a slider: the value over the thumb (or `hint` before there is one), the rail, the stops. */
export function sliderFace(value: number | null, stops: number[], hint = ''): string {
  const marks = stops.map((n) => `<span class="${n === value ? 'on' : ''}" style="--i:${n}">${n}</span>`).join('');
  return `<span class="bid-out num" aria-hidden="true">${value ?? hint}</span>
        <span class="bid-track"><i class="bid-fill"></i><i class="bid-thumb"></i></span>
        <span class="bid-stops" aria-hidden="true">${marks}</span>`;
}

/** Put the thumb at `at`, which is between two stops while it is dragged. */
export function placeThumb(root: HTMLElement, at: number, max: number): void {
  root.setAttribute('style', sliderStyle(at, max));
}

/** Say `value` over the thumb and on the stops, in place. */
export function paintSlider(root: HTMLElement, value: number | null, hint = ''): void {
  const out = $('.bid-out', root),
    said = String(value ?? hint);
  root.classList.toggle('set', value != null);
  if (out) out.textContent = said;
  $$('.bid-stops > *', root).forEach((stop) => stop.classList.toggle('on', value != null && stop.textContent === said));
}

/** Where on the slider `x` is, from 0 to `max`. The middle of the thumb stops half its width short of either end. */
export function thumbAt(root: HTMLElement, x: number, max: number): number {
  const box = $('.bid-track', root)?.getBoundingClientRect(),
    thumb = $('.bid-thumb', root)?.offsetWidth ?? 0;
  if (!box) return 0;
  const at = ((x - box.left - thumb / 2) / Math.max(1, box.width - thumb)) * max;
  return Math.round(clamp(at, 0, max) * 1e4) / 1e4;
}

/** What a slider with a native range in it is for. */
export interface SliderUse {
  max: number;
  step: number;
  usable: () => boolean;
  /** The thumb is dragged: it is at `at`, and `n` is the nearest stop. */
  move: (n: number, at: number) => void;
  /** Let go, or tapped, at `n`. */
  drop: (n: number) => void;
  /** The drag was taken away: put back what was there before it. */
  undo: () => void;
}

/**
 * Take the pointer on a slider. A tap counts when it is lifted. A drag starts once it has gone
 * sideways, so a swipe up or down the page stays the browser's and enters nothing. Returns what
 * ends a drag that is under way as if it had been taken away.
 */
export function driveSlider(root: HTMLElement, input: HTMLInputElement, use: SliderUse): () => void {
  const { max, step } = use;
  let drag: { id: number; x: number; y: number; active: boolean } | undefined;
  const near = (at: number): number => Math.min(max, Math.round(at / step) * step);
  const cancel = (): void => {
    if (!drag) return;
    drag = undefined;
    root.classList.remove('dragging');
    use.undo();
  };
  input.onblur = cancel;
  root.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary || drag || !use.usable()) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
    root.setPointerCapture(e.pointerId);
  };
  root.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    if (!drag.active) {
      const dx = Math.abs(e.clientX - drag.x),
        dy = Math.abs(e.clientY - drag.y);
      if (Math.max(dx, dy) < 5) return;
      if (dy >= dx) {
        cancel();
        return;
      }
      drag.active = true;
      root.classList.add('dragging');
    }
    const at = thumbAt(root, e.clientX, max);
    use.move(near(at), at);
  };
  // After a sideways drag Edge drops the click of the next tap, unless the drag's touch moves are taken.
  // Only those are: a swipe up or down and a pinch stay the browser's. As a property on the element
  // it is not passive, and wiring the slider again replaces it.
  root.ontouchmove = (e) => {
    if (drag?.active && e.cancelable) e.preventDefault();
  };
  root.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    const select = drag.active || Math.abs(e.clientY - drag.y) < 8;
    drag = undefined;
    root.classList.remove('dragging');
    if (select) use.drop(near(thumbAt(root, e.clientX, max)));
  };
  root.onlostpointercapture = root.onpointercancel = cancel;
  return cancel;
}
