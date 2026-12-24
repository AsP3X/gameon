import type { Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vite-plus/test';
import { openStage } from './stage';
import type { Stage } from './stage';

let stage: Stage;
beforeAll(async () => {
  stage = await openStage();
}, 120_000);
afterAll(async () => {
  await stage?.close();
});

/**
 * Pick a pirate while the tricks are counted: a press on their card, where the face and the name
 * are. That opens the card's slider and puts the keyboard on it. The two buttons on the card, for
 * the bid and the bonus cards, are in the middle of it and do something else.
 */
const pick = (page: Page, seat: number) =>
  page
    .locator('.won-toggle')
    .nth(seat)
    .click({ position: { x: 28, y: 22 } });

it.each([390, 1440])(
  'keeps or discards a physical scoresheet at %i px',
  async (width) => {
    const page = await stage.browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    try {
      await page.goto(new URL('/skull-king', stage.url).href);
      if (await button('Come in').isVisible()) await button('Come in').click();
      const score = page.locator('a[href="/skull-king/score"]');
      await score.click();
      await button('Start scoring').click();
      expect(await page.locator('.dealer-draw').count()).toBe(0);
      const bid = page.locator('.bid-value').first();
      await page.locator('.bid-toggle').first().click();
      await page.keyboard.press('End');

      const cancel = button('Cancel game');
      expect(await cancel.count()).toBe(0);
      await button('Save and leave').click();
      expect(await cancel.getAttribute('title')).toBe('Cancel game');
      expect(await cancel.innerText()).toBe('');
      const [link, icon] = await Promise.all([score.boundingBox(), cancel.boundingBox()]);
      if (!icon || !link) throw new Error('Missing scoresheet controls');
      expect(icon.y).toBe(link.y);
      expect(icon.height).toBe(link.height);
      expect(icon.width).toBeGreaterThanOrEqual(44);
      expect(icon.width).toBeLessThanOrEqual(icon.height);
      await cancel.press('Enter');
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Keep scoring');
      await page.keyboard.press('Escape');
      expect(await cancel.evaluate((el) => el === document.activeElement)).toBe(true);
      await cancel.click();
      await button('Keep scoring').click();
      await page.getByText('Continue scoring', { exact: true }).waitFor();
      await score.click();
      await page.reload();
      expect(await bid.innerText()).toBe('1');
      await button('Save and leave').click();
      await cancel.click();
      await button('Discard game').click();
      await page.getByText('Score a real game', { exact: true }).waitFor();
      expect(await cancel.count()).toBe(0);
      expect(await score.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.reload();
      if (await button('Come in').isVisible()) await button('Come in').click();
      await page.getByText('Score a real game', { exact: true }).waitFor();
      await score.click();
      await button('Start scoring').click();
      expect(await bid.innerText()).toBe('–');
    } finally {
      await page.close();
    }
  },
  60_000,
);

it('centers the dealer with long names on compact screens and transfers the token after a resize', async () => {
  const page = await stage.browser.newPage({
    viewport: { width: 320, height: 568 },
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  try {
    page.setDefaultTimeout(6000);
    await page.goto(new URL('/skull-king/score', stage.url).href);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    if (await button('Come in').isVisible()) await button('Come in').click();
    await page.locator('#tcrew-0').fill('WWWWWWWWWWWWWWWW');
    await button('Start scoring').click();
    await button('Skip shuffle').click();
    const winner = page.locator('.draw-winner');
    const name = await winner.locator('strong').innerText();
    expect(await page.getByRole('status').filter({ hasText: 'deals first' }).innerText()).toContain(name);
    for (const [width, height] of [
      [320, 568],
      [568, 320],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page
          .locator('.draw-card')
          .evaluateAll((cards) =>
            cards.every((c) => c.scrollHeight <= c.clientHeight && c.clientHeight === c.clientWidth),
          ),
      ).toBe(true);
      const box = await winner.boundingBox();
      if (!box) throw new Error('Missing dealer card');
      expect(Math.abs(box.x + box.width / 2 - width / 2)).toBeLessThan(1);
      expect(await page.locator('.dealer-draw').evaluate((el) => el.scrollHeight <= innerHeight)).toBe(true);
    }
    await button('Start bidding').click();
    await page.locator('.transferring > .draw-token').waitFor();
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.locator('.dealer-draw').waitFor({ state: 'detached' });
    expect(await page.locator('.pcard .tk-dealer').getAttribute('aria-label')).toContain('Dealer · ' + name + ' ·');
  } finally {
    await page.close();
  }
}, 30000);
it('keeps the drawn dealer through reload, rotation and round corrections', async () => {
  const page = await stage.browser.newPage({ reducedMotion: 'no-preference' });
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const act = (name: string) => page.locator('[data-act="' + name + '"]').click();
  try {
    page.setDefaultTimeout(6000);
    await page.goto(new URL('/skull-king/score', stage.url).href);
    if (await button('Come in').isVisible()) await button('Come in').click();
    await button('Start scoring').click();
    const squares = () =>
      page.locator('.draw-card').evaluateAll(
        (cards) =>
          cards.length > 0 &&
          cards.every((card) => {
            const box = card.getBoundingClientRect();
            return box.width > 0 && Math.abs(box.width - box.height) < 0.1 && card.scrollHeight <= card.clientHeight;
          }),
      );
    await button('Skip shuffle').waitFor();
    expect(await squares()).toBe(true);
    await button('Skip shuffle').press('Enter');
    expect(await squares()).toBe(true);
    const centerError = await page.locator('.draw-winner .draw-card').evaluate((card) => {
      const box = card.getBoundingClientRect();
      return Math.abs(box.x + box.width / 2 - innerWidth / 2);
    });
    expect(centerError).toBeLessThan(1);
    const seat = await page.evaluate(
      () => JSON.parse(localStorage.getItem('skullking-tavern.tracker.v1') ?? '{}').firstDealer as number,
    );
    const label = (i: number) => 'Dealer · Pirate ' + (i + 1) + ' · Seat ' + (i + 1);
    const dealer = () => page.locator('.pcard .tk-dealer').getAttribute('aria-label');
    expect(await page.locator('.draw-winner strong').innerText()).toBe('Pirate ' + (seat + 1));
    await page.waitForTimeout(2300);
    expect(await button('Start bidding').isVisible()).toBe(true);
    expect(
      await button('Start bidding').evaluate((el) => [
        getComputedStyle(el).backgroundColor,
        getComputedStyle(el).color,
      ]),
    ).toEqual(['rgb(88, 204, 2)', 'rgb(19, 43, 51)']);
    expect(await page.locator('.draw-winner .draw-token').innerText()).toBe('D');
    await button('Start bidding').click();
    await page.locator('.transferring > .draw-token').waitFor();
    expect(await page.locator('.pcard .tk-dealer').isVisible()).toBe(false);
    await page.locator('.dealer-draw').waitFor({ state: 'detached' });
    expect(await page.locator('.pcard .tk-dealer').isVisible()).toBe(true);
    expect(await page.locator('.tk-top .tk-dealer').count()).toBe(0);
    expect(await page.locator('.pcard').nth(seat).locator('.tk-dealer').innerText()).toBe('D');
    await expect.poll(dealer).toBe(label(seat));
    await page.reload();
    await expect.poll(dealer).toBe(label(seat));
    expect(await page.locator('.dealer-draw').count()).toBe(0);
    for (const phase of ['trkBid', 'trkWon']) {
      for (let i = 0; i < 4; i++) {
        if (phase === 'trkBid') await page.locator('.bid-toggle').nth(i).click();
        else await pick(page, i);
        await page.keyboard.press(i === 0 ? 'End' : 'Home');
      }
      await act(phase === 'trkBid' ? 'trkLock' : 'trkCheck');
    }
    expect(await page.locator('.sheet .tk-dealer').getAttribute('aria-label')).toBe(label(seat));
    await act('trkNext');
    await expect.poll(dealer).toBe(label((seat + 1) % 4));
    await act('trkBoard');
    expect(await page.locator('.sheet .tk-dealer').getAttribute('aria-label')).toBe(label((seat + 1) % 4));
    const row = page.locator('.editable[data-r="0"]');
    expect(await row.locator('.cell').nth(seat).locator('.tk-dealer-mark').innerText()).toBe('Dealer');
    await row.click();
    await expect.poll(dealer).toBe(label(seat));
    await pick(page, 0);
    await page.keyboard.press('Home');
    await page.reload();
    await expect.poll(dealer).toBe(label(seat));
    await act('trkBoard');
    const standings = page.locator('.sheet .lb .total');
    expect(await standings.allTextContents()).toEqual(['20', '10', '10', '10']);
    expect(await page.locator('.sheet .tk-dealer').getAttribute('aria-label')).toBe(label((seat + 1) % 4));
    await page.locator('.sheet button[data-act="closeSheet"]').click();
    await pick(page, 1);
    await page.keyboard.press('End');
    await act('trkSave');
    expect(await standings.allTextContents()).toEqual(['10', '10', '-10', '-10']);
    expect(await page.locator('.sheet .tk-dealer').getAttribute('aria-label')).toBe(label((seat + 1) % 4));
    await page.locator('.sheet button[data-act="closeSheet"]').click();
    await expect.poll(dealer).toBe(label((seat + 1) % 4));
  } finally {
    await page.close();
  }
}, 60000);

it.each([320, 390, 1440])(
  'keeps all eleven bid choices tappable and separates zero from pending at %i px',
  async (width) => {
    const page = await stage.browser.newPage({ viewport: { width, height: 720 }, reducedMotion: 'reduce' });
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    try {
      await page.goto(new URL('/skull-king/score', stage.url).href);
      if (await button('Come in').isVisible()) await button('Come in').click();
      await page.locator('#tcrew-0').fill('Alexandria Jones');
      await button('Start scoring').click();
      await page.evaluate(() => {
        const key = 'skullking-tavern.tracker.v1';
        const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
        saved.log[0].cards = 10;
        saved.schedule[0] = 10;
        localStorage.setItem(key, JSON.stringify(saved));
      });
      await page.reload();
      const lock = button('Lock in bids');
      await lock.waitFor();
      expect(await lock.isDisabled()).toBe(true);
      const values = page.locator('.bid-value');
      expect(await values.allInnerTexts()).toEqual(['–', '–', '–', '–']);
      const first = values.first(),
        toggles = page.locator('.bid-toggle');
      await toggles.first().press('Enter');
      const slider = page.getByRole('slider');
      expect(await slider.count()).toBe(1);
      expect(await slider.getAttribute('aria-valuetext')).toBe('Not entered');
      expect(await first.innerText()).toBe('–');
      await page.keyboard.press('Home');
      expect(await first.innerText()).toBe('0');
      expect(await page.locator('.bid-progress').innerText()).toContain('1 of 4 entered');
      await page.keyboard.press('Escape');
      expect(await toggles.first().evaluate((el) => el === document.activeElement)).toBe(true);
      await toggles.first().press('Enter');
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      expect(await first.innerText()).toBe('9');
      await page.keyboard.press('ArrowRight');
      expect(await first.innerText()).toBe('10');
      for (const i of [1, 2, 3]) {
        await toggles.nth(i).click();
        expect(await slider.count()).toBe(1);
        await page.keyboard.press('0');
      }
      expect(await lock.isEnabled()).toBe(true);
      expect(await page.locator('.bid-progress').innerText()).toContain('10 bids for 10 tricks');
      await page.reload();
      expect(await lock.isEnabled()).toBe(true);
      await lock.click();
      // The count offers the same eleven choices on the same slider, and nothing is entered yet.
      await pick(page, 0);
      expect(await slider.count()).toBe(1);
      expect(await slider.getAttribute('aria-valuetext')).toBe('Not entered');
      expect(await page.locator('.bid-panel:not([inert]) .bid-stops span').count()).toBe(11);
      expect(await values.allInnerTexts()).toEqual(['–', '–', '–', '–']);
    } finally {
      await page.close();
    }
  },
  45000,
);
it('keeps the player cards and slider in reach from two to eight seats', async () => {
  const page = await stage.browser.newPage({ viewport: { width: 360, height: 675 }, reducedMotion: 'reduce' });
  try {
    await page.goto(new URL('/skull-king/score', stage.url).href);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    if (await btn('Come in').isVisible()) await btn('Come in').click();
    for (let j = 4; j < 8; j++) await btn('Add player').click();
    await page.locator('#tcrew-0').fill('Alexandria Jones');
    await btn('Start scoring').click();
    const key = 'skullking-tavern.tracker.v1';
    const saved = await page.evaluate((k) => localStorage.getItem(k), key);
    if (!saved) throw new Error('No scoresheet');
    for (let cards = 1; cards <= 10; cards++) {
      const count = 2 + ((cards - 1) % 7);
      await page.evaluate(
        ({ saved, key, count, cards }) => {
          const t = JSON.parse(saved);
          t.seats = t.seats.slice(0, count);
          t.log[0].bids = t.log[0].bids.slice(0, count);
          t.firstDealer = count - 1;
          const first = t.log[0];
          t.cur = cards - 1;
          t.log = Array.from({ length: cards }, (_, i) => ({
            ...first,
            cards: i + 1,
            done: i < t.cur,
            bids: i < t.cur ? Array(count).fill(0) : first.bids,
            tricks: i < t.cur ? Array(count).fill(0) : first.tricks.slice(0, count),
          }));
          localStorage.setItem(key, JSON.stringify(t));
        },
        { saved, key, count, cards },
      );
      await page.emulateMedia({ colorScheme: count % 2 === 0 ? 'dark' : 'light' });
      await page.reload();
      await page.locator('.bid-value').first().waitFor();
      expect(await page.locator('.bid-card').count()).toBe(count);
      expect(await page.locator('.bid-head').innerText()).toContain('Round ' + cards + ' of 10');
      for (const width of [320, 360, 390, 760, 1024, 1100, 1366]) {
        await page.setViewportSize({ width, height: 675 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          String(width) + 'px at ' + count,
        ).toBe(true);
        expect(
          await page.locator('.bid-toggle').evaluateAll((nodes) =>
            nodes.every((node) => {
              const r = node.getBoundingClientRect(),
                card = node.closest('.bid-card')?.getBoundingClientRect();
              return card && r.width >= 44 && r.height >= 44 && r.left >= card.left && r.right <= card.right;
            }),
          ),
          String(width) + 'px at ' + count,
        ).toBe(true);
      }
      await page.setViewportSize({ width: 360, height: 675 });
      await page.locator('.bid-toggle').last().click();
      expect(await page.locator('.bid-panel:not([inert]) .bid-stops span').count()).toBe(cards + 1);
      await page.locator('.bid-panel:not([inert]) .bid-stops span').last().click();
      expect(await page.locator('.bid-value').last().innerText()).toBe(String(cards));
      expect(await btn('Lock in bids').isDisabled()).toBe(true);
    }
  } finally {
    await page.close();
  }
}, 60000);

it('accepts a deliberate zero and a touch drag but ignores a vertical scroll', async () => {
  const page = await stage.browser.newPage({
    hasTouch: true,
    viewport: { width: 390, height: 700 },
    reducedMotion: 'reduce',
  });
  try {
    await page.goto(new URL('/skull-king/score', stage.url).href);
    const btn = (name: string) => page.getByRole('button', { name, exact: true });
    if (await btn('Come in').isVisible()) await btn('Come in').click();
    await btn('Start scoring').click();
    const cdp = await page.context().newCDPSession(page);
    const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const toggle = page.locator('.bid-toggle'),
      value = page.locator('.bid-value').first();
    await toggle.first().tap();
    const rail = page.locator('.bid-track').first();
    const box = await rail.boundingBox();
    if (!box) throw new Error('Missing rail');
    const x = box.x + 3,
      y = box.y + 5;
    await touch('touchStart', x, y);
    await touch('touchMove', x + 2, y - 60);
    await touch('touchEnd', x, y - 60);
    expect(await value.innerText()).toBe('–');
    await page.locator('.bid-slider').first().locator('.bid-stops span').first().tap();
    expect(await value.innerText()).toBe('0');
    const r = await rail.boundingBox();
    if (!r) throw new Error('Missing rail');
    await touch('touchStart', r.x, r.y + 4);
    for (let step = 1; step <= 8; step++) await touch('touchMove', r.x + (r.width * step) / 8, r.y + 4);
    await expect.poll(() => value.innerText()).toBe('1');
    await touch('touchEnd', 0, 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await toggle.nth(1).tap();
    expect(
      await page
        .locator('.bid-panel')
        .first()
        .evaluate((el) => getComputedStyle(el).transitionDuration),
    ).toContain('0.24s');
    await expect.poll(() => rail.evaluate((el) => el.closest('.bid-panel')?.getBoundingClientRect().height)).toBe(0);
    expect(await page.getByRole('slider').count()).toBe(1);
    await page.reload();
    expect(await value.innerText()).toBe('1');
  } finally {
    await page.close();
  }
}, 45000);

it.each([390, 1366])(
  'tracks fractions continuously and settles on whole bids at %i px',
  async (width) => {
    const page = await stage.browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: width === 390,
      reducedMotion: 'reduce',
    });
    try {
      await page.goto(new URL('/skull-king/score', stage.url).href);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      if (await button('Come in').isVisible()) await button('Come in').click();
      await button('Start scoring').click();
      await page.locator('.bid-toggle').first().click();
      const slide = page.locator('.bid-slider').first(),
        rail = slide.locator('.bid-track'),
        value = page.locator('.bid-value').first();
      const state = () =>
        slide.evaluate((el) => {
          const thumb = el.querySelector('.bid-thumb'),
            fill = el.querySelector('.bid-fill'),
            track = el.querySelector('.bid-track');
          if (!thumb || !fill || !track) throw new Error('Missing slider');
          const t = track.getBoundingClientRect(),
            b = thumb.getBoundingClientRect(),
            // The middle of the thumb runs from half its width in to half its width short of the end.
            run = t.width - b.width,
            from = t.left + b.width / 2;
          return {
            thumb: (b.left + b.width / 2 - from) / run,
            fill: (fill.getBoundingClientRect().right - from) / run,
            duration: getComputedStyle(thumb).transitionDuration.split(',')[0],
            size: b.width,
            height: el.clientHeight,
          };
        });
      const saved = () =>
        page.evaluate(
          () => JSON.parse(localStorage.getItem('skullking-tavern.tracker.v1') ?? '{}').log[0].bids[0] as number | null,
        );
      const box = await rail.boundingBox();
      if (!box) throw new Error('Missing rail');
      const x = (f: number) => box.x + 18 + (box.width - 36) * f,
        y = box.y + 4;
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', f: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x: x(f), y }],
        });
      expect((await state()).size).toBeCloseTo(36, 1);
      expect((await state()).height).toBeGreaterThanOrEqual(44);
      if (width === 390) {
        await touch('touchStart', 0);
        await touch('touchMove', 0.2);
        await touch('touchMove', 0.75);
        await expect.poll(() => value.innerText()).toBe('1');
        await touch('touchCancel', 0);
        await expect.poll(() => value.innerText()).toBe('–');
        expect(await saved()).toBeNull();
      }
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      if (width === 390) await touch('touchStart', 0);
      else {
        await page.mouse.move(x(0), y);
        await page.mouse.down();
      }
      for (const f of [0.12, 0.24, 0.33, 0.41, 0.53, 0.68, 0.77]) {
        if (width === 390) await touch('touchMove', f);
        else await page.mouse.move(x(f), y);
        await expect.poll(async () => Math.abs((await state()).thumb - f)).toBeLessThan(0.01);
        const at = await state();
        expect(Math.abs(at.fill - f)).toBeLessThan(0.01);
        expect(at.duration).toBe('0s');
        expect(await value.innerText()).toBe(String(Math.round(f)));
        expect(await saved()).toBeNull();
      }
      if (width === 390) await touch('touchEnd', 0);
      else await page.mouse.up();
      expect((await state()).duration).toBe('0.28s');
      await expect.poll(async () => (await state()).thumb).toBeCloseTo(1, 3);
      expect(await saved()).toBe(1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await slide.locator('.bid-stops span').first().click();
      expect((await state()).duration).toBe('0s');
      expect((await state()).thumb).toBeCloseTo(0, 3);
      expect(await saved()).toBe(0);
    } finally {
      await page.close();
    }
  },
  45000,
);

it.each(['light', 'dark'] as const)(
  'matches enabled scoresheet actions to the progress bar in %s mode',
  async (colorScheme) => {
    const page = await stage.browser.newPage({
      colorScheme,
      reducedMotion: 'reduce',
      viewport: { width: colorScheme === 'light' ? 390 : 1366, height: 844 },
    });
    try {
      await page.goto(new URL('/skull-king/score', stage.url).href);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      if (await button('Come in').isVisible()) await button('Come in').click();
      const action = (name: string) => page.locator('[data-act="' + name + '"]');
      const color = (name: string) =>
        action(name).evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
      const start = await color('trkStart');
      await action('trkStart').click();
      const pending = await color('trkLock');
      expect(await action('trkLock').isDisabled()).toBe(true);
      for (let i = 0; i < 4; i++) {
        await page.locator('.bid-toggle').nth(i).click();
        await page.keyboard.press(i === 0 ? 'End' : 'Home');
      }
      const ready = await color('trkLock');
      expect(await action('trkLock').isEnabled()).toBe(true);
      await action('trkLock').click();
      const bar = await page.locator('.tk-top .bar > i').evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(ready[0]).toBe(bar);
      expect(pending[0]).not.toBe(bar);
      expect(start).toEqual(ready);
      // The way on from the count is shut the way the lock is, and opens in the bar's green.
      expect(await action('trkCheck').isDisabled()).toBe(true);
      expect(await color('trkCheck')).toEqual(pending);
      for (let i = 0; i < 4; i++) {
        await pick(page, i);
        await page.keyboard.press(i === 0 ? 'End' : 'Home');
      }
      expect(await action('trkCheck').isEnabled()).toBe(true);
      expect(ready[0]).toBe('rgb(88, 204, 2)');
      expect(await color('trkCheck')).toEqual(ready);
      await action('trkCheck').click();
      expect(await color('trkNext')).toEqual(ready);
      const luminance = (rgb: string) =>
        (rgb.match(/\d+/g) ?? []).reduce((sum, v, i) => {
          const x = Number(v) / 255;
          return sum + [0.2126, 0.7152, 0.0722][i] * (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
        }, 0);
      for (const pair of [ready, pending]) {
        const [bg, fg] = pair.map(luminance);
        expect((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await page.close();
    }
  },
  45000,
);

it.each([
  [390, 664],
  [390, 844],
  [360, 740],
  [1366, 900],
])(
  'keeps physical setup controls in view at %i × %i',
  async (width, height) => {
    const page = await stage.browser.newPage({
      viewport: { width, height },
      reducedMotion: 'reduce',
      colorScheme: height === 740 ? 'dark' : 'light',
    });
    const act = (action: string) => page.locator('[data-act="' + action + '"]');
    try {
      page.setDefaultTimeout(5000);
      await page.goto(new URL('/skull-king/score', stage.url).href);
      const enter = page.getByRole('button', { name: 'Come in', exact: true });
      if (await enter.isVisible()) await enter.click();
      await act('trkCrewRm').last().click();
      await act('trkCrewRm').last().click();
      expect(await act('trkCrewRm').count()).toBe(0);
      for (let seats = 2; seats <= 8; seats++) {
        if (seats > 2) await act('trkCrewAdd').click();
        expect(await page.locator('[data-tcrew]').count()).toBe(seats);
        if (seats === 3) {
          for (const [i, name] of ['Sroyona', 'Niklas', 'Oliver'].entries())
            await page.locator('#tcrew-' + i).fill(name);
          expect(await page.locator('.quick-list').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollHeight <= innerHeight &&
              document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true);
        expect(
          await act('trkOptions').evaluate(
            (el) =>
              el.getBoundingClientRect().bottom <=
              (document.querySelector('.quick-setup footer')?.getBoundingClientRect().top ?? 0),
          ),
        ).toBe(true);
      }
      expect(await act('trkCrewAdd').count()).toBe(0);
      await page.locator('#tcrew-7').fill('Alexandria Jones');
      expect(await act('trkFormat').count()).toBe(5);
      for (const preset of await act('trkFormat').all()) {
        await preset.click();
        expect(await preset.getAttribute('aria-pressed')).toBe('true');
      }
      await act('trkOptions').press('Enter');
      expect(await page.getByRole('dialog').isVisible()).toBe(true);
      expect(await act('trkTog').count()).toBe(4);
      await page.keyboard.press('Escape');
      await page.locator('.sheet').waitFor({ state: 'detached' });
      await page.waitForSelector('.quick-options:focus');
      await act('trkScoring').last().click();
      await act('trkOptions').click();
      expect(await act('trkTog').count()).toBe(5);
      for (const option of await act('trkTog').all()) await option.click();
      await page.getByRole('button', { name: 'Done' }).click();
      await page.getByText('5 on', { exact: false }).first().waitFor();
      await page.reload();
      if (await enter.isVisible()) await enter.click();
      await act('trkOptions').click();
      expect(await page.locator('.sheet [aria-pressed="true"]').count()).toBe(5);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.quick-options:focus');
      await act('trkStart').click();
      await page.locator('.bid-toggle').first().waitFor();
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('skullking-tavern.tracker.v1') ?? 'null'),
      );
      expect(saved.cfg).toMatchObject({
        format: 'whirl',
        scoring: 'rascal',
        loot: true,
        whale: true,
        abilities: true,
        cannonball: true,
        kraken: true,
      });
      expect(saved.seats).toHaveLength(8);
      expect(saved.seats[0].name).toBe('Sroyona');
      expect(saved.seats[7].name).toBe('Alexandria Jones');
    } finally {
      await page.close();
    }
  },
  60000,
);

it.each([
  [390, 844],
  [1366, 900],
])(
  'draws the table options on the sheet the round results come on at %i × %i',
  async (width, height) => {
    const page = await stage.browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
    const act = (action: string) => page.locator('[data-act="' + action + '"]');
    /** What makes a sheet the sheet: where it is, how big, its edges, how it arrives, what is behind it. */
    const look = () =>
      page.evaluate(async () => {
        const sheet = document.querySelector('.sheet'),
          scrim = document.querySelector('.sheet-scrim'),
          inner = document.querySelector('.sheet > .in');
        if (!sheet || !scrim || !inner) throw new Error('No sheet');
        // Where it comes to rest: it is measured once it has arrived.
        await Promise.all(sheet.getAnimations().map((a) => a.finished));
        const s = getComputedStyle(sheet),
          b = getComputedStyle(scrim),
          i = getComputedStyle(inner),
          box = sheet.getBoundingClientRect();
        return {
          tag: sheet.tagName + ' ' + sheet.getAttribute('role') + ' in ' + sheet.parentElement?.id,
          position: s.position,
          left: Math.round(box.left),
          right: Math.round(innerWidth - box.right),
          width: Math.round(box.width),
          // A phone's sheet stands on the bottom edge; a wider window's is in the middle.
          anchor: Math.abs(
            Math.round(innerWidth < 700 ? innerHeight - box.bottom : box.top + box.height / 2 - innerHeight / 2),
          ),
          radius: s.borderRadius,
          border: s.border,
          shadow: s.boxShadow,
          // The room around what it holds. Under the last button it is the same, whoever it belongs to.
          padding: [s.paddingTop, s.paddingRight, s.paddingLeft].join(' '),
          under: Math.round(
            box.bottom -
              Math.max(...Array.from(sheet.querySelectorAll('.btn'), (b) => b.getBoundingClientRect().bottom)),
          ),
          maxHeight: s.maxHeight,
          overflow: s.overflowY + ' ' + s.overscrollBehaviorY,
          layer: s.zIndex,
          motion: [s.animationName, s.animationDuration, s.animationTimingFunction].join(' '),
          column: [i.display, i.flexDirection, i.gap, i.maxWidth].join(' '),
          scrim: [b.position, b.inset, b.zIndex, b.backgroundColor, b.animationName, b.animationDuration].join(' '),
          scrimCloses: scrim.getAttribute('data-act'),
        };
      });
    const still = () =>
      page.evaluate(
        () =>
          document.documentElement.scrollHeight <= innerHeight &&
          document.documentElement.scrollWidth <= innerWidth &&
          scrollY === 0,
      );
    try {
      page.setDefaultTimeout(6000);
      await page.goto(new URL('/skull-king/score', stage.url).href);
      const enter = page.getByRole('button', { name: 'Come in', exact: true });
      if (await enter.isVisible()) await enter.click();
      await act('trkScoring').last().click();
      expect(await page.locator('dialog, .sheet, [data-act="trkTog"]').count()).toBe(0);
      expect(await still()).toBe(true);

      await act('trkOptions').click();
      const options = await look();
      expect(await still()).toBe(true);
      expect(
        await page.evaluate(() => document.activeElement?.matches('.sheet[role="dialog"][aria-modal="true"]')),
      ).toBe(true);
      expect(await page.getByRole('dialog', { name: 'Table options' }).isVisible()).toBe(true);
      // The keyboard stays on the sheet: nothing of the setup screen behind it can be reached.
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.closest('.quick-setup') == null)).toBe(true);
      }
      const done = page.getByRole('button', { name: 'Done', exact: true });
      expect(await done.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color])).toEqual([
        'rgb(88, 204, 2)',
        'rgb(19, 43, 51)',
      ]);
      expect((await done.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      // With room for every switch nothing scrolls, and Done is below the last one, not over it.
      expect(
        await page.evaluate(() => {
          const last = Array.from(document.querySelectorAll('.sheet .toggle')).at(-1),
            done = document.querySelector('.sheet .sheet-foot .btn'),
            sheet = document.querySelector('.sheet');
          if (!last || !done || !sheet) throw new Error('No sheet');
          return [
            sheet.scrollHeight <= sheet.clientHeight,
            done.getBoundingClientRect().top - last.getBoundingClientRect().bottom >= 8,
          ];
        }),
      ).toEqual([true, true]);
      // A switch does not draw the sheet again: it would rise a second time.
      await page.locator('.sheet').evaluate((el) => el.setAttribute('data-same', '1'));
      const loot = page.locator('[data-act="trkTog"][data-k="loot"]');
      const was = await loot.getAttribute('aria-pressed');
      await loot.click();
      expect(await loot.getAttribute('aria-pressed')).not.toBe(was);
      expect(await page.locator('.sheet[data-same]').count()).toBe(1);
      // It slides away like any sheet, and the keyboard is back where it was.
      await done.click();
      await page.locator('.sheet.leaving').waitFor();
      await page.locator('.sheet').waitFor({ state: 'detached' });
      await page.waitForSelector('.quick-options:focus');
      expect(await still()).toBe(true);
      // A tap beside it closes it too, as it does every sheet.
      await act('trkOptions').click();
      expect(await loot.getAttribute('aria-pressed')).not.toBe(was);
      await page.locator('.sheet-scrim').click({ position: { x: 8, y: 8 } });
      await page.locator('.sheet').waitFor({ state: 'detached' });
      await page.waitForSelector('.quick-options:focus');

      // A window too short for five switches: they scroll inside the sheet, under a Done that stays.
      await page.setViewportSize({ width, height: 420 });
      await act('trkOptions').click();
      const sheet = page.locator('.sheet');
      const reach = () =>
        page.evaluate(() => {
          const sheet = document.querySelector('.sheet'),
            done = document.querySelector('.sheet .sheet-foot .btn');
          if (!sheet || !done) throw new Error('No sheet');
          const d = done.getBoundingClientRect(),
            s = sheet.getBoundingClientRect();
          return {
            scrolls: sheet.scrollHeight > sheet.clientHeight,
            at: sheet.scrollTop,
            inSheet: d.top >= s.top && d.bottom <= s.bottom && d.bottom <= innerHeight,
            onTop: document.elementFromPoint(d.left + d.width / 2, d.top + d.height / 2) === done,
            fits: s.top >= 0 && s.bottom <= innerHeight,
            page: scrollY,
          };
        });
      // The sheet has arrived. A window this short may have scrolled the setup screen to reach the button.
      await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const page0 = await page.evaluate(() => scrollY);
      expect(await reach()).toEqual({ scrolls: true, at: 0, inSheet: true, onTop: true, fits: true, page: page0 });
      await sheet.hover();
      await page.mouse.wheel(0, 2000);
      await expect.poll(async () => (await reach()).at).toBeGreaterThan(0);
      await page.mouse.wheel(0, 2000);
      // The sheet keeps the scroll to itself: at its end the screen behind it has not moved.
      expect(await reach()).toMatchObject({ inSheet: true, onTop: true, fits: true, page: page0 });
      await page.keyboard.press('Escape');
      await sheet.waitFor({ state: 'detached' });
      await page.waitForSelector('.quick-options:focus');
      await page.setViewportSize({ width, height });

      // The round results: the same element, with a verdict's colour and its own body.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await act('trkStart').click();
      for (let i = 0; i < 4; i++) {
        await page.locator('.bid-toggle').nth(i).click();
        await page.keyboard.press(i === 0 ? 'End' : 'Home');
      }
      await act('trkLock').click();
      for (let i = 0; i < 4; i++) {
        await pick(page, i);
        await page.keyboard.press(i === 0 ? 'End' : 'Home');
      }
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await act('trkCheck').click();
      await page.locator('.sheet.good').waitFor();
      // Whole pixels: the two sheets are not the same height, and a sheet stands on a fraction of one.
      const { under, ...shape } = await look();
      expect(shape).toEqual({ ...options, under: undefined });
      expect(Math.abs(under - options.under)).toBeLessThanOrEqual(1);
      expect(await page.getByRole('dialog', { name: 'Round results' }).isVisible()).toBe(true);
      expect(await page.locator('.sheet .res').count()).toBe(4);
      expect(await act('trkNext').isVisible()).toBe(true);
    } finally {
      await page.close();
    }
  },
  60000,
);

/* ---------- counting the tricks ---------- */

const SHEET_KEY = 'skullking-tavern.tracker.v1';
interface CountSetup {
  names: string[];
  cards: number;
  bids: number[];
  /** Optional rules of the table, as the setup screen would have saved them. */
  cfg?: Record<string, boolean | string>;
}
/**
 * A scoresheet started on the setup screen, with round one given `cards` cards and every bid, on
 * the screen that counts the tricks. The round is set in the saved sheet, as the other tests here
 * do for a round the setup screen cannot reach in one step, and the page is loaded again.
 */
async function openCount(page: Page, stageUrl: string, { names, cards, bids, cfg = {} }: CountSetup): Promise<void> {
  const act = (name: string) => page.locator('[data-act="' + name + '"]');
  await page.goto(new URL('/skull-king/score', stageUrl).href);
  const enter = page.getByRole('button', { name: 'Come in', exact: true });
  if (await enter.isVisible()) await enter.click();
  await page.locator('#tcrew-0').waitFor();
  for (let n = await page.locator('[data-tcrew]').count(); n < names.length; n++) await act('trkCrewAdd').click();
  for (let n = await page.locator('[data-tcrew]').count(); n > names.length; n--) await act('trkCrewRm').last().click();
  for (const [i, name] of names.entries()) await page.locator('#tcrew-' + i).fill(name);
  await act('trkStart').click();
  await page.locator('.bid-toggle').first().waitFor();
  await page.evaluate(
    ({ key, cards, bids, cfg }) => {
      const t = JSON.parse(localStorage.getItem(key) ?? '{}');
      Object.assign(t.cfg, cfg);
      t.firstDealer = 0;
      t.schedule[0] = cards;
      t.log[0].cards = cards;
      t.log[0].bids = bids;
      t.phase = 'tricks';
      localStorage.setItem(key, JSON.stringify(t));
    },
    { key: SHEET_KEY, cards, bids, cfg },
  );
  await page.reload();
  await page.locator('.won-toggle').first().waitFor();
}
/** The tricks of round one as the sheet has saved them. */
const savedTricks = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').log[0].tricks as (number | null)[], SHEET_KEY);
/** Nothing of the page is out of the window, and it has not been scrolled. */
const still = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollHeight <= innerHeight &&
      document.documentElement.scrollWidth <= innerWidth &&
      scrollY === 0,
  );
/** Every button of the count is a target of 44 px, and none sticks out of the window sideways. */
const targets = (page: Page) =>
  page.locator('.counting button, .won-footer button').evaluateAll((buttons) =>
    buttons
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { name: b.className, width: r.width, height: r.height, left: r.left, right: r.right };
      })
      .filter((b) => b.width < 44 || b.height < 44 || b.left < 0 || b.right > innerWidth),
  );

