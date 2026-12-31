//! A castle: its shape, the spots a card can go to, and counting what lies in it.

use std::collections::BTreeSet;
use std::fmt;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{Area, CardId, CardInfo, Deck, Effect, Place, Shield, Tally, card};

/// Rows and columns of a full castle.
const SIDE: i16 = 3;
/// Spots of a full castle.
pub(crate) const SPOTS: usize = 9;

/// A place in a castle, counted from its first card at 0,0. Rows grow downward, columns to the
/// right. Spots order as they are read: top row first, left to right.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Spot.ts")]
pub struct Spot {
    /// −2 to 2.
    pub row: i8,
    /// −2 to 2.
    pub col: i8,
}

impl Spot {
    /// The four spots that touch this one by a side. The saturated ones of a spot at the edge of
    /// `i8` are the spot itself, which is never open.
    const fn beside(self) -> [Self; 4] {
        let Self { row, col } = self;
        [
            Self {
                row: row.saturating_sub(1),
                col,
            },
            Self {
                row: row.saturating_add(1),
                col,
            },
            Self {
                row,
                col: col.saturating_sub(1),
            },
            Self {
                row,
                col: col.saturating_add(1),
            },
        ]
    }
}

impl Area {
    /// Whether `other` belongs to this area as seen from the card at `card`.
    pub(crate) const fn holds(self, card: Spot, other: Spot) -> bool {
        match self {
            Self::Castle => true,
            Self::Row => other.row == card.row,
            Self::Column => other.col == card.col,
            Self::Cross => other.row == card.row || other.col == card.col,
        }
    }
}

/// One card in a castle.
///
/// It names the front of a face-down card, which nobody may be sent, so it does not implement
/// `Serialize`. Neither do [`Castle`] and [`Player`]. `Debug` leaves the front of a face-down card
/// out, so a log line can't tell it either.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Placed {
    /// Where it lies.
    pub spot: Spot,
    /// Which card. Hidden from everyone while `up` is false.
    pub card: CardId,
    /// Face up, or face down.
    pub up: bool,
    /// Gold on its purse. 0 for a card without one.
    pub purse: u8,
    /// A key lies on it, for its padlock. It is not among its owner's keys before the game ends.
    pub key: bool,
}

impl Placed {
    /// A card as it is placed: nothing on its purse, and a key on it when it lies face up and has a
    /// padlock.
    #[must_use]
    pub fn new(id: CardId, spot: Spot, up: bool) -> Self {
        Self {
            spot,
            card: id,
            up,
            purse: 0,
            key: up && card(id).is_some_and(|card| card.padlock.is_some()),
        }
    }

    // Human: A face-down card has no shields, deck, price, purse or score. Everything that reads a card in a castle goes through here, so no rule can forget it.
    // Agent: READS card, up; RETURNS None for a face-down card or an unknown id; hidden information stays inside the engine.
    pub(crate) fn front(self) -> Option<&'static CardInfo> {
        if self.up { card(self.card) } else { None }
    }

    /// A face-down card as the other players see it: where it lies is all they know. No card has
    /// the number it gets, so it could not count for anything even face up.
    pub(crate) const fn unseen(spot: Spot) -> Self {
        Self {
            spot,
            card: CardId(u8::MAX),
            up: false,
            purse: 0,
            key: false,
        }
    }

    /// How much more gold its purse takes. 0 without a purse.
    pub(crate) fn room(self) -> u8 {
        self.front()
            .and_then(|card| card.purse)
            .map_or(0, |limit| limit.saturating_sub(self.purse))
    }
}

impl fmt::Debug for Placed {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut out = f.debug_struct("Placed");
        out.field("spot", &self.spot).field("up", &self.up);
        if self.up {
            out.field("card", &self.card)
                .field("purse", &self.purse)
                .field("key", &self.key);
        }
        out.finish()
    }
}

/// The cards a player has placed, in the order they were placed.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Castle(pub(crate) Vec<Placed>);

/// What one player holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Player {
    /// Gold on the counter, not counting gold on purses.
    pub gold: u8,
    /// Keys.
    pub keys: u8,
    /// The cards placed.
    pub castle: Castle,
    /// All gold paid for cards so far.
    pub paid: u16,
}

impl Player {
    /// The keys on the counter and those that lie on cards, which join them when the game ends.
    pub(crate) fn all_keys(&self) -> u8 {
        self.keys.saturating_add(small(self.castle.keys().len()))
    }

