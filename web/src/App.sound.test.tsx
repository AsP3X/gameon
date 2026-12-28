// @vitest-environment jsdom
/* What is heard where. The tunes and the sea are Skull King's: they go round while a page of that game
   is up, and stop on every other page, GameOn's own and the other games' alike. The page is the whole
   one with the real mixer. Under it is just enough of Web Audio to say which sounds go round. */
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from './App';
import type { Backend } from './net/api';
import { MockServer } from './net/mock/server';
import { castleCode } from './castle/code';
import { fakeCastle } from './castle/fake';
import { fakeOcho } from './ocho/fake';
import { AT } from './router/addresses';
import { memoryPlaces } from './router/places';
import type { MemoryPlaces } from './router/places';
import { Sound } from './sound/sound';
import { render } from './tableview/render';
import { prefs, ui } from './tableview/state';

/* ---------- what goes round ---------- */

const TUNE = 'the tune';
/** Every sound that was told to go round and has not been told to stop, by what it plays. */
const round = new Set<{ buffer: unknown }>();
const tunes = (): number => [...round].filter(({ buffer }) => buffer === TUNE).length;
const seas = (): number => round.size - tunes();

const param = () => ({
  value: 0,
  setValueAtTime: () => {},
  exponentialRampToValueAtTime: () => {},
  linearRampToValueAtTime: () => {},
  setTargetAtTime: () => {},
});
function node() {
  const self = {
    buffer: null as unknown,
    loop: false,
    gain: param(),
    frequency: param(),
    detune: param(),
    Q: param(),
    playbackRate: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    connect: <T,>(to: T): T => to,
    start: () => void (self.loop && round.add(self)),
    stop: () => void round.delete(self),
  };
  return self;
}
class FakeAudioContext {
  currentTime = 5;
  sampleRate = 200;
  state = 'running';
  destination = {};
  onstatechange = null;
  createGain = node;
  createOscillator = node;
  createBiquadFilter = node;
  createBufferSource = node;
  createConvolver = node;
  createDynamicsCompressor = node;
  createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  decodeAudioData = (): Promise<unknown> => Promise.resolve(TUNE);
  resume = (): Promise<void> => Promise.resolve();
}

/* ---------- the page ---------- */

let host: HTMLDivElement;
let root: Root | null = null;
let places: MemoryPlaces;
let page: Backend;

const settle = (ms = 0): Promise<void> => act(() => vi.advanceTimersByTimeAsync(ms).then(() => {}));
async function click(selector: string): Promise<void> {
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) throw new Error(`Nothing to click: ${selector}`);
  await act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    await vi.advanceTimersByTimeAsync(0);
  });
}
async function openAt(at: string): Promise<void> {
  places = memoryPlaces(at);
  root = createRoot(host);
  await act(async () => {
    root?.render(
      <StrictMode>
        <App backend={page} places={places} ochoSocket={fakeOcho().transport} castleSocket={fakeCastle().transport} />
      </StrictMode>,
    );
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle();
}
/** Another address, as Back, Forward or a link gives it. What fades out has done so. */
async function to(path: string): Promise<void> {
  await act(async () => {
    places.push(path, null);
    places.back();
    places.forward();
    await vi.advanceTimersByTimeAsync(0);
  });
  await settle(2000);
}
/** The greeting at Skull King's home, closed: the tap that starts the tune. jsdom is not greeted by itself. */
async function comeIn(): Promise<void> {
  act(() => {
    ui.sheet = 'welcome';
    render();
  });
  await click('[data-act="welcomeIn"]');
  await settle();
}

// Castle Combo's code comes when it is first asked for.
beforeAll(async () => {
  expect(await castleCode.load()).toBe(true);
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('AudioContext', FakeAudioContext);
  localStorage.clear();
  document.body.innerHTML = '<div id="root"></div>';
  host = document.querySelector<HTMLDivElement>('#root') ?? document.createElement('div');
  page = new MockServer().browser();
  round.clear();
  Sound.tunes([{ file: new ArrayBuffer(1), loop: { starts: 0.5, repeats: 70 } }]);
});
afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Every page that is not Skull King's: the other games' and GameOn's own. */
const ELSEWHERE = [
  AT.ocho,
  AT.ochoTeams,
  AT.ochoTable,
  AT.ochoRules,
  AT.castle,
  AT.castleTable,
  AT.castleRules,
  AT.landing,
  AT.games,
  AT.ladder,
  AT.profile,
  AT.howToPlay,
  AT.suggest,
];

describe("Skull King's music", () => {
  it('goes round at its home and on through its own pages', async () => {
    await openAt(AT.home);
    expect(tunes()).toBe(0);
    await comeIn();
    expect(tunes()).toBe(1);
    for (const at of [AT.solo, AT.online, AT.publicTables, AT.oneScreen, AT.score, AT.home]) {
      await to(at);
      expect(tunes(), at).toBe(1);
    }
  });

  it.each(ELSEWHERE)('is not heard at %s, and comes back with the game', async (at) => {
    await openAt(AT.home);
    await comeIn();
    await to(at);
    expect(tunes()).toBe(0);
    await to(AT.home);
    expect(tunes()).toBe(1);
  });

  it('stays away while the player goes from one of the other games to the next', async () => {
    await openAt(AT.home);
    await comeIn();
    for (const at of [AT.games, AT.ocho, AT.ochoRules, AT.games, AT.castle, AT.castleRules, AT.ocho]) {
      await to(at);
      expect(tunes(), at).toBe(0);
    }
  });

  it('does not start elsewhere when the window comes back, sound is switched on, or something is tapped', async () => {
    await openAt(AT.home);
    await comeIn();
    await to(AT.castle);
    document.dispatchEvent(new Event('visibilitychange'));
    prefs.muted = true;
    Sound.setLevel();
    prefs.muted = false;
    Sound.setLevel();
    Sound.unlock();
    await settle(2000);
    expect(tunes()).toBe(0);
  });
});

describe("Skull King's sea", () => {
  it('is heard at its pages when it is switched on, and nowhere else', async () => {
    await openAt(AT.home);
    prefs.ambience = true;
    Sound.setLevel();
    expect(seas()).toBe(1);
    for (const at of [AT.ocho, AT.castle, AT.games]) {
      await to(at);
      expect(seas(), at).toBe(0);
      // The first tap on a page wakes the sound: it does not bring the sea along.
      Sound.unlock();
      Sound.setLevel();
      await settle(2000);
      expect(seas(), at).toBe(0);
    }
    await to(AT.home);
    expect(seas()).toBe(1);
  });

  it('has its switch in the sound settings at Skull King only', async () => {
    await openAt(AT.home);
    await click('[data-act="soundSheet"]');
    expect(document.querySelector('.sheet [data-k="ambience"]')).not.toBeNull();
    await click('.sheet [data-act="closeSheet"]');
    await settle(1000);
    await to(AT.castle);
    await click('[data-act="soundSheet"]');
    expect(document.querySelector('.sheet [data-k="sfx"]')).not.toBeNull();
    expect(document.querySelector('.sheet [data-k="ambience"]')).toBeNull();
  });
});
