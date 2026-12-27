/* The card you picked, as the frames `Castle-Phone-Place` and `Castle-Phone-Face-down` draw it: what
   it does and scores in words, the switch between face up and face down, and the bar with the button
   that places it. The numbers on the spots are in Spots.tsx, those above the castle in Castle.tsx. */
import type { ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import type { CardInfo, Gain } from '../protocol/generated/castle';
import { endLine, nowLine } from './cardWords';
import { theCard } from './countWhy';
import { cardName } from './names';
import { CoinSign, KeySign } from './signs';

/** A card placed face down is the same for every card (docs/castle-protocol.md). */
const DOWN = {
  now: '6 gold and 2 keys. It costs nothing',
  end: 'No points, and its shields don’t count',
};
/** There is room for the name and three lines. Words that need more are set a size smaller. */
const LINES = 3;
/** From this length on a name shares its button with little else: there it may take two lines. */
const LONG_NAME = 14;

/**
 * What the picked card does now and scores at the end, and the way to the card explained in full.
 * `letters`: how many of them fit into a line.
 */
export function Words(p: { card: CardInfo; up: boolean; now: Gain[]; letters: number; onExplain: () => void }) {
  const { card, up } = p,
    says = up ? { now: nowLine(card, p.now), end: endLine(card) } : DOWN,
    lines = Math.ceil(says.now.length / p.letters) + Math.ceil(says.end.length / p.letters),
    long = lines > LINES;
  return (
    <div className={long ? 'ct-said ct-long' : 'ct-said'}>
      <h3>
        {cardName(card.id)}
        {!up && ', face down'}
      </h3>{' '}
      <p>
        <b>Now</b> <span>{says.now}</span>
      </p>{' '}
      <p>
        <b>End</b> <span>{says.end}</span>
      </p>{' '}
      <button type="button" className="ct-icon ct-explain" onClick={p.onExplain}>
        <Icon name="info" />
        <span className="go-sr">Explain {theCard(card.id)}</span>
      </button>
    </div>
  );
}

const Gold = () => (
  <>
    <CoinSign />
    <span className="go-sr"> gold</span>
  </>
);

/** Face up for its price, or face down for free. Without the gold for it there is only one way. */
export function Faces(p: { up: boolean; price: number; payable: boolean; onTurn: (up: boolean) => void }) {
  return (
    <div className="ct-faces" role="group" aria-label="How to place it">
      <button type="button" aria-pressed={p.up} disabled={!p.payable} onClick={() => p.onTurn(true)}>
        <b>Face up</b>{' '}
        <span>
          {p.price === 0 ? (
            'Free'
          ) : (
            <>
              Pay <b>{p.price}</b> {p.payable ? <CoinSign /> : <span className="ct-red-coin" />}
              <span className="go-sr"> gold{!p.payable && ', more than you have'}</span>
            </>
          )}
        </span>
      </button>
      <button type="button" aria-pressed={!p.up} onClick={() => p.onTurn(false)}>
        <b>Face down</b>{' '}
        <span>
          Free, <b>+6</b> <Gold /> <b>+2</b> <KeySign light />
          <span className="go-sr"> keys,</span> scores 0
        </span>
      </button>
    </div>
  );
}

/** ✕ puts the card back. Beside it the button that places it, or, while there is none, the foot's words. */
export function Bar(p: { card: CardInfo; busy: boolean; onBack: () => void; children: ReactNode }) {
  return (
    <>
      <button type="button" className="ct-icon ct-back" aria-disabled={p.busy} onClick={p.onBack}>
        <Icon name="x" />
        <span className="go-sr">Put {theCard(p.card.id)} back</span>
      </button>{' '}
      {p.children}
    </>
  );
}

/** Names the card and the price, once a spot is chosen. */
export function PlaceButton(p: {
  card: CardInfo;
  up: boolean;
  price: number;
  /** A spot is chosen. */
  ready: boolean;
  busy: boolean;
  onPlace: () => void;
}) {
  const name = cardName(p.card.id);
  return (
    <button
      type="button"
      className={p.ready && p.up && name.length >= LONG_NAME ? 'ct-main ct-long-name' : 'ct-main'}
      disabled={!p.ready || p.busy}
      onClick={p.onPlace}
    >
      {!p.ready ? (
        'Choose a spot'
      ) : !p.up ? (
        'Place it face down'
      ) : p.price === 0 ? (
        `Place ${name} for free`
      ) : (
        <span>
          Place {name} for {p.price} <Gold />
        </span>
      )}
    </button>
  );
}