    /// Whether they hold gold that a purse of theirs has room for.
    pub(crate) fn has_gold_to_place(&self) -> bool {
        self.gold > 0 && self.castle.cards().iter().any(|placed| placed.room() > 0)
    }
}

impl Castle {
    /// The cards in the order they were placed. A card's index here never changes.
    #[must_use]
    pub fn cards(&self) -> &[Placed] {
        &self.0
    }

    /// Where the next card can go, in reading order. Empty once the castle is full.
    ///
    /// The first card has one spot, 0,0. Every other touches a card by a side and keeps the castle
    /// within three rows and three columns.
    #[must_use]
    pub fn open_spots(&self) -> Vec<Spot> {
        let (Some(rows), Some(cols)) = (self.rows(), self.cols()) else {
            return vec![Spot { row: 0, col: 0 }];
        };
        let mut open: Vec<Spot> = self
            .0
            .iter()
            .flat_map(|placed| placed.spot.beside())
            .filter(|spot| rows.with(spot.row).len() <= SIDE && cols.with(spot.col).len() <= SIDE)
            .filter(|spot| self.0.iter().all(|placed| placed.spot != *spot))
            .collect();
        open.sort_unstable();
        open.dedup();
        open
    }

    /// Up to `most` gold goes onto the purse of the card at `at`, as much as it has room for.
    /// Returns how much went there. `None` when there is no such card.
    pub(crate) fn fill_purse(&mut self, at: usize, most: u8) -> Option<u8> {
        let placed = self.0.get_mut(at)?;
        let gold = placed.room().min(most);
        placed.purse = placed.purse.saturating_add(gold);
        Some(gold)
    }

    /// The places of the cards a key lies on.
    pub(crate) fn keys(&self) -> Vec<usize> {
        let cards = self.0.iter().enumerate();
        cards
            .filter(|(_, placed)| placed.key)
            .map(|(at, _)| at)
            .collect()
    }

    // Human: What "a card beside it" is. A face-down card has nothing to use, but it is for the rules of the ability to say so.
    // Agent: READS the spots; RETURNS the places of the up to four cards that touch the one at `at` by a side, in ascending order; empty when there is no such card.
    /// The places of the cards above, below, left and right of the card at `at`.
    pub(crate) fn beside(&self, at: usize) -> Vec<usize> {
        let Some(placed) = self.0.get(at) else {
            return Vec::new();
        };
        let near = placed.spot.beside();
        let cards = self.0.iter().enumerate();
        cards
            .filter(|(other, placed)| *other != at && near.contains(&placed.spot))
            .map(|(other, _)| other)
            .collect()
    }

