/* The built page as an installed app: it has a manifest and a service worker, the worker never
   answers for the server, and with the server gone the page still opens and the offline modes play.

   This one does not run against `vp dev`: a service worker exists only in a build. It builds the
   page, serves it with the preview server in front of the mock host, and then takes both away. */
import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { GAME } from '../src/castle/names';
import { startMockHost } from './mockHost';
import { freePort, launch, stopChild, viteCommand, WEB } from './stage';

let url: string;
let browser: Browser;
let context: BrowserContext;
let page: Page;
let preview: ChildProcess;
let host: Awaited<ReturnType<typeof startMockHost>>;
/** Every answer the page got for a request under /api: its path, and whether the worker gave it. */
const api: { path: string; worker: boolean }[] = [];

let serving = false;
const stopPreview = async (): Promise<void> => {
  if (!serving) return;
  serving = false;
  await stopChild(preview);
};

beforeAll(async () => {
  host = await startMockHost({});
  // The test runner's own NODE_ENV would make this a development build, which has no worker.
  // Skull King's socket has a server of its own in development: here the mock host is both.
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    SKT_API_TARGET: host.url,
    SKT_GAME_TARGET: host.url,
    SKT_E2E: '',
  };
  const built = spawnSync(...viteCommand(['build']), { cwd: WEB, env, encoding: 'utf8' });
  if (built.status !== 0) throw new Error(`The build failed:\n${built.stdout}\n${built.stderr}`);
  const port = await freePort();
  url = `http://localhost:${port}`;
  preview = spawn(...viteCommand(['preview', '--port', String(port), '--strictPort']), {
    cwd: WEB,
    env,
    stdio: 'ignore',
  });
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) break;
    } catch {
      // Not up yet.
    }
    if (i > 100 || preview.exitCode != null) {
      await stopChild(preview);
      throw new Error(`The preview server did not serve ${url}`);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  serving = true;
  browser = await launch();
  context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  page = await context.newPage();
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/api/')) api.push({ path, worker: response.fromServiceWorker() });
  });
});
afterAll(async () => {
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await stopPreview();
  await host?.close();
});

/** The paths of everything the browser keeps for the worker. */
const kept = (): Promise<string[]> =>
  page.evaluate(async () => {
    const paths: string[] = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys()) paths.push(new URL(request.url).pathname);
    return paths;
  });

/** A page that opens on the home screen greets first. "Come in" closes that sheet, as a person would. */
const comeIn = async (): Promise<void> => {
  const greeting = page.getByRole('button', { name: 'Come in' });
  if (await greeting.isVisible()) await greeting.click();
};

