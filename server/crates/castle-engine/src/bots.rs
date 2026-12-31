//! The three bot levels.
//!
//! Easy and Normal go by the points a move adds now. Hard judges the position the move leads to:
//! those points, what the gold, the discounts and the castle are still good for on its own later
//! turns, and a little of what it leaves the next player.
//!
//! A bot is given a [`View`] and nothing else, so it knows what a player in its seat knows: not the
//! front of a face-down card, not a deck, and no rival's numbers. It never holds a
//! [`Game`](crate::Game). Its own numbers are those of [`View::mine`].

use std::cmp::Reverse;

use crate::cards::{CardId, CardInfo, Deck, Effect, card, cards, extra_cards};
use crate::castle::{Placed, Player, SPOTS, Spot};
use crate::effects::{Gain, gains, price};
use crate::error::{Rejection, StepError};
use crate::game::{FACE_DOWN, Intent, KeyUse, Phase, TURNS_EACH};
use crate::rng::{Rng, index_below};
use crate::scoring::points_so_far;
use crate::sums::ChoiceOption;
use crate::view::{Row, Seat, View};

/// Easy plays at random one time in this many.
const CARELESS: usize = 3;
/// Normal moves the Messenger when the best card of the other row adds this much more.
const WORTH_A_KEY: i32 = 2;
/// Normal asks for new cards when no card in reach adds this much.
const POOR: i32 = 2;
/// Keys a bot has at least when it asks for new cards, so that one is left.
const KEYS_FOR_NEW_CARDS: u8 = 2;
/// Normal and Hard use a padlock before taking a card when its gold gets them this much more, the
/// key it costs included.
const WORTH_A_PADLOCK: i32 = 1;

// Hard counts in tenths of a point, so that its weights can be whole numbers.
/// What a point added now counts.
const NOW: i32 = 10;
/// What each gold counts that can still be spent.
const GOLD: i32 = 3;
/// Gold that one later turn can use. More than this for each turn left counts nothing.
const GOLD_A_TURN: i32 = 4;
/// What each discount counts for each turn left.
const DISCOUNT: i32 = 2;
/// What each point counts that the best open card would add on the next turn.
const NEXT_TURN: i32 = 4;
/// What each point counts that a card nobody has seen would add on average, while two turns or
/// more are left. Only the cards that the bot can pay for are in that average.
const UNSEEN: i32 = 4;
/// Of the unseen cards, every one in this many is looked at.
const SAMPLE: usize = 8;
/// What each point counts that the best card left adds for the next player, against the move.
const DENIAL: i32 = 1;
/// How much more the best card of the other row must be worth for Hard to move the Messenger.
const WORTH_WALKING: i32 = 25;
/// Hard asks for new cards when no card in reach adds this much.
const HARD_POOR: i32 = 5;
/// What a padlock must bring at the end of a turn for each turn it could still wait: most of them
/// bring more later. Normal counts this in tenths too.
const PATIENCE: i32 = 2;
/// What Hard counts a padlock for that is still to be used, besides the point of its key.
const PADLOCK: i32 = 6;

/// How well a bot plays.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BotLevel {
    /// Takes the most points, but one time in three anything it can. Never spends a key. It uses a
    /// padlock only at the end of a turn, when that adds points.
    Easy,
    /// Takes the most points now, and spends a key or uses a padlock when that gets it more.
    Normal,
    /// Takes the move that leads to the best position, not the most points now. It keeps gold while
    /// gold can still buy points, likes discounts early, looks at what its next turn and cards
    /// still to come could add, and minds a little what it leaves the next player. It spends keys
    /// more readily for new cards.
    Hard,
}

/// A card and a spot a bot could choose.
#[derive(Clone, Copy)]
struct Candidate {
    card: CardId,
    spot: Spot,
    up: bool,
    price: u8,
    /// The points it adds now.
    adds: i32,
    /// What the level goes by: `adds`, or for Hard its judgement of the position.
    worth: i32,
}

