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
    for (const phase of ['trkBid', 'trkTrick']) {
      for (let i = 0; i < 4; i++) {
        if (phase === 'trkBid') {
          await page.locator('.bid-toggle').nth(i).click();
          await page.keyboard.press(i === 0 ? 'End' : 'Home');
          continue;
        }
        await page
          .locator('[data-act="' + phase + '"][data-i="' + i + '"][data-v="' + (i === 0 ? 1 : 0) + '"]')
          .click();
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
    await act('trkSave');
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
      await page.locator('[data-act="trkTrick"]').first().waitFor();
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
      expect(await page.locator('.bid-panel:not([inert]) .bid-rail span').count()).toBe(cards + 1);
      await page.locator('.bid-panel:not([inert]) .bid-rail span').last().click();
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
    const rail = page.locator('.bid-rail').first();
    const box = await rail.boundingBox();
    if (!box) throw new Error('Missing rail');
    const x = box.x + 3,
      y = box.y + 5;
    await touch('touchStart', x, y);
    await touch('touchMove', x + 2, y - 60);
    await touch('touchEnd', x, y - 60);
    expect(await value.innerText()).toBe('–');
    await rail.locator('span').first().tap();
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
      const rail = page.locator('.bid-rail').first(),
        value = page.locator('.bid-value').first();
      const state = () =>
        rail.evaluate((el) => {
          const thumb = getComputedStyle(el, '::after'),
            fill = getComputedStyle(el, '::before'),
            w = el.getBoundingClientRect().width;
          return {
            thumb: parseFloat(thumb.left) / w,
            fill: parseFloat(fill.width) / w,
            size: parseFloat(thumb.width),
            height: el.parentElement?.clientHeight,
            duration: thumb.transitionDuration,
          };
        });
      const saved = () =>
        page.evaluate(
          () => JSON.parse(localStorage.getItem('skullking-tavern.tracker.v1') ?? '{}').log[0].bids[0] as number | null,
        );
      const box = await rail.boundingBox();
      if (!box) throw new Error('Missing rail');
      const x = (f: number) => box.x + box.width * f,
        y = box.y + 4;
      const cdp = await page.context().newCDPSession(page);
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', f: number) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [{ x: x(f), y }],
        });
      expect((await state()).size).toBe(19);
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
      expect((await state()).duration).toBe('0.16s');
      await expect.poll(async () => (await state()).thumb).toBeCloseTo(1, 3);
      expect(await saved()).toBe(1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await rail.locator('span').first().click();
      expect((await state()).duration).toBe('0s');
      expect((await state()).thumb).toBe(0);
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
      for (let i = 0; i < 4; i++)
        await page.locator('[data-act="trkTrick"][data-i="' + i + '"][data-v="' + (i === 0 ? 1 : 0) + '"]').click();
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
      for (let i = 0; i < 4; i++)
        await page.locator('[data-act="trkTrick"][data-i="' + i + '"][data-v="' + (i === 0 ? 1 : 0) + '"]').click();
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
