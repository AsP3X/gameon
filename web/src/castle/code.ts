/* The castle game's code and styles (pages.ts). They are no part of what every visitor downloads: the
   page asks for them when somebody opens the game or is about to, and then keeps them. Whoever asks has
   looked whether the server has the game switched on at all (src/gameon/GameOn.tsx).

   They can fail to come, or hang: a request that nobody answers has no end by itself. So a try is given up
   after a while and said to have failed, and what it asked for is taken all the same when it comes later. */
import { useEffect, useState, useSyncExternalStore } from 'react';

type Pages = typeof import('./pages');

/** How long a try is waited for: as long as the game's server may owe an answer (client.ts). */
export const PATIENCE_MS = 10_000;
/** How long a page waits before it asks again for code that did not come. */
const RETRY_MS = 5000;

/** A stylesheet of the code, and whether it came, once that is known. */
interface Sheet {
  link: HTMLLinkElement;
  came: Promise<boolean>;
}

const sheetsInPage = (): HTMLLinkElement[] =>
  Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'));

const arrival = (link: HTMLLinkElement): Promise<boolean> =>
  new Promise((resolve) => {
    link.addEventListener('load', () => resolve(true));
    link.addEventListener('error', () => resolve(false));
  });

/** Put a stylesheet that did not come in anew. One that is still on its way is waited for. */
async function sheetAgain(sheet: Sheet): Promise<boolean> {
  const { link, came } = sheet;
  if (await came) return true;
  // Another try can have waited for it too, and been faster.
  if (sheet.came === came) {
    const anew = document.createElement('link');
    for (const { name, value } of link.attributes) anew.setAttribute(name, value);
    sheet.link = anew;
    sheet.came = arrival(anew);
    link.replaceWith(anew);
  }
  return sheet.came;
}

export class GameCode {
  private readonly ask: () => Promise<Pages>;
  private readonly listeners = new Set<() => void>();
  private pages: Pages | null = null;
  private coming: Promise<boolean> | null = null;
  /** Tries that have no answer yet, those that were given up among them. */
  private unanswered = 0;
  /**
   * The stylesheets that came into the page with the code. The page's own are none of them, and neither is
   * an extension's, which it may not even read.
   */
  private readonly sheets: Sheet[] = [];

  constructor(ask: () => Promise<Pages>) {
    this.ask = ask;
  }

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** The game's pages, once they are here. */
  getPages = (): Pages | null => this.pages;

  /** Whether a try was given up that still has no answer. */
  hangs = (): boolean => !this.pages && this.unanswered > (this.coming ? 1 : 0);

  /** Ask for the code, unless it is here or was asked for just now. Whether it is here then. */
  load = (): Promise<boolean> => {
    if (this.pages) return Promise.resolve(true);
    this.coming ??= this.patiently().finally(() => {
      this.coming = null;
    });
    return this.coming;
  };

  private async patiently(): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const enough = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), PATIENCE_MS);
    });
    try {
      return await Promise.race([this.fetch(), enough]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetch(): Promise<boolean> {
    this.unanswered++;
    try {
      // The build's own loader asks for each stylesheet only once: the code would come at the next try, and
      // the page would stand there without its looks.
      const styled = await Promise.all(this.sheets.map(sheetAgain));
      if (styled.includes(false)) return false;
      const before = new Set(sheetsInPage()),
        asked = this.ask();
      // That loader has put them in by now.
      for (const link of sheetsInPage()) if (!before.has(link)) this.sheets.push({ link, came: arrival(link) });
      const pages = await asked;
      // An earlier try can have brought it meanwhile.
      if (this.pages) return true;
      this.pages = pages;
    } catch {
      // There is no network, or the file is gone from the server because this page is an old one.
      return false;
    } finally {
      this.unanswered--;
    }
    for (const fn of this.listeners) fn();
    return true;
  }
}

/** The page's one copy of it. */
export const castleCode = new GameCode(() => import('./pages'));

/**
 * The game's pages for a page that needs them now if `wanted`: null until they are here. `failed` from
 * the first time that they did not come, or did not come in time; the page goes on asking.
 */
export function usePages(code: GameCode, wanted: boolean): { pages: Pages | null; failed: boolean } {
  const pages = useSyncExternalStore(code.subscribe, code.getPages),
    [failed, setFailed] = useState(false),
    missing = wanted && !pages;
  useEffect(() => {
    if (!missing) return;
    let stale = false,
      timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (): void => {
      void code.load().then((here) => {
        if (stale || here) return;
        setFailed(true);
        timer = setTimeout(ask, RETRY_MS);
      });
    };
    // Somebody has waited for it already, here or on the way.
    if (code.hangs()) setFailed(true);
    ask();
    return () => {
      stale = true;
      clearTimeout(timer);
      setFailed(false);
    };
  }, [code, missing]);
  return { pages, failed };
}
