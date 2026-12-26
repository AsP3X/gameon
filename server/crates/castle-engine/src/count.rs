//! The finish: what each castle is worth, card by card, the places and the awards.
//!
//! The shapes are "The count" in `docs/castle-protocol.md`, the rules "The finish" in the design.
//! Points come from [`scoring`](crate::points_so_far); here they are only taken apart.

use std::cmp::Reverse;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{CardId, Score, Shield};
use crate::castle::{Castle, Placed, Player, small};
use crate::scoring::{points, points_so_far, with_loose_gold};
use crate::sums::CardPoints;

/// The finish of a game. Everybody gets the same.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Count.ts")]
pub struct Count {
    /// The seats in the order to count them, last place first. Those who share a place come in the
    /// order of play.
    pub order: Vec<u8>,
    /// One count for each seat, by seat.
    pub castles: Vec<CastleCount>,
    /// The awards given, in the order to show them.
    pub awards: Vec<AwardGiven>,
}

/// What one castle is worth.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "CastleCount.ts")]
pub struct CastleCount {
    /// Whose castle.
    pub seat: u8,
    /// The leftover gold that ran onto purses.
    #[ts(inline)]
    pub moved: Vec<Moved>,
    /// All cards in reading order, top row first, from left to right.
    #[ts(inline)]
    pub cards: Vec<CountedCard>,
    /// Points from keys.
    pub keys: i32,
    /// Gold left outside purses. It breaks ties.
    pub gold: u8,
    /// All points.
    pub total: i32,
    /// 1 for first. Those who share a place have the same number.
    pub place: u8,
}

/// Gold that ran onto a purse at the end.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Moved {
    /// The place of the card in its castle.
    pub at: u8,
    /// How much.
    pub gold: u8,
}

/// One card's score, taken apart.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct CountedCard {
    /// Its place in the castle. A face-down card is listed too, with 0 points.
    pub at: u8,
    /// What it scores.
    pub points: i32,
    /// The cards it counted, in reading order, and what each gave. They add up to `points`. Empty
    /// when it scores for something else than cards: a place, keys, its own purse, or a shield or
    /// shield types that aren't there. Empty too when the card scores 0. Of a set, a pair or three
    /// of a kind, the card that completes it has the points and the others have 0.
    #[ts(inline)]
    pub counted: Vec<CardPoints>,
}

/// An award somebody won.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "AwardGiven.ts")]
pub struct AwardGiven {
    /// Which one.
    pub award: Award,
    /// The number it was won with. Never 0.
    pub value: i32,
    /// One winner, or two who are equal.
    #[ts(inline)]
    pub winners: Vec<Winner>,
}

/// Who won an award, and with what.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Winner {
    /// Who.
    pub seat: u8,
    /// Their card, for [`Award::BestCard`].
    pub card: Option<CardId>,
    /// Their shield, for [`Award::MostOfOneShield`].
    pub shield: Option<Shield>,
}

/// The awards, in the order they are given.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Award.ts")]
pub enum Award {
    /// The row of a castle with the most points.
    StrongestRow,
    /// The card with the most points.
    BestCard,
    /// The most gold on all purses together.
    FullestPurses,
    /// The most keys left.
    MostKeys,
    /// The least gold paid for cards.
    Cheapest,
    /// The most shields of one type.
    MostOfOneShield,
}

impl Award {
    const ALL: [Self; 6] = [
        Self::StrongestRow,
        Self::BestCard,
        Self::FullestPurses,
        Self::MostKeys,
        Self::Cheapest,
        Self::MostOfOneShield,
    ];
}

// Human: Only for a game that is over: it tells everybody everyone's points. The most points win, then the most gold outside purses, then the place is shared.
// Agent: READS the players as they stood after the last turn, gold not yet on purses; RETURNS one CastleCount a seat; the caller makes sure the phase is Over.
/// The finish of a game that is over.
pub(crate) fn count(players: &[Player]) -> Count {
    let finals: Vec<Player> = players.iter().map(with_loose_gold).collect();
    let results: Vec<(i32, u8)> = finals
        .iter()
        .map(|player| (points_so_far(player).total, player.gold))
        .collect();
    let castles: Vec<CastleCount> = (0u8..)
        .zip(players.iter().zip(&finals).zip(&results))
        .map(|(seat, ((before, player), result))| {
            let better = results.iter().filter(|other| *other > result).count();
            count_castle(seat, before, player, small(better + 1))
        })
        .collect();
    let mut order: Vec<(u8, u8)> = castles.iter().map(|one| (one.place, one.seat)).collect();
    order.sort_by_key(|(place, _)| Reverse(*place));
    Count {
        order: order.into_iter().map(|(_, seat)| seat).collect(),
        awards: awards(&finals, &castles),
        castles,
    }
}

/// `before` is the player as the last turn left them, `player` the same with the gold on purses.
fn count_castle(seat: u8, before: &Player, player: &Player, place: u8) -> CastleCount {
    let points = points_so_far(player);
    let purses = before.castle.cards().iter().zip(player.castle.cards());
    let moved = (0u8..)
        .zip(purses)
        .map(|(at, (old, new))| Moved {
            at,
            gold: new.purse.saturating_sub(old.purse),
        })
        .filter(|moved| moved.gold > 0)
        .collect();
    let scored = player.castle.cards().iter().zip(&points.cards);
    let mut cards: Vec<(u8, (&Placed, &i32))> = (0u8..).zip(scored).collect();
    cards.sort_by_key(|(_, (placed, _))| placed.spot);
    CastleCount {
        seat,
        moved,
        cards: cards
            .into_iter()
            .map(|(at, (placed, points))| CountedCard {
                at,
                points: *points,
                counted: shares(*placed, player),
            })
            .collect(),
        keys: points.keys,
        gold: player.gold,
        total: points.total,
        place,
    }
}

