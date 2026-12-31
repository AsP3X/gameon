/* All the cards to look up, a deck under each of two tabs, by price and then by name: the 39 of every
   game, and below them the extra ones of that deck. A press on one explains it in words. */
import { useId, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { CARDS } from '../protocol/generated/castle';
import type { CardInfo, Deck } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { CardFront } from './cards';
import { Explained } from './Explained';
import { DECK_NAME, EXTRA } from './names';
import { DeckSign } from './signs';
import { useSize } from './width';

const DECKS: Deck[] = ['castle', 'village'];
/** All the extra cards have a padlock, and no other card has one. */
const sorted = (deck: Deck, extra: boolean): CardInfo[] =>
  CARDS.filter((card) => card.deck === deck && (card.padlock !== null) === extra).toSorted(
    (a, b) => a.cost - b.cost || cardName(a.id).localeCompare(cardName(b.id), 'en'),
  );
const both = (deck: Deck) => ({ always: sorted(deck, false), extra: sorted(deck, true) });
const CARDS_OF = { castle: both('castle'), village: both('village') };

/** From this room on, in px, four cards stand in a row, each with its name. */
export const FOUR = 540;

export function AllCards() {
  const [deck, setDeck] = useState<Deck>('castle');
  const [open, setOpen] = useState<CardInfo | null>(null);
  const [grid, { width: room }] = useSize<HTMLUListElement>(624);
  const tabs = useRef<Partial<Record<Deck, HTMLButtonElement | null>>>({});
  const id = useId();
  const tabId = (d: Deck): string => `${id}${d}`;
  const four = room >= FOUR,
    columns = four ? 4 : 3,
    gap = four ? 13 : 9,
    width = Math.floor(((room - gap * (columns - 1)) / columns) * 10) / 10;

  const move = (e: KeyboardEvent): void => {
    const other: Deck = deck === 'castle' ? 'village' : 'castle';
    const next = { ArrowLeft: other, ArrowRight: other, Home: DECKS[0], End: DECKS[1] }[e.key];
    if (!next) return;
    e.preventDefault();
    setDeck(next);
    tabs.current[next]?.focus();
  };

  const cards = (of: CardInfo[]): ReactNode =>
    of.map((card) => (
      <li key={card.id}>
        <button type="button" className="cr-card" aria-haspopup="dialog" onClick={() => setOpen(card)}>
          <CardFront card={card} width={width} />
        </button>
      </li>
    ));
  const inColumns = { gridTemplateColumns: `repeat(${columns}, ${width}px)`, rowGap: gap };

  return (
    <>
      <div className="cr-tabs" role="tablist" aria-label="Which cards" onKeyDown={move}>
        {DECKS.map((d) => (
          <button
            key={d}
            type="button"
            role="tab"
            id={tabId(d)}
            className="cr-tab"
            aria-selected={d === deck}
            aria-controls={`${id}panel`}
            tabIndex={d === deck ? 0 : -1}
            ref={(el) => {
              tabs.current[d] = el;
            }}
            onClick={() => setDeck(d)}
          >
            <DeckSign deck={d} />
            <b>{DECK_NAME[d]}</b>
            <span className="cr-count">
              {CARDS_OF[d].always.length} + {CARDS_OF[d].extra.length}
            </span>
          </button>
        ))}
      </div>
      <div className="cr-cards" role="tabpanel" id={`${id}panel`} aria-labelledby={tabId(deck)}>
        <ul ref={grid} style={inColumns}>
          {cards(CARDS_OF[deck].always)}
        </ul>
        <h3 className="cr-extra" id={`${id}extra`}>
          {EXTRA.name}
        </h3>
        <p className="cr-extra-says">In the game only when they are turned on</p>
        <ul style={inColumns} aria-labelledby={`${id}extra`}>
          {cards(CARDS_OF[deck].extra)}
        </ul>
      </div>
      {open && <Explained card={open} onClose={() => setOpen(null)} />}
    </>
  );
}
