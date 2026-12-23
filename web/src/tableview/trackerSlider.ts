/* The slider of the physical scoresheet: one in the card of the pirate that was picked, for the bid
   while the bids are called and for the tricks won while they are counted. The same rail, the same
   keys and the same drag in both. It is the shared slider (slider.ts), driven on the elements as
   they are, without a redraw, so the range and the pointer capture stay mounted while a value
   changes. */
import { Sound } from '../sound/sound';
import { reduced } from './dom';
import { driveSlider, paintSlider, placeThumb } from './slider';
import { ui } from './state';
import { Tracker, bidFooter, trkNow, trkRound, wonFooter, wonPool, wonPreview } from './tracker';

/** The elements of one pirate's card that the slider reads and writes. */
interface Parts {
  button: HTMLElement;
  card: HTMLElement;
  panel: HTMLElement;
  slider: HTMLElement;
  input: HTMLInputElement;
  value: HTMLElement;
}

function partsOf(button: HTMLElement): Parts | null {
  const card = button.closest<HTMLElement>('.bid-card');
  const panel = card?.querySelector<HTMLElement>('.bid-panel');
  const slider = panel?.querySelector<HTMLElement>('.bid-slider');
  const input = slider?.querySelector('input');
  const value = card?.querySelector<HTMLElement>('.bid-value');
  return card && panel && slider && input && value ? { button, card, panel, slider, input, value } : null;
}

function close(button: HTMLElement): void {
  button.setAttribute('aria-expanded', 'false');
  const panel = button.closest('.bid-card')?.querySelector<HTMLElement>('.bid-panel');
  if (panel) {
    panel.inert = true;
    panel.setAttribute('aria-hidden', 'true');
  }
}

/**
 * Open the slider of the card the button is on and close the one that was open: the panels slide,
 * one shut and one open. A press on the open card's own button only closes it. Returns whether
 * the card is open now.
 */
function toggle({ button, card, panel, input }: Parts): boolean {
  const previous = document.querySelector<HTMLElement>('.bid-toggle[aria-expanded="true"]');
  if (previous) close(previous);
  if (previous === button) {
    button.focus({ preventScroll: true });
    return false;
  }
  card.closest('#app')?.removeAttribute('data-enter');
  panel.removeAttribute('aria-hidden');
  panel.inert = false;
  button.setAttribute('aria-expanded', 'true');
  input.focus({ preventScroll: true });
  const reveal = () => {
    if (card.isConnected && !panel.inert)
      card.scrollIntoView?.({ block: 'nearest', behavior: reduced() ? 'instant' : 'smooth' });
  };
  if (reduced()) reveal();
  else
    panel.ontransitionend = (e) => {
      if (e.propertyName === 'grid-template-rows') reveal();
    };
  return true;
}

/** What a slider is for: the number it holds, and what else on the page says that number. */
interface Value {
  max: number;
  /** The number that is saved, or null while none has been entered. */
  saved: () => number | null;
  /** Save a number that was chosen. */
  commit: (n: number) => void;
  /** Say `n` wherever the page says this number, saved or not: the slider is being moved. */
  show: (n: number | null) => void;
  /** Escape was pressed: the card was closed, and the keyboard is back on its button. */
  closed?: () => void;
}

