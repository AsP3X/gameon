import { describe, expect, it } from 'vite-plus/test';
import { measure } from './measures';

describe('the sizes of the table', () => {
  it('are the ones of the frames', () => {
    // Castle-Phone-Your-turn, 390 x 844.
    expect(measure(390, 844, 4)).toMatchObject({
      wide: false,
      tight: false,
      width: 390,
      row: 100,
      stood: 67,
      four: 50,
    });
    // Castle-Small-Your-turn and Castle-Small-Four-rows, 360 x 664.
    expect(measure(360, 664, 5)).toMatchObject({ wide: false, tight: true, width: 360, row: 95, stood: 50, four: 37 });
    // Castle-Table and Castle-Table-Five, 1440 x 900.
    expect(measure(1440, 900, 4)).toMatchObject({ wide: true, width: 1440, row: 164, stood: 136, rival: 46 });
    expect(measure(1440, 900, 5)).toMatchObject({ wide: true, row: 164, stood: 136, rival: 38 });
  });

  it('are the wide ones from 1024 px on', () => {
    expect(measure(1023, 768, 4).wide).toBe(false);
    expect(measure(1024, 768, 4).wide).toBe(true);
  });

  it('give way in the order of the design as a phone gets lower', () => {
    const at = (vh: number) => measure(390, vh, 4);
    // First the castle's cards, down to 50, while both rows stay as they are.
    expect(at(800)).toMatchObject({ tight: false, row: 100 });
    expect(at(800).stood).toBeLessThan(67);
    expect(at(800).stood).toBeGreaterThanOrEqual(50);
    expect(at(774)).toMatchObject({ tight: false, stood: 50 });
    // Then the row out of reach becomes one line.
    expect(at(770).tight).toBe(true);
    expect(at(664)).toMatchObject({ tight: true, row: 95, stood: 50 });
    // And there it ends: the page scrolls.
    expect(at(600)).toMatchObject({ tight: true, row: 95, stood: 50 });
  });

  it.each([
    [390, 844],
    [390, 664],
    [375, 667],
    [360, 664],
    [360, 740],
    [360, 800],
    [393, 852],
    [412, 915],
    [430, 932],
    [820, 1180],
    [768, 1024],
  ])('fit a phone or a tablet of %i by %i without scrolling, for every number of players', (vw, vh) => {
    for (const seats of [2, 3, 4, 5]) {
      const m = measure(vw, vh, seats);
      expect(m.width).toBeLessThanOrEqual(vw);
      expect(m.height).toBeLessThanOrEqual(vh);
      // Three cards and the piles stand side by side, and so do four spots.
      expect(3 * m.row + 75).toBeLessThanOrEqual(m.width);
      expect(4 * Math.max(44, m.stood + 5)).toBeLessThanOrEqual(m.width - 16);
      // Four rows are no higher than three.
      expect(4 * m.four * 1.4 + 6.6).toBeLessThanOrEqual(3 * m.stood * 1.4 + 7.7);
    }
  });

  it.each([
    [1440, 900],
    [1280, 720],
    [1366, 768],
    [1024, 768],
    [1536, 730],
    [1920, 1080],
    [2560, 1440],
  ])('fit a window of %i by %i without scrolling, for every number of players', (vw, vh) => {
    for (const seats of [2, 3, 4, 5]) {
      const m = measure(vw, vh, seats);
      expect(m.wide).toBe(true);
      expect(m.width).toBeLessThanOrEqual(vw);
      expect(m.height).toBeLessThanOrEqual(vh);
      expect(m.row).toBeGreaterThanOrEqual(110);
      expect(m.four).toBeLessThan(m.stood);
    }
  });

  it('keep their least on a window too low or too narrow, and the page scrolls', () => {
    expect(measure(1440, 400, 4)).toMatchObject({ wide: true });
    expect(measure(1440, 400, 4).row).toBeGreaterThanOrEqual(100);
    expect(measure(320, 480, 5).row).toBe(81);
    expect(measure(320, 480, 5).width).toBe(320);
  });
});
