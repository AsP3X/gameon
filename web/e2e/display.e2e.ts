import { expect, it } from 'vite-plus/test';
import { openStage } from './stage';
import { Player } from './player';
it.skipIf(!process.env.SKT_DISPLAY_TEST)(
  'uses the authoritative Solo board for multiple read-only viewers',
  async () => {
    const stage = await openStage();
    try {
      const player = await Player.join(stage.browser, 'Host', stage.url);
      const home = player.page;
      home.setDefaultTimeout(7500);
      await player.way('Solo', '/skull-king/solo');
      await home.getByRole('button', { name: '2 bots' }).click();
      await home.getByRole('button', { name: 'Start' }).click();
      await home.locator('#app .game').waitFor();
      expect(player.start.table).toBe('solo');
      await home.getByRole('button', { name: 'Share display' }).click();
      const url = await home.getByLabel('Display link').inputValue();
      await home.keyboard.press('Escape');
      const tv = await stage.browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: 'light' });
      tv.setDefaultTimeout(6000);
      await tv.goto(url);
      await tv.getByText('Waiting for bids').waitFor();
      expect(await tv.locator('.watch-row').count()).toBe(3);
      const second = await stage.browser.newPage({ viewport: { width: 390, height: 844 } });
      second.setDefaultTimeout(6000);
      await second.goto(stage.url + '/#display/invalid');
      await second.getByText('This display has ended.').waitFor();
      await second.goto(url);
      await second.getByText('Waiting for bids').waitFor();
      await home.locator('#bid').press('1');
      await home.locator('.bidsheet [data-act="bid"]').click();
      await tv.getByText(/of 1 tricks complete/).waitFor({ timeout: 12000 });
      await second.getByText(/of 1 tricks complete/).waitFor();
      await home.getByRole('button', { name: 'Share display' }).click();
      await home.getByRole('button', { name: 'Revoke link' }).click();
      await tv.getByText('This display has ended.').waitFor();
      await second.getByText('This display has ended.').waitFor();
    } finally {
      await stage.close();
    }
  },
  45000,
);
it.skipIf(!process.env.SKT_DISPLAY_TEST)(
  'shares a physical game across isolated contexts with a single reveal and revocation',
  async () => {
    const stage = await openStage();
    try {
      const host = await stage.browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
      const viewer = await stage.browser.newPage({ viewport: { width: 1280, height: 720 }, colorScheme: 'dark' });
      host.setDefaultTimeout(6000);
      viewer.setDefaultTimeout(7000);
      const button = (name: string) => host.getByRole('button', { name, exact: true });
      const act = (id: string) => host.locator('[data-act="' + id + '"]').click();
      await host.goto(new URL('/skull-king', stage.url).href);
      if (await button('Come in').isVisible()) await button('Come in').click();
      await host.locator('a[href="/skull-king/score"]').click();
      await button('Start scoring').click();
      await button('Share display').click();
      const link = await host.getByLabel('Display link').inputValue();
      expect(await host.locator('dialog svg').count()).toBe(1);
      await host.keyboard.press('Escape');
      await viewer.goto(link);
      await viewer.getByText('Waiting for bids').waitFor();
      expect(await viewer.locator('button').count()).toBe(0);
      expect(await viewer.locator('.watch header').innerText()).toBe('SKULL KING');
      const shot = async (name: string) => {
        if (process.env.SKT_DISPLAY_SHOTS)
          await viewer.screenshot({ path: process.env.SKT_DISPLAY_SHOTS + '/' + name + '.png' });
      };
      const sheet = viewer.locator('.watch-scoreboard');
      await act('trkBoard');
      await viewer.getByText('Scores appear after the first round.').waitFor();
      expect(await sheet.locator('tbody tr,button').count()).toBe(0);
      await host.keyboard.press('Escape');
      await viewer.getByText('Waiting for bids').waitFor();
      for (const type of ['bid', 'won']) {
        for (let i = 0; i < 4; i++) {
          await host
            .locator('.' + type + '-toggle')
            .nth(i)
            .click({ position: { x: 28, y: 22 } });
          await host.keyboard.press(i === (type === 'bid' ? 0 : 1) ? 'End' : 'Home');
        }
        if (type === 'bid') await act('trkLock');
      }
      await viewer.getByText('1 of 1 tricks entered').waitFor();
      await shot('GameOn-Display');
      await act('trkCheck');
      await act('trkNext');
      await viewer.locator('.watch-reveal').waitFor();
      await viewer.waitForTimeout(1450);
      await shot('GameOn-Reveal');
      await viewer.getByText(/Player 2 of 4/).waitFor();
      await act('trkBoard');
      await sheet.waitFor();
      const cells = (await host.locator('.sheet td.cell').allTextContents()).map((text) =>
        text.endsWith('Dealer') ? 'D' + text.slice(0, -6) : text,
      );
      expect(await sheet.locator('.score-name').allTextContents()).toEqual(
        await host.locator('.sheet th:not(:first-child)').allTextContents(),
      );
      expect(await sheet.locator('td .score-dealer').count()).toBe(1);
      expect(await sheet.locator('th .score-dealer').count()).toBe(1);
      expect(cells).toHaveLength(4);
      expect(await sheet.locator('td.cell').allTextContents()).toEqual(cells);
      expect(await sheet.locator('button,[data-act],input').count()).toBe(0);
      await shot('GameOn-Scoreboard-TV');
      await viewer.reload();
      await sheet.waitFor();
      expect(await sheet.locator('td.cell').allTextContents()).toEqual(cells);
      await viewer.setViewportSize({ width: 360, height: 740 });
      await viewer.waitForTimeout(300);
      await shot('GameOn-Scoreboard-Phone');
      expect(await sheet.locator('.tablewrap').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await viewer.evaluate(() => document.body.scrollWidth)).toBe(360);
      await host.keyboard.press('Escape');
      await viewer.getByText(/Player [234] of 4/).waitFor();
      await viewer.locator('.watch-slot.focus').first().waitFor({ timeout: 14000 });
      await viewer.setViewportSize({ width: 360, height: 740 });
      expect(await viewer.evaluate(() => document.body.scrollWidth)).toBe(360);
      await viewer.getByText('Round 2 of 10').waitFor({ timeout: 13000 });
      await shot('GameOn-Phone');
      expect(
        await viewer
          .locator('header svg')
          .evaluate(
            (e) => e.getBoundingClientRect().bottom <= (document.querySelector('h1')?.getBoundingClientRect().top ?? 0),
          ),
      ).toBe(true);
      await act('trkBoard');
      await sheet.waitFor();
      const endpoint = '**/api/v1/lobbies/display';
      await viewer.route(endpoint, (route) => route.abort('internetdisconnected'));
      await host.keyboard.press('Escape');
      await viewer
        .getByRole('status')
        .filter({ hasText: /Reconnecting/ })
        .waitFor();
      await viewer.unroute(endpoint);
      await viewer.getByText('Round 2 of 10').waitFor();
      expect(await sheet.count()).toBe(0);
      await button('Share display').click();
      await button('Revoke link').click();
      await viewer.getByText('This display has ended.').waitFor();
    } finally {
      await stage.close();
    }
  },
  60000,
);

