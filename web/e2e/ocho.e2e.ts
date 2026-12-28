/* What only a real window can tell about Ocho's pages: whether the menu at the table can be pressed,
   whether the line under the match score can be read, and whether the marks of a player who is gone
   and the clock have room.

   The page is the real one. Ocho's server is not needed: its socket is answered here, with the lobby
   and the views `src/ocho/fake.ts` builds the way the server writes them. Motion is on, as it is for
   most players: with reduced motion the bar never lay behind the table. */
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Page, WebSocketRoute } from 'playwright-core';
import { aLobby, aView, card, theSeats } from '../src/ocho/fake';
import type { Lobby, View } from '../src/ocho/wire';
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

interface Scene {
  view?: Partial<View>;
  players?: number;
  lobby?: Partial<Lobby>;
  /** The frame that says who is there. */
  seats?: object;
}
/** The connection of an open page: a test can end it as a lost network would. */
const sockets = new WeakMap<Page, WebSocketRoute>();
/** Pages that get no new connection: the page tries again by itself, and would be back in a second. */
const cutOff = new WeakSet<Page>();

/** Ocho's page as this view has it, with everything that rises in at rest. */
const open = (size: readonly [number, number], theme: 'light' | 'dark', view: Partial<View>): Promise<Page> =>
  stand(size, theme, { view });
async function stand(
  [width, height]: readonly [number, number],
  theme: 'light' | 'dark',
  { view, players = PLAYERS, lobby, seats = theSeats({}, { seat: 1, left: 20_000, of: 20_000 }, players) }: Scene,
): Promise<Page> {
  const page = await stage.browser.newPage({ viewport: { width, height }, colorScheme: theme });
  page.setDefaultTimeout(8000);
  await page.routeWebSocket(/\/ocho\/v1\/ws$/, (ws) => {
    if (cutOff.has(page)) {
      void ws.close({ code: 1011 });
      return;
    }
    sockets.set(page, ws);
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data)) as { t: string; id: number };
      ws.send(JSON.stringify({ t: 'ok', re: frame.id }));
      if (frame.t !== 'hello') return;
      ws.send(
        JSON.stringify({ t: 'ocho.lobby', lobby: aLobby({ started: view != null, ...lobby }, players, players) }),
      );
      if (!view) return;
      ws.send(JSON.stringify(seats));
      ws.send(JSON.stringify({ t: 'ocho.view', view: aView(view, players) }));
    });
  });
  await page.goto(new URL(AT.ochoTable, stage.url).href);
  await page.locator(view ? '.oc-top' : '.oc-wait').waitFor();
  await atRest(page);
  return page;
}
/** Whatever still moves on the page has arrived. The seat to play breathes for ever, and a clock runs for as
    long as somebody has the move: neither is waited for. */
const atRest = (page: Page): Promise<unknown> =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((one) => one.effect?.getComputedTiming().iterations !== Infinity)
        .filter((one) => !(one.effect instanceof KeyframeEffect && one.effect.target?.closest('.ring')))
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

