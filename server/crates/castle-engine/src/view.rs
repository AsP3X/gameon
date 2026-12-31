//! What one seat is sent. Nothing else about a game leaves the server.
//!
//! The shape is "The view" in `docs/castle-protocol.md`. [`Game`] knows the order of both decks and
//! the front of every face-down card; a [`View`] holds neither, and says nothing that depends on
//! them.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{CardId, Deck};
use crate::castle::{Placed, Player, small};
use crate::count::{Count, count};
use crate::game::{self, Game, Happening, KeyUse, Phase};
use crate::sums::{ChoiceOption, Mine, Padlock, Room};

/// The game as one seat sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "View.ts")]
pub struct View {
    /// The seat this is for.
    pub you: u8,
    /// The turn being played, from 0 over the whole game.
    pub turn: u16,
    /// How many turns the game has.
    pub turns: u16,
    /// The game was dealt with the extra cards.
    pub extra: bool,
    /// Where the game is.
    pub phase: Phase,
    /// The seat whose turn it is. In the phase `purses` the first of `leftover.seats`.
    pub active: u8,
    /// The row the Messenger stands at.
    pub messenger: Deck,
    /// The two rows.
    #[ts(inline)]
    pub rows: Rows,
    /// Every castle and what its owner holds, by seat.
    pub seats: Vec<Seat>,
    /// What `you` may spend a key on right now.
    pub key_uses: Vec<KeyUse>,
    /// The padlocks `you` can use right now, by the place of their card. Empty for everybody whose
    /// turn it isn't.
    pub padlocks: Vec<Padlock>,
    /// The open decision.
    pub choice: Option<Choice>,
    /// Who still has to put gold on their purses. `None` in every phase but `purses`.
    pub leftover: Option<Leftover>,
    /// The numbers about your own castle.
    pub mine: Mine,
    /// What the move behind this view did. Empty when no move did.
    pub happened: Vec<Happening>,
    /// The finish. `None` until the game is over.
    pub count: Option<Count>,
}

/// Both rows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Rows {
    /// The Castle row.
    pub castle: Row,
    /// The Village row.
    pub village: Row,
}

/// One row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Row.ts")]
pub struct Row {
    /// The open cards from left to right.
    pub cards: Vec<CardId>,
    /// How many cards the draw pile has.
    pub deck: u8,
    /// How many cards have been thrown away.
    pub discard: u8,
    /// The row has left the game.
    pub closed: bool,
}

/// What everybody sees of one player.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Seat.ts")]
pub struct Seat {
    /// Gold held, not counting gold on purses.
    pub gold: u8,
    /// Keys held.
    pub keys: u8,
    /// Gold taken off the price of the next Castle card.
    pub castle_off: u8,
    /// Gold taken off the price of the next Village card.
    pub village_off: u8,
    /// The cards in the order they were placed.
    pub castle: Vec<PlacedView>,
}

/// A card in a castle as everybody sees it. The contract calls it `Placed`; here that name belongs
/// to the engine's own [`Placed`], which knows the front of a face-down card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Placed", rename_all = "camelCase", export_to = "Placed.ts")]
pub struct PlacedView {
    /// The row of its spot.
    pub row: i8,
    /// The column of its spot.
    pub col: i8,
    /// The card. `None` when it lies face down, also for its owner.
    pub card: Option<CardId>,
    /// Gold on its purse. `None` without a purse, and when it lies face down.
    pub purse: Option<u8>,
    /// A key lies on it, for its padlock. False once that is used, and for every other card.
    pub key: bool,
}

/// A decision somebody has to make.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Choice.ts")]
pub struct Choice {
    /// Who decides.
    pub seat: u8,
    /// The card that asks.
    pub card: CardId,
    /// The options in the order [`Intent::Choose`](crate::Intent::Choose) counts in. `None` for
    /// everyone but the seat that decides.
    pub options: Option<Vec<ChoiceOption>>,
}

