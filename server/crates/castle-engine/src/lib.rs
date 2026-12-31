//! Castle Combo rules: the 78 cards and the twelve extra ones, a castle, the turn, what effects
//! give, and points.
//!
//! This crate does no I/O. It has no clock and no random numbers of its own: the game server
//! passes a [`Rng`] for the shuffles. It is the only copy of the rules; the page draws what it is
//! sent. No card is handled by name: a card's data ([`Effect`] and [`Score`]) says all it does.
//!
//! [`Game`] does not implement `Serialize`, because it knows the order of the decks and the front of
//! every face-down card. Its record, a list of [`Step`], knows the same. The record is there to be
//! stored and never leaves the server. What a player is sent is a [`View`], made for one seat by
//! [`Game::view`]. Bots get the same.

mod bots;
mod cards;
mod castle;
mod count;
mod effects;
mod error;
mod game;
mod padlock;
mod rng;
mod scoring;
pub mod stage;
mod sums;
mod view;

pub use bots::{BotLevel, choose};
pub use cards::{
    Area, CardId, CardInfo, Deck, Effect, Place, Score, Shield, Tally, Unit, card, cards,
    extra_cards,
};
pub use castle::{Castle, Placed, Player, Spot};
pub use count::{Award, AwardGiven, CastleCount, Count, CountedCard, Winner};
pub use effects::{Gain, gains, price};
pub use error::{CreateError, Rejection, ReplayError, StepError};
pub use game::{Applied, Game, Happening, Intent, KeyUse, Phase, Step};
pub use rng::Rng;
pub use scoring::{Points, final_points, points_so_far};
pub use sums::{
    CardPoints, Change, ChoiceOption, Held, Mine, Offer, Outcome, Padlock, Part, PartKind, Room,
};
pub use view::{Choice, Leftover, PlacedView, Row, Rows, Seat, View};

#[cfg(test)]
mod bot_tests;
#[cfg(test)]
mod card_tests;
#[cfg(test)]
mod count_tests;
#[cfg(test)]
mod extra_tests;
#[cfg(test)]
mod game_tests;
#[cfg(test)]
mod padlock_tests;
#[cfg(test)]
mod purse_tests;
#[cfg(test)]
mod testing;
#[cfg(test)]
mod view_tests;
