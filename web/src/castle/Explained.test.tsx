// @vitest-environment jsdom
/* One card explained: what it says in words, and how it opens and closes. */
import { act, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { Explained } from './Explained';
import { MESSENGER } from './names';
import { inFull } from './sentences';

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

const by = (slug: string): CardInfo => {
  const card = CARDS.find((c) => c.slug === slug);
  if (!card) throw new Error(`No card is called ${slug}`);
  return card;
};
const draw = (node: ReactNode): void => act(() => root.render(node));
const $ = <T extends HTMLElement>(selector: string): T | null => host.querySelector<T>(selector);
const $$ = (selector: string): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>(selector));
/** The boxes of words, by their headings. */
const boxes = (): Record<string, string> =>
  Object.fromEntries(
    $$('dialog section').map((s) => [s.querySelector('h3')?.textContent, s.querySelector('p')?.textContent]),
  );
const nothing = (): void => {};

describe('a card explained', () => {
  it('has its name, its deck, its shields and its price in words', () => {
    const monk = by('monk');
    draw(<Explained card={monk} onClose={nothing} />);
    expect($('dialog')?.getAttribute('aria-labelledby')).toBe($('dialog h2')?.id);
    expect($('dialog h2')?.textContent).toBe(cardName(monk.id));
    expect($$('dialog li').map((li) => li.textContent)).toEqual(['Village card', 'Faith', 'Peasantry', '4 gold']);
  });

  it('names a shield as often as the card has it', () => {
    draw(<Explained card={by('farmer')} onClose={nothing} />);
    expect($$('dialog li').map((li) => li.textContent)).toEqual(['Village card', 'Peasantry', 'Peasantry', '5 gold']);
  });

  it('says both sentences of every card, and nothing a table would have to know', () => {
    for (const card of CARDS) {
      draw(<Explained key={card.id} card={card} onClose={nothing} />);
      const says = boxes(),
        when = card.padlock ? 'Once, with the key on it' : 'Now, when you place it';
      expect([says[when], says['At the end']]).toEqual([inFull(card).now, inFull(card).end]);
      expect(Object.keys(says)).toHaveLength(card.messenger ? 3 : 2);
    }
  });

  it('says that the card counts itself, and the numbers of a running game follow', () => {
    const monk = by('monk'),
      included = `the ${cardName(monk.id)} included`;
    draw(<Explained card={monk} onClose={nothing} now="That is 2 keys." />);
    expect(boxes()['Now, when you place it']).toBe(
      `1 key for each Faith shield in your castle, ${included}. That is 2 keys.`,
    );
    expect(boxes()['At the end']).toBe(`2 points for each Peasantry shield in its row and its column, ${included}.`);
  });

  it('is read aloud once: the drawn card says nothing beside the words', () => {
    draw(<Explained card={by('monk')} onClose={nothing} />);
    expect($$('dialog [role="img"]')).toHaveLength(1);
    expect($('dialog [role="img"]')?.closest('[aria-hidden="true"]')).not.toBeNull();
    expect($('dialog h2')?.closest('[aria-hidden="true"]')).toBeNull();
  });

  it(`says where the ${MESSENGER} walks, only when the card sends him`, () => {
    draw(<Explained card={by('monk')} onClose={nothing} />);
    expect(boxes()['Then']).toBe(`The ${MESSENGER} walks to the Castle row. The next player starts from there.`);
    draw(<Explained card={by('jester')} onClose={nothing} />);
    expect(boxes()['Then']).toBe(`The ${MESSENGER} walks to the Village row. The next player starts from there.`);
    draw(<Explained card={by('knight')} onClose={nothing} />);
    expect(Object.keys(boxes())).toEqual(['Now, when you place it', 'At the end']);
  });

  it('takes the numbers of a running game, and more below', () => {
    draw(
      <Explained
        card={by('jester')}
        onClose={nothing}
        price={2}
        now="That is 2 gold."
        end="On your open spots: 2 points."
      >
        <button type="button">Choose a spot</button>
      </Explained>,
    );
    expect($$('dialog li').at(-1)?.textContent).toBe('2 gold');
    expect($('dialog .ca-price')?.textContent).toBe('2');
    expect(boxes()['Now, when you place it']).toBe(`${inFull(by('jester')).now} That is 2 gold.`);
    expect(boxes()['At the end']).toBe(`${inFull(by('jester')).end} On your open spots: 2 points.`);
    expect($$('dialog button').map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual([
      'Close',
      'Choose a spot',
    ]);
  });

  it('is dark on the table in both themes', () => {
    draw(<Explained card={by('monk')} onClose={nothing} />);
    expect($('dialog.cr-night')).toBeNull();
    draw(<Explained card={by('monk')} onClose={nothing} night />);
    expect($('dialog.cr-night')).not.toBeNull();
  });
});

describe('the explained card closes', () => {
  /** A card that opens it, as on a page. */
  function Opener({ closed }: { closed: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" id="opener" onClick={() => setOpen(true)}>
          Open
        </button>
        {open && (
          <Explained
            card={by('monk')}
            onClose={() => {
              setOpen(false);
              closed();
            }}
          />
        )}
      </>
    );
  }
  const closed = vi.fn();
  beforeEach(() => {
    closed.mockClear();
    draw(<Opener closed={closed} />);
    act(() => {
      $('#opener')?.focus();
      $('#opener')?.click();
    });
    expect($<HTMLDialogElement>('dialog')?.open).toBe(true);
    // The keyboard is in it.
    expect($('dialog')?.contains(document.activeElement)).toBe(true);
  });
  const gone = (): void => {
    expect($('dialog')).toBeNull();
    expect(closed).toHaveBeenCalledTimes(1);
    expect(document.activeElement?.id).toBe('opener');
  };

  it('with Escape, and the card that opened it has the keyboard again', () => {
    act(() => {
      $('dialog h2')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    gone();
  });
  it('with its close button', () => {
    act(() => $('dialog button[aria-label="Close"]')?.click());
    gone();
  });
  it('with a press beside it, not with one on it', () => {
    act(() => $('dialog h2')?.click());
    act(() => $('dialog section')?.click());
    expect($('dialog')).not.toBeNull();
    act(() => $('dialog')?.click());
    gone();
  });
});
