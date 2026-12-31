// @vitest-environment jsdom
/* The page that teaches the game: the rules in short, every sign, every card. */
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { App } from '../App';
import { MockServer } from '../net/mock/server';
import type { Me } from '../protocol/generated';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Deck } from '../protocol/generated/castle';
import { memoryPlaces } from '../router/places';
import type { MemoryPlaces } from '../router/places';
import { cardName } from './cardNames';
import { CardFront } from './cards';
import { fakeCastle, sample } from './fake';
import type { FakeCastle } from './fake';
import { Legend } from './Legend';
import { MESSENGER } from './names';
import { Rules } from './Rules';
import { spokenCard } from './sentences';

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom has the dialog element without its modal methods: these do what the page relies on.
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
    this.querySelector('button')?.focus();
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const draw = (node: ReactNode): void => act(() => root.render(node));
const $ = <T extends HTMLElement>(selector: string): T | null => host.querySelector<T>(selector);
const $$ = <T extends HTMLElement>(selector: string): T[] => Array.from(host.querySelectorAll<T>(selector));
const nothing = (): void => {};
const button = (name: string): HTMLButtonElement => {
  const found = $$<HTMLButtonElement>('button').find((b) => b.textContent === name);
  if (!found) throw new Error(`No button says ${name}`);
  return found;
};
const ANNE: Me = {
  user: { id: 'anne', name: 'Anne', color: '#2b70c9', tier: null },
  guest: true,
  username: null,
  active: null,
  cooldownUntil: null,
  stats: { games: 0, wins: 0, bidsMade: 0, bidsTotal: 0, bestScore: null },
  rating: null,
};
const princess = CARDS.find((c) => c.slug === 'princess')?.id ?? -1;

