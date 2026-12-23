// @vitest-environment jsdom
/* The shared slider where it holds a native range: the volume of the sound sheet. The bids and the
   counts of the scoresheet are in count.test.ts, the bid on the table in tavern.test.ts, and the
   players of an Ocho table in gameon/GameOn.test.tsx. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { Sound } from '../sound/sound';
import { mountTavern } from './index';
import { sliderFace, thumbAt, upTo } from './slider';
import { prefs } from './state';

function the<T extends HTMLElement = HTMLElement>(selector: string): T {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Nothing matches ${selector}`);
  return el;
}
const click = (selector: string): void => {
  the(selector).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
};
/** The rail is laid out from x = 0 to x = 200: 10 px for each step of five. */
function pointer(type: string, x: number, y = 10): void {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y });
  the('.vol .bidslider').dispatchEvent(Object.assign(event, { pointerId: 3, isPrimary: true }));
}
const volume = () => {
  const root = the('.vol .bidslider');
  return {
    at: root.style.getPropertyValue('--v'),
    value: the<HTMLInputElement>('#vol').value,
    spoken: the('#vol').getAttribute('aria-valuetext'),
    over: the('.vol .bid-out').textContent,
    beside: the('#vol-out').textContent,
    on: Array.from(root.querySelectorAll('.bid-stops .on'), (el) => el.textContent),
    saved: prefs.volume,
  };
};

let unmount: (() => void) | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => {} });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 200, 16));
  localStorage.clear();
  prefs.volume = 0.8;
  prefs.muted = false;
  document.body.innerHTML = '<div id="app"></div><canvas id="fx" hidden></canvas>';
  unmount = mountTavern(the('#app'), the<HTMLCanvasElement>('#fx'), { greet: false });
  click('[data-act="soundSheet"]');
});
afterEach(() => {
  unmount?.();
  unmount = null;
  prefs.volume = 0.8;
  prefs.muted = false;
  Reflect.deleteProperty(Element.prototype, 'setPointerCapture');
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the volume on the shared slider', () => {
  const EIGHTY = { at: '80', value: '80', spoken: '80%', over: '80', beside: '80%', on: [], saved: 0.8 };

  it('is a native range from 0 to 100 in fives, named, with its unit', () => {
    const input = the<HTMLInputElement>('#vol');
    expect([input.type, input.min, input.max, input.step]).toEqual(['range', '0', '100', '5']);
    expect(the('label[for="vol"]').textContent).toBe('Volume');
    expect(Array.from(document.querySelectorAll('.vol .bid-stops span'), (el) => el.textContent)).toEqual([
      '0',
      '25',
      '50',
      '75',
      '100',
    ]);
    expect(volume()).toEqual(EIGHTY);
  });

  it('follows a finger between two steps, settles on the nearest and ticks once', () => {
    const play = vi.spyOn(Sound, 'play');
    pointer('pointerdown', 160);
    pointer('pointermove', 75);
    expect(the('.vol .bidslider').classList.contains('dragging')).toBe(true);
    expect(volume()).toMatchObject({ at: '37.5', value: '40', over: '40', beside: '40%', saved: 0.4 });
    pointer('pointermove', 51);
    expect(play).not.toHaveBeenCalled();
    pointer('pointerup', 51);
    expect(the('.vol .bidslider').classList.contains('dragging')).toBe(false);
    expect(volume()).toEqual({
      at: '25',
      value: '25',
      spoken: '25%',
      over: '25',
      beside: '25%',
      on: ['25'],
      saved: 0.25,
    });
    expect(play.mock.calls).toEqual([['tick', 3]]);
    // Both ends can be reached, and nothing goes past them.
    pointer('pointerdown', 50);
    pointer('pointermove', -400);
    pointer('pointerup', -400);
    expect(volume()).toMatchObject({ at: '0', value: '0', saved: 0 });
    pointer('pointerdown', 900);
    pointer('pointerup', 900);
    expect(volume()).toMatchObject({ at: '100', value: '100', saved: 1 });
  });

  it('gives a drag that is taken away back, and leaves a vertical swipe to the page', () => {
    pointer('pointerdown', 160);
    pointer('pointermove', 20);
    expect(prefs.volume).toBe(0.1);
    pointer('pointercancel', 20);
    expect(volume()).toEqual(EIGHTY);
    pointer('pointerdown', 40);
    pointer('pointermove', 42, 80);
    pointer('pointerup', 42, 80);
    expect(volume()).toEqual(EIGHTY);
  });

  it('follows the keyboard, which the native range takes', () => {
    const input = the<HTMLInputElement>('#vol');
    input.value = '55';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(volume()).toMatchObject({ at: '55', spoken: '55%', over: '55', beside: '55%', on: [], saved: 0.55 });
  });

  it('is shut while the sound is off, and works again after', () => {
    click('[data-act="sndToggle"][data-k="sfx"]');
    expect(the<HTMLInputElement>('#vol').disabled).toBe(true);
    pointer('pointerdown', 20);
    pointer('pointerup', 20);
    expect(volume()).toEqual(EIGHTY);
    click('[data-act="sndToggle"][data-k="sfx"]');
    pointer('pointerdown', 20);
    pointer('pointerup', 20);
    expect(prefs.volume).toBe(0.1);
  });
});

describe('the markup and the measure', () => {
  it('tells nothing entered from zero', () => {
    const root = document.createElement('div');
    root.innerHTML = sliderFace(null, upTo(2), 'Slide');
    expect([root.querySelector('.bid-out')?.textContent, root.querySelectorAll('.on').length]).toEqual(['Slide', 0]);
    root.innerHTML = sliderFace(0, upTo(2), 'Slide');
    expect([root.querySelector('.bid-out')?.textContent, root.querySelector('.on')?.textContent]).toEqual(['0', '0']);
  });

  it('keeps the whole thumb on the rail: its middle stops half its width short of either end', () => {
    const root = the('.vol .bidslider');
    Object.defineProperty(the('.vol .bid-thumb'), 'offsetWidth', { value: 36 });
    expect([0, 18, 100, 182, 200].map((x) => thumbAt(root, x, 6))).toEqual([0, 0, 3, 6, 6]);
  });
});
