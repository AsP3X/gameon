// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vite-plus/test';
import { Avatar, seatColor } from './Avatar';
import type { ReactNode } from 'react';

const drawn = (node: ReactNode): HTMLElement => {
  const host = document.createElement('div');
  act(() => createRoot(host).render(node));
  return host;
};

describe("a player's round picture", () => {
  it('has the first letter of the name on the colour of the seat', () => {
    const it = drawn(<Avatar name="anne" color={seatColor(1)} size={46} />).firstElementChild;
    expect(it?.textContent).toBe('A');
    expect(it?.className).toBe('avatar ct-avatar ct-is-orange');
    expect(it?.getAttribute('style')).toBe('--size: 46px;');
    // The name stands beside it wherever it is used.
    expect(it?.getAttribute('aria-hidden')).toBe('true');
  });

  it('takes nothing from a name but one letter, as text', () => {
    const host = drawn(<Avatar name="<img src=x onerror=alert(1)>" color="blue" size={20} />);
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toBe('<');
    expect(drawn(<Avatar name="  " color="blue" size={20} />).textContent).toBe('?');
    // A letter outside the first plane is one letter, not half of one.
    expect(drawn(<Avatar name="🏰 Max" color="blue" size={20} />).textContent).toBe('🏰');
  });

  it('takes the first letter that can be seen: none that only turns the text, joins it or is empty', () => {
    const letter = (name: string): string | null => drawn(<Avatar name={name} color="blue" size={20} />).textContent;
    expect(letter('\u202eevil')).toBe('E');
    expect(letter('\u200b\u2067 \u00admax')).toBe('M');
    expect(letter('\u3164\u2800\u0301ben')).toBe('B');
    expect(letter('\u200f\u0623\u062d\u0645\u062f')).toBe('\u0623');
    expect(letter('\u202e\u200b')).toBe('?');
    expect(letter('')).toBe('?');
  });

  it('gives five seats five colours', () => {
    expect([0, 1, 2, 3, 4].map(seatColor)).toEqual(['green', 'orange', 'blue', 'purple', 'pink']);
  });

  it('has the clock as a ring around it, as full as the time that is left', () => {
    const clock = { at: 46_000, now: 1000, lengthMs: 60_000 },
      host = drawn(<Avatar name="Anne" color="orange" size={20} clock={clock} />);
    expect(host.querySelector('.ct-ring .avatar')?.textContent).toBe('A');
    expect(host.querySelector<SVGElement>('.ct-ring .ct-clock')?.style.getPropertyValue('--gone')).toBe('25');
    expect(drawn(<Avatar name="Anne" color="orange" size={20} />).querySelector('.ct-ring')).toBeNull();
  });
});
