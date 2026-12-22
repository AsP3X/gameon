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
      const bid = button('Pirate 1 bids 1');
      await bid.click();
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
      expect(await bid.getAttribute('aria-pressed')).toBe('true');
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
      expect(await bid.getAttribute('aria-pressed')).toBe('false');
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
      for (let i = 0; i < 4; i++)
        await page
          .locator('[data-act="' + phase + '"][data-i="' + i + '"][data-v="' + (i === 0 ? 1 : 0) + '"]')
          .click();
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