impl Candidate {
    /// The larger is the better: the most worth, then face up, the lower price, the lower card
    /// number and the first spot as they are read.
    fn rank(&self) -> (i32, bool, Reverse<(u8, CardId, Spot)>) {
        let order = (self.price, self.card, self.spot);
        (self.worth, self.up, Reverse(order))
    }

    fn intent(&self) -> Intent {
        Intent::Take {
            card: self.card,
            spot: self.spot,
            up: self.up,
        }
    }
}

// Human: One decision at a time: a padlock, a key, a card, an option, or where the leftover gold goes. After a padlock or a key the bot is asked again with the new view. Only Easy draws random numbers, so the other two answer the same view the same way anyway.
// Agent: READS view only; CALLS rng for Easy only; RETURNS an intent the rules allow for view.you, Rejected when it is not to move, Broken for a view no game sends.
/// The move of the bot in the seat of `view`.
///
/// The same view, level and random numbers give the same move.
///
/// # Errors
///
/// [`StepError::Rejected`] when the game is over or another seat is to act, [`StepError::Broken`]
/// for a view that no game would send.
pub fn choose(view: &View, level: BotLevel, rng: &mut impl Rng) -> Result<Intent, StepError> {
    match view.phase {
        Phase::Over => return Err(Rejection::NotNow.into()),
        Phase::Purses => return stow(view),
        Phase::Turn | Phase::Choice | Phase::Padlock => {}
    }
    if view.active != view.you {
        return Err(Rejection::NotYourTurn.into());
    }
    let careless = level == BotLevel::Easy && index_below(rng, CARELESS) == 0;
    if view.phase == Phase::Choice {
        return decide(view, careless, rng);
    }
    if view.phase == Phase::Padlock {
        return Ok(end_of_turn(view, level, careless));
    }
    let candidates = candidates(view, level, view.messenger)?;
    let chosen = if careless {
        candidates.get(index_below(rng, candidates.len()))
    } else {
        if level != BotLevel::Easy {
            if let Some(intent) = padlock_for_a_card(view, level, &candidates)? {
                return Ok(intent);
            }
            if let Some(kind) = key_worth_spending(view, level, &candidates)? {
                return Ok(Intent::Key { kind });
            }
        }
        candidates.iter().max_by_key(|one| one.rank())
    };
    chosen.map(Candidate::intent).ok_or(StepError::Broken)
}

// Human: Every level puts all it can on its purses, in the order the cards were placed: gold is worth the same on each and nothing beside them. The server plays this too for a player who lets the time run out, so nobody loses points to the clock.
// Agent: READS leftover.purses and the gold of view.you; RETURNS NotNow when this seat has nothing to decide.
/// The gold that is left goes on the purses.
fn stow(view: &View) -> Result<Intent, StepError> {
    let leftover = view.leftover.as_ref().ok_or(StepError::Broken)?;
    let purses = leftover.purses.as_ref().ok_or(Rejection::NotNow)?;
    let you = view.seats.get(usize::from(view.you));
    let mut left = you.ok_or(StepError::Broken)?.gold;
    let mut gold = [0; SPOTS];
    for purse in purses {
        let on = gold.get_mut(usize::from(purse.at));
        let put = purse.room.min(left);
        *on.ok_or(StepError::Broken)? = put;
        left = left.saturating_sub(put);
    }
    Ok(Intent::Stow { gold })
}

/// The option that adds the most, the first of equals. A careless bot takes any.
fn decide(view: &View, careless: bool, rng: &mut impl Rng) -> Result<Intent, StepError> {
    let choice = view.choice.as_ref().ok_or(StepError::Broken)?;
    let options = choice.options.as_ref().ok_or(StepError::Broken)?;
    let nth = if careless {
        Some(index_below(rng, options.len()))
    } else {
        // Of equals, `min_by_key` takes the first.
        let adds = options.iter().map(|option| option.adds).enumerate();
        adds.min_by_key(|(_, adds)| Reverse(*adds))
            .map(|(nth, _)| nth)
    };
    let option = nth.and_then(|nth| u8::try_from(nth).ok());
    option
        .map(|option| Intent::Choose { option })
        .ok_or(StepError::Broken)
}

