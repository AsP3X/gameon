//! A player's own numbers: where every possible move would lead, and the reason for each number.
//!
//! No rule is written down here. A move is tried on a copy of the game with the functions that make
//! it for real, [`Game::place`] and [`Game::carry_out`], and then the two castles are compared. The
//! shapes are "Your numbers" in `docs/castle-protocol.md`.

use std::cmp::Reverse;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{CardId, Deck, card};
use crate::castle::{Player, Spot, small};
use crate::effects::{Gain, price};
use crate::error::StepError;
use crate::game::{Game, Happening, Phase, Way};
use crate::padlock::Use;
use crate::scoring::{Points, final_points, points_so_far};

/// The numbers about one's own castle. They go to its owner and to nobody else.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Mine.ts")]
pub struct Mine {
    /// Points so far. After the last turn, the points as your castle lies.
    pub points: i32,
    /// The part of `points` that keys give, those that lie on cards included.
    pub keys: i32,
    /// What each card gives now.
    #[ts(inline)]
    pub cards: Vec<CardPoints>,
    /// The cards of the Castle row and then of the Village row, from left to right. Empty when
    /// there is no open spot, or all turns are played.
    pub offers: Vec<Offer>,
    /// A card placed face down, on each open spot. It is the same for every card.
    pub down: Vec<Outcome>,
}

/// A card of a castle and points.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct CardPoints {
    /// Its place in the castle.
    pub at: u8,
    /// The points.
    pub points: i32,
}

/// What a card of the two rows would do for you, face up.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Offer.ts")]
pub struct Offer {
    /// The card.
    pub card: CardId,
    /// What you would pay, after your discounts.
    pub price: u8,
    /// The Messenger stands at its row.
    pub reach: bool,
    /// You have the gold for it.
    pub payable: bool,
    /// What its effect gives: two entries for an "or" card, otherwise one. Of a card that asks
    /// which purses or which card, it is the option the numbers in `spots` use.
    pub now: Vec<Gain>,
    /// The most gold, keys and gold on purses that any one option gives, when the card asks which
    /// purses or which card. `None` for every other card.
    pub up_to: Option<Gain>,
    /// The fewest points the card itself scores on an open spot.
    pub least: i32,
    /// The most points the card itself scores on an open spot.
    pub most: i32,
    /// Your cards that lose points wherever it goes and, when it asks, whatever you decide.
    #[ts(inline)]
    pub loses: Vec<Change>,
    /// One outcome for each open spot. Empty when you can't pay.
    pub spots: Vec<Outcome>,
}

/// A card of your castle whose points change.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Change {
    /// Its place in your castle.
    pub at: u8,
    /// Its points now.
    pub before: i32,
    /// Its points afterwards. In `loses` it is the most the card can still have.
    pub after: i32,
}

/// What a player holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Held {
    /// The gold, without what lies on purses.
    pub gold: u8,
    /// The keys.
    pub keys: u8,
}

/// How you would stand after a card went to one spot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Outcome.ts")]
pub struct Outcome {
    /// The row of the spot.
    pub row: i8,
    /// The column of the spot.
    pub col: i8,
    /// Your gold afterwards.
    pub gold: u8,
    /// Your keys afterwards.
    pub keys: u8,
    /// Your points so far afterwards.
    pub points: i32,
    /// The change of points so far.
    pub adds: i32,
    /// The sum behind `adds`: the card, the keys, then the other cards in the order placed.
    pub parts: Vec<Part>,
}

/// One reason for a change of points so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Part.ts")]
pub struct Part {
    /// What it is.
    #[ts(inline)]
    pub kind: PartKind,
    /// The card, for `Card` and `Other`.
    pub card: Option<CardId>,
    /// What it adds, negative for a loss.
    pub points: i32,
    /// For `Other`: the gold that left your counter, when that alone is the reason. Negative when
    /// gold came in.
    pub spent: Option<i32>,
}