/** Whether the page can be moved sideways, which it never may. */
const tooWide = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
/** What of these boxes lies over another one of them, or sticks out of the window at the sides. */
const crowded = (page: Page, selector: string): Promise<string[]> =>
  page.locator(selector).evaluateAll((all) => {
    const boxes = all.map((el) => ({ text: el.textContent ?? '', ...el.getBoundingClientRect().toJSON() })) as {
      text: string;
      left: number;
      right: number;
      top: number;
      bottom: number;
    }[];
    return boxes.flatMap((a, i) => [
      ...(a.left < 0 || a.right > innerWidth ? [`${a.text} sticks out`] : []),
      ...boxes
        .slice(i + 1)
        .filter((b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
        .map((b) => `${a.text} on ${b.text}`),
    ]);
  });

/** How much of the ring in there has run off, in hundredths. */
const gone = (page: Page, where: string): Promise<number> =>
  page.locator(`${where} .ring-left`).evaluate((el) => parseFloat(getComputedStyle(el).strokeDashoffset));

describe.concurrent.each(SIZES)('who is at the table, at %i by %i', (width, height) => {
  describe.concurrent.each(THEMES)('in the %s theme', (theme) => {
    const size = [width, height] as const;
    const shoot = async (page: Page, name: string): Promise<void> => {
      if (shots) await page.screenshot({ path: `${shots}/ocho-${name}-${width}x${height}-${theme}.png` });
    };

    it.concurrent('marks everybody who is not there, with room for their names', async () => {
      const page = await stand(size, theme, {
        players: 8,
        lobby: { bots: 'normal' },
        view: { must: 'none', legal: [], turn: 3, counts: [4, 8, 2, 5, 0, 8, 1, 7] },
        seats: theSeats(
          { 1: 'offline', 2: 'away', 3: 'offline', 4: 'gone', 5: 'out' },
          { seat: 3, left: 19_000, of: 30_000 },
        ),
      });
      try {
        await shoot(page, 'missing');
        expect(await page.locator('.oc-seat .presence').allTextContents()).toEqual([
          'Offline',
          'Away',
          'Offline',
          'Gone',
          'Out',
        ]);
        expect(await crowded(page, '.oc-seat .presence, .oc-seat-name')).toEqual([]);
        expect(await tooWide(page)).toBe(false);
        for (const tag of ['.presence.off', '.presence.away', '.presence.out', '.oc-gone .oc-seat-name'])
          expect(await contrast(page, tag), tag).toBeGreaterThanOrEqual(4.5);
        const ring = await page.locator('.oc-seat .ring').boundingBox(),
          face = await page.locator('.oc-seat.oc-turn .avatar').boundingBox();
        if (!ring || !face) throw new Error('The seat to play has no ring');
        // A good third of it has run off, and it lies round the picture on all four sides alike.
        expect(await gone(page, '.oc-seat')).toBeGreaterThan(36);
        expect(await gone(page, '.oc-seat')).toBeLessThan(60);
        expect([ring.x - face.x, ring.y - face.y, ring.width - face.width, ring.height - face.height]).toEqual([
          -4, -4, 8, 8,
        ]);
      } finally {
        await page.close();
      }
    });

    it.concurrent('says that you are away, with the way back', async () => {
      const page = await stand(size, theme, {
        players: 8,
        lobby: { bots: 'normal' },
        view: { must: 'none', legal: [], turn: 1 },
        seats: theSeats({ 0: 'away' }, { seat: 1, left: 21_000, of: 30_000 }),
      });
      try {
        await shoot(page, 'away');
        expect(await crowded(page, '.oc-away-note p, .oc-away-note .btn, .oc-you > *:not(.oc-sr)')).toEqual([]);
        expect(await tooWide(page)).toBe(false);
        expect(await contrast(page, '.oc-away-note p')).toBeGreaterThanOrEqual(4.5);
        const back = page.getByRole('button', { name: 'I’m back' });
        expect((await back.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await back.click();
      } finally {
        await page.close();
      }
    });

    it.concurrent('runs your own clock, with the last seconds in figures', async () => {
      const page = await stand(size, theme, {
        view: {},
        seats: theSeats({}, { seat: 0, left: 9900, of: 30_000 }, PLAYERS),
      });
      try {
        await page.getByText(/^Your turn · \d+ s$/).waitFor();
        await shoot(page, 'clock');
        expect(await crowded(page, '.oc-you > *:not(.oc-sr)')).toEqual([]);
        expect(await gone(page, '.oc-you')).toBeGreaterThan(66);
        expect(await gone(page, '.oc-you')).toBeLessThan(90);
      } finally {
        await page.close();
      }
    });

    it.concurrent('asks before you leave, over everything, and lets you stay', async () => {
      const page = await stand(size, theme, { view: {} });
      try {
        await page.getByRole('button', { name: 'Menu' }).click();
        const entry = page.getByRole('navigation', { name: 'Ocho' }).getByRole('button', { name: 'Leave the match' });
        expect((await entry.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await entry.click();
        const ask = page.getByRole('alertdialog', { name: 'Leave the match?' });
        await ask.waitFor();
        await shoot(page, 'leave');
        expect(await contrast(page, '#oc-ask-text')).toBeGreaterThanOrEqual(4.5);
        await ask.getByRole('button', { name: 'Stay at the table' }).click();
        await ask.waitFor({ state: 'detached' });
        // The keyboard is back on the menu's button one frame after the question is gone.
        await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu');
      } finally {
        await page.close();
      }
    });

    it.concurrent('covers the table while the connection is gone, and gets back to it', async () => {
      const page = await stand(size, theme, { view: {} });
      try {
        cutOff.add(page);
        await sockets.get(page)?.close({ code: 1011 });
        const box = page.getByRole('alertdialog', { name: 'Connection lost' });
        await box.waitFor();
        await shoot(page, 'lost');
        await box.getByRole('button', { name: 'Try now' }).click();
        // Still no network: the box stays. Then there is one, and the page finds it by itself.
        expect(await box.isVisible()).toBe(true);
        cutOff.delete(page);
        await box.waitFor({ state: 'detached' });
        expect(await page.locator('.oc-table').isVisible()).toBe(true);
      } finally {
        await page.close();
      }
    });

    it.concurrent('says who is gone when nobody could win, and what the bots are for before the deal', async () => {
      const over = await stand(size, theme, {
        view: { ...ended, phase: 'over', handWinner: null, handPoints: null, matchWinner: null },
        seats: theSeats({ 1: 'gone', 2: 'gone', 3: 'gone' }, null, PLAYERS),
      });
      try {
        await shoot(over, 'nobody');
        expect(await crowded(over, '.oc-won-head > *, .oc-won-home, .oc-won-rows > *')).toEqual([]);
        expect(await tooWide(over)).toBe(false);
        expect(await contrast(over, '.oc-won-why')).toBeGreaterThanOrEqual(4.5);
      } finally {
        await over.close();
      }
      const waiting = await stand(size, theme, {});
      try {
        await shoot(waiting, 'bots');
        expect(await contrast(waiting, '.oc-drops')).toBeGreaterThanOrEqual(4.5);
        // The host has the choice. Whoever opened this page is one now.
        const me = await waiting.evaluate(async () => {
          const answer = (await (await fetch('/api/v1/me')).json()) as { user: { id: string } };
          return answer.user.id;
        });
        const lobby = aLobby({ host: me }, PLAYERS - 1, PLAYERS);
        lobby.members = lobby.members.map((m, i) => (i === 0 ? { ...m, user: me } : m));
        sockets.get(waiting)?.send(JSON.stringify({ t: 'ocho.lobby', lobby }));
        await waiting.getByRole('button', { name: 'No bots' }).waitFor();
        await waiting.locator('.oc-drops').scrollIntoViewIfNeeded();
        await shoot(waiting, 'host');
        expect(await waiting.locator('.oc-levels .oc-choice').count()).toBe(4);
        expect(await crowded(waiting, '.oc-levels .oc-choice')).toEqual([]);
        expect(await tooWide(waiting)).toBe(false);
      } finally {
        await waiting.close();
      }
    });
  });
});