/// Every way the bot can use one of its padlocks now, with the move that does it.
fn unlockings(view: &View) -> impl Iterator<Item = (Intent, &ChoiceOption)> {
    view.padlocks.iter().flat_map(|padlock| {
        let options = (0u8..).zip(&padlock.options);
        options.map(|(option, brings)| {
            let at = padlock.at;
            (Intent::Unlock { at, option }, brings)
        })
    })
}

// Human: What a padlock adds counts, and for the better bots gold they can still spend. Most padlocks bring more the longer they wait, so early on a small gain is left for later; after the last card anything that adds points is taken. The server plays this for a player who lets the time run out, so nobody loses points to the clock.
// Agent: READS padlocks, the gold and the castle of view.you; RETURNS EndTurn when nothing is worth it, and always for a careless bot.
/// Use a padlock at the end of the turn, or end it.
fn end_of_turn(view: &View, level: BotLevel, careless: bool) -> Intent {
    let you = view.seats.get(usize::from(view.you));
    let (gold, placed) = you.map_or((0, SPOTS), |you| (i32::from(you.gold), you.castle.len()));
    let turns = i32::try_from(SPOTS.saturating_sub(placed)).unwrap_or(0);
    let easy = level == BotLevel::Easy;
    let can_spend = if easy { 0 } else { GOLD_A_TURN * turns - gold };
    let worth = |brings: &ChoiceOption| {
        NOW * brings.adds + GOLD * i32::from(brings.gold).min(can_spend).max(0)
    };
    let least = if easy { 1 } else { (PATIENCE * turns).max(1) };
    // Of equals, `min_by_key` takes the first.
    unlockings(view)
        .map(|(intent, brings)| (intent, worth(brings)))
        .filter(|(_, worth)| !careless && *worth >= least)
        .min_by_key(|(_, worth)| Reverse(*worth))
        .map_or(Intent::EndTurn, |(intent, _)| intent)
}

// Human: Before a card is taken a padlock helps in two ways: its gold pays for a better card, or it turns up new cards when those in reach are poor, which leaves the bot's own key for later.
// Agent: READS padlocks, the public rows and castles; CALLS worth_to for the cards in reach, with the gold and keys the use leaves; RETURNS None when neither helps; a new row is only judged by the cards it replaces.
fn padlock_for_a_card(
    view: &View,
    level: BotLevel,
    candidates: &[Candidate],
) -> Result<Option<Intent>, StepError> {
    let you = usize::from(view.you);
    let players: Vec<Player> = view.seats.iter().map(public).collect();
    let gold = players.get(you).ok_or(StepError::Broken)?.gold;
    let here = candidates.iter().map(|one| one.adds).max();
    let here = here.ok_or(StepError::Broken)?;
    let richer = unlockings(view).filter(|(_, brings)| brings.have.gold > gold);
    let better = richer.filter_map(|(intent, brings)| {
        let Intent::Unlock { at, .. } = intent else {
            return None;
        };
        let mut then = players.clone();
        let me = then.get_mut(you)?;
        me.gold = brings.have.gold;
        me.keys = brings.have.keys;
        me.castle.0.get_mut(usize::from(at))?.key = false;
        let cards = row(view, view.messenger).cards.iter();
        let best = cards
            .filter(|id| Some(**id) != brings.discard)
            .filter_map(|id| card(*id))
            .filter_map(|card| worth_to(view, &then, view.you, card, brings.discard))
            .max()?;
        Some((intent, brings.adds + best))
    });
    let better = better.min_by_key(|(_, adds)| Reverse(*adds));
    if let Some((intent, adds)) = better
        && adds >= here + WORTH_A_PADLOCK
    {
        return Ok(Some(intent));
    }
    let new_row = unlockings(view).filter(|(_, brings)| brings.row == Some(view.messenger));
    let new_row = new_row.min_by_key(|(_, brings)| Reverse(brings.adds));
    Ok(new_row
        .filter(|_| poor(level, candidates))
        .map(|(intent, _)| intent))
}