/// The kinds of [`Part`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub enum PartKind {
    /// The card placed face up.
    Card,
    /// The card placed face down.
    Down,
    /// Keys gained, on your counter or on the card itself.
    Keys,
    /// Another card of yours whose points change.
    Other,
}

/// One way to decide an open choice, or to use a padlock. The contract calls it `Option`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename = "Option", rename_all = "camelCase", export_to = "Option.ts")]
pub struct ChoiceOption {
    /// Gold that reaches your counter.
    pub gold: u8,
    /// Keys you get.
    pub keys: u8,
    /// Gold that goes onto your purses.
    pub purses: u8,
    /// Your points so far afterwards.
    pub points: i32,
    /// The change of points so far.
    pub adds: i32,
    /// Your gold and keys afterwards.
    #[ts(inline)]
    pub have: Held,
    /// Your cards whose points it changes, the biggest change first. Together with the new keys,
    /// less the one a padlock costs, they add up to `adds`.
    #[ts(inline)]
    pub changes: Vec<Change>,
    /// The card of the other row it throws away.
    pub discard: Option<CardId>,
    /// The places of the purses it fills, when it picks some.
    pub fill: Vec<u8>,
    /// Of a padlock that uses a card beside its own: the place of that card.
    pub beside: Option<u8>,
    /// Of a padlock that turns up a new row: which one. Nothing tells the new cards.
    pub row: Option<Deck>,
}

/// A card of your castle whose padlock you can use now.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Padlock.ts")]
pub struct Padlock {
    /// Its place in your castle.
    pub at: u8,
    /// The ways to use it, at least one, in the order
    /// [`Intent::Unlock`](crate::Intent::Unlock) counts in.
    pub options: Vec<ChoiceOption>,
}

/// A purse of yours with room for the gold you hold after the last turn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Room {
    /// The place of its card in your castle.
    pub at: u8,
    /// How much more gold it holds.
    pub room: u8,
    /// Your cards that score more for each gold put there, and how much more.
    #[ts(inline)]
    pub gives: Vec<CardPoints>,
}

/// How a player stands: now, or after a move that was only tried.
struct Stand {
    player: Player,
    points: Points,
}

/// Where a move that was tried on a copy leads.
struct Tried {
    then: Stand,
    /// What the card's effect gave the player.
    gain: Gain,
}

impl Stand {
    // Human: While turns are played, loose gold counts for what it could be worth. After the last one its owner decides, so nothing is counted that isn't there.
    // Agent: READS one player and the phase; CALLS points_so_far or final_points.
    fn of(game: &Game, seat: usize) -> Result<Self, StepError> {
        let player = game.player(seat)?.clone();
        let points = match game.phase {
            Phase::Turn | Phase::Choice | Phase::Padlock => points_so_far(&player),
            Phase::Purses | Phase::Over => final_points(&player),
        };
        Ok(Self { player, points })
    }
}

impl Tried {
    fn of(game: &Game, seat: usize, happened: &[Happening]) -> Result<Self, StepError> {
        let mine = small(seat);
        let gains = happened.iter().map(|told| match *told {
            Happening::Gain {
                seat, gold, keys, ..
            } if seat == mine => Gain {
                gold,
                keys,
                purses: 0,
            },
            Happening::Purse { seat, gold, .. } if seat == mine => Gain::onto_purses(gold),
            _ => Gain::default(),
        });
        Ok(Self {
            then: Stand::of(game, seat)?,
            gain: gains.fold(Gain::default(), Gain::plus),
        })
    }
}

