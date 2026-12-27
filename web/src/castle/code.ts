/* The castle game's code and styles (pages.ts). They are no part of what every visitor downloads: the
   page asks for them when somebody opens the game or is about to, and then keeps them. Whoever asks has
   looked whether the server has the game switched on at all (src/gameon/GameOn.tsx). */
import { useEffect, useState, useSyncExternalStore } from 'react';

type Pages = typeof import('./pages');

/** How long a page waits before it asks again for code that did not come. */
const RETRY_MS = 5000;

/** Whether a stylesheet did not come. What is left of one is no sheet, or one with nothing in it. */
function lost({ sheet }: HTMLLinkElement): boolean {
  try {
    return !sheet?.cssRules.length;
  } catch {
    return true;
  }
}

/**
 * Put in anew every stylesheet that did not come. The build's own loader asks for each only once: the
 * code would come at the next try, and the page would stand there without its looks.
 */
async function stylesAgain(): Promise<void> {
  const failed = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).filter(lost);
  await Promise.all(
    failed.map(
      (old) =>
        new Promise((resolve, reject) => {
          const link = document.createElement('link');
          for (const { name, value } of old.attributes) link.setAttribute(name, value);
          link.onload = resolve;
          link.onerror = () => reject(new Error(`No stylesheet at ${link.href}`));
          old.replaceWith(link);
        }),
    ),
  );
}

export class GameCode {
  private readonly ask: () => Promise<Pages>;
  private readonly listeners = new Set<() => void>();
  private pages: Pages | null = null;
  private coming: Promise<boolean> | null = null;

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

  /** Ask for the code, unless it is here or on its way. Whether it is here then. */
  load = (): Promise<boolean> => {
    if (this.pages) return Promise.resolve(true);
    this.coming ??= this.fetch().finally(() => {
      this.coming = null;
    });
    return this.coming;
  };

  private async fetch(): Promise<boolean> {
    try {
      await stylesAgain();
      this.pages = await this.ask();
    } catch {
      // There is no network, or the file is gone from the server because this page is an old one.
      return false;
    }
    for (const fn of this.listeners) fn();
    return true;
  }
}

/** The page's one copy of it. */
export const castleCode = new GameCode(() => import('./pages'));

/**
 * The game's pages for a page that needs them now if `wanted`: null until they are here. `failed` from
 * the first time that they did not come; the page goes on asking.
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
    ask();
    return () => {
      stale = true;
      clearTimeout(timer);
      setFailed(false);
    };
  }, [code, missing]);
  return { pages, failed };
}