it.each(['light', 'dark'] as const)(
  'keeps a three-player count, its open slider and Check in view at 390 × 844 in %s mode',
  async (colorScheme) => {
    const page = await stage.browser.newPage({
      viewport: { width: 390, height: 844 },
      colorScheme,
      reducedMotion: 'reduce',
    });
    try {
      page.setDefaultTimeout(6000);
      await openCount(page, stage.url, { names: ['Sroyona', 'Niklas', 'Oliver'], cards: 6, bids: [3, 2, 0] });
      const check = page.locator('[data-act="trkCheck"]'),
        values = page.locator('.won-card .bid-value'),
        slider = page.getByRole('slider');
      const look = (el: typeof check) =>
        el.evaluate((node) => [getComputedStyle(node).backgroundColor, getComputedStyle(node).color]);
      // The study's B: a pool, compact cards, and no chips or row of Undo, Set zero and +1.
      expect(await page.getByRole('heading', { name: 'Count the tricks' }).isVisible()).toBe(true);
      expect(await page.locator('[data-act="trkTrick"], .chips').count()).toBe(0);
      expect(await page.getByText(/Undo|Set zero|\+1 trick/).count()).toBe(0);
      expect(await page.locator('.pool-count').innerText()).toBe('6 left');
      expect(await page.locator('.pool-tile').count()).toBe(6);
      expect(await page.locator('.won-card .pname').allInnerTexts()).toEqual(['Sroyona', 'Niklas', 'Oliver']);
      expect(await page.locator('.won-bid').allInnerTexts()).toEqual(['Bid 3', 'Bid 2', 'Bid 0']);
      expect(await values.allInnerTexts()).toEqual(['–', '–', '–']);
      const dealer = page.locator('.won-card').first().locator('.tk-dealer');
      expect(await dealer.innerText()).toBe('D');
      expect(await dealer.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(255, 200, 0)');
      expect(await page.locator('.pcard .tk-dealer').count()).toBe(1);
      expect(await slider.count()).toBe(0);
      expect(await still(page)).toBe(true);

      // A pirate is picked: the slider is in their card, nothing is entered, and nothing left the window.
      await pick(page, 2);
      expect(await slider.count()).toBe(1);
      expect(await slider.getAttribute('aria-label')).toBe('Tricks won by Oliver');
      expect(await slider.getAttribute('aria-valuetext')).toBe('Not entered');
      expect(await slider.evaluate((el) => el === document.activeElement)).toBe(true);
      expect(await values.allInnerTexts()).toEqual(['–', '–', '–']);
      expect(await savedTricks(page)).toEqual([null, null, null]);
      const inView = () =>
        page.evaluate(() => {
          const check = document.querySelector('[data-act="trkCheck"]'),
            open = document.querySelector('.bid-panel:not([inert])')?.closest('.won-card'),
            rail = document.querySelector('.bid-panel:not([inert]) .bid-slider');
          if (!check || !open || !rail) throw new Error('No open slider');
          const c = check.getBoundingClientRect(),
            o = open.getBoundingClientRect();
          return {
            check: c.top >= 0 && c.bottom <= innerHeight,
            onTop: document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2)?.closest('button') === check,
            under: c.top >= o.bottom,
            card: o.top >= 0 && o.bottom <= innerHeight,
            tall: rail.getBoundingClientRect().height >= 44,
          };
        });
      expect(await inView()).toEqual({ check: true, onTop: true, under: true, card: true, tall: true });
      expect(await still(page)).toBe(true);
      expect(await targets(page)).toEqual([]);

      // Shut, in the muted colours of the lock; then open, in the green of the progress bar.
      expect(await check.isDisabled()).toBe(true);
      const bar = await page.locator('.tk-top .bar > i').evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bar).toBe('rgb(88, 204, 2)');
      const shut = await look(check);
      expect(shut[0]).not.toBe(bar);
      await page.keyboard.press('1');
      expect(await page.locator('.pool-count').innerText()).toBe('5 left');
      expect(await page.locator('.won-preview').nth(2).innerText()).toContain('Off by 1');
      // A tile of the pool has the pirate's letter and colour.
      const tile = page.locator('.pool-tile').first();
      expect(await tile.innerText()).toBe('O');
      expect(await tile.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgb(206, 130, 255)');
      await page.keyboard.press('0'); // a deliberate zero
      expect(await values.allInnerTexts()).toEqual(['–', '–', '0']);
      expect(await page.locator('.won-preview').nth(2).innerText()).toContain('Made it');
      await pick(page, 0);
      await page.keyboard.press('4');
      await pick(page, 1);
      await page.keyboard.press('End'); // more than is left: the pool counts it, and stops nothing
      expect(await savedTricks(page)).toEqual([4, 6, 0]);
      expect(await page.locator('.pool-count').innerText()).toBe('4 over');
      expect(await page.locator('.pool-tile.over').count()).toBe(4);
      expect(await check.isDisabled()).toBe(true);
      expect(await page.locator('.won-note').innerText()).toContain('Tricks add up to 10');
      expect(await still(page)).toBe(true);
      await page.keyboard.press('2');
      expect(await savedTricks(page)).toEqual([4, 2, 0]);
      expect(await page.locator('.pool-count').innerText()).toBe('All assigned');
      expect(await check.isEnabled()).toBe(true);
      expect(await look(check)).toEqual([bar, 'rgb(19, 43, 51)']);
      expect(await inView()).toEqual({ check: true, onTop: true, under: true, card: true, tall: true });

      // A ten-card round: the pool is two rows, and all of it still fits.
      await page.evaluate((key) => {
        const t = JSON.parse(localStorage.getItem(key) ?? '{}');
        t.schedule[0] = t.log[0].cards = 10;
        localStorage.setItem(key, JSON.stringify(t));
      }, SHEET_KEY);
      await page.reload();
      expect(await values.allInnerTexts()).toEqual(['4', '2', '0']); // kept through the reload
      await pick(page, 2);
      expect(await page.locator('.pool-tile').count()).toBe(10);
      expect(await page.locator('.bid-panel:not([inert]) .bid-stops span').count()).toBe(11);
      expect(await inView()).toEqual({ check: true, onTop: true, under: true, card: true, tall: true });
      expect(await still(page)).toBe(true);
    } finally {
      await page.close();
    }
  },
  60000,
);

