/* The two rows of cards, as the frames `Castle-Table`, `Castle-Phone-Your-turn` and
   `Castle-Small-Your-turn` draw them: the one the Messenger stands at, outlined and bright, and the
   one out of reach, dimmed. A wide window has that one above, a phone behind, a small phone as one
   line. A row always has three places, also when fewer cards are left. */
import type { ReactNode } from 'react';
import { Icon } from '../gameon/icons';
import { CARDS } from '../protocol/generated/castle';
import type { CardId, CardInfo, Deck, Offer, Row, View } from '../protocol/generated/castle';
import { cardName } from './cardNames';
import { CardBack, CardFront } from './cards';
import { Hold } from './Hold';
import type { Sizes } from './measures';
import { DECK_NAME, MESSENGER } from './names';
import { spokenCard } from './sentences';
import { CoinSign, DeckSign, ShieldSign } from './signs';
import { offerOf } from './taking';

/** A card in a row was pressed. `near`: it lies in the row the Messenger stands at. */
export type OnCard = (card: CardId, near: boolean) => void;

export interface RowsProps {
  view: View;
  sizes: Sizes;
  /** A card that has just been taken out of these rows, while they still stand as before (motion.ts). */
  gone?: CardId | null;
  /** It is on you to take a card. */
  taking: boolean;
  onCard: OnCard;
  /** A card was held: it is to be explained. */
  onHold: (card: CardId) => void;
  /** The card you picked. In the near row it is lifted out. */
  picked?: CardId | null;
  /** What that card says. On a phone it stands in the place of the row out of reach, on a small one
      of the other players too, and on a wide window of the `hints`. */
  words?: ReactNode;
  /** What stands under the near row: the two keys, the last move, or the switch for a picked card. */
  under: ReactNode;
  /** Lines at the foot of a wide window's rows. */
  hints: string[];
}

/** The two decks' emblems. */
const EMBLEM = { castle: 'castle', village: 'house' } as const;

const Title = ({ deck, note }: { deck: Deck; note: ReactNode }) => (
  <div className="ct-head" data-head={deck}>
    <Icon name={EMBLEM[deck]} />
    <h2>{DECK_NAME[deck]} row</h2> <span className="ct-note">{note}</span>
  </div>
);

/** A draw pile: up to three backs, for as many cards as it has, and how many are left. */
const Pile = ({ row, deck, width }: { row: Row; deck: Deck; width: number }) => (
  <div className="ct-pile" data-pile={deck}>
    <span className="ct-backs">
      {Array.from({ length: Math.min(3, row.deck) }, (_, i) => (
        <CardBack key={i} width={width} />
      ))}
    </span>
    <span className="ct-left">
      {row.deck}
      <span className="ct-left-word"> left</span>
    </span>
  </div>
);

/** The three places of a row, each with `card` for the card that lies there; `gone` has just left its own. */
function Places({ row, card, gone }: { row: Row; card: (id: CardId) => ReactNode; gone: CardId | null }) {
  if (row.closed) return <p className="ct-closed">No cards left here</p>;
  return (
    <div className="ct-cards">
      {[0, 1, 2].map((place) => {
        const id = row.cards[place];
        if (id !== undefined && id !== gone) return card(id);
        // The card that has just left is still to be seen on its way from here (motion.ts).
        return <span key={`gap-${place}`} className="ct-gone" data-gap={id === undefined ? undefined : id} />;
      })}
    </div>
  );
}

/** The row out of reach on a small phone: price, shields and name of each card in one line. */
function Line({ row, deck, button, gone }: { row: Row; deck: Deck; button: CardButton; gone: CardId | null }) {
  return (
    <div className="ct-far ct-far-line">
      <Icon name={EMBLEM[deck]} />
      <h2 className="go-sr">{DECK_NAME[deck]} row</h2>
      <Places
        row={row}
        gone={gone}
        card={(id) =>
          button(id, false, 'ct-chip', (card, of) => (
            <span>
              {of?.payable === false ? <span className="ct-red-coin" /> : <CoinSign />}
              <b>{of?.price ?? card.cost}</b>
              <span className="go-sr"> gold </span>
              {card.shields.map((shield, i) => (
                <ShieldSign key={i} of={shield} />
              ))}
              <span className="ct-name">{cardName(id)}</span>
            </span>
          ))
        }
      />
    </div>
  );
}

/** The button of a card in a row, `within` the one in reach, with what is drawn on it. */
type CardButton = (
  id: CardId,
  within: boolean,
  className: string,
  drawn: (card: CardInfo, offer: Offer | undefined) => ReactNode,
) => ReactNode;

export function Rows(p: RowsProps) {
  const { view, sizes, picked = null, words, gone = null } = p,
    near = view.messenger,
    far: Deck = near === 'castle' ? 'village' : 'castle',
    you = view.seats[view.you],
    off = far === 'castle' ? you?.castleOff : you?.villageOff;
  const button: CardButton = (id, within, className, drawn) => {
    const card = CARDS[id],
      offer = offerOf(view, id);
    if (!card) return null;
    return (
      <Hold
        key={id}
        className={`${className}${id === picked ? ' ct-picked' : ''}`}
        aria-label={spokenCard(card, offer?.price ?? card.cost, offer?.payable)}
        // On your turn a card out of reach can only be read about.
        aria-pressed={within || !p.taking ? id === picked : undefined}
        data-card={id}
        onPress={() => p.onCard(id, within)}
        onHold={() => p.onHold(id)}
      >
        {drawn(card, offer)}
      </Hold>
    );
  };
  /** A row's card. Before your prices are known, or once you need none, it shows the printed one. */
  const front = (within: boolean) => (id: CardId) =>
    button(id, within, 'ct-card', (card, offer) => (
      <CardFront
        card={card}
        width={sizes.row}
        price={offer?.price}
        payable={offer?.payable}
        dim={!within && id !== picked}
        picked={id === picked}
      />
    ));
  const strip = words !== undefined && <div className="ct-words">{words}</div>;
  return (
    <section className={`ct-rows${strip ? ' ct-worded' : ''}`}>
      {strip && !sizes.wide ? (
        strip
      ) : sizes.tight ? (
        <Line row={view.rows[far]} deck={far} button={button} gone={gone} />
      ) : (
        <div className="ct-far">
          <Title
            deck={far}
            note={
              !!off && (
                <>
                  <DeckSign deck={far} />
                  {off} gold off for you
                </>
              )
            }
          />
          <div className="ct-line">
            <Pile row={view.rows[far]} deck={far} width={sizes.pile} />
            <Places row={view.rows[far]} card={front(false)} gone={gone} />
          </div>
        </div>
      )}
      <div className="ct-near">
        <Title deck={near} note={p.taking ? `${MESSENGER} is here: take a card` : `The ${MESSENGER} is here`} />
        <div className="ct-line">
          <div className="ct-side">
            <img className="ct-messenger" src="/cards/castle/messenger-head.jpg" alt="" draggable={false} />
            <Pile row={view.rows[near]} deck={near} width={sizes.pile} />
          </div>
          <Places row={view.rows[near]} card={front(true)} gone={gone} />
        </div>
      </div>
      <div className="ct-under">{p.under}</div>
      {sizes.wide &&
        (strip || (
          <div className="ct-hints">
            {p.hints.map((hint) => (
              <p key={hint}>{hint}</p>
            ))}
          </div>
        ))}
    </section>
  );
}
