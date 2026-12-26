//! What a card costs, and what it gives when it is placed face up.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{CardInfo, Effect, Unit};
use crate::castle::{Castle, Player};

/// What an effect brings the player who placed the card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Gain.ts")]
pub struct Gain {
    /// Gold that reaches the counter.
    pub gold: u8,
    /// Keys that reach the counter.
    pub keys: u8,
    /// Gold that goes onto purses and stays there. What finds no room is not in it.
    pub purses: u8,
}

impl Gain {
    fn of(unit: Unit, amount: u8) -> Self {
        match unit {
            Unit::Gold => Self {
                gold: amount,
                ..Self::default()
            },
            Unit::Keys => Self {
                keys: amount,
                ..Self::default()
            },
        }
    }

    fn onto_purses(gold: u8) -> Self {
        Self {
            purses: gold,
            ..Self::default()
        }
    }

    fn plus(self, other: Self) -> Self {
        Self {
            gold: self.gold.saturating_add(other.gold),
            keys: self.keys.saturating_add(other.keys),
            purses: self.purses.saturating_add(other.purses),
        }
    }
}

/// What `player` pays for `card` face up: the printed price less the discounts of the face-up
/// cards already placed, never below 0. The card itself is not among them yet.
#[must_use]
pub fn price(player: &Player, card: &CardInfo) -> u8 {
    card.cost.saturating_sub(player.castle.discount(card.deck))
}

// Human: What really lands on this player's counters and purses. The card is already in the castle, so it counts itself and its own empty purse can be filled. An "or" card has one entry a side; any other card has one entry with everything in it.
// Agent: READS the castles of `seat` and its two neighbours; RETURNS an empty list for a seat that isn't there; Opponents and Discard give zeros, because others gain the one and the other depends on the row.
/// What placing `card` face up brings the player at `seat`, whose castle already holds it.
///
/// One entry, or one for each effect when the card says "or" ([`CardInfo::either`]). A card that
/// discards gives zeros here: its gain depends on the row. The list is empty when there is no such
/// seat.
#[must_use]
pub fn gains(card: &CardInfo, players: &[Player], seat: usize) -> Vec<Gain> {
    let Some(player) = players.get(seat) else {
        return Vec::new();
    };
    let each = card
        .effects
        .iter()
        .map(|effect| gain(*effect, player, players, seat));
    if card.either {
        each.collect()
    } else {
        vec![each.fold(Gain::default(), Gain::plus)]
    }
}

fn gain(effect: Effect, player: &Player, players: &[Player], seat: usize) -> Gain {
    match effect {
        Effect::Gain {
            unit,
            amount,
            per,
            neighbour,
        } => {
            let times = match per {
                None => 1,
                Some(tally) if neighbour => neighbours(players, seat)
                    .map(|other| other.castle.count(tally))
                    .max()
                    .unwrap_or(0),
                Some(tally) => player.castle.count(tally),
            };
            Gain::of(unit, amount.saturating_mul(times))
        }
        Effect::Everyone { unit, amount } => Gain::of(unit, amount),
        Effect::Purses { gold } => Gain::onto_purses(
            rooms(&player.castle)
                .map(|room| room.min(gold))
                .fold(0, u8::saturating_add),
        ),
        Effect::FillTwo => {
            let mut rooms: Vec<u8> = rooms(&player.castle).collect();
            rooms.sort_unstable_by(|one, other| other.cmp(one));
            Gain::onto_purses(rooms.into_iter().take(2).fold(0, u8::saturating_add))
        }
        Effect::Opponents { .. } | Effect::Discard { .. } | Effect::Discount { .. } => {
            Gain::default()
        }
    }
}

/// The players left and right of `seat`. With two players both are the same one; alone at the
/// table there is none.
fn neighbours(players: &[Player], seat: usize) -> impl Iterator<Item = &Player> {
    let left = players.get(seat.saturating_add(1)).or(players.first());
    let right = seat
        .checked_sub(1)
        .map_or(players.last(), |before| players.get(before));
    left.into_iter()
        .chain(right)
        .filter(move |_| players.len() > 1)
}

/// Free places on each card, 0 for one without a purse.
fn rooms(castle: &Castle) -> impl Iterator<Item = u8> {
    castle.cards().iter().map(|placed| placed.room())
}