it.skipIf(!process.env.SKT_DISPLAY_TEST)(
  'fits seven and ten completed rounds across landscape tablets and TVs',
  async () => {
    const stage = await openStage();
    try {
      const tv = await stage.browser.newPage({ viewport: { width: 1180, height: 740 }, colorScheme: 'dark' });
      tv.setDefaultTimeout(5000);
      const send = async (data: unknown) =>
        tv.request.post(stage.url + '/api/v1/lobbies/display', { headers: { Origin: stage.url }, data });
      for (const [players, rounds] of [
        [3, 7],
        [8, 10],
      ]) {
        const seats = ['Niklas', 'Oliver', 'Sroyona', 'Grace', 'Luca', 'Mira', 'Alex', 'Leonie']
          .slice(0, players)
          .map((name) => ({
            name,
            color: '#1cb0f6',
            bid: rounds === 10 ? 0 : null,
            won: rounds === 10 ? 0 : null,
            total: 200,
            delta: 0,
            bonus: 0,
            streak: 0,
          }));
        const scoreboard = Array.from({ length: rounds }, (_, r) => ({
          cards: r + 1,
          dealer: r % players,
          cells: seats.map(() => ({ bid: 0, won: 0, points: 10 * (r + 1), bonus: 0, wager: 0 })),
        }));
        const response = await send({
          op: 'local',
          board: {
            seats,
            scoreboard,
            round: Math.min(9, rounds),
            rounds: 10,
            cards: Math.min(10, rounds + 1),
            dealer: 1,
            destroyed: 0,
            phase: rounds === 10 ? 'final' : 'bidding',
          },
        });
        expect(response.ok()).toBe(true);
        const { viewer, writer } = (await response.json()) as { viewer: string; writer: string };
        try {
          await tv.goto('about:blank');
          await tv.goto(stage.url + '/#display/' + viewer);
          await tv.locator('.watch-scoreboard').waitFor();
          await tv.evaluate(() => document.fonts.ready.then(() => true));
          for (const [width, height] of [
            [1180, 740],
            [1024, 650],
            [1920, 1080],
          ]) {
            await tv.setViewportSize({ width, height });
            const metrics = await tv.locator('.watch-scoreboard .tablewrap').evaluate((el) => {
              const size = (query: string) => parseFloat(getComputedStyle(el.querySelector(query)!).fontSize);
              return {
                fits:
                  el.scrollHeight <= el.clientHeight &&
                  el.scrollWidth <= el.clientWidth &&
                  document.documentElement.scrollHeight <= innerHeight,
                height: el.clientHeight / innerHeight,
                score: size('.cell b'),
                details: size('.cell small'),
                total: size('.total'),
                clear: Array.from(el.querySelectorAll('td .score-dealer')).every(
                  (d) => d.getBoundingClientRect().right <= d.nextElementSibling!.getBoundingClientRect().left,
                ),
              };
            });
            expect(metrics.fits && metrics.clear).toBe(true);
            expect(metrics.height).toBeGreaterThan(0.8);
            expect(metrics.score).toBeGreaterThan(rounds === 7 ? 30 : 21);
            expect(metrics.details).toBeGreaterThan(rounds === 7 ? 18 : 13);
            expect(metrics.total).toBeGreaterThan(24);
          }
        } finally {
          await send({ op: 'revoke', writer });
        }
      }
    } finally {
      await stage.close();
    }
  },
  30000,
);

