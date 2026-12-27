/* What you have in your hand on your own screen: the card you picked, which way up, the spot you
   chose for it, and whether a move of yours is on its way. None of it is part of the game. The game
   is the view the server sends, and a pick only lasts as long as it fits into that. */
import { useRef, useState } from 'react';
import type { CardId, KeyUse, Offer, View } from '../protocol/generated/castle';
import type { CastleClient } from './client';
import { whereTo } from './moves';
import type { Gone } from './moves';
import { samePlace } from './sums';
import type { Picked, Place } from './sums';

/** One line that tells you what became of your pick, or why the server refused a move. */
interface Said extends Gone {
  /** The last turn it is shown in. `NEXT_VIEW`: it is gone as soon as there is another view. */
  until: number;
}
const NEXT_VIEW = -1;
interface Hand {
  /** The view it fits. */
  view: View;
  picked: Picked;
  /** The card you sent to its place this turn, unless the server refused it: you know where it went. */
  sent: CardId | null;
  said: Said | null;
}

export const offerOf = (view: View, card: CardId): Offer | undefined => view.mine.offers.find((o) => o.card === card);
export const inRows = ({ rows }: View, card: CardId): boolean =>
  rows.castle.cards.includes(card) || rows.village.cards.includes(card);

/**
 * A pick with what this view allows. A card you can't pay goes face down, and never up again by
 * itself. Where there is one spot, that is the one: for the first card and for the last.
 */
function settle({ card, up, spot }: NonNullable<Picked>, offer: Offer, { mine }: View): Picked {
  const [only, ...more] = mine.down,
    kept = mine.down.some((s) => samePlace(s, spot)) ? spot : null;
  return { card, up: up && offer.payable, spot: only && !more.length ? { row: only.row, col: only.col } : kept };
}

/** Another view came: what is left of the pick. */
function follow({ view: before, picked, sent, said }: Hand, view: View): Hand {
  const kept: Hand = {
    view,
    picked: null,
    sent: view.turn === before.turn ? sent : null,
    said: said && view.turn <= said.until ? said : null,
  };
  if (!picked) return kept;
  const offer = offerOf(view, picked.card),
    deciding = view.choice?.seat === view.you;
  if (offer && !deciding) return { ...kept, picked: settle(picked, offer, view) };
  // Face down it has no name in your castle, and the view that told of the move can have been missed.
  const yours = picked.card === sent || view.seats[view.you]?.castle.some((c) => c.card === picked.card);
  if (yours || deciding || inRows(view, picked.card)) return kept;
  const gone = whereTo(picked.card, before.rows, view);
  if (gone.seat === view.you) return kept;
  // It stays while the card that took it still asks its owner something.
  return { ...kept, said: { ...gone, did: `${gone.did}.`, until: view.turn + (view.phase === 'choice' ? 1 : 0) } };
}

export interface Taking {
  picked: Picked;
  said: Gone | null;
  /** A move of yours is on its way, or the table has not answered it with a new view yet. */
  busy: boolean;
  pick: (card: CardId) => void;
  turn: (up: boolean) => void;
  choose: (spot: Place) => void;
  back: () => void;
  place: () => void;
  spend: (use: KeyUse) => void;
  decide: (option: number) => void;
}

type Move = Parameters<CastleClient['send']>[0];

export function useTaking(view: View, send: CastleClient['send']): Taking {
  const [kept, setHand] = useState<Hand>({ view, picked: null, sent: null, said: null }),
    hand = kept.view === view ? kept : follow(kept, view);
  // Before anything is drawn, so that no number of an older view is ever seen.
  if (hand !== kept) setHand(hand);

  // Every move that is accepted changes one of these three. As long as they are the ones a move was
  // sent from, the table has not gone on.
  const at = `${view.turn} ${view.phase} ${view.keyUses.length}`,
    [sent, setSent] = useState<string | null>(null),
    // The same for two presses within one moment, before the page is drawn again.
    sending = useRef<string | null>(null),
    busy = sent === at;

  const { picked, said } = hand;
  const submit = async (move: Move): Promise<void> => {
    if (sending.current === at) return;
    sending.current = at;
    setSent(at);
    setHand((h) => ({ ...h, sent: move.t === 'castle.take' ? move.card : null, said: null }));
    const answer = await send(move);
    if (answer.ok) return;
    if (sending.current === at) sending.current = null;
    setSent((s) => (s === at ? null : s));
    setHand((h) => ({
      ...h,
      // Only the card that was refused goes back, not another that was picked since.
      picked: move.t === 'castle.take' && h.picked?.card === move.card ? null : h.picked,
      // Without a connection nobody knows yet whether it arrived.
      sent: answer.code === 'OFFLINE' ? h.sent : null,
      // That there is no connection is over when the server sends a view again.
      said: { seat: null, did: answer.message, until: answer.code === 'OFFLINE' ? NEXT_VIEW : h.view.turn },
    }));
  };
  const change = (to: Picked): void => {
    if (!busy) setHand((h) => ({ ...h, picked: to, said: null }));
  };
  return {
    picked,
    said,
    busy,
    pick: (card) => {
      const offer = offerOf(view, card);
      if (offer) change(settle({ card, up: true, spot: null }, offer, view));
    },
    turn: (up) => {
      const offer = picked && offerOf(view, picked.card);
      if (offer) change(settle({ ...picked, up }, offer, view));
    },
    choose: (spot) => {
      if (picked) change({ ...picked, spot });
    },
    back: () => change(null),
    place: () => {
      if (picked?.spot)
        void submit({ t: 'castle.take', turn: view.turn, card: picked.card, ...picked.spot, up: picked.up });
    },
    spend: (use) => void submit({ t: 'castle.key', turn: view.turn, use }),
    decide: (option) => void submit({ t: 'castle.choose', turn: view.turn, option }),
  };
}