describe('the built page as an app', () => {
  it('names a manifest with icons that are there', async () => {
    // Where the installed app opens: Skull King's home, not the landing around it.
    await page.goto(`${url}/skull-king`);
    const href = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(href).toBe('/manifest.json');
    const manifest = (await (await fetch(url + href)).json()) as {
      name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; type: string; purpose: string }[];
    };
    expect(manifest).toMatchObject({ name: 'Skull King Tavern', display: 'standalone', start_url: '/skull-king' });
    expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
      '192x192 any',
      '512x512 any',
      '512x512 maskable',
    ]);
    for (const icon of manifest.icons) {
      const res = await fetch(url + icon.src);
      expect(res.ok, icon.src).toBe(true);
      expect(res.headers.get('content-type'), icon.src).toBe('image/png');
    }
  });

  it('is controlled by a service worker that kept the build and not one answer of the server', async () => {
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(`${url}/sw.js`);
    const paths = await kept();
    expect(paths).toContain('/index.html');
    expect(paths).toContain('/manifest.json');
    expect(paths.some((path) => /^\/assets\/main-.+\.js$/.test(path))).toBe(true);
    expect(paths.filter((path) => path.startsWith('/api'))).toEqual([]);
    expect(paths.filter((path) => path === '/sw.js')).toEqual([]);
  });

  it("keeps none of Castle Combo's pictures: that game needs its server anyway", async () => {
    // The build has them, and the page gets them through the worker. A path that is not there would be answered with the page.
    const picture = await page.evaluate(async () => {
      const res = await fetch('/cards/castle/back.jpg');
      return `${res.status} ${res.headers.get('content-type')}`;
    });
    expect(picture).toBe('200 image/jpeg');
    expect((await kept()).filter((path) => path.startsWith('/cards/castle/'))).toEqual([]);
    // Skull King's are kept: its solo game plays with no server.
    expect((await kept()).some((path) => path.startsWith('/cards/'))).toBe(true);
  });

  it("keeps neither Castle Combo's code nor its styles: they come when somebody opens the game", async () => {
    // Both are named after src/castle/pages.ts, and the build has them: otherwise nothing would be looked for.
    const built = (await readdir(join(WEB, 'dist', 'assets'))).filter((name) => /^pages-.+\.(js|css)$/.test(name));
    expect(built.map((name) => extname(name)).sort()).toEqual(['.css', '.js']);
    expect((await kept()).filter((path) => path.startsWith('/assets/pages-'))).toEqual([]);
  });

  it('talks to the server itself: nothing under /api comes from the worker', async () => {
    await page.locator('.sk-home .logo').waitFor();
    await comeIn();
    await page.locator('.sk-way[aria-controls="gh-online"]').click();
    await page.locator('.sk-opt[href="/skull-king/online"]').click();
    // The word by itself: "wait until you are connected" stands there before, and with no connection at all.
    await page.getByText('Connected', { exact: true }).waitFor();
    // The page is told of an answer before this script is: wait for the script to have heard of one.
    await expect.poll(() => api.length).toBeGreaterThan(0);
    expect(api.filter((answer) => answer.worker)).toEqual([]);
    await page.getByRole('button', { name: 'Back' }).click();
  });

  it('opens with the server gone, says so online, and still deals a game against bots', async () => {
    await stopPreview();
    await host.close();
    await page.reload();
    await page.locator('.sk-home .logo').waitFor();
    await comeIn();
    // The home says nobody answers, and Online is out of reach there.
    await page.getByText('Skull King can’t be reached right now. Solo still works.').waitFor({ timeout: 30_000 });
    expect(await page.locator('.sk-way[aria-controls="gh-solo"]').count()).toBe(1);
    expect(await page.locator('.sk-way[aria-controls="gh-online"]').count()).toBe(0);
    expect(await page.locator('.sk-opt[href="/skull-king/online"]').count()).toBe(0);
    // The hub, opened by its address, says so too and leads back to what works.
    await page.goto(`${url}/skull-king/online`);
    await page.getByText("Can't reach the tavern").waitFor({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Play offline' }).click();
    await page.locator('.sk-home .logo').waitFor();
    // Solo asks the server first. Nobody answers, so after the wait an action gets it runs on the device.
    await page.locator('.sk-opt[href="/skull-king/solo"]').click();
    await page.getByRole('button', { name: 'Start' }).click();
    await page.locator('.hand .card, .g-hand .card, [data-act="bid"]').first().waitFor({ timeout: 30_000 });
    expect(await page.locator('#app .g-info .pill.gold').textContent()).toBe('Offline');
    // The game has an address of its own, and the table is at it.
    expect(new URL(page.url()).pathname).toBe('/skull-king/table');
  });

  it('opens any address of the page with the server gone, not only the front door', async () => {
    // Nothing answers: the worker gives the kept page for whatever address is asked for.
    await page.goto(`${url}/skull-king/score`);
    await page.getByRole('heading', { name: 'Score a real game' }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/skull-king/score');
    await page.goto(`${url}/skull-king/online/join`);
    await page.getByRole('heading', { name: 'Join a table' }).waitFor();
    // The frame around the game is in the kept page too, and says that nobody answers.
    await page.goto(`${url}/games`);
    await page.getByRole('heading', { name: 'Games', exact: true }).waitFor();
    await page.getByText('Not connected. Trying again…').waitFor();
    expect(new URL(page.url()).pathname).toBe('/games');
    // Castle Combo's code is not in the kept page, which says so in the game's place.
    await page.goto(`${url}/games/castle`);
    await page.getByRole('heading', { name: `${GAME.name} can’t be reached right now.` }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/games/castle');
    await page.goto(url);
    await page.getByRole('heading', { name: 'Game night, switched on.' }).waitFor();
    // The ranked page has an address of its own, and the kept page opens there.
    await page.goto(`${url}/skull-king/ranked`);
    await page.getByRole('heading', { name: 'Ranked', exact: true }).waitFor();
    expect(new URL(page.url()).pathname).toBe('/skull-king/ranked');
  });
});