it.each([390, 1366])(
  'follows a drag of the count between whole tricks and settles on release at %i px',
  async (width) => {
    const touchy = width === 390;
    const page = await stage.browser.newPage({
      viewport: { width, height: 844 },
      hasTouch: touchy,
      reducedMotion: 'reduce',
    });
    try {
      page.setDefaultTimeout(6000);
      await openCount(page, stage.url, { names: ['Sroyona', 'Niklas', 'Oliver'], cards: 6, bids: [3, 2, 0] });
      await pick(page, 0);
      const slide = page.locator('.bid-panel:not([inert]) .bid-slider'),
        rail = slide.locator('.bid-track'),
        value = page.locator('.won-card .bid-value').first();
      // The slider is marked: one that was drawn again in the middle of a drag would have lost it.
      await slide.evaluate((el) => el.setAttribute('data-same', '1'));
      const state = () =>
        slide.evaluate((el) => {
          const thumb = el.querySelector('.bid-thumb'),
            fill = el.querySelector('.bid-fill'),
            track = el.querySelector('.bid-track');
          if (!thumb || !fill || !track) throw new Error('Missing slider');
          const t = track.getBoundingClientRect(),
            b = thumb.getBoundingClientRect(),
            // The middle of the thumb runs from half its width in to half its width short of the end.
            run = t.width - b.width,
            from = t.left + b.width / 2;
          return {
            thumb: (b.left + b.width / 2 - from) / run,
            fill: (fill.getBoundingClientRect().right - from) / run,
            duration: getComputedStyle(thumb).transitionDuration.split(',')[0],
            same: document.querySelectorAll('.bid-slider[data-same]').length,
            open: document.querySelectorAll('.bid-panel:not([inert])').length,
            dragging: el.classList.contains('dragging'),
          };
        });
      const box = await rail.boundingBox();
      if (!box) throw new Error('Missing rail');
      const x = (f: number) => box.x + 18 + (box.width - 36) * f,
        y = box.y + 4;
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', f: number, dy = 0) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x: x(f), y: y + dy }],
        });
      const down = async (f: number) => {
        if (touchy) return touch('touchStart', f);
        await page.mouse.move(x(f), y);
        await page.mouse.down();
      };
      const move = (f: number) => (touchy ? touch('touchMove', f) : page.mouse.move(x(f), y));
      const up = () => (touchy ? touch('touchEnd', 0) : page.mouse.up());

      if (touchy) {
        // A swipe up the page from the rail is a scroll: it enters nothing, not even a zero.
        await touch('touchStart', 0.02);
        await touch('touchMove', 0.03, -60);
        await touch('touchEnd', 0);
        expect(await value.innerText()).toBe('–');
        // A drag the browser takes away gives the count back.
        await touch('touchStart', 0);
        await touch('touchMove', 0.2);
        await touch('touchMove', 0.7);
        await expect.poll(() => value.innerText()).toBe('4');
        await touch('touchCancel', 0);
        await expect.poll(() => value.innerText()).toBe('–');
        expect(await savedTricks(page)).toEqual([null, null, null]);
      }

      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await down(0);
      for (const f of [0.12, 0.24, 0.33, 0.41, 0.53, 0.68, 0.77]) {
        await move(f);
        await expect.poll(async () => Math.abs((await state()).thumb - f)).toBeLessThan(0.01);
        const at = await state();
        // Under the finger, between two tricks, with no easing in the way.
        expect(Math.abs(at.fill - f)).toBeLessThan(0.01);
        expect(at.duration).toBe('0s');
        expect(at).toMatchObject({ same: 1, open: 1, dragging: true });
        // The card, the pool and the foot already say the nearest whole count. Nothing is saved.
        const n = Math.round(f * 6);
        expect(await value.innerText()).toBe(String(n));
        expect(await page.locator('.pool-count').innerText()).toBe(6 - n + ' left');
        expect(await page.locator('.won-footer .tk-msg b').innerText()).toBe(n + ' / 6');
        expect(await savedTricks(page)).toEqual([null, null, null]);
      }
      await up();
      // Let go at 4.6 tricks: it eases to five, and five is saved.
      expect((await state()).duration).toBe('0.28s');
      await expect.poll(async () => (await state()).thumb).toBeCloseTo(5 / 6, 3);
      expect(await state()).toMatchObject({ same: 1, open: 1, dragging: false });
      expect(await savedTricks(page)).toEqual([5, null, null]);
      expect(await value.innerText()).toBe('5');
      expect(await page.getByRole('slider').getAttribute('aria-valuetext')).toBe('5');

      // A tap on the rail, zero included.
      const zero = slide.locator('.bid-stops span').first();
      if (touchy) await zero.tap();
      else await zero.click();
      expect(await savedTricks(page)).toEqual([0, null, null]);
      expect(await value.innerText()).toBe('0');
      expect((await state()).same).toBe(1);

      // Another pirate: the first slider slides shut as the second slides open.
      const heights = () =>
        page
          .locator('.won-card .bid-panel')
          .evaluateAll((panels) => panels.map((p) => p.getBoundingClientRect().height));
      expect(
        await page
          .locator('.won-card .bid-panel')
          .first()
          .evaluate((el) => getComputedStyle(el).transitionDuration),
      ).toContain('0.24s');
      await pick(page, 1);
      await expect.poll(async () => (await heights()).map((h) => h > 0)).toEqual([false, true, false]);
      expect(await page.getByRole('slider').count()).toBe(1);
      expect(await page.getByRole('slider').getAttribute('aria-label')).toBe('Tricks won by Niklas');
      expect(await savedTricks(page)).toEqual([0, null, null]); // opening entered nothing
      await pick(page, 1); // the same card again: it shuts
      await expect.poll(async () => (await heights()).map((h) => h > 0)).toEqual([false, false, false]);
      expect(await page.getByRole('slider').count()).toBe(0);
      // Without motion it is open at once.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await pick(page, 2);
      expect((await heights()).map((h) => h >= 44)).toEqual([false, false, true]);
      expect(
        await page
          .locator('.won-card .bid-panel')
          .last()
          .evaluate((el) => getComputedStyle(el).transitionDuration),
      ).toBe('0s');
      await page.reload();
      expect(await page.locator('.won-card .bid-value').allInnerTexts()).toEqual(['0', '–', '–']);
    } finally {
      await page.close();
    }
  },
  60000,
);

