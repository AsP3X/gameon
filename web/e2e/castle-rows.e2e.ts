/* What only a real window can tell about Castle Combo's two rows: that they stay where they are when the
   Messenger walks from one to the other, and only he and the light around his row move. And about the line
   that says who begins: that there is room for it.

   The page is the real one. The game's server is not needed: its socket is answered here, with the views
   that server's own types write (fixtures/protocol/castle). */
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import type { Page, WebSocketRoute } from 'playwright-core';
import home from '../../fixtures/protocol/castle/castle.home.json';
import { sample } from '../src/castle/fake';
import { CARDS } from '../src/protocol/generated/castle';
import type { Deck } from '../src/protocol/generated/castle';
import { AT } from '../src/router/addresses';
import { openStage } from './stage';
import type { Stage } from './stage';

const shots = process.env.SKT_E2E_SHOTS;
const WIDE = [
  [1440, 900],
  [1024, 720],
] as const;
const PHONES = [
  [390, 844],
  [360, 664],
] as const;
/** What nobody sees, in px. */
const MOST = 0.5;

let stage: Stage;
beforeAll(async () => {
  stage = await openStage();
});
afterAll(async () => {
  await stage?.close();
});

type Drawn = ReturnType<typeof sample>;
/** Your fourth turn, with the Messenger at this row. */
function yourTurn(messenger: Deck): Drawn {
  const drawn = sample('turn-4');
  drawn.view.messenger = messenger;
  for (const offer of drawn.view.mine.offers) offer.reach = drawn.view.rows[messenger].cards.includes(offer.card);
  return drawn;
}
/** What the server says after you have spent a key to send him there. */
function sentTo(messenger: Deck): Drawn {
  const drawn = yourTurn(messenger);
  drawn.view.keyUses = [];
  drawn.view.happened = [
    { t: 'key', seat: drawn.view.you, use: 'move' },
    { t: 'messenger', to: messenger },
  ];
  return drawn;
}

/** The table as `drawn` has it, and a way to have the server say something else. */
async function open([width, height]: readonly [number, number], drawn: Drawn, hasTouch = false) {
  const page = await stage.browser.newPage({ viewport: { width, height }, hasTouch });
  if (hasTouch) await page.clock.install();
  page.setDefaultTimeout(8000);
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(/\/castle\/v1\/ws$/, (ws) => {
    socket = ws;
    ws.onMessage((data) => {
      const frame = JSON.parse(String(data)) as { t: string; id: number };
      ws.send(JSON.stringify({ t: 'ok', re: frame.id }));
      if (frame.t !== 'hello') return;
      ws.send(JSON.stringify(home));
      ws.send(JSON.stringify({ t: 'castle.view', ...drawn }));
    });
  });
  await page.goto(new URL(AT.castleTable, stage.url).href);
  await page.locator('.ct-table').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return {
    page,
    say: (next: Drawn): void => socket?.send(JSON.stringify({ t: 'castle.view', ...next })),
    picture: async (name: string): Promise<void> => {
      if (!shots) return;
      await page.waitForFunction(() => [...document.images].every((one) => one.complete && one.naturalWidth > 0));
      await page.screenshot({ path: `${shots}/castle-rows-${name}-${width}x${height}.png` });
    },
  };
}
/** He has arrived at this row, and nothing at the table moves any more but your clock. */
const arrived = (page: Page, at: string): Promise<unknown> =>
  page.waitForFunction(
    (at) =>
      document.querySelector('.ct-near h2')?.textContent === at &&
      document.getAnimations().every(({ playState, effect }) => {
        const of = effect instanceof KeyframeEffect ? effect.target : null;
        return playState !== 'running' || !!of?.closest('.ct-clock');
      }),
    at,
  );

type Boxes = Record<string, [left: number, top: number]>;
/** Where the titles, the piles and the cards of the rows are, each by its name. */
const boxes = (page: Page, deck?: Deck): Promise<Boxes> =>
  page.evaluate(
    (deck) =>
      Object.fromEntries(
        [...document.querySelectorAll<HTMLElement>('.ct-rows :is([data-head], [data-pile], [data-card])')]
          .filter((el) => !deck || el.closest(`[data-row="${deck}"]`))
          .map((el) => {
            const { left, top } = el.getBoundingClientRect(),
              { head, pile, card } = el.dataset;
            return [head ? `title ${head}` : pile ? `pile ${pile}` : `card ${card}`, [left, top]];
          }),
      ),
    deck,
  ) as Promise<Boxes>;
