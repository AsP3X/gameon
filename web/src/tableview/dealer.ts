import { Sound } from '../sound/sound';
import { esc, reduced } from './dom';
import { COLORS } from './state';
import type { TrackerState } from './state';

/** Reject the short tail so even a table of three, five, six or seven has equal chances. */
export function drawDealer(count: number): number {
  if (!Number.isInteger(count) || count < 2 || count > 8) throw new RangeError('Expected 2–8 players');
  const limit = 256 - (256 % count);
  const byte = new Uint8Array(1);
  do {
    crypto.getRandomValues(byte);
  } while (byte[0] >= limit);
  return byte[0] % count;
}

/** Older physical scoresheets did not record the original dealer. Start them at seat one. */
export function dealerAt(t: TrackerState, round = t.edit ?? t.cur): number {
  const first = t.firstDealer ?? 0;
  return ((Number.isInteger(first) && first >= 0 && first < t.seats.length ? first : 0) + round) % t.seats.length;
}

/** Keep the marker beside the name even when the player's name needs truncation. */
export function trackedName(t: TrackerState, i: number): string {
  const name = esc(t.seats[i].name);
  if (dealerAt(t) !== i) return name;
  return `<span class="tk-name">${name}</span><span class="tk-dealer" role="img" tabindex="-1" aria-label="Dealer · ${name} · Seat ${i + 1}" title="Dealer">D</span>`;
}

let stop: (() => void) | undefined;
export function stopDealerDraw(): void {
  stop?.();
}

/** This presentation never owns the result. The sheet has already been saved by the time it runs. */
export function showDealerDraw(t: TrackerState): void {
  stopDealerDraw();
  const seat = dealerAt(t),
    winner = t.seats[seat];
  const focusDealer = () => document.querySelector<HTMLElement>('.tk-dealer')?.focus({ preventScroll: true });
  const dialog = document.createElement('dialog');
  if (typeof dialog.showModal !== 'function') return;
  Sound.unlock();
  const life = new AbortController(),
    roll = new AbortController();
  let frame = 0,
    timer = 0;
  const close = (focus: boolean) => {
    if (life.signal.aborted) return;
    life.abort();
    roll.abort();
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    if (dialog.open) dialog.close();
    dialog.remove();
    stop = undefined;
    if (focus) focusDealer();
  };
  stop = () => close(false);
  const { signal } = life;
  const target = 26;
  const cards = Array.from({ length: target + 7 }, (_, index) => {
    const i = (((seat + index - target) % t.seats.length) + t.seats.length) % t.seats.length;
    const player = t.seats[i];
    const color = COLORS[i % COLORS.length];
    return {
      color,
      html: `<div class="draw-slot${index === target ? ' draw-winner' : ''}" style="--seat:${color};--letter:${color === '#2b70c9' ? 'var(--white)' : 'var(--night)'}"><div class="draw-card"><small>Seat ${i + 1}</small><b>${esc(Array.from(player.name)[0]?.toUpperCase() ?? '?')}</b><strong>${esc(player.name)}</strong></div></div>`,
    };
  });
  dialog.className = 'dealer-draw';
  dialog.setAttribute('aria-labelledby', 'draw-title');
  dialog.innerHTML = `<div class="draw-stage"><div class="draw-brand">Skull King <span>·</span> Round 1</div>
    <h1 id="draw-title">Who deals first?</h1>
    <div class="draw-window" aria-hidden="true"><div class="draw-reel">${cards.map((c) => c.html).join('')}</div></div>
    <p role="status">Choosing from ${t.seats.length} players</p>
    <button type="button" autofocus>Skip shuffle</button></div>`;
  const reel = dialog.querySelector<HTMLElement>('.draw-reel');
  const button = dialog.querySelector('button');
  const heading = dialog.querySelector('h1');
  const status = dialog.querySelector('p');
  if (!reel || !button || !heading || !status) return close(true);
  const paint = (position: number) => {
    reel.style.transform = `translate3d(${-100 * position}%,0,0)`;
    const i = Math.floor(position);
    dialog.style.setProperty(
      '--tint',
      `color-mix(in srgb, ${cards[i].color} ${(1 - position + i) * 100}%, ${cards[i + 1].color})`,
    );
  };
  const reveal = () => {
    cancelAnimationFrame(frame);
    roll.abort();
    paint(target);
    dialog.classList.add('landed');
    heading.textContent = 'First dealer';
    status.textContent = `${winner.name} deals first · Seat ${seat + 1}`;
    button.textContent = 'Start bidding';
    Sound.dealer('reveal', signal);
    timer = window.setTimeout(() => close(true), 3000);
  };
  const skip = () => (dialog.classList.contains('landed') ? close(true) : reveal());
  button.addEventListener('click', skip, { signal });
  dialog.addEventListener(
    'cancel',
    (e) => {
      e.preventDefault();
      skip();
    },
    { signal },
  );
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) close(false);
    },
    { signal },
  );
  window.addEventListener('pagehide', () => close(false), { signal });
  // Reduced motion goes straight to the named dealer on the player row.
  if (reduced()) {
    focusDealer();
    Sound.dealer('reveal', signal);
    timer = window.setTimeout(() => close(false), 1500);
    return;
  }
  paint(3);
  document.body.append(dialog);
  dialog.showModal();
  Sound.dealer('shuffle', roll.signal);
  const start = performance.now();
  const spin = (now: number) => {
    const elapsed = Math.max(0, (now - start) / 4000);
    if (elapsed >= 1) {
      reveal();
      return;
    }
    paint(target - (target - 3) * (1 - elapsed) ** 2.2);
    frame = requestAnimationFrame(spin);
  };
  frame = requestAnimationFrame(spin);
}
