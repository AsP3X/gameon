//! A game set up by hand, for tests and samples in this and other crates.
//!
//! The game server never calls this: its games come from [`Game::new`] and [`Game::replay`].

use std::collections::BTreeSet;

use crate::cards::{CardId, Deck, card};
use crate::castle::{Castle, Placed, Player};
use crate::error::CreateError;
use crate::game::{self, Game, Phase, ROW, SEATS, TURNS_EACH};

/// What lies on the table before the next move. Cards named nowhere are not in the game. It is a
/// game with the extra cards as soon as one of them is named.
#[derive(Clone)]
pub struct Setup {
    /// The players by seat. [`castle`] makes a castle from its cards.
    pub players: Vec<Player>,
    /// The Castle row.
    pub castle: Row,
    /// The Village row.
    pub village: Row,
    /// The row the Messenger stands at.
    pub messenger: Deck,
    /// The seat to move.
    pub active: u8,
    /// The turn it is, from 0. With 9 × the number of seats all turns are played: whoever has gold
    /// and room on a purse is asked about it, and without anybody the game is over.
    pub turn: u16,
}

/// One row with its two piles. The default, without any card, is a row that has left the game.
#[derive(Clone, Default)]
pub struct Row {
    /// The three open cards from left to right.
    pub cards: Vec<CardId>,
    /// The draw pile, next card first.
    pub deck: Vec<CardId>,
    /// The cards thrown away.
    pub discard: Vec<CardId>,
}

/// A castle of these cards, in the order they were placed. [`game`] checks it.
#[must_use]
pub fn castle(cards: Vec<Placed>) -> Castle {
    Castle(cards)
}

// Human: Only games that can be played to the end. It does not ask whether everybody has had as many turns as the turn number says, so a test may leave castles smaller than they would be.
// Agent: READS setup; RETURNS a Game without a pending choice and with the key of this turn unused, or the CreateError that says what is wrong; never panics.
/// The game with this set-up, before a key is spent or a card taken.
///
/// # Errors
///
/// [`CreateError`] when the table could not lie like this, or could not be played to the end.
pub fn game(setup: Setup) -> Result<Game, CreateError> {
    let Setup {
        players,
        castle,
        village,
        messenger,
        active,
        turn,
    } = setup;
    let seats = u8::try_from(players.len()).map_err(|_| CreateError::Seats)?;
    if !SEATS.contains(&seats) {
        return Err(CreateError::Seats);
    }
    let turns = TURNS_EACH * u16::from(seats);
    if active >= seats || turn > turns {
        return Err(CreateError::Turn);
    }
    check_cards(&players, &castle, &village)?;
    check_rows(&castle, &village, messenger, turns - turn)?;
    for (seat, player) in (0u8..).zip(&players) {
        // The turns still to come are shared out from the active seat on.
        let wait = (seat + seats - active) % seats;
        let left = (turns - turn + u16::from(seats - 1 - wait)) / u16::from(seats);
        check_castle(&player.castle, left)?;
    }
    let castles = players.iter().flat_map(|player| player.castle.cards());
    let extra = game::has_extra(
        castles
            .map(|placed| &placed.card)
            .chain(castle.all())
            .chain(village.all()),
    );
    let mut game = Game {
        players,
        castle: castle.into(),
        village: village.into(),
        messenger,
        active,
        turn,
        phase: Phase::Turn,
        key_used: false,
        padlock_used: false,
        extra,
        deciding: Vec::new(),
    };
    if turn == turns {
        // Nobody sees the last move of a game that is set up by hand, so nobody is told of the keys.
        game.end_the_turns(&mut Vec::new());
    }
    Ok(game)
}

impl From<Row> for game::Row {
    fn from(row: Row) -> Self {
        Self {
            closed: row.cards.is_empty(),
            cards: row.cards,
            deck: row.deck.into(),
            discard: row.discard,
        }
    }
}

impl Row {
    fn all(&self) -> impl Iterator<Item = &CardId> {
        self.cards.iter().chain(&self.deck).chain(&self.discard)
    }
}

/// Every card exists, is there once, and lies in the row of its deck.
fn check_cards(players: &[Player], castle: &Row, village: &Row) -> Result<(), CreateError> {
    let in_row = |row: &Row, deck| {
        row.all()
            .all(|id| card(*id).is_some_and(|card| card.deck == deck))
    };
    let mut seen = BTreeSet::new();
    let once = players
        .iter()
        .flat_map(|player| player.castle.cards())
        .map(|placed| &placed.card)
        .chain(castle.all())
        .chain(village.all())
        .all(|id| card(*id).is_some() && seen.insert(*id));
    if once && in_row(castle, Deck::Castle) && in_row(village, Deck::Village) {
        Ok(())
    } else {
        Err(CreateError::Cards)
    }
}

// Human: A row of n cards closes when n − 2 of them have been taken, because then two are left. Discards come back, so only taking counts. In a real game 37 + 37 is more than the 45 cards that are taken, so one row always stays; a set-up with small decks has to keep to that too.
// Agent: READS both rows, messenger and the turns left; RETURNS CreateError::Rows unless an open row always remains for the Messenger.
fn check_rows(
    castle: &Row,
    village: &Row,
    messenger: Deck,
    turns_left: u16,
) -> Result<(), CreateError> {
    let good = [castle, village]
        .iter()
        .all(|row| row.cards.len() == ROW || row.all().next().is_none());
    let his = match messenger {
        Deck::Castle => castle,
        Deck::Village => village,
    };
    let can_be_taken: usize = [castle, village]
        .iter()
        .map(|row| row.all().count().saturating_sub(ROW - 1))
        .sum();
    if good && !his.cards.is_empty() && can_be_taken > usize::from(turns_left) {
        Ok(())
    } else {
        Err(CreateError::Rows)
    }
}

/// The cards can have been placed one after the other, no purse holds too much, a key lies only on
/// a padlock, and there is room for `turns_left` more.
fn check_castle(castle: &Castle, turns_left: u16) -> Result<(), CreateError> {
    let mut built = Castle::default();
    for placed in castle.cards() {
        let limit = placed.front().and_then(|card| card.purse).unwrap_or(0);
        let key_to_nothing = placed.key && !Placed::new(placed.card, placed.spot, placed.up).key;
        if placed.purse > limit || key_to_nothing || !built.open_spots().contains(&placed.spot) {
            return Err(CreateError::Castle);
        }
        built.0.push(*placed);
    }
    if built.0.len() + usize::from(turns_left) > usize::from(TURNS_EACH) {
        return Err(CreateError::Castle);
    }
    Ok(())
}