/// Whether no card in reach adds much. A card face down doesn't count, because its two keys always
/// add 2.
fn poor(level: BotLevel, candidates: &[Candidate]) -> bool {
    let enough = if level == BotLevel::Hard {
        HARD_POOR
    } else {
        POOR
    };
    let cards = candidates.iter().filter(|one| one.up);
    let most = cards.map(|one| one.adds).max();
    most.is_none_or(|adds| adds < enough)
}

/// Every card of the row `from` that can be paid, on every spot, and one card face down on every
/// spot. `from` is the Messenger's row, or the other one to see what a key would be for.
fn candidates(view: &View, level: BotLevel, from: Deck) -> Result<Vec<Candidate>, StepError> {
    let hard = level == BotLevel::Hard;
    let you = usize::from(view.you);
    let players: Vec<Player> = view.seats.iter().map(public).collect();
    let across = from != view.messenger;
    // You as you would be when you take from `from`: a walk has cost a key.
    let mut ready = players.clone();
    if across {
        let me = ready.get_mut(you).ok_or(StepError::Broken)?;
        me.keys = me.keys.saturating_sub(1);
    }
    // What the next player could make of the row afterwards. Only Hard asks.
    let left = |taken: CardId, up: bool| {
        if hard {
            left_for_next(view, &players, from, taken, up)
        } else {
            Ok(0)
        }
    };
    let worth = |adds: i32, left: i32, taken: CardId, spot: Spot, up: bool| {
        if !hard {
            return Ok(adds);
        }
        let after = after_move(view, &ready, taken, spot, up)?;
        let later = later(view, &ready, after, taken)?;
        Ok::<i32, StepError>(NOW * adds + later - DENIAL * left)
    };
    let mut all = Vec::new();
    for offer in view
        .mine
        .offers
        .iter()
        .filter(|offer| offer.reach != across)
    {
        if offer.spots.is_empty() {
            continue;
        }
        let left = left(offer.card, true)?;
        for outcome in &offer.spots {
            let spot = Spot {
                row: outcome.row,
                col: outcome.col,
            };
            all.push(Candidate {
                card: offer.card,
                spot,
                up: true,
                price: offer.price,
                adds: outcome.adds,
                worth: worth(outcome.adds, left, offer.card, spot, true)?,
            });
        }
    }
    // Face down every card gives the same. It is the one whose loss hurts the next player most,
    // the first of equals, and for a level that doesn't mind them simply the first.
    let thrown = row(view, from)
        .cards
        .iter()
        .map(|card| Ok((*card, left(*card, false)?)))
        .collect::<Result<Vec<_>, StepError>>()?;
    let (thrown, left) = thrown
        .into_iter()
        .min_by_key(|(_, left)| *left)
        .ok_or(StepError::Broken)?;
    for outcome in &view.mine.down {
        let spot = Spot {
            row: outcome.row,
            col: outcome.col,
        };
        all.push(Candidate {
            card: thrown,
            spot,
            up: false,
            price: 0,
            adds: outcome.adds,
            worth: worth(outcome.adds, left, thrown, spot, false)?,
        });
    }
    Ok(all)
}