/** The parts that are not where they were. */
const moved = (before: Boxes, after: Boxes): string[] =>
  Object.keys({ ...before, ...after }).filter((part) => {
    const was = before[part],
      now = after[part];
    return !was || !now || Math.hypot(was[0] - now[0], was[1] - now[1]) > MOST;
  });
/** The row, by its deck, in which the middle of something lies. */
const rowOf = (page: Page, selector: string): Promise<string | undefined> =>
  page.evaluate((selector) => {
    const box = document.querySelector(selector)?.getBoundingClientRect();
    if (!box) return undefined;
    const y = box.top + box.height / 2;
    return [...document.querySelectorAll<HTMLElement>('[data-row]')].find((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return top <= y && y <= bottom;
    })?.dataset.row;
  }, selector);

describe.each(WIDE)('the rows of a table at %i by %i', (...size) => {
  it('stay where they are while the Messenger walks to the other one and back', async () => {
    const { page, say, picture } = await open(size, yourTurn('village'));
    const before = await boxes(page);
    // Two titles, two piles and six cards.
    expect(Object.keys(before)).toHaveLength(10);
    expect.soft([await rowOf(page, '.ct-messenger'), await rowOf(page, '.ct-lit')]).toEqual(['village', 'village']);
    await picture('village');

    say(sentTo('castle'));
    // On his way he passes over them, and they are as still as before and after.
    await page.waitForTimeout(200);
    expect(moved(before, await boxes(page)), 'while he walks').toEqual([]);
    await arrived(page, 'Castle row');
    expect(moved(before, await boxes(page)), 'when he is there').toEqual([]);
    expect.soft([await rowOf(page, '.ct-messenger'), await rowOf(page, '.ct-lit')]).toEqual(['castle', 'castle']);
    await picture('castle');

    say(sentTo('village'));
    await arrived(page, 'Village row');
    expect(moved(before, await boxes(page)), 'when he is back').toEqual([]);
    await page.close();
  });

  it('stay where they are when a card is picked in either', async () => {
    for (const at of ['village', 'castle'] as const) {
      const { page, picture } = await open(size, yourTurn(at));
      const before = await boxes(page),
        card = page.locator('.ct-near [data-card]').nth(1),
        id = await card.getAttribute('data-card');
      await card.click();
      await page.locator('.ct-words').waitFor();
      // Only the picked one rises.
      expect(moved(before, await boxes(page))).toEqual([`card ${id}`]);
      await picture(`${at}-picked`);
      await page.close();
    }
  });
});

describe.each(PHONES)('the rows of a phone at %i by %i', (...size) => {
  it('keep their order: the Castle row is above the Village row, wherever the Messenger is', async () => {
    const { page, say, picture } = await open(size, yourTurn('village'));
    const order = (): Promise<(string | undefined)[]> =>
      page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-row]')]
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((row) => row.dataset.row),
      );
    const top = (): Promise<number | undefined> =>
      page.evaluate(() => document.querySelector('[data-row="castle"]')?.getBoundingClientRect().top);
    const before = await top();
    expect(await order()).toEqual(['castle', 'village']);
    await picture('village');

    say(sentTo('castle'));
    await arrived(page, 'Castle row');
    expect(await order()).toEqual(['castle', 'village']);
    expect(await top()).toBeCloseTo(before ?? NaN, 0);
    expect.soft([await rowOf(page, '.ct-messenger'), await rowOf(page, '.ct-lit')]).toEqual(['castle', 'castle']);
    await picture('castle');

    // What a picked card says takes the place of the other row, and nothing hangs out of the window or the rows.
    await page.locator('.ct-near [data-card]').nth(1).click();
    await page.locator('.ct-words').waitFor();
    await picture('castle-picked');
    const over = await page.evaluate(() => {
      const box = (s: string): DOMRect | undefined => document.querySelector(s)?.getBoundingClientRect(),
        rows = box('.ct-rows'),
        words = box('.ct-words'),
        near = box('.ct-near .ct-line'),
        under = box('.ct-faces'),
        said = document.querySelector('.ct-said');
      if (!rows || !words || !near || !under || !said) return ['a part is missing'];
      const apart = (a: DOMRect, b: DOMRect): boolean => a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
      return [
        ...(apart(words, near) ? [] : ['the words lie over the row']),
        ...(apart(words, under) ? [] : ['the words lie over the switch']),
        ...(apart(near, under) ? [] : ['the switch lies over the row']),
        ...(under.bottom <= rows.bottom + 0.5 ? [] : ['the switch hangs out of the rows']),
        ...(said.scrollHeight <= said.clientHeight + 1 ? [] : ['the words are cut']),
        ...(document.documentElement.scrollWidth <= window.innerWidth ? [] : ['the page is too wide']),
      ];
    });
    expect(over).toEqual([]);
    await page.close();
  });
});