/// After the last turn: the gold that players still hold, before the castles are counted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Leftover.ts")]
pub struct Leftover {
    /// The seats that still have to decide, in ascending order. They all decide at the same time.
    pub seats: Vec<u8>,
    /// Your purses with room. `None` unless you still have to decide.
    #[ts(inline)]
    pub purses: Option<Vec<Room>>,
}

impl Game {
    // Human: The one door out of the engine. Everybody gets the same table; the numbers in `mine`, the options of a choice or a padlock and what gold brings on a purse go only to the seat they are about.
    // Agent: READS the whole game; the decks leave as counts, a face-down card as `card: null`; other seats' points only in `count`, once the game is over; RETURNS None for a seat that isn't in the game, or when an invariant fails.
    /// What the player at `seat` is sent. `happened` is what the move behind it did
    /// ([`Applied::happened`](crate::Applied::happened)), and empty when no move did.
    ///
    /// `None` when the game has no such seat. A broken game has no view either.
    #[must_use]
    pub fn view(&self, seat: u8, happened: &[Happening]) -> Option<View> {
        let mine = self.mine(usize::from(seat)).ok()?;
        let choice = match self.phase {
            Phase::Choice => Some(self.choice_for(seat)?),
            Phase::Turn | Phase::Padlock | Phase::Purses | Phase::Over => None,
        };
        let leftover = match self.phase {
            Phase::Purses => Some(self.leftover_for(seat)?),
            Phase::Turn | Phase::Choice | Phase::Padlock | Phase::Over => None,
        };
        let padlocks = if seat == self.active {
            self.padlocks().ok()?
        } else {
            Vec::new()
        };
        let key_uses = [KeyUse::Move, KeyUse::Cards]
            .into_iter()
            .filter(|kind| seat == self.active && self.may_spend_key(*kind).is_ok())
            .collect();
        Some(View {
            you: seat,
            turn: self.turn,
            turns: self.turns(),
            extra: self.extra,
            phase: self.phase,
            active: self.active,
            messenger: self.messenger,
            rows: Rows {
                castle: Row::of(&self.castle),
                village: Row::of(&self.village),
            },
            seats: self.players.iter().map(Seat::of).collect(),
            key_uses,
            padlocks,
            choice,
            leftover,
            mine,
            happened: happened.to_vec(),
            count: (self.phase == Phase::Over).then(|| count(&self.players)),
        })
    }

    /// The gold still to be placed as `seat` sees it.
    fn leftover_for(&self, seat: u8) -> Option<Leftover> {
        let purses = if self.deciding.contains(&seat) {
            Some(self.purses_with_room(usize::from(seat)).ok()?)
        } else {
            None
        };
        Some(Leftover {
            seats: self.deciding.clone(),
            purses,
        })
    }

    /// The open choice as `seat` sees it. The card that asks is the last one placed.
    fn choice_for(&self, seat: u8) -> Option<Choice> {
        let decides = usize::from(self.active);
        let placed = self.players.get(decides)?.castle.cards().last()?;
        let options = if seat == self.active {
            Some(self.choice_options(decides).ok()?)
        } else {
            None
        };
        Some(Choice {
            seat: self.active,
            card: placed.front()?.id,
            options,
        })
    }
}

impl Row {
    /// The piles leave as counts only.
    fn of(row: &game::Row) -> Self {
        Self {
            cards: row.cards.clone(),
            deck: small(row.deck.len()),
            discard: small(row.discard.len()),
            closed: row.closed,
        }
    }
}

impl Seat {
    fn of(player: &Player) -> Self {
        Self {
            gold: player.gold,
            keys: player.keys,
            castle_off: player.castle.discount(Deck::Castle),
            village_off: player.castle.discount(Deck::Village),
            castle: player
                .castle
                .cards()
                .iter()
                .copied()
                .map(PlacedView::of)
                .collect(),
        }
    }
}

impl PlacedView {
    /// Everything about the card comes from its front, and a face-down card has none.
    fn of(placed: Placed) -> Self {
        let front = placed.front();
        Self {
            row: placed.spot.row,
            col: placed.spot.col,
            card: front.map(|card| card.id),
            purse: front.and_then(|card| card.purse).map(|_| placed.purse),
            key: placed.key,
        }
    }
}
