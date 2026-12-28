/* The two rows of cards, as the frames `Castle-Table`, `Castle-Phone-Your-turn` and
   `Castle-Small-Your-turn` draw them. The Castle row is always above the Village row: when the
   Messenger walks, he and the light around his row go to the other one, and the rows stay. The one he
   stands at is lit and bright, the one out of reach dimmed. On a wide window nothing else tells them
   apart. A phone has no room for two whole rows: there the one out of reach shows its upper part, and
   on a small phone it is one line. A row always has three places, also when fewer cards are left. */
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
      above both rows, where the other players are, and on a wide window in that of the `hints`. */
  words?: ReactNode;
  /** What stands under the rows: the two keys, the last move, or the switch for a picked card. */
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
        <CardBack key={i} width={width} deck={deck} />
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
    <div className="ct-far ct-far-line" data-row={deck}>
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
  const strip = words !== undefined && (
    <div key="words" className="ct-words">
      {words}
    </div>
  );
  /** What the title of a row says at its end: what is so there, or what its cards cost you less. */
  const note = (deck: Deck): ReactNode =>
    deck === near
      ? p.taking
        ? `${MESSENGER} is here: take a card`
        : `The ${MESSENGER} is here`
      : !!off && (
          <>
            <DeckSign deck={deck} />
            {off} gold off for you
          </>
        );
  const row = (deck: Deck): ReactNode => {
    const within = deck === near;
    if (!within && !sizes.wide && strip) return !sizes.tight && strip;
    if (!within && sizes.tight)
      return <Line key={deck} row={view.rows[deck]} deck={deck} button={button} gone={gone} />;
    return (
      <div key={deck} className={within ? 'ct-near' : 'ct-far'} data-row={deck}>
        <Title deck={deck} note={note(deck)} />
        <div className="ct-line">
          {within && <span className="ct-lit" />}
          <div className="ct-side">
            {within ? (
              <img className="ct-messenger" src="/cards/castle/messenger-head.jpg" alt="" draggable={false} />
            ) : (
              // His place there. On a phone the row out of reach has no room for it.
              sizes.wide && <span className="ct-vacant" />
            )}
            <Pile row={view.rows[deck]} deck={deck} width={sizes.pile} />
          </div>
          <Places row={view.rows[deck]} card={front(within)} gone={gone} />
        </div>
      </div>
    );
  };
  return (
    <section className={`ct-rows${strip ? ' ct-worded' : ''}`}>
      {/* By their names: the words go to the other side when he does, and keep the keyboard. */}
      {[sizes.tight && strip, row('castle'), row('village')]}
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