describe('the rules in short', () => {
  it('say the goal, the start, a turn in three steps and seven things more', () => {
    draw(<Rules onBack={nothing} />);
    expect($('h1')?.textContent).toBe('How to play');
    expect(host.textContent).toContain('Build a castle of nine cards. The most points win.');
    expect(host.textContent).toContain('You start with 15 gold and 2 keys.');
    expect($$('ol > li').map((li) => li.querySelector('p')?.textContent)).toEqual([
      `Take one of the three cards in the ${MESSENGER}’s row, and pay its price.`,
      'Set it on a spot beside one of your cards. No row or column grows past three.',
      'What stands under the picture happens at once. The scroll with the red seal scores at the end. A card counts itself too.',
    ]);
    expect($$('.cr-topic').map((t) => [t.querySelector('h2')?.textContent, t.querySelector('p')?.textContent])).toEqual(
      [
        ['Any card, face down', 'Free, and you gain 6 gold and 2 keys. None of its signs count, so it scores 0.'],
        [
          `The ${MESSENGER}`,
          'You take a card from the row he stands at. A card with his hat sends him to the other row.',
        ],
        [
          'Keys',
          `Before you take a card you can spend one: move the ${MESSENGER}, or swap the three cards in his row.`,
        ],
        [
          'Discounts',
          `With the ${cardName(princess)}, Castle cards cost you 1\u00a0gold less. A small −1 marks the price.`,
        ],
        ['Purses', 'Only gold on a purse scores, 2 points each, and it stays there. Here 5 gold make\u00a010.'],
        [
          'Padlocks',
          'Only extra cards have one, with a key of its own on it. It works once, on any of your turns, before you take a card or after. One a turn. A key you never use is yours at the end.',
        ],
        [
          'The end',
          'After nine turns you can put the gold you have left on your purses. Each card scores, and each key is 1\u00a0point. A tie goes to the most gold left over.',
        ],
      ],
    );
  });

  it('show the end as a full castle, with a picture on every card', () => {
    draw(<Rules onBack={nothing} />);
    expect($$('.cr-finished .ca-square')).toHaveLength(9);
    expect($$('.cr-finished .ca-panel img')).toHaveLength(9);
  });

  it('are read aloud without the example card beside the three steps', () => {
    draw(<Rules onBack={nothing} />);
    expect($$('.cr-rules [role="img"]').length).toBeGreaterThan(0);
    expect($$('.cr-rules [role="img"]').filter((el) => !el.closest('[aria-hidden="true"]'))).toEqual([]);
    expect($('.cr-turn ol')?.closest('[aria-hidden="true"]')).toBeNull();
  });

  it('need no server: the page is all there without a connection', () => {
    const ask = vi.fn(() => {
      throw new Error('asked a server');
    });
    vi.stubGlobal('fetch', ask);
    vi.stubGlobal('WebSocket', ask);
    draw(<Rules onBack={nothing} />);
    expect($$('.cr-card')).toHaveLength(45);
    expect(ask).not.toHaveBeenCalled();
  });

  it('go back to where they were opened', () => {
    const back = vi.fn();
    draw(<Rules onBack={back} />);
    act(() => button('Back').click());
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('have the sound settings in the corner, and the player when there is one', () => {
    draw(<Rules onBack={nothing} />);
    expect($('[data-act="soundSheet"]')?.getAttribute('aria-label')).toBe('Sound settings');
    expect($('.go-chip')).toBeNull();
    draw(<Rules onBack={nothing} me={ANNE} />);
    expect($('.go-chip')?.getAttribute('aria-label')).toBe('Anne, your profile');
  });

  it('lead a phone down to the signs and to the cards', () => {
    const seen: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      seen.push(this.textContent ?? '');
    };
    draw(<Rules onBack={nothing} />);
    act(() => button('Signs').click());
    expect(document.activeElement?.textContent).toBe('The signs');
    act(() => button('Cards').click());
    expect(document.activeElement?.textContent).toBe('All the cards');
    expect(seen).toEqual(['The signs', 'All the cards']);
  });
});

/** What a sign means, for signs that come in several versions: any set, any spots, either deck. */
const PLACES = 'topRow middleRow bottomRow leftColumn middleColumn rightColumn corner edgeMiddle'.split(' ');
const meaning = (sign: string): string =>
  sign.startsWith('set of ')
    ? 'a set'
    : sign.startsWith('discard a ')
      ? 'a discard'
      : sign.startsWith('prices ')
        ? 'prices'
        : PLACES.includes(sign)
          ? 'spots'
          : sign.startsWith('discount ')
            ? 'a discount'
            : (/ (row|column|cross)$/.exec(sign)?.[1] ?? sign);
/** Every sign under `selector`, and every word that stands between them. */
const signs = (selector: string): string[] => $$(`${selector} [data-sign]`).map((el) => meaning(el.dataset.sign ?? ''));
const words = (selector: string): string[] => $$(`${selector} .ca-word`).map((el) => el.textContent ?? '');
/** The rows of the legend: the first sign or word of each, and what it says. */
const rows = (): { sign: string; says: string }[] =>
  $$('.cr-sign').map((row) => {
    const shown = row.querySelector<HTMLElement>('.cr-shown');
    // An entry about a word has the word in it, beside a sign or alone.
    const word = shown?.querySelector<HTMLElement>(':scope > b')?.textContent,
      first = shown?.querySelector<HTMLElement>('[data-sign]')?.dataset.sign;
    return {
      sign: word ?? meaning(first ?? ''),
      says: row.querySelector('.cr-says')?.textContent ?? '',
    };
  });

describe('the legend', () => {
  it('has the 27 signs of the drawing, in its words', () => {
    draw(<Legend columns={3} />);
    expect(
      rows()
        .slice(0, 27)
        .map((r) => r.says),
    ).toEqual([
      'Nobility',
      'Faith',
      'Scholarship',
      'Military',
      'Crafts',
      'Peasantry',
      'Gold',
      'Key',
      'Points, always on the red seal',
      'Purse, and the most it holds',
      'Castle card',
      'Village card',
      'Each Castle and Village pair',
      'They cost you 1 less',
      `The ${MESSENGER} walks`,
      'In its row',
      'In its column',
      'In its row and column',
      'If it stands on these spots',
      'Each card you have placed',
      'Each spot still open',
      'Each different shield',
      'Each kind you don’t have',
      'A card placed face down',
      'The neighbour who gives more',
      'You choose one',
      'All other players get it',
    ]);
  });

  it('has the thirteen rarer signs in a group of their own, each beside its own words', () => {
    draw(<Legend columns={3} />);
    expect($$('.cr-rarer').map((h) => h.textContent)).toEqual(['Rarer signs', 'Extra cards']);
    expect(
      rows()
        .slice(27, 40)
        .map((r) => [r.sign, r.says]),
    ).toEqual([
      ['a set', 'Each set of these shields'],
      ['threeSame', 'Every three shields alike'],
      ['three village cards', 'Every three Village cards'],
      ['oneShield', 'Each card with one shield'],
      ['twoShields', 'Each card with two shields'],
      ['purseCards', 'Each card with a purse'],
      ['allPurses', 'Each gold on any of your purses'],
      ['discountCards', 'Each card with a discount'],
      ['cost', 'Each card with this printed price'],
      ['costFrom', 'Each printed price of 5 or more'],
      ['a discard', 'Discard a card from that row and gain its price'],
      ['fill 2', 'Fill two of your purses to the top'],
      ['all', 'All players get it, you too'],
    ]);
  });

  it('has the six signs that are only on the extra cards below them', () => {
    draw(<Legend columns={3} />);
    expect(
      rows()
        .slice(40)
        .map((r) => [r.sign, r.says]),
    ).toEqual([
      ['padlock', 'Once, with the key on the card'],
      ['newRow', 'A row you pick gets new cards'],
      ['beside', 'What a card beside it does'],
      ['prices', 'Each gold of the printed prices'],
      ['differentPrices', 'Each different printed price'],
      ['padlockCards', 'Each card with a padlock'],
    ]);
  });

  it('has the same signs in two columns, where pairs stand side by side', () => {
    draw(<Legend columns={3} />);
    const wide = rows().map((r) => `${r.sign}: ${r.says}`);
    draw(<Legend columns={2} />);
    const narrow = rows().map((r) => `${r.sign}: ${r.says}`);
    expect(narrow).not.toEqual(wide);
    expect(narrow.toSorted()).toEqual(wide.toSorted());
  });

  it('explains every sign that is on any of the 90 cards, each once', () => {
    draw(<Legend columns={3} />);
    const explained = rows().map((r) => r.sign);
    expect(new Set(explained).size).toBe(explained.length);
    // Words and numbers that say themselves what they mean, where they stand.
    const plain = /^(per|if|of|any|gain|on each|full|empty|cost of|as|use)$/;
    const missing = new Map<string, string>();
    for (const card of CARDS) {
      draw(<CardFront card={card} width={164} />);
      const used = [...signs('.ca-card'), ...words('.ca-card').filter((w) => !plain.test(w))];
      expect(used.length).toBeGreaterThan(2);
      // The card you threw away is a part of the discard's sign, and explained with it.
      for (const sign of used.filter((s) => s !== 'thrown'))
        if (!explained.includes(sign)) missing.set(sign, card.slug);
    }
    expect([...missing]).toEqual([]);
  });

  it('says that the discarded card’s price is what you gain', () => {
    draw(<Legend columns={3} />);
    expect(rows().find((r) => r.sign === 'a discard')?.says).toMatch(/gain its price/);
  });
});

describe('all the cards', () => {
  const shown = (): string[] => $$('.cr-card [role="img"]').map((el) => el.getAttribute('aria-label') ?? '');
  /** By price, then by name, and the extra ones after the others. */
  const sorted = (deck: Deck): CardInfo[] =>
    CARDS.filter((c) => c.deck === deck).toSorted(
      (a, b) =>
        Number(a.padlock !== null) - Number(b.padlock !== null) ||
        a.cost - b.cost ||
        cardName(a.id).localeCompare(cardName(b.id), 'en'),
    );
  const tab = (deck: string): HTMLElement => {
    const found = $$('[role="tab"]').find((t) => t.textContent?.startsWith(deck));
    if (!found) throw new Error(`No tab for ${deck}`);
    return found;
  };
  const chosen = (): string | undefined =>
    $('[role="tab"][aria-selected="true"]')?.textContent?.replace(/\d+ \+ \d+/, '');
  const press = (key: string): void =>
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });

  it('stand under two tabs, Castle first, 39 in each and six extra ones, by price and then by name', () => {
    draw(<Rules onBack={nothing} />);
    expect($$('[role="tab"]').map((t) => t.textContent)).toEqual(['Castle39 + 6', 'Village39 + 6']);
    expect(chosen()).toBe('Castle');
    expect(shown()).toEqual(sorted('castle').map((c) => spokenCard(c, c.cost)));
    act(() => tab('Village').click());
    expect(chosen()).toBe('Village');
    expect(shown()).toEqual(sorted('village').map((c) => spokenCard(c, c.cost)));
    expect(shown()).toHaveLength(45);
    // The extra ones have a list and a heading of their own.
    const [always, extra] = $$('[role="tabpanel"] ul');
    expect([always?.children.length, extra?.children.length]).toEqual([39, 6]);
    expect($('.cr-extra')?.textContent).toBe('Extra cards');
    expect(extra?.getAttribute('aria-labelledby')).toBe($('.cr-extra')?.id);
    expect(CARDS.filter((c) => c.padlock).map((c) => c.id)).toEqual(CARDS.slice(78).map((c) => c.id));
  });

  it('change with the arrow keys, and the panel names its tab', () => {
    draw(<Rules onBack={nothing} />);
    const panel = (): string | null => $('[role="tabpanel"]')?.getAttribute('aria-labelledby') ?? null;
    act(() => tab('Castle').focus());
    expect(panel()).toBe(tab('Castle').id);
    press('ArrowRight');
    expect(chosen()).toBe('Village');
    expect(document.activeElement).toBe(tab('Village'));
    expect(panel()).toBe(tab('Village').id);
    expect($$('[role="tab"]').map((t) => t.tabIndex)).toEqual([-1, 0]);
    press('ArrowRight');
    expect(chosen()).toBe('Castle');
    press('End');
    expect(chosen()).toBe('Village');
    press('Home');
    expect(chosen()).toBe('Castle');
  });

  it('load their pictures only as they come into view', () => {
    draw(<Rules onBack={nothing} />);
    const pictures = $$<HTMLImageElement>('.cr-card img.ca-picture');
    expect(pictures).toHaveLength(45);
    expect(pictures.every((img) => img.getAttribute('loading') === 'lazy')).toBe(true);
  });

  it('open one by one, explained, and give the keyboard back to the card', () => {
    draw(<Rules onBack={nothing} />);
    const card = $$('.cr-card')[4];
    act(() => {
      card?.focus();
      card?.click();
    });
    const { id } = sorted('castle')[4] ?? { id: -1 };
    expect($('dialog h2')?.textContent).toBe(cardName(id));
    act(() => $('dialog button[aria-label="Close"]')?.click());
    expect($('dialog')).toBeNull();
    expect(document.activeElement).toBe(card);
  });
});