/// You after taking `taken` to `spot`, with the best way its effect can go, the first of equals,
/// as in your own numbers.
fn after_move(
    view: &View,
    players: &[Player],
    taken: CardId,
    spot: Spot,
    up: bool,
) -> Result<Player, StepError> {
    let you = usize::from(view.you);
    let me = players.get(you).ok_or(StepError::Broken)?;
    if !up {
        let mut me = me.clone();
        me.gold = me.gold.saturating_add(FACE_DOWN.gold);
        me.keys = me.keys.saturating_add(FACE_DOWN.keys);
        me.castle.0.push(Placed::unseen(spot));
        return Ok(me);
    }
    let info = card(taken).ok_or(StepError::Broken)?;
    let ways = placed_at(view, players, you, info, spot, Some(taken)).ok_or(StepError::Broken)?;
    ways.into_iter()
        .min_by_key(|one| Reverse(points_so_far(one).total))
        .ok_or(StepError::Broken)
}

// Human: What Hard sees in a position besides the points: gold, discounts and padlocks it can still use, the best card it could take next, and how much a card that has yet to appear would bring this castle, on average over those it can pay for. After your last turn there is nothing.
// Agent: READS `me`, your position after the move, `players` for the neighbours, and the public rows; CALLS worth_to for the open cards of both rows and for a sample of unseen ones; RETURNS tenths of a point.
/// What the position `me` is still good for.
fn later(view: &View, players: &[Player], me: Player, taken: CardId) -> Result<i32, StepError> {
    let turns = usize::from(TURNS_EACH).saturating_sub(me.castle.cards().len());
    let turns = i32::try_from(turns).map_err(|_| StepError::Broken)?;
    if turns == 0 {
        return Ok(0);
    }
    let gold = i32::from(me.gold).min(GOLD_A_TURN * turns);
    let discounts = [Deck::Castle, Deck::Village].map(|deck| i32::from(me.castle.discount(deck)));
    let discounts: i32 = discounts.iter().sum();
    let padlocks = i32::try_from(me.castle.keys().len()).map_err(|_| StepError::Broken)?;
    let mut then = players.to_vec();
    *then
        .get_mut(usize::from(view.you))
        .ok_or(StepError::Broken)? = me;
    let adds = |card| worth_to(view, &then, view.you, card, Some(taken));

    let open = [&view.rows.castle, &view.rows.village];
    let open = open.iter().flat_map(|row| &row.cards);
    let next = open
        .clone()
        .filter(|id| **id != taken)
        .filter_map(|id| card(*id))
        .filter_map(adds)
        .max()
        .unwrap_or(0)
        .max(0);

    let mut unseen = 0;
    if turns > 1 {
        let sample: Vec<i32> = unseen_cards(view)
            .step_by(SAMPLE)
            .filter_map(adds)
            .map(|adds| adds.max(0))
            .collect();
        let many = i32::try_from(sample.len()).map_err(|_| StepError::Broken)?;
        unseen = (UNSEEN * sample.iter().sum::<i32>())
            .checked_div(many)
            .unwrap_or(0);
    }
    let kept = GOLD * gold + DISCOUNT * discounts * turns + PADLOCK * padlocks;
    Ok(kept + NEXT_TURN * next + unseen)
}

/// The cards of the game that lie open nowhere: face down in a castle, in a deck or thrown away.
/// Everybody knows whether the extra cards are among them.
pub(crate) fn unseen_cards(view: &View) -> impl Iterator<Item = &'static CardInfo> {
    let castles = view.seats.iter().flat_map(|seat| &seat.castle);
    let rows = [&view.rows.castle, &view.rows.village];
    let open = rows.into_iter().flat_map(|row| &row.cards).copied();
    let seen: Vec<CardId> = castles
        .filter_map(|placed| placed.card)
        .chain(open)
        .collect();
    let extra: &[CardInfo] = if view.extra { extra_cards() } else { &[] };
    let all = cards().iter().chain(extra);
    all.filter(move |card| !seen.contains(&card.id))
}