it.skipIf(!process.env.SKT_DISPLAY_TEST)(
  'shows only current moments across a quick final deal, a late join and a shared win',
  async () => {
    const stage = await openStage();
    try {
      const tv = await stage.browser.newPage({
        viewport: { width: 1180, height: 740 },
        colorScheme: 'dark',
        reducedMotion: 'reduce',
      });
      const send = async (data: unknown) =>
        tv.request.post(stage.url + '/api/v1/lobbies/display', { headers: { Origin: stage.url }, data });
      const seats = ['Niklas', 'Sroyona', 'Oliver', 'Mira', 'Grace', 'Alex', 'Luca', 'Leonie'].map((name, i) => ({
        name,
        color: ['#1cb0f6', '#ce82ff', '#ff9600', '#ff4b4b'][i % 4],
        bid: null,
        won: null,
        total: 370 - 20 * i,
        delta: 0,
        bonus: 0,
        streak: 0,
      }));
      const board = { seats, round: 5, rounds: 6, cards: 1, dealer: 0, destroyed: 0, phase: 'bidding' };
      const open = await send({ op: 'local', board });
      expect(open.ok()).toBe(true);
      const { viewer, writer } = await open.json();
      try {
        tv.setDefaultTimeout(6000);
        await tv.goto(stage.url + '/#display/' + viewer);
        await tv.getByText('One round left').waitFor();
        expect(await tv.locator('.moment-gap').count()).toBe(8);
        expect(await tv.locator('.moment-gap').last().innerText()).toContain('140 behind');
        expect(
          (
            await send({
              op: 'update',
              writer,
              sequence: 1,
              board: { ...board, phase: 'provisional', seats: seats.map((s) => ({ ...s, bid: 0 })) },
            })
          ).ok(),
        ).toBe(true);
        await tv.locator('.moment-duel').waitFor({ state: 'detached' });
        const final = {
          ...board,
          phase: 'final',
          destroyed: 1,
          seats: seats.map((s, i) => ({
            ...s,
            bid: i === 0 ? 1 : 0,
            won: 0,
            total: i === 0 ? 360 : s.total + 10,
            delta: i === 0 ? -10 : 10,
            longestStreak: i === 1 ? 4 : 1,
            worstPlace: i === 1 ? 4 : i + 1,
          })),
        };
        expect((await send({ op: 'update', writer, sequence: 2, board: final })).ok()).toBe(true);
        await tv.locator('.watch-reveal').waitFor();
        await tv.reload();
        await tv.locator('.moment-final').getByText('Shared victory').waitFor({ timeout: 24000 });
        expect(await tv.locator('.moment-crown').count()).toBe(2);
        expect(await tv.locator('.moment-awards small').allTextContents()).toEqual([
          'Longest streak',
          'Biggest comeback',
        ]);
        for (const [width, height] of [
          [1180, 740],
          [1920, 1080],
          [360, 740],
        ]) {
          await tv.setViewportSize({ width, height });
          await tv.waitForTimeout(120);
          expect(
            await tv.evaluate(
              () =>
                document.documentElement.scrollWidth <= innerWidth &&
                document.documentElement.scrollHeight <= innerHeight,
            ),
          ).toBe(true);
        }
        await tv.reload();
        await tv.locator('.moment-final').waitFor();
        expect(await tv.locator('.watch-reveal, .moment-duel, .moment-highlight, button').count()).toBe(0);
      } finally {
        await send({ op: 'revoke', writer });
      }
    } finally {
      await stage.close();
    }
  },
  45000,
);
