//! Castle Combo rules: the 78 cards, a castle, what effects give, and points.
//!
//! This crate does no I/O. It has no clock and no random numbers of its own.
//! It is the only copy of the rules; the page draws what it is sent.
//! No card is handled by name: a card's data ([`Effect`] and [`Score`]) says all it does.

mod cards;
mod castle;
mod effects;
mod scoring;

pub use cards::{
    Area, CardId, CardInfo, Deck, Effect, Place, Score, Shield, Tally, Unit, card, cards,
};
pub use castle::{Castle, Placed, Player, Spot};
pub use effects::{Gain, gains, price};
pub use scoring::{Points, points_so_far};

#[cfg(test)]
mod card_tests;