// Human: The Messenger is moved for a clearly better card across. New cards are for when the cards in reach are poor; a card face down doesn't count there, because its two keys always add 2.
// Agent: READS view.key_uses, offers, the keys of view.you; CALLS candidates for the other row (Hard); RETURNS at most one use; the rules allow one key a turn, so key_uses is empty when asked again.
fn key_worth_spending(
    view: &View,
    level: BotLevel,
    candidates: &[Candidate],
) -> Result<Option<KeyUse>, StepError> {
    let may = |kind| view.key_uses.contains(&kind);
    let hard = level == BotLevel::Hard;
    if may(KeyUse::Move) {
        // What a card is to this level, and how much more one across has to be.
        let (there, margin) = if hard {
            let there = self::candidates(view, level, other(view.messenger))?;
            let there = there.iter().filter(|one| one.up).map(|one| one.worth).max();
            (there, WORTH_WALKING)
        } else {
            let offers = view.mine.offers.iter().filter(|offer| !offer.reach);
            let spots = offers.flat_map(|offer| &offer.spots);
            (spots.map(|outcome| outcome.adds).max(), WORTH_A_KEY)
        };
        let here = candidates.iter().map(|one| one.worth).max();
        let here = here.ok_or(StepError::Broken)?;
        if there.is_some_and(|there| there >= here + margin) {
            return Ok(Some(KeyUse::Move));
        }
    }
    let keys = view.seats.get(usize::from(view.you)).map(|seat| seat.keys);
    let keys = keys.ok_or(StepError::Broken)?;
    let new_cards = may(KeyUse::Cards) && poor(level, candidates) && keys >= KEYS_FOR_NEW_CARDS;
    Ok(new_cards.then_some(KeyUse::Cards))
}

/// What the best card left in reach would add for the next player, if `taken` goes now from the
/// row `from`. The card turned up in its place is not known and doesn't count. 0 when they can pay
/// none.
fn left_for_next(
    view: &View,
    players: &[Player],
    from: Deck,
    taken: CardId,
    up: bool,
) -> Result<i32, StepError> {
    let next = (usize::from(view.you) + 1)
        .checked_rem(view.seats.len())
        .and_then(|next| u8::try_from(next).ok())
        .ok_or(StepError::Broken)?;
    let info = card(taken).ok_or(StepError::Broken)?;
    let row = row(view, row_after(view, from, info, up));
    let left = row.cards.iter().filter(|id| **id != taken);
    let worth = left
        .filter_map(|id| card(*id))
        .filter_map(|card| worth_to(view, players, next, card, Some(taken)));
    Ok(worth.max().unwrap_or(0))
}

/// The row the Messenger stands at once `card` has been taken from the row `here`, where he stands.
/// It takes account of the sign, and of a row that closes because nothing is left to refill it.
pub(crate) fn row_after(view: &View, here: Deck, card: &CardInfo, up: bool) -> Deck {
    let there = other(here);
    if row(view, there).closed {
        return here;
    }
    let empty = row(view, here).deck == 0 && row(view, here).discard == 0;
    if (up && card.messenger) || empty {
        there
    } else {
        here
    }
}

// Human: What the public part of the view says about one player, run through the functions the rules use: price, gains and points_so_far. Every way the card's effect can go is tried.
// Agent: READS `players` and the rows of view; CALLS price, gains; a face-down card stays unseen; RETURNS None when `seat` can't pay.
/// How `seat` could stand after placing `card` face up at `spot`: one player for each way the
/// card's effect can go. `taken` is a card that is gone from the rows by then.
fn placed_at(
    view: &View,
    players: &[Player],
    seat: usize,
    card: &CardInfo,
    spot: Spot,
    taken: Option<CardId>,
) -> Option<Vec<Player>> {
    let player = players.get(seat)?;
    let gold = player.gold.checked_sub(price(player, card))?;
    // "Or": each effect is a way of its own, and has its own entry in `gains`.
    let sides: Vec<&[Effect]> = if card.either {
        card.effects.chunks(1).collect()
    } else {
        vec![card.effects]
    };
    let mut placed = players.to_vec();
    let you = placed.get_mut(seat)?;
    you.gold = gold;
    you.castle.0.push(Placed::new(card.id, spot, true));
    let mut all = Vec::new();
    for (effects, gain) in sides.iter().zip(gains(card, &placed, seat)) {
        let mut you = placed.get(seat)?.clone();
        you.gold = you.gold.saturating_add(gain.gold);
        you.keys = you.keys.saturating_add(gain.keys);
        let ways = effects.iter().fold(vec![you], |ways, effect| {
            let ways = ways.iter();
            ways.flat_map(|you| beyond_counters(view, *effect, you, taken))
                .collect()
        });
        all.extend(ways);
    }
    Some(all)
}

