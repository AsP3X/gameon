/* What the page knows of your own moves and no view tells: whether one is on its way, whether one got
   lost with the connection, and whether the last one was made for you because your time was out.

   It hangs on the connection and not on the table that is drawn (client.ts keeps it): you can look at
   the rules while a move is on its way, and the views go on coming. */
import type { TableInfo, View } from '../protocol/generated/castle';
import { leftOf } from './clock';

export interface Own {
  /** The moment your move was sent from, until the server refuses it or the view with it is there. */
  sent: string | null;
  /** The server has said `ok` to it. That comes before the view with your move, always. */
  accepted: boolean;
  /** The same of a move the server had not answered when the connection went: nobody knows if it arrived. */
  unsure: string | null;
  /** It did not: the table still waits for it. Until you make another one, or the moment has passed. */
  lost: boolean;
  /** The server made your last move: your time was out. Until your next turn. */
  forced: boolean;
}
export const NOTHING: Own = { sent: null, accepted: false, unsure: null, lost: false, forced: false };

export interface Seen {
  view: View;
  table: TableInfo;
}

/**
 * Whether the table waits for a seat. When all turns are played, it waits for everybody who still has gold
 * to place, all at once, and `active` is only the first of them.
 */
export const waitsFor = ({ phase, active, leftover }: View, seat: number): boolean =>
  leftover ? leftover.seats.includes(seat) : phase !== 'over' && active === seat;
/** Your card is placed, and a padlock is all that is left of your turn. */
export const endsTurn = ({ phase, active, you }: View): boolean => phase === 'padlock' && active === you;

/** A view can be longer on its way than the one before, so your time seems not quite out when it comes. */
const SLACK_MS = 5000;

/**
 * Every move of yours that is accepted changes one of these. As long as they are the same, the table waits.
 * Where your gold goes you say beside the others, and none of theirs changes your moment.
 */
export const momentOf = ({ turn, phase, keyUses, padlocks, leftover }: View): string =>
  `${turn} ${phase} ${keyUses.length} ${padlocks.length}${leftover?.purses ? ' yours' : ''}`;

/** What a move of a seat's own begins with in `View.happened`. A decision that finishes one has no such line. */
const MOVES = ['key', 'take', 'unlock', 'endTurn', 'stow'];

/** You make a move. */
export const sending = (own: Own, view: View): Own => ({
  ...own,
  sent: momentOf(view),
  accepted: false,
  unsure: null,
  lost: false,
});
/** The server has taken it. */
export const accepted = (own: Own, sent: string): Own => (own.sent === sent ? { ...own, accepted: true } : own);
/** The server refuses it: nothing has changed. */
export const refused = (own: Own, sent: string): Own => (own.sent === sent ? { ...own, sent: null } : own);
/** The connection went before there was an answer. */
export const cutOff = (own: Own, sent: string): Own => (own.sent === sent ? { ...own, sent: null, unsure: sent } : own);

const unanswered = ({ sent, accepted: taken }: Own): boolean => sent !== null && !taken;
/**
 * Whether nothing more can be sent now: a move of yours has no answer yet, or none of the view it made.
 * The server can have gone on in the same turn meanwhile. Once the turn is over, no answer is waited for.
 */
export const onItsWay = (own: Own, view: View): boolean =>
  own.sent === momentOf(view) || (unanswered(own) && own.sent?.split(' ')[0] === String(view.turn));

/**
 * Another view has come. The server doesn't say when it has moved for somebody, but here it is certain:
 * this page holds your one connection, your clock had run out, the server had accepted no move of yours,
 * and the view says that a move of yours was made. When views were missed it says of none, and then
 * nothing is known.
 */
export function following(own: Own, was: Seen | null, { view, table }: Seen): Own {
  const { you, happened } = view;
  // The turns of a game only go up.
  if (!was || was.table.id !== table.id || view.turn < was.view.turn) return NOTHING;
  const moment = momentOf(view),
    yours = waitsFor(view, you),
    next = view.turn !== was.view.turn,
    moved =
      happened.some((h) => MOVES.includes(h.t) && 'seat' in h && h.seat === you) ||
      (happened.length > 0 && was.view.choice?.seat === you && !view.choice),
    // Somebody who goes away makes a view too, and changes nothing about a move that is on its way. Nor
    // does a move of the server's: yours has still to be answered.
    sent = unanswered(own) || own.sent === moment ? own.sent : null;
  const { deadline } = was.table,
    // Whoever pressed in time and was not heard first has missed the deadline, whatever this page's clock says.
    out = waitsFor(was.view, you) && deadline !== null && (unanswered(own) || leftOf(deadline) < SLACK_MS);
  let forced = own.forced;
  // After a key the server finishes the turn without a clock, and that is still for the same deadline.
  if (moved) forced = !own.accepted && own.unsure === null && (forced || out);
  // Your next turn; or moves were missed, and yours may have been among them, made in another tab.
  else if (next && (yours || !happened.length)) forced = false;
  return {
    sent,
    accepted: own.accepted && sent !== null,
    unsure: null,
    lost: yours && (own.unsure === moment || (own.lost && momentOf(was.view) === moment)),
    forced,
  };
}
