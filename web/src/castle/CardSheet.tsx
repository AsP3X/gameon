/* A card of the rows in words (Explained.tsx), with the numbers it has for you in this game and the
   button that goes on to choosing a spot: the frame `Castle-Phone-Card`. */
import { CARDS } from '../protocol/generated/castle';
import type { CardId, View } from '../protocol/generated/castle';
import { onSpots, thatIs } from './cardWords';
import { Explained } from './Explained';
import { offerOf } from './taking';

export interface CardSheetProps {
  view: View;
  id: CardId;
  /** What its button does: go on to a spot, when there is one to choose. */
  onSpot: (() => void) | null;
  onClose: () => void;
}

export function CardSheet({ view, id, onSpot, onClose }: CardSheetProps) {
  const card = CARDS[id],
    // None once your castle is full: then the card stands as it is printed.
    offer = offerOf(view, id);
  return (
    card && (
      <Explained
        card={card}
        price={offer?.price}
        now={offer && thatIs(card, offer.now)}
        end={offer && onSpots(offer, view.mine.down.length)}
        onClose={onClose}
        night
      >
        <div className="ct-sheet-foot">
          <button
            type="button"
            className="ct-main"
            onClick={() => {
              onSpot?.();
              onClose();
            }}
          >
            {onSpot ? 'Choose a spot' : 'Back to the table'}
          </button>
        </div>
      </Explained>
    )
  );
}