    /// The face-up cards.
    fn fronts(&self) -> impl Iterator<Item = &'static CardInfo> {
        self.0.iter().filter_map(|placed| placed.front())
    }

    // Human: Counts for effects and scores alike. Only face-up cards count; Placed and Empty count spots, and a face-down card fills one.
    // Agent: READS the cards whose spot is `within`; Empty is what is left of nine, so ask it of the whole castle; RETURNS a count of at most 19, the shields of nine cards, or for Prices a sum of at most 72.
    pub(crate) fn tally(&self, tally: Tally, within: impl Fn(Spot) -> bool) -> u8 {
        let placed = || self.0.iter().filter(|placed| within(placed.spot));
        let fronts = || placed().filter_map(|placed| placed.front());
        let costs = || fronts().map(|card| card.cost);
        let types = || {
            Shield::ALL
                .iter()
                .filter(|shield| fronts().any(|card| card.shields.contains(shield)))
                .count()
        };
        small(match tally {
            Tally::Shields { of } => fronts()
                .flat_map(|card| card.shields)
                .filter(|shield| of.contains(shield))
                .count(),
            Tally::Types => types(),
            Tally::MissingTypes => Shield::ALL.len().saturating_sub(types()),
            Tally::Cards { deck } => fronts().filter(|card| card.deck == deck).count(),
            Tally::Placed => placed().count(),
            Tally::Empty => SPOTS.saturating_sub(placed().count()),
            Tally::OneShield => fronts().filter(|card| card.shields.len() == 1).count(),
            Tally::TwoShields => fronts().filter(|card| card.shields.len() == 2).count(),
            Tally::Cost { is } => fronts().filter(|card| card.cost == is).count(),
            Tally::CostFrom { least } => fronts().filter(|card| card.cost >= least).count(),
            Tally::PurseCards => fronts().filter(|card| card.purse.is_some()).count(),
            Tally::DiscountCards => fronts()
                .filter(|card| {
                    card.effects
                        .iter()
                        .any(|effect| matches!(effect, Effect::Discount { .. }))
                })
                .count(),
            Tally::Prices => costs().map(usize::from).sum(),
            Tally::DifferentPrices => costs().collect::<BTreeSet<u8>>().len(),
            Tally::Padlocks => fronts().filter(|card| card.padlock.is_some()).count(),
        })
    }

    /// Count in the whole castle.
    pub(crate) fn count(&self, tally: Tally) -> u8 {
        self.tally(tally, |_| true)
    }

    // Human: The cards the gold or the keys come from. A second Nob adds no new type, so it earns nothing where types are counted; an empty spot or a missing type is no card at all.
    // Agent: READS the castle as it grew, one card at a time; RETURNS the index of each card that made the count of `tally` larger, in ascending order.
    pub(crate) fn earners(&self, tally: Tally) -> Vec<usize> {
        let with_first = |many: usize| {
            self.tally(tally, |spot| {
                self.0.iter().take(many).any(|placed| placed.spot == spot)
            })
        };
        (0..self.0.len())
            .filter(|at| with_first(at + 1) > with_first(*at))
            .collect()
    }

    /// Shields of one type on all face-up cards.
    pub(crate) fn shields(&self, shield: Shield) -> u8 {
        small(
            self.fronts()
                .flat_map(|card| card.shields)
                .filter(|other| **other == shield)
                .count(),
        )
    }

    /// Gold taken off the price of the next card of `deck`.
    pub(crate) fn discount(&self, deck: Deck) -> u8 {
        small(
            self.fronts()
                .flat_map(|card| card.effects)
                .filter(|effect| match (effect, deck) {
                    (Effect::Discount { castle, .. }, Deck::Castle) => *castle,
                    (Effect::Discount { village, .. }, Deck::Village) => *village,
                    _ => false,
                })
                .count(),
        )
    }

    // Human: Until the castle is three high nobody can say which row is the top one, and until it is three wide which column is the left one. A position counts only once that is settled, and a corner or the middle of an edge needs both.
    // Agent: READS the spots of all cards, face down included; RETURNS false while the direction the place asks for is open.
    pub(crate) fn is_at(&self, spot: Spot, place: Place) -> bool {
        let row = self.rows().and_then(|rows| rows.third(spot.row));
        let col = self.cols().and_then(|cols| cols.third(spot.col));
        match place {
            Place::TopRow => row == Some(Third::First),
            Place::MiddleRow => row == Some(Third::Middle),
            Place::BottomRow => row == Some(Third::Last),
            Place::LeftColumn => col == Some(Third::First),
            Place::MiddleColumn => col == Some(Third::Middle),
            Place::RightColumn => col == Some(Third::Last),
            Place::Corner => matches!(
                (row, col),
                (
                    Some(Third::First | Third::Last),
                    Some(Third::First | Third::Last)
                )
            ),
            Place::EdgeMiddle => matches!(
                (row, col),
                (Some(Third::Middle), Some(Third::First | Third::Last))
                    | (Some(Third::First | Third::Last), Some(Third::Middle))
            ),
        }
    }

    fn rows(&self) -> Option<Span> {
        Span::of(self.0.iter().map(|placed| placed.spot.row))
    }

    fn cols(&self) -> Option<Span> {
        Span::of(self.0.iter().map(|placed| placed.spot.col))
    }
}

/// The rows, or the columns, a castle reaches over.
#[derive(Clone, Copy)]
struct Span {
    first: i8,
    last: i8,
}

/// Which of three rows or columns.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Third {
    First,
    Middle,
    Last,
}

impl Span {
    /// `None` when there are no lines, so for an empty castle.
    fn of(lines: impl Iterator<Item = i8> + Clone) -> Option<Self> {
        Some(Self {
            first: lines.clone().min()?,
            last: lines.max()?,
        })
    }

    /// This span grown so that it reaches `line` too.
    fn with(self, line: i8) -> Self {
        Self {
            first: self.first.min(line),
            last: self.last.max(line),
        }
    }

    fn len(self) -> i16 {
        i16::from(self.last) - i16::from(self.first) + 1
    }

    /// Where `line` lies, once all three lines are there.
    fn third(self, line: i8) -> Option<Third> {
        if self.len() != SIDE {
            None
        } else if line == self.first {
            Some(Third::First)
        } else if line == self.last {
            Some(Third::Last)
        } else {
            Some(Third::Middle)
        }
    }
}

/// A count, a seat or a place as a `u8`. Nine cards and five seats never come near the limit.
pub(crate) fn small(count: usize) -> u8 {
    u8::try_from(count).unwrap_or(u8::MAX)
}
