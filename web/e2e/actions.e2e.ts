import { afterAll, beforeAll, it, expect } from 'vite-plus/test';
import { openStage } from './stage';
import type { Stage } from './stage';
let stage: Stage;
beforeAll(async () => {
  stage = await openStage();
}, 120000);
afterAll(async () => {
  await stage?.close();
});

it.each(['dark', 'light'] as const)(
  'uses progress green for primary actions on dark surfaces in %s mode',
  async (colorScheme) => {
    const mobile = colorScheme === 'dark';
    const page = await stage.browser.newPage({
      colorScheme,
      hasTouch: mobile,
      viewport: { width: mobile ? 390 : 1366, height: 900 },
      reducedMotion: 'reduce',
    });
    try {
      page.setDefaultTimeout(6000);
      const go = async (route: string) => {
        await page.goto(new URL(route, stage.url).href);
        const enter = page.getByRole('button', { name: 'Come in', exact: true });
        if (await enter.isVisible()) await enter.click();
      };
      await go('/');
      const colors = async (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((el) => {
            const style = getComputedStyle(el);
            return [style.backgroundColor, style.color];
          });
      const green = ['rgb(88, 204, 2)', 'rgb(19, 43, 51)'];
      const surface = mobile ? green : ['rgb(19, 43, 51)', 'rgb(255, 255, 255)'];
      expect(await colors('a.btn[href="/skull-king"]:visible:not(.ghost)')).toEqual(surface);
      await go('/games/ocho');
      expect(await colors('.oc-choice.oc-on')).toEqual(surface);
      if (stage.target === 'server') expect(await colors('.oc-panel .btn:not(.ghost):enabled')).toEqual(surface);
      await go('/skull-king/online/new');
      expect(await colors('button.btn:not(.ghost):enabled')).toEqual(green);
      await go('/profile');
      expect(await colors('a.btn:not(.ghost):visible')).toEqual(surface);
      await go('/skull-king/solo');
      const start = '.sk-start .btn:enabled';
      expect(await colors(start)).toEqual(green);
      await page.locator(start).hover();
      expect(await colors(start)).toEqual(green);
      await page.mouse.down();
      expect(await colors(start)).toEqual(green);
      await page.mouse.move(0, 0);
      await page.mouse.up();
    } finally {
      await page.close();
    }
  },
  45000,
);
