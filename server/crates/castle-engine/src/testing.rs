//! What the tests of this crate share: games set up by hand, moves in one word, and random games.
//!
//! A castle is written as in `card_tests`. A row is written as its open cards from left to right
//! and, after a bar, the next cards of its deck; every card named nowhere follows below those.

use std::collections::BTreeSet;

pub(crate) use crate::card_tests::{holding, id, info, placed, spot};
use crate::castle::SPOTS;
use crate::rng::index_below;
use crate::stage::{self, Setup};
use crate::{
    Applied, CardId, Deck, Game, Happening, Intent, KeyUse, Phase, Player, Rng, Step, card, cards,
    extra_cards, price,
};

// ---------------------------------------------------------------- setting up and playing

/// A generator for tests: `SplitMix64`.
pub(crate) struct Dice(pub(crate) u64);

impl Rng for Dice {
    fn next_u32(&mut self) -> u32 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        u32::try_from((z ^ (z >> 31)) >> 32).expect("32 bits")
    }
}

/// For moves that need no shuffle.
pub(crate) struct NoDice;

impl Rng for NoDice {
    fn next_u32(&mut self) -> u32 {
        panic!("nothing is shuffled here");
    }
}

pub(crate) fn ids(slugs: &str) -> Vec<CardId> {
    slugs.split_whitespace().map(id).collect()
}

pub(crate) const fn other(deck: Deck) -> Deck {
    match deck {
        Deck::Castle => Deck::Village,
        Deck::Village => Deck::Castle,
    }
}

pub(crate) fn newcomers(seats: usize) -> Vec<Player> {
    vec![holding("", 15, 2); seats]
}

/// Seat 0 is to move, in the first turn for which the largest castle has room. The extra cards are in
/// the game as soon as one is named.
pub(crate) fn setup(players: Vec<Player>, castle: &str, village: &str, messenger: Deck) -> Setup {
    let named: BTreeSet<CardId> = players
        .iter()
        .flat_map(|player| player.castle.cards())
        .map(|placed| placed.card)
        .chain(ids(&castle.replace('|', " ")))
        .chain(ids(&village.replace('|', " ")))
        .collect();
    let extra = extra_cards().iter().any(|card| named.contains(&card.id));
    let row = |text: &str, deck: Deck| {
        let (open, next) = text.split_once('|').unwrap_or((text, ""));
        let below = cards()
            .iter()
            .chain(extra_cards().iter().filter(|_| extra))
            .filter(|card| card.deck == deck && !named.contains(&card.id))
            .map(|card| card.id);
        stage::Row {
            cards: ids(open),
            deck: ids(next).into_iter().chain(below).collect(),
            discard: Vec::new(),
        }
    };
    let largest = players.iter().map(|player| player.castle.cards().len());
    let turn = largest.max().unwrap_or(0) * players.len();
    Setup {
        castle: row(castle, Deck::Castle),
        village: row(village, Deck::Village),
        players,
        messenger,
        active: 0,
        turn: u16::try_from(turn).expect("small"),
    }
}

pub(crate) fn staged(setup: Setup) -> Game {
    stage::game(setup).expect("a game that can be")
}

/// Two players who have nothing yet.
pub(crate) fn start(castle: &str, village: &str, messenger: Deck) -> Game {
    staged(setup(newcomers(2), castle, village, messenger))
}

/// The sample game of the design before its fourth turn: Farmer, Princess and Vicar placed in this
/// order, 9 gold, 3 keys and 23 points so far. The other player has as many cards, one face down.
pub(crate) fn before_turn_four() -> Game {
    let yours = [("farmer", 0), ("princess", -1), ("vicar", -2)];
    let you = Player {
        castle: stage::castle(
            yours
                .map(|(slug, row)| placed(id(slug), row, 0, true))
                .into(),
        ),
        paid: 8,
        ..holding("", 9, 3)
    };
    let rival = holding("steward:1 lookout #pilgrim", 7, 5);
    let castle = "knight jester banker | nun judge";
    let village = "philosopher woodcutter monk | baker witch";
    staged(setup(vec![you, rival], castle, village, Deck::Village))
}

/// `slug` lies first in its row, the Messenger is there, and `active` is to move.
pub(crate) fn with_card_in_reach(players: Vec<Player>, active: u8, slug: &str) -> Game {
    let deck = info(slug).deck;
    let (castle, village) = match deck {
        Deck::Castle => (
            format!("{slug} astronomer lookout"),
            "potter armorer spy".into(),
        ),
        Deck::Village => (
            "astronomer lookout captain".into(),
            format!("{slug} potter spy"),
        ),
    };
    staged(Setup {
        active,
        ..setup(players, &castle, &village, deck)
    })
}

pub(crate) fn up(slug: &str, row: i8, col: i8) -> Intent {
    Intent::Take {
        card: id(slug),
        spot: spot(row, col),
        up: true,
    }
}

pub(crate) fn down(slug: &str, row: i8, col: i8) -> Intent {
    Intent::Take {
        card: id(slug),
        spot: spot(row, col),
        up: false,
    }
}