/* The app loads the page when it is first asked for, and in a full run of all tests, on every core at once,
   that has taken longer than the second a wait has by itself. */
const SLOW = 15_000;
describe('the page at its address', { timeout: 2 * SLOW }, () => {
  const HOME = '/games/castle',
    TABLE = '/games/castle/table',
    RULES = '/games/castle/cards';
  /** Until there is something to see. */
  const until = async (seen: () => void): Promise<void> => {
    await vi.waitFor(() => act(seen), { timeout: SLOW });
  };
  const titled = (words: string | undefined): Promise<void> => until(() => expect($('h1')?.textContent).toBe(words));
  /** The whole app, on the rules, which were opened from `from` or by their own address. */
  const openRules = async (from: string | null, castle: FakeCastle): Promise<MemoryPlaces> => {
    vi.stubGlobal('scrollTo', nothing);
    localStorage.clear();
    const places = memoryPlaces(from ?? RULES);
    if (from) places.push(RULES, { from });
    const page = new MockServer().browser();
    // Who came from the table has a session. Who opened the address by itself has none, and gets none.
    if (from) await page.rest('POST', '/auth/guest');
    draw(<App backend={page} places={places} castleSocket={castle.transport} />);
    await titled('How to play');
    return places;
  };

  it('leads back to the table it was opened from, and the seat there is kept', async () => {
    const castle = fakeCastle();
    const places = await openRules(TABLE, castle);
    await until(() => expect(castle.sent.map((frame) => frame.t)).toContain('hello'));
    act(() => castle.push({ t: 'castle.view', ...sample('turn-4') }));
    await titled('How to play');
    act(() => button('Back').click());
    expect(places.path()).toBe(TABLE);
    expect($('.cr-page')).toBeNull();
    expect([castle.opened, castle.closed]).toEqual([1, 0]);
    expect(castle.sent.map((frame) => frame.t)).not.toContain('castle.leave');
  });

  it('leads back to the game’s home when it was opened there', async () => {
    const castle = fakeCastle();
    vi.stubGlobal('scrollTo', nothing);
    localStorage.clear();
    const places = memoryPlaces(HOME);
    const page = new MockServer().browser();
    await page.rest('POST', '/auth/guest');
    draw(<App backend={page} places={places} castleSocket={castle.transport} />);
    const link = (): HTMLElement | undefined =>
      $$('a').find((a) => a.textContent?.includes('Rules and all the cards') === true);
    await until(() => expect(link()).toBeDefined());
    const home = $('h1')?.textContent;
    act(() => link()?.click());
    await titled('How to play');
    expect(places.path()).toBe(RULES);
    act(() => button('Back').click());
    expect(places.path()).toBe(HOME);
    await titled(home);
    expect($('.cr-page')).toBeNull();
  });

  it('is there while the game’s server is down, and leads home when it was opened by itself', async () => {
    const castle = fakeCastle();
    castle.refuse = true;
    const places = await openRules(null, castle);
    expect($$('.cr-card')).toHaveLength(45);
    act(() => button('Back').click());
    expect(places.path()).toBe(HOME);
  });
});
