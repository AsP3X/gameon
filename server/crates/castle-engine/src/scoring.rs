//! What a castle is worth: as it lies, and if the game ended now.

use serde::Serialize;
use ts_rs::TS;

use crate::cards::{CardInfo, Deck, Score, Shield, Tally};
use crate::castle::{Castle, Placed, Player};

/// Points so far.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Points.ts")]
pub struct Points {
    /// What each card gives, by its place in [`Castle::cards`]. 0 for a face-down card.
    pub cards: Vec<i32>,
    /// One point for each key, those that lie on cards included.
    pub keys: i32,
    /// Everything together.
    pub total: i32,
}

// Human: While turns are played nobody has decided about their gold yet, so this counts what it would be worth on their purses: whoever buys a card with a purse sees what it can bring. After the last turn the player decides, and `final_points` counts what is there.
// Agent: READS player, a copy gets the gold; CALLS final_points; used for numbers before the end of the turns only.
/// The score of `player` if the game ended now, by the end rules.
///
/// Loose gold is counted as if its owner put it on their purses, in the order the cards were placed
/// and up to each limit; `player` itself stays as it is. A position counts only once its direction
/// is settled.
#[must_use]
pub fn points_so_far(player: &Player) -> Points {
    final_points(&with_loose_gold(player))
}

/// The score of `player` as the castle lies: gold outside a purse is worth nothing. A key on a card
/// counts like any other, because it joins them at the end.
#[must_use]
pub fn final_points(player: &Player) -> Points {
    let castle = &player.castle;
    let keys = player.all_keys();
    let cards: Vec<i32> = castle
        .cards()
        .iter()
        .map(|placed| {
            placed
                .front()
                .map_or(0, |card| points(card, *placed, castle, keys))
        })
        .collect();
    let keys = i32::from(keys);
    let total = cards.iter().sum::<i32>() + keys;
    Points { cards, keys, total }
}

/// The player if they put all the gold they hold on their purses. What finds no room is left.
fn with_loose_gold(player: &Player) -> Player {
    let mut player = player.clone();
    for placed in &mut player.castle.0 {
        let gold = placed.room().min(player.gold);
        placed.purse = placed.purse.saturating_add(gold);
        player.gold = player.gold.saturating_sub(gold);
    }
    player
}

// Human: One card's points. It looks only at its owner's castle and keys.
// Agent: READS castle with the gold that counts already on its purses; CALLS Castle::tally, shields, is_at; every factor comes from a u8, so an i32 cannot overflow.
pub(crate) fn points(card: &CardInfo, placed: Placed, castle: &Castle, keys: u8) -> i32 {
    let cards_of = |deck| castle.count(Tally::Cards { deck });
    let (points, times) = match card.score {
        Score::Per {
            points,
            tally,
            area,
        } => (
            points,
            castle.tally(tally, |other| area.holds(placed.spot, other)),
        ),
        Score::Set { points, of } => (
            points,
            of.iter()
                .map(|shield| castle.shields(*shield))
                .min()
                .unwrap_or(0),
        ),
        Score::Pair { points } => (points, cards_of(Deck::Castle).min(cards_of(Deck::Village))),
        Score::Three {
            points,
            village: true,
        } => (points, cards_of(Deck::Village) / 3),
        Score::Three {
            points,
            village: false,
        } => (
            points,
            Shield::ALL
                .iter()
                .map(|shield| castle.shields(*shield) / 3)
                .fold(0, u8::saturating_add),
        ),
        Score::At { points, place } => (points, u8::from(castle.is_at(placed.spot, place))),
        Score::Without { points, shield } => (points, u8::from(castle.shields(shield) == 0)),
        Score::FaceDown { points } => (
            points,
            u8::from(castle.cards().iter().any(|placed| !placed.up)),
        ),
        Score::Keys { points } => (points, keys),
        Score::Purse => (2, placed.purse),
        Score::AllPurses => {
            return castle
                .cards()
                .iter()
                .filter(|placed| placed.front().is_some())
                .map(|placed| i32::from(placed.purse))
                .sum();
        }
        Score::Any {
            points,
            tally,
            area,
        } => {
            let there = castle.tally(tally, |other| area.holds(placed.spot, other));
            (points, u8::from(there > 0))
        }
        Score::NoneOf { points, tally } => (points, u8::from(castle.count(tally) == 0)),
        Score::AllUp { points } => (
            points,
            u8::from(castle.cards().iter().all(|placed| placed.up)),
        ),
    };
    i32::from(points) * i32::from(times)
}
