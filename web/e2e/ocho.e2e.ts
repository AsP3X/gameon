/* What only a real window can tell about Ocho's pages: whether the menu at the table can be pressed, and
   whether the line under the match score can be read.

   The page is the real one. Ocho's server is not needed: its socket is answered here, with the lobby
   and the views `src/ocho/fake.ts` builds the way the server writes them. Motion is on, as it is for
   most players: with reduced motion the bar never lay behind the table. */
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Page } from 'playwright-core';
import { aLobby, aView, card } from '../src/ocho/fake';
import type { View } from '../src/ocho/wire';
import { AT } from '../src/router/addresses';
import { openStage } from './stage';
import type { Stage } from './stage';

const shots = process.env.SKT_E2E_SHOTS;
const PLAYERS = 4;
const SIZES = [
  [390, 844],
  [360, 664],
  [1440, 900],
] as const;
const THEMES = ['light', 'dark'] as const;

const ended: Partial<View> = {
  must: 'none',
  legal: [],
  handWinner: 1,
  handPoints: [0, 74, 0, 0],
  scores: [0, 74, 0, 0],
  target: 500,
};
/** The pages with the bar of the table: a hand, the colour card over it, the score, the result. */
const PAGES: [name: string, shows: string, view: Partial<View>][] = [
  ['table', '.oc-table', {}],
  [
    'colour',
    '.oc-namer',
    { phase: 'chooseColor', must: 'chooseColor', top: card(20, null, 'wild'), symbol: 'color', legal: [] },
  ],
  ['score', '.oc-score', { ...ended, phase: 'between' }],
  ['won', '.oc-won', { ...ended, phase: 'over', matchWinner: 1 }],
];

let stage: Stage;
beforeAll(async () => {
  stage = await openStage();
});
afterAll(async () => {
  await stage?.close();
});

/** Ocho's page as this view has it, with everything that rises in at rest. */
async function open(
  [width, height]: readonly [number, number],
  theme: 'light' | 'dark',
  view: Partial<View>,
): Promise<Page> {
  const page = await stage.browser.newPage({ viewport: { width, height }, colorScheme: theme });
  page.setDefaultTimeout(8000);
  await page.routeWebSocket(/\/ocho\/v1\/ws$/, (ws) => {
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data)) as { t: string; id: number };
      ws.send(JSON.stringify({ t: 'ok', re: frame.id }));
      if (frame.t !== 'hello') return;
      ws.send(JSON.stringify({ t: 'ocho.lobby', lobby: aLobby({ started: true }, PLAYERS, PLAYERS) }));
      ws.send(JSON.stringify({ t: 'ocho.view', view: aView(view, PLAYERS) }));
    });
  });
  await page.goto(new URL(AT.ocho, stage.url).href);
  await page.locator('.oc-top').waitFor();
  await atRest(page);
  return page;
}
/** Whatever still moves on the page has arrived. The ring of the seat to play never does. */
const atRest = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((one) => one.effect?.getComputedTiming().iterations !== Infinity)
        .map((one) => one.finished.catch(() => {})),
    ),
  );

/** What lies over an entry of the menu, at its corners and its middle. Empty when all of it can be pressed. */
const covers = (page: Page, entry: string): Promise<string[]> =>
  page
    .getByRole('navigation', { name: 'Ocho' })
    .getByRole('link', { name: entry })
    .evaluate((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      const points = [
        [left + 12, top + 6],
        [right - 12, top + 6],
        [(left + right) / 2, (top + bottom) / 2],
        [left + 12, bottom - 6],
        [right - 12, bottom - 6],
      ] as const;
      return points.flatMap(([x, y]) => {
        const hit = document.elementFromPoint(x, y);
        return hit && el.contains(hit) ? [] : [hit?.outerHTML.slice(0, 60) ?? 'out of the window'];
      });
    });

describe.concurrent.each(SIZES)("the menu on Ocho's pages at %i by %i", (width, height) => {
  describe.concurrent.each(THEMES)('in the %s theme', (theme) => {
    // Side by side: each case has pages of its own.
    it.concurrent.each(PAGES)('leads away from the page "%s"', async (name, shows, view) => {
      for (const [entry, to] of [
        ['How to play', AT.ochoRules],
        ['Games', AT.games],
      ] as const) {
        const page = await open([width, height], theme, view);
        try {
          expect(await page.locator(shows).isVisible()).toBe(true);
          await page.getByRole('button', { name: 'Menu' }).click();
          const link = page.getByRole('navigation', { name: 'Ocho' }).getByRole('link', { name: entry });
          await link.waitFor();
          if (shots && entry === 'Games')
            await page.screenshot({ path: `${shots}/ocho-menu-${name}-${width}x${height}-${theme}.png` });
          expect(await covers(page, entry), `what lies over "${entry}"`).toEqual([]);
          // The mouse itself, at the entry's middle: it presses whatever is on top there.
          const box = await link.boundingBox();
          if (!box) throw new Error(`"${entry}" has no box`);
          await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForURL((url) => url.pathname === to);
        } finally {
          await page.close();
        }
      }
    });
  });
});

/** The contrast of a text to what it stands on: its own background, or that of the nearest box that has one. */
const contrast = (page: Page, selector: string): Promise<number> =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      if (!pen) throw new Error('No canvas to read a colour with');
      /** Red, green, blue and how opaque, of any colour the browser writes. */
      const read = (colour: string): [number, number, number, number] => {
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = colour;
        pen.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0, a = 0] = pen.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a];
      };
      const light = ([r, g, b]: [number, number, number, number]): number => {
        const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((n) =>
          n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4,
        );
        return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      };
      let under: Element | null = el;
      while (under && read(getComputedStyle(under).backgroundColor)[3] < 255) under = under.parentElement;
      if (!under) throw new Error('Nothing under the text has a colour');
      const text = light(read(getComputedStyle(el).color)),
        ground = light(read(getComputedStyle(under).backgroundColor));
      return (Math.max(text, ground) + 0.05) / (Math.min(text, ground) + 0.05);
    });

describe.concurrent.each(SIZES)('the line that says who deals next, at %i by %i', (width, height) => {
  it.concurrent.each(THEMES)('can be read in the %s theme', async (theme) => {
    const page = await open([width, height], theme, { ...ended, phase: 'between' });
    try {
      expect(await page.locator('.oc-score .oc-status').textContent()).toBe('Waiting for Ana to deal the next hand');
      if (shots) await page.screenshot({ path: `${shots}/ocho-score-${width}x${height}-${theme}.png` });
      expect(await contrast(page, '.oc-score .oc-status')).toBeGreaterThanOrEqual(4.5);
    } finally {
      await page.close();
    }
  });
});
