/* One card explained in words (`Castle-Phone-Card` in design/web.quill): the card large, its name, its
   shields, its price, what it does now and what it scores at the end. The page with the rules opens
   it, and so does the table, which adds the numbers of the running game.

   It is a native modal dialog, like the sheets of Games: on a phone it rises from the bottom edge, on
   a wide window it stands in the middle. The page behind it cannot be reached while it is open. */
import { useEffect, useId, useRef } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import type { CardInfo } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { CardFront } from './cards';
import { DECK_NAME, MESSENGER, SHIELD_NAME } from './names';
import { inFull, WITH_KEY } from './sentences';
import { CoinSign, DeckSign, ShieldSign } from './signs';

function Says({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="cr-box">
      <h3>{title}</h3>
      <p>{children}</p>
    </section>
  );
}

/** How many letters a line of the name has to hold: its longest word, and half of the whole. */
const letters = (name: string): number =>
  Math.max(Math.ceil(name.length / 2), ...name.split(/[\s-]/).map((word) => word.length));

export interface ExplainedProps {
  card: CardInfo;
  /** After Escape, ✕ or a press beside it. The one who opened it takes it off the page. */
  onClose: () => void;
  /** What you would pay after your discounts. Without it the printed price stands. */
  price?: number;
  /** A sentence from the running game after what the card does now: "That is 2 keys." */
  now?: string;
  /** And one after what it scores: "On your open spots: 2 to 6 points." */
  end?: string;
  /** Dark in both themes, as the table is. */
  night?: boolean;
  /** More below the words: the table's button. */
  children?: ReactNode;
}

export function Explained({ card, onClose, price = card.cost, now, end, night, children }: ExplainedProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const name = cardName(card.id),
    says = inFull(card);
  useEffect(() => {
    // Opened once. React's second mount in development finds it open already.
    if (!dialog.current || dialog.current.open) return;
    opener.current = document.activeElement;
    dialog.current.showModal();
  }, []);
  // The browser gives the keyboard back when a dialog is closed, but not when an open one is taken
  // off the page, as the table does when its button is pressed.
  useEffect(
    () => () => {
      if (opener.current instanceof HTMLElement && opener.current.isConnected)
        opener.current.focus({ preventScroll: true });
    },
    [],
  );
  const close = (): void => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className={night ? 'go-sheet cr-explained cr-night' : 'go-sheet cr-explained'}
      aria-labelledby={titleId}
      onClose={onClose}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        // The dialog fills the window: what is beside the panel is the dialog itself.
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="cr-panel">
        <div className="cr-top">
          {/* Everything on it stands beside and below it in words. */}
          <div aria-hidden="true">
            <CardFront card={card} width={142} price={price} />
          </div>
          <div className="cr-facts">
            <div className="cr-title">
              <h2 id={titleId} style={{ '--cr-letters': letters(name) } as CSSProperties}>
                {name}
              </h2>
              <button type="button" className="cr-close" aria-label="Close" onClick={close}>
                <Icon name="x" />
              </button>
            </div>
            <ul>
              <li className="cr-deck">
                <DeckSign deck={card.deck} />
                {DECK_NAME[card.deck]} card
              </li>
              {card.shields.map((shield, i) => (
                // Two of them can be the same, and they never change places.
                <li key={i} className="cr-has">
                  <ShieldSign of={shield} />
                  {SHIELD_NAME[shield]}
                </li>
              ))}
              <li className="cr-pays">
                <CoinSign />
                {price} gold
              </li>
            </ul>
          </div>
        </div>
        <Says title={card.padlock ? WITH_KEY : 'Now, when you place it'}>
          {says.now}
          {now && ` ${now}`}
        </Says>
        <Says title="At the end">
          {says.end}
          {end && ` ${end}`}
        </Says>
        {card.messenger && (
          <Says title="Then">
            {`The ${MESSENGER} walks to the ${DECK_NAME[card.deck === 'castle' ? 'village' : 'castle']} row. The next player starts from there.`}
          </Says>
        )}
        {children}
      </div>
    </dialog>
  );
}
