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
      await button('Increase bid for Pirate 1').click();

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
        if (phase === 'trkBid') await page.locator('.bid-value').nth(i).click();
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
      const first = values.first();
      await first.press('Enter');
      const choices = page.locator('dialog[open] [data-act="trkBid"]');
      expect(await choices.count()).toBe(11);
      expect(
        await choices.evaluateAll((nodes) =>
          nodes.every((n) => {
            const r = n.getBoundingClientRect();
            return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth;
          }),
        ),
      ).toBe(true);
      await button('Alexandria Jones bids 0').press('Enter');
      expect(await first.innerText()).toBe('0');
      expect(await first.evaluate((el) => el === document.activeElement)).toBe(true);
      expect(await button('Decrease bid for Alexandria Jones').isDisabled()).toBe(true);
      expect(await page.locator('.bid-progress').innerText()).toContain('1 of 4 entered');
      await first.click();
      await page.keyboard.press('Escape');
      expect(await first.innerText()).toBe('0');
      await first.click();
      await button('Alexandria Jones bids 10').click();
      expect(await button('Increase bid for Alexandria Jones').isDisabled()).toBe(true);
      await button('Decrease bid for Alexandria Jones').click();
      expect(await first.innerText()).toBe('9');
      await button('Increase bid for Alexandria Jones').click();
      for (const n of [2, 3, 4]) {
        await values.nth(n - 1).click();
        await button('Pirate ' + n + ' bids 0').click();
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
it('keeps the player cards and picker in reach from two to eight seats', async () => {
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
          await page.locator('.bid-controls button').evaluateAll((nodes) =>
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
      await page.locator('.bid-value').last().click();
      expect(await page.locator('dialog[open] .chip').count()).toBe(cards + 1);
      await page.locator('dialog[open] .chip').last().click();
      expect(await page.locator('.bid-value').last().innerText()).toBe(String(cards));
      expect(await btn('Lock in bids').isDisabled()).toBe(true);
    }
  } finally {
    await page.close();
  }
}, 60000);
