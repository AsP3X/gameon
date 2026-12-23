/* The volume, on the shared slider (slider.ts). The native range in it stays the control: a drag sets
   it and sends its own `input` and `change`, so what the volume does (events.ts) is the same for a
   finger, the mouse and the keyboard. */
import { $ } from './dom';
import { driveSlider, paintSlider, placeThumb } from './slider';

const MAX = 100;
const STEP = 5;
/** The volumes written under the rail. */
export const VOLUME_STOPS = [0, 25, 50, 75, MAX];

/** Say the volume on its slider, and in its unit to a screen reader. */
export function showVolume(input: HTMLInputElement): void {
  const root = input.closest<HTMLElement>('.bidslider');
  input.setAttribute('aria-valuetext', `${input.value}%`);
  if (!root) return;
  paintSlider(root, Number(input.value));
  placeThumb(root, Number(input.value), MAX);
}

/** After every drawing of the sound sheet: its slider takes the pointer. */
export function mountVolume(): void {
  const input = $<HTMLInputElement>('#vol'),
    root = input?.closest<HTMLElement>('.bidslider');
  if (!input || !root) return;
  const say = (type: 'input' | 'change'): boolean => input.dispatchEvent(new Event(type, { bubbles: true }));
  const set = (n: number): void => {
    if (Number(input.value) === n) return;
    input.value = String(n);
    say('input');
  };
  /** The volume before the drag. */
  let from: number | null = null;
  driveSlider(root, input, {
    max: MAX,
    step: STEP,
    usable: () => !input.disabled,
    move: (n, at) => {
      from ??= Number(input.value);
      set(n);
      placeThumb(root, at, MAX);
    },
    drop: (n) => {
      const before = from ?? Number(input.value);
      from = null;
      set(n);
      placeThumb(root, n, MAX);
      if (n !== before) say('change');
    },
    undo: () => {
      if (from == null) return;
      const before = from;
      from = null;
      set(before);
      placeThumb(root, before, MAX);
    },
  });
}
