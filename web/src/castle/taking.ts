/* What you have in your hand on your own screen: the card you picked, which way up, the spot you
   chose for it, and whether a move of yours is on its way. None of it is part of the game. The game
   is the view the server sends, and a pick only lasts as long as it fits into that. */
import { useRef, useState } from 'react';
import type { CardId, KeyUse, Offer, View } from '../protocol/generated/castle';
import type { CastleClient } from './client';
import { whereTo } from './moves';
import type { Gone } from './moves';
import { endsTurn, momentOf, onItsWay } from './own';
import type { Own } from './own';
import { samePlace } from './sums';
import type { Picked, Place } from './sums';

/** One line that tells you what became of your pick, or why the server refused a move. */
interface Said extends Gone {
  /** The last turn it is shown in. `NEXT_VIEW`: it is gone as soon as there is another view. */
  until: number;
  /** The moment of the game (own.ts) it is about, if it is no longer true after that. */
  of?: string;
  /** It answers a move that came when that moment had passed. */
  late?: boolean;
}
const NEXT_VIEW = -1;
interface Hand {
  /** The view it fits. */
  view: View;
  picked: Picked;
  /** The card you sent to its place this turn, unless the server refused it: you know where it went. */
  sent: CardId | null;
  said: Said | null;
  /** The line of a lost move has been put up: it is not put up again for the same one. */
  told: boolean;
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

/** A move of yours went with the connection, and the table still waits for it. */
const lostMove = ({ lost }: Own, view: View): Said | null =>
  lost ? { seat: null, did: 'Your move got lost. Try again.', until: view.turn, of: momentOf(view) } : null;
/** Whether a line still holds in another view. */
const holds = ({ until, of }: Said, view: View): boolean =>
  view.turn <= until && (of ?? momentOf(view)) === momentOf(view);

/** Another view came: what is left of the pick. */
function follow({ view: before, picked, sent, said, told }: Hand, view: View, own: Own): Hand {
  const kept: Hand = {
    view,
    picked: null,
    sent: view.turn === before.turn ? sent : null,
    said: (told ? null : lostMove(own, view)) ?? (said && holds(said, view) ? said : null),
    told: own.lost,
  };
  // The server was first: what you sent is no plan for your next turn.
  if (!picked || (own.forced && picked.card === sent)) return kept;
  const offer = offerOf(view, picked.card),
    deciding = view.choice?.seat === view.you || endsTurn(view);
  if (offer && !deciding) return { ...kept, picked: settle(picked, offer, view) };
  // Face down it has no name in your castle, and the view that told of the move can have been missed.
  const yours = picked.card === sent || view.seats[view.you]?.castle.some((c) => c.card === picked.card);
  if (yours || deciding || inRows(view, picked.card)) return kept;
  const gone = whereTo(picked.card, before.rows, view);
  if (gone.seat === view.you) return kept;
  // It stays while whoever took it still has something to decide.
  const more = view.phase === 'choice' || view.phase === 'padlock';
  return { ...kept, said: { ...gone, did: `${gone.did}.`, until: view.turn + (more ? 1 : 0) } };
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
  /** Use the padlock of the card at this place in your castle, in this one of its ways. */
  unlock: (at: number, option: number) => void;
  /** Your turn is over without a padlock. */
  endTurn: () => void;
  /** Put gold on your purses, by the places of their cards. */
  stow: (gold: number[]) => void;
}

type Move = Parameters<CastleClient['send']>[0];

/** `own` is what the connection knows of your moves: it is there also when the table was not, in between. */
export function useTaking(view: View, send: CastleClient['send'], own: Own): Taking {
  const [kept, setHand] = useState<Hand>({
      view,
      picked: null,
      sent: null,
      said: lostMove(own, view),
      told: own.lost,
    }),
    hand = kept.view === view ? kept : follow(kept, view, own);
  // Before anything is drawn, so that no number of an older view is ever seen.
  if (hand !== kept) setHand(hand);

  const at = momentOf(view),
    busy = onItsWay(own, view),
    // The same for two presses within one moment, before the page is drawn again.
    sending = useRef<string | null>(null);

  const { picked } = hand,
    // That your time ran out says more than that a move was too late for it.
    said = own.forced && hand.said?.late ? null : hand.said;
  const submit = async (move: Move): Promise<void> => {
    if (busy || sending.current === at) return;
    sending.current = at;
    setHand((h) => ({ ...h, sent: move.t === 'castle.take' ? move.card : null, said: null, told: false }));
    const answer = await send(move);
    if (answer.ok) return;
    if (sending.current === at) sending.current = null;
    setHand((h) => ({
      ...h,
      // Only the card that was refused goes back, not another that was picked since.
      picked: move.t === 'castle.take' && h.picked?.card === move.card ? null : h.picked,
      // Without a connection nobody knows yet whether it arrived.
      sent: answer.code === 'OFFLINE' ? h.sent : null,
      // That there is no connection is over when the server sends a view again.
      said: {
        seat: null,
        did: answer.message,
        until: answer.code === 'OFFLINE' ? NEXT_VIEW : h.view.turn,
        late: answer.code !== 'OFFLINE' && momentOf(h.view) !== at,
      },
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
    unlock: (at, option) => void submit({ t: 'castle.unlock', turn: view.turn, at, option }),
    endTurn: () => void submit({ t: 'castle.endTurn', turn: view.turn }),
    stow: (gold) => void submit({ t: 'castle.stow', turn: view.turn, gold }),
  };
}