it.each([1, 6])(
  'fits three pirates, the open slider and the round extras at 360 × 740 with %i cards',
  async (cards) => {
    const page = await stage.browser.newPage({ viewport: { width: 360, height: 740 }, reducedMotion: 'reduce' });
    try {
      page.setDefaultTimeout(6000);
      await openCount(page, stage.url, {
        names: ['Sroyona', 'Niklas', 'Oliver'],
        cards,
        bids: [1, 0, 0],
        cfg: { loot: true, kraken: true },
      });
      expect(await page.locator('.won-intro p').innerText()).toBe('Tap a pirate, then slide to count.');
      expect(await page.locator('.won-extras').isVisible()).toBe(true);
      expect(await page.locator('.pool-tile').count()).toBe(cards);
      // One row to a card: the bid, the bonus cards and the count are beside the name.
      expect(
        await page.locator('.won-card').evaluateAll((all) =>
          all.every((card) => {
            const tops = Array.from(card.querySelectorAll('.won-bid, .won-bonus, .bid-value'), (el) =>
              Math.round(el.getBoundingClientRect().top),
            );
            return new Set(tops).size === 1;
          }),
        ),
      ).toBe(true);
      for (const seat of [0, 1, 2]) {
        const at = 'seat ' + seat;
        await pick(page, seat);
        expect(await page.getByRole('slider').count(), at).toBe(1);
        expect(await page.locator('.bid-panel:not([inert]) .bid-stops span').count(), at).toBe(cards + 1);
        expect(await still(page), at).toBe(true);
        expect(await targets(page), at).toEqual([]);
        expect(
          await page.evaluate(() => {
            const check = document.querySelector('[data-act="trkCheck"]'),
              extras = document.querySelector('.won-extras'),
              open = document.querySelector('.bid-panel:not([inert])')?.closest('.won-card');
            if (!check || !extras || !open) throw new Error('No open slider');
            const c = check.getBoundingClientRect(),
              e = extras.getBoundingClientRect(),
              o = open.getBoundingClientRect();
            return o.top >= 0 && e.top >= o.bottom && c.top >= e.bottom && c.bottom <= innerHeight;
          }),
          at,
        ).toBe(true);
      }
      await page.keyboard.press('End');
      expect(await page.locator('.won-card .bid-value').last().innerText()).toBe(String(cards));
      expect(await still(page)).toBe(true);
    } finally {
      await page.close();
    }
  },
  60000,
);

