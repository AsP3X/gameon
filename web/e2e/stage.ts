/* The stage of the end-to-end script: which server the page talks to, the dev server in front of
   it, and a browser.

   The page is always the real one, served by the dev server (what `vp dev` runs), speaking through the dev proxy: it asks
   `POST /api/v1/auth/guest` for a session and opens `/api/v1/ws` on its own origin. What changes is
   only where the proxy sends `/api`:

     - the Rust server on 127.0.0.1:8080, when one is listening there (or SKT_E2E_TARGET names one);
     - otherwise the mock host of this folder, on a port of its own.

   Castle Combo has a server of its own beside that one, and no mock: a run that plays it asks for
   both with `openStage({ castle: true })`.

   So the same script runs against either. A missing Rust server is not a failure: the script says
   which target it used. */
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { startMockHost } from './mockHost';

export const WEB = fileURLToPath(new URL('..', import.meta.url));
/**
 * The installed Vite command, as a file for this Node to run. `npx vp` is a shell script on Windows,
 * which `spawn` cannot start, and anywhere it puts a launcher between this script and the server.
 * Run directly, the server is the child itself: stopping the child stops it, and nothing else.
 */
const VITE_CLI = join(
  dirname(createRequire(import.meta.url).resolve('vite/package.json')),
  'dist',
  'vite',
  'node',
  'cli.js',
);
/** What to hand `spawn` or `spawnSync` to run a Vite command (`dev`, `build`, `preview`) in web/. */
export const viteCommand = (args: string[]): [string, string[]] => [process.execPath, [VITE_CLI, ...args]];

/** Stop a child this script started, and wait until it is gone: only then is its port free again. */
export async function stopChild(child: ChildProcess): Promise<void> {
  if (child.pid == null || child.exitCode != null || child.signalCode != null) return;
  const gone = once(child, 'exit');
  child.kill();
  await gone;
}
/** Where the Rust server listens in development: the default target of the dev proxy (vite.config.ts). */
export const RUST_SERVER = 'http://127.0.0.1:8080';

/** Where Castle Combo's server listens in development, unless SKT_CASTLE_TARGET names another one. */
export const CASTLE_SERVER = 'http://127.0.0.1:8093';

export interface Stage {
  /** The page's address. */
  url: string;
  /** What `/api` reaches: the real server, or the mock host. */
  target: 'server' | 'mock';
  browser: Browser;
  close(): Promise<void>;
}

async function healthy(base: string, path = '/api/v1/health'): Promise<boolean> {
  try {
    const res = await fetch(base + path, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });
}

/** The game's server, once it answers and the account server says that the game is switched on. */
async function castleServer(api: string, target: Stage['target']): Promise<string> {
  if (target === 'mock')
    throw new Error(
      'Castle Combo needs the real servers: there is no account server to play it against (e2e/README.md)',
    );
  const castle = process.env.SKT_CASTLE_TARGET ?? CASTLE_SERVER;
  if (!(await healthy(castle, '/castle/v1/health')))
    throw new Error(
      `${castle} does not answer GET /castle/v1/health: start castle-server, or name it in SKT_CASTLE_TARGET`,
    );
  const config = (await (await fetch(`${api}/api/v1/config`)).json()) as { castle?: boolean };
  if (config.castle !== true) throw new Error(`${api} has Castle Combo switched off: start it with CASTLE_ENABLED=1`);
  return castle;
}

/**
 * The dev server on a port of its own, with `/api` sent to `api` and `/castle` to `castle`. Resolves
 * when it serves the page.
 */
async function startDevServer(
  api: string,
  target: Stage['target'],
  castle: string | null,
): Promise<{ url: string; stop(): Promise<void> }> {
  // A free port, unless one is asked for: a server that checks `Origin` may know only the usual one.
  const port = Number(process.env.SKT_E2E_PORT) || (await freePort()),
    url = `http://localhost:${port}`;
  const child: ChildProcess = spawn(...viteCommand(['dev', '--port', String(port), '--strictPort']), {
    cwd: WEB,
    env: {
      ...process.env,
      SKT_API_TARGET: api,
      ...(target === 'mock' ? { SKT_GAME_TARGET: api } : {}),
      ...(castle === null ? {} : { SKT_CASTLE_TARGET: castle }),
      SKT_E2E: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));
  const stop = (): Promise<void> => stopChild(child);
  for (let i = 0; i < 150; i++) {
    if (child.exitCode != null) throw new Error(`The dev server stopped before it served the page:\n${output}`);
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) return { url, stop };
    } catch {
      // Not up yet.
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  await stop();
  throw new Error(`The dev server did not serve ${url} in time:\n${output}`);
}

/** A Chromium to drive: the Chrome or Edge on this machine, or the one Playwright installed. */
export async function launch(): Promise<Browser> {
  const headless = process.env.SKT_E2E_HEADED !== '1';
  const executablePath = process.env.SKT_E2E_CHROMIUM;
  if (executablePath) return chromium.launch({ executablePath, headless, args: ['--disable-gpu'] });
  const failures: string[] = [];
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({
        channel,
        headless,
      });
    } catch (e) {
      failures.push(`${channel ?? 'bundled chromium'}: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
    }
  }
  throw new Error(
    `No browser to drive. Install Chrome, or run "npx playwright-core install chromium".\n${failures.join('\n')}`,
  );
}

/**
 * Set the stage. SKT_E2E_TARGET picks the server: a URL, `mock`, or nothing, which means the Rust
 * server if it answers on 127.0.0.1:8080 and the mock host if it does not. With `castle` there has to
 * be Castle Combo's server too.
 */
export async function openStage({ castle = false }: { castle?: boolean } = {}): Promise<Stage> {
  const wanted = process.env.SKT_E2E_TARGET ?? '';
  const closers: (() => Promise<void> | void)[] = [];
  const close = async (): Promise<void> => {
    for (const fn of closers.reverse()) await fn();
  };
  try {
    let api: string, target: Stage['target'];
    if (wanted && wanted !== 'mock') {
      if (!(await healthy(wanted))) throw new Error(`SKT_E2E_TARGET=${wanted} does not answer GET /api/v1/health`);
      [api, target] = [wanted, 'server'];
    } else if (wanted !== 'mock' && (await healthy(RUST_SERVER))) [api, target] = [RUST_SERVER, 'server'];
    else {
      // Short pauses, so a whole game does not take minutes. The deadlines stay the standard ones.
      const host = await startMockHost({ timers: { trickEndMs: 700 }, bot: { minMs: 250, maxMs: 500 } });
      closers.push(() => host.close());
      [api, target] = [host.url, 'mock'];
    }
    const dev = await startDevServer(api, target, castle ? await castleServer(api, target) : null);
    closers.push(() => dev.stop());
    const browser = await launch();
    closers.push(() => browser.close());
    return { url: dev.url, target, browser, close };
  } catch (e) {
    await close();
    throw e;
  }
}
