import { clamp } from '../game/util';
import { Sound } from '../sound/sound';
import { reduced } from './dom';
import { Tracker, bidFooter, trkNow, trkRound } from './tracker';

function close(button: HTMLElement): void {
  button.setAttribute('aria-expanded', 'false');
  const panel = button.closest('.bid-card')?.querySelector<HTMLElement>('.bid-panel');
  if (panel) {
    panel.inert = true;
    panel.setAttribute('aria-hidden', 'true');
  }
}

/** Keep the range and pointer capture mounted as the scorekeeper changes a bid. */
export function toggleBid(button: HTMLElement, seat: number): void {
  const card = button.closest<HTMLElement>('.bid-card');
  const panel = card?.querySelector<HTMLElement>('.bid-panel');
  const slider = panel?.querySelector<HTMLElement>('.bid-slider');
  const input = slider?.querySelector('input');
  const rail = slider?.querySelector<HTMLElement>('.bid-rail');
  const value = card?.querySelector<HTMLElement>('.bid-value');
  const footer = document.querySelector<HTMLElement>('.bid-footer > div');
  if (!card || !panel || !slider || !input || !rail || !value || !footer) return;
  const previous = document.querySelector<HTMLElement>('.bid-toggle[aria-expanded="true"]');
  if (previous) close(previous);
  if (previous === button) {
    button.focus({ preventScroll: true });
    return;
  }
  const t = trkNow(),
    round = trkRound(t),
    max = round.cards;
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

  const setBid = (n: number): void => {
    if (panel?.inert || !slider?.isConnected || round.bids[seat] === n) return;
    round.bids[seat] = n;
    Tracker.save();
    Sound.play('bidTick', n);
    input.value = String(n);
    input.setAttribute('aria-valuetext', String(n));
    button.setAttribute('aria-label', `Bid for ${t.seats[seat].name}, ${n}`);
    value.textContent = String(n);
    slider.dataset.empty = 'false';
    slider.style.setProperty('--progress', `${(100 * n) / max}%`);
    Array.from(rail.children).forEach((mark, i) => mark.classList.toggle('selected', n === i));
    footer.innerHTML = bidFooter(t);
  };
  input.oninput = () => setBid(input.valueAsNumber);
  input.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const current = round.bids[seat] ?? 0;
    if (e.key === 'Escape') {
      close(button);
      button.focus({ preventScroll: true });
    } else if (e.key === 'Home' || e.key === '0') setBid(0);
    else if (e.key === 'End') setBid(max);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') setBid(Math.max(current - 1, 0));
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') setBid(Math.min(current + 1, max));
    else if (e.key === 'Enter' || e.key === ' ') setBid(current);
    else if (/^[1-9]$/.test(e.key) && Number(e.key) <= max) setBid(Number(e.key));
    else return;
    e.preventDefault();
  };

  // A tap commits on release. Wait for horizontal intent before updating a drag
  // so the browser can take a vertical swipe without entering an accidental zero.
  let drag: { id: number; x: number; y: number; active: boolean } | undefined;
  const pick = (x: number) => {
    const box = rail.getBoundingClientRect();
    if (box.width > 0) setBid(clamp(Math.round(((x - box.left) * max) / box.width), 0, max));
  };
  slider.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
    slider.setPointerCapture(e.pointerId);
  };
  slider.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const dx = Math.abs(e.clientX - drag.x),
      dy = Math.abs(e.clientY - drag.y);
    if (!drag.active) {
      if (Math.max(dx, dy) < 7) return;
      if (dy >= dx) {
        drag = undefined;
        return;
      }
      drag.active = true;
    }
    pick(e.clientX);
  };
  slider.onpointerup = (e) => {
    if (drag?.id !== e.pointerId) return;
    if (drag.active || Math.abs(e.clientY - drag.y) < 8) pick(e.clientX);
    drag = undefined;
  };
  slider.onlostpointercapture = slider.onpointercancel = () => {
    drag = undefined;
  };
}