it('counts for eight pirates and ten cards from 320 px to a desk, in both themes and on short screens', async () => {
  const page = await stage.browser.newPage({ viewport: { width: 360, height: 675 }, reducedMotion: 'reduce' });
  try {
    page.setDefaultTimeout(6000);
    const names = ['Alexandria Jones', 'Bo', 'Calico Jack', 'Wu', 'Morgan', 'Sroyona', 'Niklas', 'WWWWWWWWWWWWWWWW'];
    await openCount(page, stage.url, {
      names,
      cards: 10,
      bids: [2, 1, 1, 1, 1, 1, 1, 2],
      cfg: { scoring: 'rascal', cannonball: true, loot: true, kraken: true, whale: true, abilities: true },
    });
    expect(await page.locator('.won-card').count()).toBe(8);
    expect(await page.locator('.pool-tile').count()).toBe(10);
    for (const [width, height] of [
      [320, 568],
      [360, 675],
      [390, 844],
      [760, 675],
      [1024, 768],
      [1366, 900],
      [740, 360],
      [568, 320],
    ]) {
      const at = width + ' × ' + height;
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: width % 20 === 0 ? 'dark' : 'light' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at).toBe(true);
      expect(await targets(page), at).toEqual([]);
      // Every control of a card is inside its card.
      expect(
        await page.locator('.won-card').evaluateAll((cards) =>
          cards.every((card) => {
            const c = card.getBoundingClientRect();
            return Array.from(card.querySelectorAll('button, .bid-value, .pname')).every((el) => {
              const r = el.getBoundingClientRect();
              return r.left >= c.left - 0.5 && r.right <= c.right + 0.5;
            });
          }),
        ),
        at,
      ).toBe(true);
      // The last pirate's slider: all eleven counts, inside the card, with Check in reach under it.
      await page.locator('.won-toggle').last().scrollIntoViewIfNeeded();
      await pick(page, 7);
      expect(await page.locator('.bid-panel:not([inert]) .bid-stops span').count(), at).toBe(11);
      expect(
        await page.evaluate(() => {
          const rail = document.querySelector('.bid-panel:not([inert]) .bid-slider'),
            check = document.querySelector('[data-act="trkCheck"]');
          if (!rail || !check) throw new Error('No open slider');
          const card = rail.closest('.won-card')?.getBoundingClientRect(),
            // The numbers as they are written: the slots they are centred in may overlap.
            marks = Array.from(rail.querySelectorAll('.bid-stops span'), (m) => {
              const range = document.createRange();
              range.selectNodeContents(m);
              return range.getBoundingClientRect();
            }),
            c = check.getBoundingClientRect();
          return (
            !!card &&
            marks.every((m) => m.left >= card.left && m.right <= card.right) &&
            marks.every((m, i) => i === 0 || m.left >= marks[i - 1].right) &&
            c.top >= 0 &&
            c.bottom <= innerHeight &&
            document.documentElement.scrollWidth <= innerWidth
          );
        }),
        at,
      ).toBe(true);
      await page.locator('.bid-panel:not([inert]) .bid-stops span').last().click();
      expect(await page.locator('.won-card .bid-value').last().innerText(), at).toBe('10');
      await pick(page, 7); // shut again for the next size
      expect(await page.getByRole('slider').count(), at).toBe(0);
    }
    // Everybody says they won all ten: the pool draws twenty tiles at most and counts the rest.
    await page.setViewportSize({ width: 320, height: 568 });
    for (let i = 0; i < 7; i++) {
      await page.locator('.won-toggle').nth(i).scrollIntoViewIfNeeded();
      await pick(page, i);
      await page.keyboard.press('End');
    }
    expect(await savedTricks(page)).toEqual(Array(8).fill(10));
    expect(await page.locator('.pool-count').innerText()).toBe('70 over');
    expect(await page.locator('.pool-tile').count()).toBe(20);
    expect(await page.locator('.pool-tile').last().innerText()).toBe('+61');
    expect(await page.locator('[data-act="trkCheck"]').isDisabled()).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('.won-load').count()).toBe(0);
  } finally {
    await page.close();
  }
}, 90000);