impl Game {
    // Human: Worked out for any seat at any time, so you can plan while others play. Taking a card the Messenger isn't at is tried as if he were.
    // Agent: READS the game; CALLS try_card for each card, spot and way up, at most 6 × 8 + 8 times; RETURNS Broken for a seat that isn't there; the result is private to `seat`.
    /// The numbers of the player at `seat`.
    pub(crate) fn mine(&self, seat: usize) -> Result<Mine, StepError> {
        let now = Stand::of(self, seat)?;
        let open = match self.phase {
            Phase::Purses | Phase::Over => Vec::new(),
            Phase::Turn | Phase::Choice | Phase::Padlock => now.player.castle.open_spots(),
        };
        let mut offers = Vec::new();
        if !open.is_empty() {
            for deck in [Deck::Castle, Deck::Village] {
                for (nth, id) in self.row(deck).cards.iter().enumerate() {
                    offers.push(self.offer(seat, &now, &open, (deck, nth, *id))?);
                }
            }
        }
        // Face down every card is the same, so the first in reach stands for all.
        let down = open.iter().map(|spot| {
            let ways = self.try_card(seat, self.messenger, 0, *spot, false)?;
            Ok(outcome(*spot, &now, &best(&ways)?.then))
        });
        let down = down.collect::<Result<_, StepError>>()?;
        let cards = (0u8..).zip(&now.points.cards);
        Ok(Mine {
            points: now.points.total,
            keys: now.points.keys,
            cards: cards
                .map(|(at, points)| CardPoints {
                    at,
                    points: *points,
                })
                .collect(),
            offers,
            down,
        })
    }

    // Human: A card you can't pay is tried too, with the price paid down to 0 gold, so its words and the points it takes from others are there. Only the spots stay empty.
    // Agent: READS the card `id` at place `nth` of `deck` and the `open` spots, at least one; RETURNS an Offer whose `now` is the same at every spot, because no effect looks at where its card lies.
    fn offer(
        &self,
        seat: usize,
        now: &Stand,
        open: &[Spot],
        (deck, nth, id): (Deck, usize, CardId),
    ) -> Result<Offer, StepError> {
        let info = card(id).ok_or(StepError::Broken)?;
        let price = price(&now.player, info);
        let payable = price <= now.player.gold;
        let mut gains = Vec::new();
        let mut up_to = None;
        // What your cards would score: with the best way at each spot, and with every way there.
        let mut scores = Vec::new();
        let mut any = Vec::new();
        let mut spots = Vec::new();
        for spot in open {
            let ways = self.try_card(seat, deck, nth, *spot, true)?;
            let best = best(&ways)?;
            gains = if info.either {
                ways.iter().map(|way| way.gain).collect()
            } else {
                vec![best.gain]
            };
            if ways.len() > 1 && !info.either {
                up_to = ways.iter().map(|way| way.gain).reduce(Gain::most);
            }
            scores.push(best.then.points.cards.clone());
            any.extend(ways.iter().map(|way| way.then.points.cards.clone()));
            if payable {
                spots.push(outcome(*spot, now, &best.then));
            }
        }
        let own = || scores.iter().filter_map(|cards| cards.last()).copied();
        Ok(Offer {
            card: id,
            price,
            reach: deck == self.messenger,
            payable,
            now: gains,
            up_to,
            least: own().min().ok_or(StepError::Broken)?,
            most: own().max().ok_or(StepError::Broken)?,
            loses: losses(&now.points.cards, &any),
            spots,
        })
    }

    // Human: An option says what you would hold and which of your cards it changes, so the page can tell why it gives its points.
    // Agent: READS the game; CALLS try_way once for each option; RETURNS them in the order Choose counts them; they show what `seat` could reach, so they go to `seat` alone.
    /// The options of the open choice of `seat`, in the order a move counts them.
    pub(crate) fn choice_options(&self, seat: usize) -> Result<Vec<ChoiceOption>, StepError> {
        let now = Stand::of(self, seat)?.points;
        let ways = self.options(seat);
        let options = ways.iter().map(|way| {
            let tried = self.try_way(seat, way, Vec::new())?;
            self.option(&now, tried, std::slice::from_ref(way), None)
        });
        options.collect()
    }