/** Wire the keys, the taps and the drag of an open slider to what it is for. */
function drive({ button, panel, slider, input }: Parts, { max, saved, commit, show, closed }: Value): void {
  // The thumb tracks a continuous position. Only the preview and the saved number are integers.
  let displayed = saved();
  const paint = (n: number | null, at = n ?? 0) => {
    placeThumb(slider, at, max);
    if (displayed === n) return;
    displayed = n;
    input.value = String(n ?? 0);
    input.setAttribute('aria-valuetext', String(n ?? 'Not entered'));
    slider.dataset.empty = String(n == null);
    paintSlider(slider, n, slider.dataset.hint);
    show(n);
    if (n != null) Sound.play('bidTick', n);
  };
  const set = (n: number) => {
    if (panel.inert || !slider.isConnected || !Number.isInteger(n) || n < 0 || n > max) return;
    paint(n);
    if (saved() === n) return;
    commit(n);
    Tracker.save();
    syncDisplay();
  };
  input.oninput = () => set(input.valueAsNumber);
  input.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    cancel();
    const current = saved() ?? 0;
    if (e.key === 'Escape') {
      close(button);
      button.focus({ preventScroll: true });
      closed?.();
    } else if (e.key === 'Home' || e.key === '0') set(0);
    else if (e.key === 'End') set(max);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') set(Math.max(current - 1, 0));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') set(Math.min(current + 1, max));
    else if (e.key === 'Enter' || e.key === ' ') set(current);
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= max) set(Number(e.key));
    else return;
    e.preventDefault();
  };

  const cancel = driveSlider(slider, input, {
    max,
    step: 1,
    usable: () => !panel.inert,
    move: paint,
    drop: set,
    undo: () => paint(saved()),
  });
}

/** Keep the range and pointer capture mounted as the scorekeeper changes a bid. */
export function toggleBid(button: HTMLElement, seat: number): void {
  const parts = partsOf(button);
  const footer = document.querySelector<HTMLElement>('.bid-footer > div');
  if (!parts || !footer || !toggle(parts)) return;
  const t = trkNow(),
    round = trkRound(t);
  drive(parts, {
    max: round.cards,
    saved: () => round.bids[seat],
    commit: (n) => {
      round.bids[seat] = n;
    },
    show: (n) => {
      button.setAttribute('aria-label', `Bid for ${t.seats[seat].name}, ${n ?? 'not entered'}`);
      parts.value.textContent = String(n ?? '–');
      footer.innerHTML = bidFooter(t, round.bids.with(seat, n));
    },
  });
}

/**
 * The tricks one pirate won. While the slider moves, the card's verdict, the pool and the foot of
 * the screen say what the round would come to with that number; nothing is saved until it is let
 * go. Only this pirate's count changes: the pool reports what is left or too many, it sets nothing.
 */
function driveWon(parts: Parts, seat: number): void {
  const t = trkNow(),
    round = trkRound(t);
  const { button, card, value } = parts;
  drive(parts, {
    max: round.cards,
    saved: () => round.tricks[seat],
    commit: (n) => {
      round.tricks[seat] = n;
    },
    show: (n) => {
      const tricks = round.tricks.with(seat, n);
      button.setAttribute('aria-label', `Tricks won by ${t.seats[seat].name}, ${n ?? 'not entered'}`);
      value.textContent = String(n ?? '–');
      const pool = document.getElementById('won-pool'),
        footer = document.querySelector<HTMLElement>('.won-footer > div');
      // Every pirate's verdict, not this one's alone: a Loot alliance pays both only if both made it.
      card.parentElement?.querySelectorAll('.won-card .won-preview').forEach((preview, i) => {
        preview.outerHTML = wonPreview(t, i, tricks);
      });
      if (pool) pool.innerHTML = wonPool(t, tricks);
      if (footer) footer.innerHTML = wonFooter(t, tricks);
    },
    closed: () => {
      ui.pick = null;
    },
  });
}

/** Pick the pirate whose tricks are counted, or put the open slider away. */
export function toggleWon(button: HTMLElement, seat: number): void {
  const parts = partsOf(button);
  if (!parts) return;
  const open = toggle(parts);
  ui.pick = open ? seat : null;
  if (open) driveWon(parts, seat);
}

/**
 * After a redraw of the count (a sheet opened or closed, a bid was corrected): the slider that was
 * open is drawn open, and is wired again. Nothing moves and the keyboard stays where it is.
 */
import { syncDisplay } from './DisplayDialog';
export function mountWon(): void {
  if (ui.pick == null) return;
  const button = document.querySelector<HTMLElement>('.won-toggle[aria-expanded="true"]');
  const parts = button && partsOf(button);
  if (parts) driveWon(parts, ui.pick);
}