it.each([
  [390, 844],
  [1366, 900],
])(
  'corrects a bid and enters bonus cards and round extras on the shared sheet at %i × %i',
  async (width, height) => {
    const page = await stage.browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
    try {
      page.setDefaultTimeout(6000);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openCount(page, stage.url, {
        names: ['Sroyona', 'Niklas', 'Oliver'],
        cards: 6,
        bids: [3, 2, 0],
        cfg: { loot: true, kraken: true, abilities: true },
      });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      const sheet = page.locator('.sheet');
      const arrived = () => sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const step = (k: string, d: number) =>
        sheet.locator('[data-act="trkStep"][data-k="' + k + '"][data-d="' + d + '"]');
      const gone = async () => {
        await sheet.waitFor({ state: 'detached' });
      };
      await pick(page, 0);
      await page.keyboard.press('3');

      // The bid: a stepper on the sheet, and the keyboard back on the card's button afterwards.
      await page.getByRole('button', { name: 'Change bid for Sroyona, 3' }).click();
      expect(await page.getByRole('dialog', { name: 'Change bid' }).isVisible()).toBe(true);
      await arrived();
      expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).not.toBe('none');
      await step('bids', 1).click();
      // Drawn again with the new bid, where it was: it does not rise a second time.
      expect(await sheet.locator('output').innerText()).toBe('4');
      expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
      expect(await page.locator('.sheet-scrim').evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
      expect(await sheet.locator('.won-preview').innerText()).toContain('Off by 1');
      expect((await step('bids', 1).boundingBox())?.width).toBeGreaterThanOrEqual(44);
      await page.keyboard.press('Escape');
      await gone();
      const bid = page.getByRole('button', { name: 'Change bid for Sroyona, 4' });
      expect(await bid.evaluate((el) => el === document.activeElement)).toBe(true);
      // The slider that was open is still open, and still the one that takes the keys.
      expect(await page.getByRole('slider').getAttribute('aria-label')).toBe('Tricks won by Sroyona');
      await pick(page, 0);
      await pick(page, 0);
      await page.keyboard.press('4');
      expect(await page.locator('.won-preview').first().innerText()).toContain('Made it');

      // The bonus cards: every press saves, and the card says what they are worth.
      await page.getByRole('button', { name: 'Bonus cards for Sroyona', exact: true }).click();
      expect(await page.getByRole('dialog', { name: 'Bonus cards' }).isVisible()).toBe(true);
      await arrived();
      await step('b14', 1).click();
      await sheet.locator('[data-act="trkRadio"][data-k="black14"]').click();
      await sheet.locator('[data-act="trkWager"][data-v="10"]').click();
      expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
      expect(await sheet.locator('[data-act="trkWager"][data-v="10"]').getAttribute('aria-pressed')).toBe('true');
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.sheet') != null,
        ),
      ).toBe(true);
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await gone();
      const bonus = page.getByRole('button', { name: 'Bonus cards for Sroyona, +30', exact: true });
      expect(await bonus.innerText()).toBe('+30');
      expect(await bonus.evaluate((el) => el === document.activeElement)).toBe(true);
      // A bid of four made, the two 14s and the bet: 80 + 30 + 10.
      expect(await page.locator('.won-preview').first().innerText()).toContain('+120');

      // The round's extras: a trick the Kraken took comes off the pool.
      expect(await page.locator('.pool-count').innerText()).toBe('2 left');
      await page.getByRole('button', { name: /Round extras/ }).click();
      expect(await page.getByRole('dialog', { name: 'Round extras' }).isVisible()).toBe(true);
      await arrived();
      await step('destroyed', 1).click();
      await sheet.locator('[data-act="trkLootAdd"]').click();
      await page.getByLabel('Played by').selectOption({ label: 'Niklas' });
      await page.getByLabel('Taken by').selectOption({ label: 'Sroyona' });
      expect(await sheet.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
      await page.locator('.sheet-scrim').click({ position: { x: 6, y: 6 } });
      await gone();
      expect(await page.locator('.pool-count').innerText()).toBe('1 left');
      expect(await page.locator('.pool-tile.lost').count()).toBe(1);
      expect(await page.locator('.won-extras').innerText()).toMatch(/Lost tricks\s*1\s*Loot\s*1/);
      expect(await page.locator('.won-footer .tk-msg b').innerText()).toBe('4 / 5');

      // All of it is in the saved sheet, and is there after a reload.
      await page.reload();
      await page.locator('.won-toggle').first().waitFor();
      const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').log[0], SHEET_KEY);
      expect(saved).toMatchObject({
        bids: [4, 2, 0],
        tricks: [4, null, null],
        b14: [1, 0, 0],
        black14: 0,
        wager: [10, 0, 0],
        destroyed: 1,
        loot: [{ from: 1, to: 0 }],
      });
      expect(await page.locator('.won-bid').first().innerText()).toBe('Bid 4');
      expect(await page.locator('.won-bonus').first().innerText()).toBe('+30');

      // Finish the round: one more trick for Niklas, none for Oliver, and Check opens.
      const check = page.locator('[data-act="trkCheck"]');
      await pick(page, 1);
      await page.keyboard.press('1');
      expect(await check.isDisabled()).toBe(true);
      await pick(page, 2);
      await page.keyboard.press('Home');
      expect(await check.isEnabled()).toBe(true);
      await check.click();
      expect(await page.getByRole('dialog', { name: 'Round results' }).isVisible()).toBe(true);
      // "Fix something" comes back to the count, and Back to bids to the bids, with everything kept.
      await page.getByRole('button', { name: 'Fix something', exact: true }).click();
      await gone();
      await page.getByRole('button', { name: 'Back to bids', exact: true }).click();
      expect(await page.locator('.bid-card .bid-value').allInnerTexts()).toEqual(['4', '2', '0']);
      await page.getByRole('button', { name: 'Lock in bids' }).click();
      expect(await page.locator('.won-card .bid-value').allInnerTexts()).toEqual(['4', '1', '0']);
    } finally {
      await page.close();
    }
  },
  60000,
);

