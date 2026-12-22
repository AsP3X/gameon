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