describe.each(PHONES)('a finger on a card on a phone at %i by %i', (...size) => {
  it('presses that card, once, when the rows open and fold under it', async () => {
    const { page, say } = await open(size, yourTurn('village'), true),
      finger = await page.context().newCDPSession(page),
      card = page.locator('.ct-near [data-card]').nth(1),
      name = (await card.getAttribute('aria-label'))?.split(',')[0],
      box = await card.boundingBox();
    if (!name || !box) throw new Error('There is no card to press');
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + 14 }];
    // The page's clock stands, so that he is on his way for as long as this takes.
    await page.clock.pauseAt(Date.now() + 1000);
    say(sentTo('castle'));
    await page.waitForFunction(() => document.querySelector('.ct-messenger')?.getAnimations().length);
    await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await page.clock.runFor(450);
    expect(await page.locator('.ct-near h2').textContent()).toBe('Castle row');
    await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.clock.runFor(150);
    // It is out of reach by now, so it is explained, and nothing is picked.
    const sheet = page.locator('dialog[open]');
    await sheet.waitFor();
    expect(await sheet.locator('h2').first().textContent()).toBe(name);
    expect(await page.locator('.ct-picked').count()).toBe(0);
    await page.keyboard.press('Escape');
    // Longer than it takes to hold a card.
    await page.clock.runFor(700);
    expect(await sheet.count()).toBe(0);
    await page.close();
  });
});

