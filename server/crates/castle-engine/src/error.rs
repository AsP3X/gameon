//! Rejections a player can cause, and the faults of a record, a set-up or the engine itself.

use thiserror::Error;

/// Why an intent was refused. The game is unchanged.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("{}", self.message())]
pub enum Rejection {
    /// Another seat is to act.
    NotYourTurn,
    /// The game is not at that point: a choice is open, none is open, there is no other row for
    /// the Messenger, or the game is over.
    NotNow,
    /// The card is not in the Messenger's row.
    NotInReach,
    /// The card costs more gold than the player has, or they put more on their purses.
    CannotPay,
    /// The spot is taken, touches no card, or makes the castle too wide or too high.
    BadSpot,
    /// The player has no key.
    NoKey,
    /// The player has already spent a key this turn.
    KeyUsed,
    /// The open choice has no such option.
    BadOption,
    /// More gold for a card than its purse has room for. A card without a purse has none.
    NoRoom,
    /// No key lies on that card, or there is nothing it could be used for.
    NoPadlock,
    /// The player has already used a padlock this turn.
    PadlockUsed,
}

impl Rejection {
    /// The `code` field the game server puts on the wire.
    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::NotYourTurn => "NOT_YOUR_TURN",
            Self::NotNow
            | Self::NotInReach
            | Self::CannotPay
            | Self::BadSpot
            | Self::NoKey
            | Self::KeyUsed
            | Self::BadOption
            | Self::NoRoom
            | Self::NoPadlock
            | Self::PadlockUsed => "ILLEGAL_MOVE",
        }
    }

    /// The `message` field: a sentence for the player. It says nothing hidden.
    #[must_use]
    pub const fn message(self) -> &'static str {
        match self {
            Self::NotYourTurn => "It isn't your turn.",
            Self::NotNow => "That isn't possible right now.",
            Self::NotInReach => "That card is no longer in reach.",
            Self::CannotPay => "You don't have enough gold for that.",
            Self::BadSpot => "That card can't go there.",
            Self::NoKey => "You have no key left.",
            Self::KeyUsed => "You have used your key this turn.",
            Self::BadOption => "Choose one of the options.",
            Self::NoRoom => "That purse has no room for so much gold.",
            Self::NoPadlock => "You can't use that padlock now.",
            Self::PadlockUsed => "You have used a padlock this turn.",
        }
    }
}

/// A failed move. [`Rejection`] is player input. [`StepError::Broken`] is a bug.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum StepError {
    /// The intent was refused. The game was not modified.
    #[error(transparent)]
    Rejected(#[from] Rejection),
    /// An invariant failed. The game was not modified.
    #[error("the game state is broken")]
    Broken,
}

/// Why a game could not be made.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum CreateError {
    /// Not 2 to 5 seats.
    #[error("a game has 2 to 5 seats")]
    Seats,
    /// A card is unknown, there twice, missing from a deal, or in the wrong row.
    #[error("a card is unknown, there twice, missing or in the wrong row")]
    Cards,
    /// A row is neither open with three cards nor closed and empty, the Messenger stands at a
    /// closed one, or there are too few cards to finish the game.
    #[error("the two rows could not lie like this")]
    Rows,
    /// A castle nobody could have built, or one without room for the turns its player still has.
    #[error("a castle could not look like this")]
    Castle,
    /// The seat to move doesn't exist, or the game has no such turn.
    #[error("the game has no such turn or seat")]
    Turn,
}

/// Why a record could not be replayed. It names a place in the record and no card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum ReplayError {
    /// The record doesn't begin with a whole deal.
    #[error("the record doesn't begin with a whole deal")]
    Deal,
    /// The step at this index of the record doesn't follow from the ones before it. When a
    /// shuffle is missing or doesn't fit, it is the index of the move that needed it.
    #[error("step {0} of the record doesn't follow from the ones before it")]
    Step(usize),
}