// Human: The castle is laid down once more, card by card in reading order. What the score grows by when a card comes down is that card's share. A card that added nothing itself is listed with 0 when the score would be lower without it, like the first two of three.
// Agent: READS one card and its owner with the gold on purses; CALLS scoring::points for each part of the castle; RETURNS shares that add up to the card's points, or an empty list when no card was counted.
fn shares(scoring: Placed, player: &Player) -> Vec<CardPoints> {
    let Some(info) = scoring.front() else {
        return Vec::new();
    };
    // A place depends on how far the castle reaches, not on a card.
    if matches!(info.score, Score::At { .. }) {
        return Vec::new();
    }
    let score = |castle: &Castle| points(info, scoring, castle, player.keys);
    let mut cards: Vec<(u8, Placed)> = (0u8..).zip(player.castle.cards().iter().copied()).collect();
    cards.sort_by_key(|(_, placed)| placed.spot);

    let mut laid = Castle::default();
    let mut total = score(&laid);
    let mut shares = Vec::new();
    for (at, placed) in cards {
        laid.0.push(placed);
        let grown = score(&laid);
        shares.push((at, placed.spot, grown - total));
        total = grown;
    }
    let mut needed = laid;
    for (_, spot, _) in shares.iter().rev().filter(|(_, _, share)| *share <= 0) {
        let mut without = needed.clone();
        without.0.retain(|placed| placed.spot != *spot);
        if score(&without) >= total {
            needed = without;
        }
    }
    shares
        .into_iter()
        .filter(|(_, spot, _)| needed.0.iter().any(|placed| placed.spot == *spot))
        .map(|(at, _, points)| CardPoints { at, points })
        .collect()
}

// Human: One award after the other. Nobody gets two, so an award is passed over as soon as one of its winners has one. Three who are equal get none, and neither does a 0.
// Agent: READS the players with the gold on purses and their counts, both by seat; RETURNS the awards given in the order of Award::ALL.
fn awards(players: &[Player], castles: &[CastleCount]) -> Vec<AwardGiven> {
    let mut given: Vec<AwardGiven> = Vec::new();
    for award in Award::ALL {
        let entries: Vec<(i32, Winner)> = players
            .iter()
            .zip(castles)
            .map(|(player, castle)| entry(award, player, castle))
            .collect();
        let values = entries.iter().map(|(value, _)| *value);
        let best = match award {
            Award::Cheapest => values.min(),
            _ => values.max(),
        };
        let Some(value) = best.filter(|value| *value > 0) else {
            continue;
        };
        let winners: Vec<Winner> = entries
            .into_iter()
            .filter(|(other, _)| *other == value)
            .map(|(_, winner)| winner)
            .collect();
        let has_one = |winner: &Winner| {
            let mut earlier = given.iter().flat_map(|award| &award.winners);
            earlier.any(|other| other.seat == winner.seat)
        };
        if winners.len() <= 2 && !winners.iter().any(has_one) {
            given.push(AwardGiven {
                award,
                value,
                winners,
            });
        }
    }
    given
}

/// What a castle has to show for an award. Of its own cards, rows or shields that are equal, the
/// first counts.
fn entry(award: Award, player: &Player, castle: &CastleCount) -> (i32, Winner) {
    let nobody = Winner {
        seat: castle.seat,
        card: None,
        shield: None,
    };
    let placed = |card: &CountedCard| player.castle.cards().get(usize::from(card.at)).copied();
    match award {
        Award::StrongestRow => {
            let row = |card: &CountedCard| placed(card).map(|placed| placed.spot.row);
            let sums = castle.cards.iter().map(|first| {
                let same = castle.cards.iter().filter(|card| row(card) == row(first));
                same.map(|card| card.points).sum()
            });
            (sums.max().unwrap_or(0), nobody)
        }
        Award::BestCard => {
            // Of equals, `max_by_key` takes the last.
            let best = castle.cards.iter().rev().max_by_key(|card| card.points);
            let front = best.and_then(placed).and_then(Placed::front);
            let winner = Winner {
                card: front.map(|card| card.id),
                ..nobody
            };
            (best.map_or(0, |card| card.points), winner)
        }
        Award::FullestPurses => {
            let purses = player.castle.cards().iter();
            (purses.map(|placed| i32::from(placed.purse)).sum(), nobody)
        }
        Award::MostKeys => (i32::from(player.keys), nobody),
        Award::Cheapest => (i32::from(player.paid), nobody),
        Award::MostOfOneShield => {
            let shields = Shield::ALL.into_iter().rev();
            let most = shields.max_by_key(|shield| player.castle.shields(*shield));
            let winner = Winner {
                shield: most,
                ..nobody
            };
            let value = most.map_or(0, |shield| player.castle.shields(shield));
            (i32::from(value), winner)
        }
    }
}