/**
 * Where everything of the count is on the page, by name: the cards, what is in them, the pool, the
 * extras and the foot. The numbers themselves are left out, for they are as wide as their digits;
 * the slots they are in are not. The foot and a sheet are placed in the window, the rest on the page.
 */
const PLACES = [
  '.won-card',
  '.won-summary',
  '.won-toggle',
  '.won-card .avatar',
  '.won-card .pname',
  '.won-card .won-preview',
  '.won-bid',
  '.won-bid svg',
  '.won-bonus',
  '.won-bonus svg',
  '.won-card .bid-value',
  '.bid-panel',
  '.bid-panel:not([inert]) .bid-track',
  '.pool',
  '.pool-tiles',
  '.won-extras',
  '.won-footer .btn',
];
const SHEET_PLACES = ['.sheet', '.sheet h2', '.sheet .won-preview', '.sheet .brow', '.sheet button'];
/** In the page: the places of `of` now. The foot sticks to the window, whose scroll can end between two pixels. */
const look = (of: string[]) =>
  of.flatMap((what) =>
    Array.from(document.querySelectorAll(what), (el, i) => {
      const r = el.getBoundingClientRect(),
        foot = el.closest('.footbar') != null,
        y = foot ? Math.round(r.y) : el.closest('.sheet') ? r.y : r.y + scrollY;
      return `${what} ${i}: ${[r.x, y, r.width, r.height].map((n) => n.toFixed(2)).join(' ')}`;
    }),
  );
const places = (page: Page, of: string[]) => page.evaluate(look, of);
/** Wait until nothing that ends is moving any more. */
const settled = (page: Page) =>
  page.evaluate(async () => {
    const ending = document
      .getAnimations()
      .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime ?? 0)));
    await Promise.allSettled(ending.map((a) => a.finished));
  });
/** Look at every frame from now on, and return what was out of its place in any of them when asked. */
async function watch(page: Page, of: string[]): Promise<() => Promise<string[]>> {
  const watching = await page.evaluateHandle(`((of) => {
    const look = ${look.toString()};
    const before = look(of), moved = new Set(), seen = { frames: 0, on: true, moved };
    const frame = () => {
      if (!seen.on) return;
      seen.frames++;
      const now = look(of);
      if (now.length !== before.length) moved.add(before.length + ' places became ' + now.length);
      now.forEach((at, i) => at !== before[i] && moved.add(before[i] + ' -> ' + at));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    return () => { seen.on = false; return { frames: seen.frames, moved: Array.from(moved) }; };
  })(${JSON.stringify(of)})`);
  return async () => {
    const seen = await watching.evaluate((stop) => (stop as () => { frames: number; moved: string[] })());
    expect(seen.frames).toBeGreaterThan(0);
    return seen.moved;
  };
}
/** What is written in a slot fits in it: no name, verdict, bid or number is cut off or sticks out. */
const cramped = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const within = (inner: Element | null, outer: Element | null) => {
      if (!inner || !outer) return;
      const range = document.createRange();
      range.selectNodeContents(inner);
      const a = range.getBoundingClientRect(),
        b = outer.getBoundingClientRect();
      // The box of a line of text is a little taller than the line itself.
      if (a.left < b.left - 0.5 || a.right > b.right + 0.5 || a.top < b.top - 4 || a.bottom > b.bottom + 4)
        out.push(`${inner.className || inner.tagName} "${inner.textContent}" ${a.width} in ${b.width}`);
    };
    document.querySelectorAll('.won-card').forEach((card) => {
      const summary = card.querySelector('.won-summary');
      within(card.querySelector('.pname'), card.querySelector('.won-who'));
      within(card.querySelector('.won-preview'), card.querySelector('.won-who'));
      within(card.querySelector('.won-who'), summary);
      within(card.querySelector('.won-bid span'), card.querySelector('.won-bid span'));
      within(card.querySelector('.won-bonus b, .won-bonus span'), card.querySelector('.won-bonus'));
      within(card.querySelector('.bid-value'), card.querySelector('.bid-value'));
    });
    if (document.documentElement.scrollWidth > innerWidth) out.push('the page is wider than the window');
    return out;
  });