/// The most points `card` could add for `seat` of `players`, placed face up on one of their spots,
/// the best way its effect can go, as in that player's own numbers. `None` when they can't pay or
/// have no spot.
pub(crate) fn worth_to(
    view: &View,
    players: &[Player],
    seat: u8,
    card: &CardInfo,
    taken: Option<CardId>,
) -> Option<i32> {
    let seat = usize::from(seat);
    let player = players.get(seat)?;
    let now = points_so_far(player).total;
    player
        .castle
        .open_spots()
        .into_iter()
        .filter_map(|spot| placed_at(view, players, seat, card, spot, taken))
        .flatten()
        .map(|one| points_so_far(&one).total - now)
        .max()
}

/// The ways `effect` can change `player` besides the gold and keys that `gains` counts: purses,
/// and a discard, whose gain depends on the row.
fn beyond_counters(
    view: &View,
    effect: Effect,
    player: &Player,
    taken: Option<CardId>,
) -> Vec<Player> {
    let filled = |purses: &[usize], most: u8| {
        let mut player = player.clone();
        for at in purses {
            player.castle.fill_purse(*at, most);
        }
        player
    };
    let cards = player.castle.cards().len();
    match effect {
        Effect::Purses { gold } => vec![filled(&(0..cards).collect::<Vec<_>>(), gold)],
        // Any two different cards. The pair of a card with itself is that card alone, so that a
        // castle of one card has a way too. A card without room takes nothing.
        Effect::FillTwo => (0..cards)
            .flat_map(|one| (one..cards).map(move |two| [one, two]))
            .map(|pair| filled(&pair, u8::MAX))
            .collect(),
        Effect::Discard { from, unit } => {
            let thrown = row(view, from).cards.iter();
            let mut ways: Vec<Player> = thrown
                .filter(|id| Some(**id) != taken)
                .filter_map(|id| card(*id))
                .map(|thrown| {
                    let gain = Gain::of(unit, thrown.cost);
                    let mut player = player.clone();
                    player.gold = player.gold.saturating_add(gain.gold);
                    player.keys = player.keys.saturating_add(gain.keys);
                    player
                })
                .collect();
            if ways.is_empty() {
                ways.push(player.clone());
            }
            ways
        }
        Effect::Gain { .. }
        | Effect::Everyone { .. }
        | Effect::Opponents { .. }
        | Effect::Discount { .. }
        | Effect::NewRow { .. }
        | Effect::Beside => vec![player.clone()],
    }
}

/// A player as the view shows them.
pub(crate) fn public(seat: &Seat) -> Player {
    let cards = seat.castle.iter().map(|placed| {
        let spot = Spot {
            row: placed.row,
            col: placed.col,
        };
        placed.card.map_or(Placed::unseen(spot), |card| Placed {
            spot,
            card,
            up: true,
            purse: placed.purse.unwrap_or(0),
            key: placed.key,
        })
    });
    Player {
        gold: seat.gold,
        keys: seat.keys,
        castle: crate::stage::castle(cards.collect()),
        // Nothing that is worked out here asks what was paid.
        paid: 0,
    }
}

const fn other(deck: Deck) -> Deck {
    match deck {
        Deck::Castle => Deck::Village,
        Deck::Village => Deck::Castle,
    }
}

fn row(view: &View, deck: Deck) -> &Row {
    match deck {
        Deck::Castle => &view.rows.castle,
        Deck::Village => &view.rows.village,
    }
}