describe.each([...WIDE, ...PHONES])('who begins, at %i by %i', (...size) => {
  /** The start of a game that Calico begins, whatever they are called. */
  const start = (name: string, turn = 0): Drawn => {
    const drawn = sample('first'),
      [, calico] = drawn.table.players;
    if (calico) calico.name = name;
    Object.assign(drawn.view, { turn, active: (1 + turn) % 4 });
    return drawn;
  };

  it('is to be read under your turns, over nothing else, and moves nothing below it', async () => {
    const { page, say, picture } = await open(size, start('Calico')),
      line = page.locator('.ct-begins');
    const look = (): Promise<{ over: string[]; cut: boolean; below: number[] }> =>
      page.evaluate(() => {
        const boxOf = (el: Element | null | undefined): DOMRect => {
          if (!el) throw new Error('A part is missing');
          return el.getBoundingClientRect();
        };
        const el = document.querySelector('.ct-begins'),
          last = el?.lastChild;
        if (!el || !last) throw new Error('Nobody begins');
        // The letters of "begins", which must be there whatever the name is.
        const range = document.createRange();
        range.selectNodeContents(last);
        const letters = range.getBoundingClientRect(),
          line = boxOf(el);
        const others = [
          ...document.querySelectorAll(
            '.ct-turn, .ct-bar, .ct-top .ct-icon, .ct-top h1.ct-logo, .ct-rival, .ct-rows, .ct-castle',
          ),
        ];
        const hits = (b: DOMRect): boolean =>
          line.left < b.right - 0.5 &&
          b.left < line.right - 0.5 &&
          line.top < b.bottom - 0.5 &&
          b.top < line.bottom - 0.5;
        return {
          over: others.filter((other) => hits(other.getBoundingClientRect())).map((other) => other.className),
          cut: letters.right > line.right + 0.5 || line.right > window.innerWidth || line.left < 0,
          below: [boxOf(document.querySelector('.ct-rival')).top, boxOf(document.querySelector('.ct-rows')).top],
        };
      });
    await line.waitFor();
    const seen: Record<string, Awaited<ReturnType<typeof look>>> = {};
    for (const name of ['Calico', 'Guest 4877', 'Maximiliane Wolkensteins']) {
      say(start(name));
      await page.waitForFunction(
        (name) => document.querySelector('.ct-begins')?.textContent === `${name} begins`,
        name,
      );
      seen[name] = await look();
      await picture(`begins-${name.split(' ')[0]?.toLowerCase()}`);
      expect(seen[name], name).toMatchObject({ over: [], cut: false });
    }
    // Guests are told apart by the end of their names: it has to be there.
    say(start('Guest 4877'));
    await page.waitForFunction(() => document.querySelector('.ct-begins')?.textContent === 'Guest 4877 begins');
    expect(await line.locator('bdi').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    // Your first turn is over.
    say(start('Calico', 4));
    await line.waitFor({ state: 'detached' });
    const after = await page.evaluate(() =>
      ['.ct-rival', '.ct-rows'].map((s) => document.querySelector(s)?.getBoundingClientRect().top),
    );
    expect(after).toEqual(seen.Calico?.below);
    await page.close();
  });
});

describe.each([
  [390, 844],
  [360, 780],
] as const)('a card picked in the Castle row on a phone at %i by %i', (...size) => {
  it('has all its words between that row and the switch, whichever it is, and moves no row', async () => {
    const cards = CARDS.filter((card) => card.deck === 'castle').map((card) => card.id),
      first = yourTurn('castle'),
      { page, say, picture } = await open(size, first),
      offers = first.view.mine.offers.filter((offer) => offer.reach);
    const wrong: string[] = [];
    for (let at = 0; at < cards.length; at += 3) {
      const three = cards.slice(at, at + 3),
        next = structuredClone(first);
      next.view.happened = [];
      next.view.rows.castle.cards = three;
      next.view.mine.offers = three.flatMap((card, i) => {
        const offer = offers[i];
        return offer ? [{ ...offer, card, payable: true }] : [];
      });
      say(next);
      for (const id of three) {
        const card = page.locator(`.ct-near [data-card="${id}"]`);
        await card.waitFor();
        const top = (): Promise<number> =>
            page.locator('.ct-near .ct-line').evaluate((el) => el.getBoundingClientRect().top),
          before = await top();
        await card.click();
        await page.locator('.ct-words').waitFor();
        if (Math.abs((await top()) - before) > MOST) wrong.push(`${id}: the row has moved`);
        for (const face of [/^Face up/, /^Face down/]) {
          await page.getByRole('button', { name: face }).click();
          const says = await page.evaluate(() => {
            const box = (s: string): DOMRect => {
              const el = document.querySelector(s);
              if (!el) throw new Error(`Nothing on the page is ${s}`);
              return el.getBoundingClientRect();
            };
            const words = box('.ct-words'),
              text = box('.ct-said > p:last-of-type'),
              under = box('.ct-faces');
            return [
              ...(words.top >= box('.ct-near .ct-line').bottom ? [] : ['the words lie over the row']),
              ...(text.bottom <= words.bottom - 2
                ? []
                : [`${Math.ceil(text.bottom - words.bottom + 2)} px too many words`]),
              ...(under.top >= words.bottom ? [] : ['the switch lies over the words']),
              ...(under.bottom <= box('.ct-rows').bottom ? [] : ['the switch hangs out of the rows']),
            ];
          });
          wrong.push(...says.map((what) => `${id}, ${String(face)}: ${what}`));
        }
        if (id === cards[0]) await picture('castle-words');
        await page.keyboard.press('Escape');
      }
    }
    expect(wrong).toEqual([]);
    await page.close();
  });
});