    // Human: Every use says what it would bring, so the page can show it before anything is sent. The use can't be taken back, and the cards of a new row are nobody's to know before it.
    // Agent: READS the padlocks the active seat can use; tries each use on a copy that is never filled up, so no new card is looked at; CALLS turn_key; the result is private to the active seat.
    /// What the active seat can use its padlocks for. Empty when it can't use any now.
    pub(crate) fn padlocks(&self) -> Result<Vec<Padlock>, StepError> {
        let seat = usize::from(self.active);
        let now = Stand::of(self, seat)?.points;
        let cards = self.usable().into_iter().map(|(at, uses)| {
            let options = uses.iter().map(|way| {
                let mut game = self.clone();
                let mut happened = Vec::new();
                game.turn_key(seat, at, way, &mut happened)?;
                let tried = Tried::of(&game, seat, &happened)?;
                let Use { beside, ways } = way;
                self.option(&now, tried, ways, *beside)
            });
            Ok(Padlock {
                at: small(at),
                options: options.collect::<Result<_, StepError>>()?,
            })
        });
        cards.collect()
    }

    /// How an option is told that was `tried` from `now` and does these `ways`.
    fn option(
        &self,
        now: &Points,
        tried: Tried,
        ways: &[Way],
        beside: Option<usize>,
    ) -> Result<ChoiceOption, StepError> {
        let Tried { then, gain } = tried;
        let (mut discard, mut fill, mut row) = (None, Vec::new(), None);
        for way in ways {
            match way {
                Way::Printed(_) => {}
                Way::Fill(purses) => fill = purses.iter().copied().map(small).collect(),
                Way::Discard { from, slot, .. } => {
                    let thrown = self.row(*from).cards.get(*slot);
                    discard = Some(*thrown.ok_or(StepError::Broken)?);
                }
                Way::NewRow { deck, .. } => row = Some(*deck),
            }
        }
        Ok(ChoiceOption {
            gold: gain.gold,
            keys: gain.keys,
            purses: gain.purses,
            points: then.points.total,
            adds: then.points.total - now.total,
            have: Held {
                gold: then.player.gold,
                keys: then.player.keys,
            },
            changes: changes(&now.cards, &then.points.cards),
            discard,
            fill,
            beside: beside.map(small),
            row,
        })
    }

    // Human: Each gold on a purse is worth the same, so what one gives says it all. The page shows the points of your cards while you put gold there.
    // Agent: READS the player at `seat`; tries one gold on a copy of each purse with room; RETURNS them by their place; the numbers are about one's own castle, so they go to `seat` alone.
    /// The purses of `seat` that have room, and what gold brings there.
    pub(crate) fn purses_with_room(&self, seat: usize) -> Result<Vec<Room>, StepError> {
        let player = self.player(seat)?;
        let now = final_points(player).cards;
        let placed = player.castle.cards().iter().enumerate();
        let open = placed.filter(|(_, placed)| placed.room() > 0);
        let rooms = open.map(|(at, placed)| {
            let mut then = player.clone();
            then.castle.fill_purse(at, 1).ok_or(StepError::Broken)?;
            let then = final_points(&then).cards;
            let more = (0u8..).zip(now.iter().zip(&then));
            Ok(Room {
                at: small(at),
                room: placed.room(),
                gives: more
                    .filter(|(_, (now, then))| now != then)
                    .map(|(at, (now, then))| CardPoints {
                        at,
                        points: then - now,
                    })
                    .collect(),
            })
        });
        rooms.collect()
    }

    /// Takes a card on a copy. One result, or one for each option when the card asks.
    fn try_card(
        &self,
        seat: usize,
        deck: Deck,
        nth: usize,
        spot: Spot,
        up: bool,
    ) -> Result<Vec<Tried>, StepError> {
        let mut game = self.clone();
        let mut happened = Vec::new();
        game.place(seat, deck, nth, spot, up, &mut happened)?;
        let ways = game.options(seat);
        if ways.is_empty() {
            return Ok(vec![Tried::of(&game, seat, &happened)?]);
        }
        ways.iter()
            .map(|way| game.try_way(seat, way, happened.clone()))
            .collect()
    }