pub(crate) const fn key(kind: KeyUse) -> Intent {
    Intent::Key { kind }
}

pub(crate) const fn choose(option: u8) -> Intent {
    Intent::Choose { option }
}

/// The padlock of the card at `at`, and one of its options.
pub(crate) fn unlock(at: usize, option: usize) -> Intent {
    let [at, option] = [at, option].map(|number| u8::try_from(number).expect("small"));
    Intent::Unlock { at, option }
}

/// Gold for the cards at these places, and none for the others.
pub(crate) fn stow(on: &[(usize, u8)]) -> Intent {
    let mut gold = [0; SPOTS];
    for &(at, much) in on {
        gold[at] = much;
    }
    Intent::Stow { gold }
}

/// Everybody who still holds gold after the last turn puts all they can on their purses, as a bot
/// does.
pub(crate) fn stow_everything(game: &mut Game) {
    while game.phase() == Phase::Purses {
        let seat = game.active();
        let view = game.view(seat, &[]).expect("a view");
        let intent = crate::choose(&view, crate::BotLevel::Normal, &mut NoDice).expect("a move");
        play(game, seat, intent);
    }
}

/// An allowed move that needs no shuffle.
pub(crate) fn play(game: &mut Game, seat: u8, intent: Intent) -> Vec<Happening> {
    let applied = game
        .apply(seat, intent, &mut NoDice)
        .unwrap_or_else(|error| panic!("{intent:?}: {error}"));
    assert_eq!(applied.steps, [Step::Move { seat, intent }]);
    applied.happened
}

// ---------------------------------------------------------------- random games

/// How the players of a random game behave.
#[derive(Clone, Copy)]
pub(crate) struct Habits {
    /// How many of a hundred cards they can pay go face up.
    pub(crate) face_up: usize,
    /// `Some`: a key is spent on this whenever there is one. `None`: now and then, on either.
    pub(crate) key: Option<KeyUse>,
    /// The game is dealt with the extra cards.
    pub(crate) extra: bool,
}

impl Habits {
    pub(crate) const ANY: Self = Self {
        face_up: 80,
        key: None,
        extra: false,
    };
    /// The same with the extra cards.
    pub(crate) const EXTRA: Self = Self {
        extra: true,
        ..Self::ANY
    };
}

/// A move the rules allow, for the seat that is to act.
pub(crate) fn any_move(game: &Game, habits: Habits, dice: &mut Dice) -> Intent {
    let seat = usize::from(game.active());
    let player = &game.players[seat];
    if game.phase() == Phase::Choice {
        let options = game.options(seat).len();
        assert!(options > 1, "a choice has something to choose from");
        return choose(u8::try_from(index_below(dice, options)).expect("small"));
    }
    if game.phase() == Phase::Purses {
        // Anything from nothing to all that fits.
        let (mut gold, mut left) = ([0; SPOTS], player.gold);
        for (on, placed) in gold.iter_mut().zip(player.castle.cards()) {
            let most = usize::from(placed.room().min(left));
            *on = u8::try_from(index_below(dice, most + 1)).expect("small");
            left -= *on;
        }
        return Intent::Stow { gold };
    }
    let usable = game.usable();
    let ending = game.phase() == Phase::Padlock;
    // One time in three the padlock waits, so that all of them come up early and late.
    if !usable.is_empty() && index_below(dice, 3) > 0 {
        let (at, uses) = &usable[index_below(dice, usable.len())];
        let option = index_below(dice, uses.len());
        return unlock(*at, option);
    }
    if ending {
        return Intent::EndTurn;
    }
    if player.keys > 0 && !game.key_used {
        let either = [KeyUse::Cards, KeyUse::Move][index_below(dice, 2)];
        let other_closed = game.row(other(game.messenger)).closed;
        match habits.key {
            Some(kind) => return key(kind),
            None if index_below(dice, 4) > 0 => {}
            None if other_closed => return key(KeyUse::Cards),
            None => return key(either),
        }
    }
    let row = &game.row(game.messenger).cards;
    let taken = row[index_below(dice, row.len())];
    let spots = player.castle.open_spots();
    let payable = price(player, card(taken).expect("a card")) <= player.gold;
    Intent::Take {
        card: taken,
        spot: spots[index_below(dice, spots.len())],
        up: payable && index_below(dice, 100) < habits.face_up,
    }
}

/// Play a whole game and show `look` each move, with the game before and after it.
pub(crate) fn play_out(
    seats: u8,
    habits: Habits,
    dice: &mut Dice,
    mut look: impl FnMut(&Game, &Applied, &Game),
) -> Game {
    let (mut game, _) = Game::new(seats, habits.extra, dice).expect("a game");
    while game.phase() != Phase::Over {
        let before = game.clone();
        let intent = any_move(&game, habits, dice);
        let applied = game
            .apply(game.active(), intent, dice)
            .unwrap_or_else(|error| panic!("{intent:?}: {error}"));
        look(&before, &applied, &game);
    }
    game
}