it.each([
  [360, 740],
  [390, 844],
  [1366, 900],
])(
  'keeps every card and control where it is while bonus cards are entered and cleared at %i × %i',
  async (width, height) => {
    const page = await stage.browser.newPage({ viewport: { width, height }, reducedMotion: 'no-preference' });
    try {
      page.setDefaultTimeout(6000);
      await openCount(page, stage.url, {
        names: ['Sroyona', 'WWWWWWWWWWWWWWWW', 'Alexandria Jones'],
        cards: 10,
        bids: [10, 2, 0],
        cfg: { loot: true, kraken: true, abilities: true },
      });
      await settled(page);
      const card = (seat: number) => page.locator('.won-card').nth(seat);
      const bonus = (seat: number) => card(seat).locator('.won-bonus');
      const score = (seat: number) => card(seat).locator('.won-preview .num').innerText();
      const look = (seat: number) =>
        bonus(seat).evaluate((el) => {
          const n = el.querySelector('b, span');
          if (!n) throw new Error('No bonus number');
          return { color: getComputedStyle(n).color, digits: getComputedStyle(n).fontVariantNumeric };
        });
      const sheet = page.locator('.sheet');
      const step = (k: string, d: number) =>
        sheet.locator('[data-act="trkStep"][data-k="' + k + '"][data-d="' + d + '"]');
      const radio = (k: string) => sheet.locator('[data-act="trkRadio"][data-k="' + k + '"]');
      const open = async (seat: number) => {
        await bonus(seat).click();
        await sheet.waitFor();
        await settled(page);
      };
      const done = async () => {
        await page.getByRole('button', { name: 'Done', exact: true }).click();
        await sheet.waitFor({ state: 'detached' });
        await settled(page);
      };

      // The slots are there before anything is entered, and entering the counts moves nothing either.
      expect(await page.locator('.won-bonus').allInnerTexts()).toEqual(['+0', '+0', '+0']);
      const muted = await look(0);
      expect(muted.digits).toBe('tabular-nums');
      const empty = await places(page, PLACES);
      for (const [seat, key] of [
        [0, 'End'],
        [1, '1'],
        [2, 'Home'],
      ] as const) {
        await pick(page, seat);
        await page.keyboard.press(key);
      }
      await pick(page, 2); // shut again
      await settled(page);
      expect(await places(page, PLACES)).toEqual(empty);
      expect(await score(0)).toBe('+200');
      expect(await cramped(page)).toEqual([]);

      // With every slider shut, and then with the slider of the pirate who gets the cards open.
      for (const expanded of [false, true]) {
        if (expanded) {
          await pick(page, 0);
          await settled(page);
        }
        expect(await page.getByRole('slider').count()).toBe(expanded ? 1 : 0);
        const moved = await watch(page, PLACES);

        // One 14: ten more points, said on the card and in the score.
        await open(0);
        const sheetMoved = await watch(page, SHEET_PLACES);
        await step('b14', 1).focus();
        await page.keyboard.press('Enter');
        expect(await sheet.locator('.won-preview .num').innerText()).toBe('+210');
        await settled(page);
        expect(await sheetMoved()).toEqual([]);
        const rows = await places(page, SHEET_PLACES);
        expect(await bonus(0).innerText()).toBe('+10');
        await done();
        expect(await bonus(0).innerText()).toBe('+10');
        expect(await score(0)).toBe('+210');
        expect((await look(0)).color).not.toBe(muted.color);
        expect((await look(1)).color).toBe(muted.color);
        expect(await cramped(page)).toEqual([]);

        // All a pirate can capture: 30 + 20 + 40 + 180 + 40.
        await open(0);
        expect(await places(page, SHEET_PLACES)).toEqual(rows);
        for (let n = 0; n < 2; n++) await step('b14', 1).click();
        await radio('black14').click();
        for (let n = 0; n < 2; n++) await step('mp', 1).click();
        for (let n = 0; n < 6; n++) await step('ps', 1).click();
        await radio('sm').click();
        await settled(page);
        expect(await sheet.locator('.won-preview .num').innerText()).toBe('+510');
        expect(await places(page, SHEET_PLACES)).toEqual(rows);
        await done();
        expect(await bonus(0).innerText()).toBe('+310');
        expect(await score(0)).toBe('+510');
        expect(await cramped(page)).toEqual([]);

        // Another pirate's as well, one who took no tricks: the foot says so, and Check stays put.
        await open(2);
        await step('b14', 1).click();
        await done();
        expect(await bonus(2).innerText()).toBe('+10');
        expect(await cramped(page)).toEqual([]);
        await open(2);
        await step('b14', -1).click();
        await done();

        // And all of them taken back.
        await open(0);
        for (let n = 0; n < 3; n++) await step('b14', -1).click();
        await radio('black14').click();
        for (let n = 0; n < 2; n++) await step('mp', -1).click();
        for (let n = 0; n < 6; n++) await step('ps', -1).click();
        await radio('sm').click();
        await done();
        expect(await page.locator('.won-bonus').allInnerTexts()).toEqual(['+0', '+0', '+0']);
        expect((await look(0)).color).toBe(muted.color);
        expect(await score(0)).toBe('+200');
        expect(await page.getByRole('slider').count()).toBe(expanded ? 1 : 0);
        expect(await moved()).toEqual([]);
      }
    } finally {
      await page.close();
    }
  },
  120000,
);

it.each([
  [320, 568],
  [350, 740],
  [360, 740],
  [390, 844],
  [760, 900],
  [1030, 768],
  [1366, 900],
])(
  'has room for the longest verdict, and keeps the cards where they are when the pool is over, at %i × %i',
  async (width, height) => {
    const page = await stage.browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
    try {
      page.setDefaultTimeout(6000);
      await openCount(page, stage.url, {
        names: ['Sroyona', 'WWWWWWWWWWWWWWWW', 'Alexandria Jones'],
        cards: 6,
        bids: [5, 0, 0],
        cfg: { scoring: 'rascal', loot: true, kraken: true },
      });
      const empty = await places(page, PLACES);
      const tiles = await page
        .locator('.pool-tile')
        .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x));
      for (const seat of [0, 1, 2]) {
        await pick(page, seat);
        await page.keyboard.press('End');
      }
      await pick(page, 2); // shut again
      expect(await page.locator('.pool-count').innerText()).toBe('12 over');
      expect(await page.locator('.pool-tile').count()).toBe(18);
      expect(await places(page, PLACES)).toEqual(empty);
      expect(
        await page
          .locator('.pool-tiles > .pool-tile')
          .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x)),
      ).toEqual(tiles);
      // The small tiles are between the heading and the count, and cover neither.
      expect(
        await page.evaluate(() => {
          const box = (what: string) => {
            const el = document.querySelector(what);
            if (!el) throw new Error('Missing ' + what);
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect();
          };
          const over = Array.from(document.querySelectorAll('.pool-over .pool-tile'), (el) =>
            el.getBoundingClientRect(),
          );
          const base = document.querySelector('.pool-tiles > .pool-tile')?.getBoundingClientRect();
          return (
            over.length === 12 &&
            over.every(
              (r) =>
                r.left >= box('#pool-title').right &&
                r.right <= box('.pool-count').left &&
                r.width >= 6 &&
                !!base &&
                r.bottom <= base.top,
            )
          );
        }),
      ).toBe(true);
      // Six tricks against a bid of five, with all the bonus cards there are: half of them count.
      await page.locator('.won-bonus').first().click();
      for (const k of ['black14', 'sm']) await page.locator('.sheet [data-act="trkRadio"][data-k="' + k + '"]').click();
      for (const [k, times] of [
        ['b14', 3],
        ['mp', 2],
        ['ps', 6],
      ] as const)
        for (let n = 0; n < times; n++)
          await page.locator('.sheet [data-act="trkStep"][data-k="' + k + '"][data-d="1"]').click();
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      expect(await page.locator('.won-preview').first().innerText()).toMatch(/Glancing blow\s*\+185/);
      expect(await page.locator('.won-bonus').first().innerText()).toBe('+310');
      expect(await places(page, PLACES)).toEqual(empty);
      expect(await cramped(page)).toEqual([]);
      expect(await targets(page)).toEqual([]);
    } finally {
      await page.close();
    }
  },
  60000,
);