    /// Decides on a copy. `happened` is what the card has done before it asked.
    fn try_way(
        &self,
        seat: usize,
        way: &Way,
        mut happened: Vec<Happening>,
    ) -> Result<Tried, StepError> {
        let mut game = self.clone();
        game.carry_out(seat, way, &mut happened)?;
        Tried::of(&game, seat, &happened)
    }
}

/// The way with the most points so far; of equals the first in the order of the options.
fn best(ways: &[Tried]) -> Result<&Tried, StepError> {
    let better = |best, next| {
        let total = |tried: &Tried| tried.then.points.total;
        if total(next) > total(best) {
            next
        } else {
            best
        }
    };
    ways.iter().reduce(better).ok_or(StepError::Broken)
}

/// The cards that lose points for certain: `before` has what each gives now, `scores` what each
/// would give after placing on each spot and deciding each way. The smallest loss is the certain
/// one.
pub(crate) fn losses(before: &[i32], scores: &[Vec<i32>]) -> Vec<Change> {
    let cards = (0u8..).zip(before);
    let lost = cards.filter_map(|(at, before)| {
        let then = scores.iter().filter_map(|cards| cards.get(usize::from(at)));
        let after = then.max().filter(|after| *after < before)?;
        Some(Change {
            at,
            before: *before,
            after: *after,
        })
    });
    lost.collect()
}

/// The cards whose points differ, up or down: the biggest difference first, of equals the lower
/// place.
pub(crate) fn changes(before: &[i32], after: &[i32]) -> Vec<Change> {
    let cards = (0u8..).zip(before.iter().zip(after));
    let mut changes: Vec<Change> = cards
        .filter(|(_, (before, after))| before != after)
        .map(|(at, (before, after))| Change {
            at,
            before: *before,
            after: *after,
        })
        .collect();
    // A stable sort: equals stay in the order of the castle.
    changes.sort_by_key(|change| Reverse((change.after - change.before).abs()));
    changes
}

fn outcome(spot: Spot, now: &Stand, then: &Stand) -> Outcome {
    Outcome {
        row: spot.row,
        col: spot.col,
        gold: then.player.gold,
        keys: then.player.keys,
        points: then.points.total,
        adds: then.points.total - now.points.total,
        parts: parts(now, then),
    }
}

// Human: Compares the castle now with the castle after one more card. Gold is named as the reason for another card's change only when it explains all of it: with nothing changed but the gold on the counter, the card would have the same points.
// Agent: READS both stands, `then` with one card more than `now`; RETURNS parts that add up to the change of the total; a face-down card has no front, so its part names no card.
fn parts(now: &Stand, then: &Stand) -> Vec<Part> {
    let gold_alone = points_so_far(&Player {
        gold: then.player.gold,
        ..now.player.clone()
    });
    let spent = i32::from(now.player.gold) - i32::from(then.player.gold);
    let mut placed = Vec::new();
    let mut others = Vec::new();
    let cards = then.player.castle.cards().iter().zip(&then.points.cards);
    for (at, (card, points)) in cards.enumerate() {
        let front = card.front().map(|card| card.id);
        match now.points.cards.get(at) {
            None => placed.push(Part {
                kind: front.map_or(PartKind::Down, |_| PartKind::Card),
                card: front,
                points: *points,
                spent: None,
            }),
            Some(before) if before != points => others.push(Part {
                kind: PartKind::Other,
                card: front,
                points: points - before,
                spent: (gold_alone.cards.get(at) == Some(points)).then_some(spent),
            }),
            Some(_) => {}
        }
    }
    let keys = then.points.keys - now.points.keys;
    if keys != 0 {
        placed.push(Part {
            kind: PartKind::Keys,
            card: None,
            points: keys,
            spent: None,
        });
    }
    placed.append(&mut others);
    placed
}
