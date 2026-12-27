/* What the stylesheets must not ask for, because every page of the game would be slow. */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vite-plus/test';

const STYLES = new URL('../styles/', import.meta.url);
/** The selectors of every stylesheet: all of them can be there while the castle game is open. */
const selectors = readdirSync(STYLES)
  .filter((name) => name.endsWith('.css'))
  .flatMap((name) => {
    const css = readFileSync(new URL(name, STYLES), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{};]+)\{/g)].map((m) => `${name}: ${(m[1] ?? '').trim()}`);
  });

describe('the stylesheets', () => {
  it('ask with `:has` for nothing that a line changes while it looks for its room', () => {
    // One such selector, wherever it stands and whatever it is for, and the browser works out the styles of the whole
    // page anew for each size of letters that is tried (fit.ts), and whatever else on it is given a style.
    const asking = selectors.filter((one) => one.includes(':has('));
    expect(asking.length).toBeGreaterThan(50);
    expect(
      asking.filter((one) => /:has\([^)]*(\[style|\[data-(two|cut)|\.ct-(two|aside|wrap)(?![\w-]))/.test(one)),
    ).toEqual([]);
  });

  it('give a line room to its left only where no ✕ stands there', () => {
    const aside = selectors.filter((one) => one.includes('.ct-aside'));
    expect(aside.length).toBeGreaterThan(0);
    expect(aside.filter((one) => !one.includes('.ct-foot:not(.ct-placing)'))).toEqual([]);
  });
});
