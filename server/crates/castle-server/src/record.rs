//! What is kept of a game, and what the tables ask of whoever keeps it.
//!
//! A game is kept as its [`Step`]s, which say what nobody may see: the order of the decks and the
//! cards placed face down. So whatever holds a step has no `Debug` here, and no [`StoreError`] says
//! what was in a record.

use castle_engine::Step;
use futures_util::future::BoxFuture;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::clock::Attendance;
use crate::wire::{Home, Level, Running, TableId, UserId};

/// Turns of each player.
const TURNS_EACH: u16 = 9;

/// The id of one game. A table that plays again has a new game each time.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct GameId(pub(crate) String);

/// All that is known of a game but its cards.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Sheet {
    pub(crate) table: TableId,
    /// What others typed to join. `None` for a solo game, and that is what makes it one.
    pub(crate) code: Option<String>,
    /// Whether the table is listed for anyone while it waits.
    pub(crate) open: bool,
    pub(crate) host: UserId,
    /// The turn being played, and whose it is.
    pub(crate) turn: u16,
    pub(crate) active: u8,
    /// By seat.
    pub(crate) seats: Vec<SavedSeat>,
}

/// One seat of a game. Its JSON is what is stored, so its shape stays as it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SavedSeat {
    /// The account, or the name a bot goes by among the members of its table.
    pub(crate) user: UserId,
    pub(crate) name: String,
    pub(crate) bot: bool,
    /// How well the bots of this table play. Every seat says it, so that a table without a bot keeps
    /// its setting too.
    pub(crate) level: Level,
    #[serde(flatten)]
    pub(crate) attendance: Attendance,
    /// It has missed its deadline, and the server plays the rest of this turn.
    pub(crate) covered: bool,
    /// The person gave the seat up, and a bot plays it to the end.
    pub(crate) gave_up: bool,
}

impl SavedSeat {
    /// Whether somebody still holds this seat.
    pub(crate) const fn is_taken(&self) -> bool {
        !self.bot && !self.gave_up
    }
}

impl Sheet {
    /// Those who still hold a seat. None of them can sit down at another table.
    pub(crate) fn people(&self) -> impl Iterator<Item = &UserId> {
        let taken = self.seats.iter().filter(|seat| seat.is_taken());
        taken.map(|seat| &seat.user)
    }

    /// What the home page says of this game to somebody who sits at it.
    pub(crate) fn running(&self, user: &UserId) -> Option<Running> {
        let mut seats = (0u8..).zip(&self.seats);
        let (seat, _) = seats.find(|(_, seat)| seat.is_taken() && seat.user == *user)?;
        let seats = u8::try_from(self.seats.len()).ok()?;
        let people = u8::try_from(self.people().count()).ok()?;
        Some(Running {
            solo: self.code.is_none(),
            turn: own_turn(self.turn, self.active, seat, seats),
            bots: seats.saturating_sub(people),
            people,
        })
    }
}

/// Which of their nine turns `seat` is at, 1 to 9: those it has finished and one more. `turn` counts
/// the turns of all seats from 0, and `active` is the seat it belongs to.
fn own_turn(turn: u16, active: u8, seat: u8, seats: u8) -> u8 {
    let seats = u16::from(seats.max(1));
    // How many turns ago this seat had its last one: a whole round for the seat that is active.
    let ago = (u16::from(active) + seats - u16::from(seat) % seats) % seats;
    let ago = if ago == 0 { seats } else { ago };
    let done = (turn + seats - ago) / seats;
    u8::try_from((done + 1).min(TURNS_EACH)).unwrap_or(u8::MAX)
}

/// Something to write down, whole or not at all.
pub(crate) struct Entry {
    pub(crate) game: GameId,
    /// The game as it is once this is written.
    pub(crate) sheet: Sheet,
    /// How many steps the record has already, as far as the table knows. With 0 the game is new.
    pub(crate) first: usize,
    /// The steps that follow them. There are none when only a seat has changed.
    pub(crate) steps: Vec<Step>,
    pub(crate) outcome: Outcome,
}

/// Where a game stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Outcome {
    Running,
    /// Played to the end. One result for each seat.
    Finished(Vec<SavedResult>),
    /// Given up, or left by everybody. There is no result.
    Ended,
}

/// What a seat of a finished game came to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SavedResult {
    /// `None` for a bot.
    pub(crate) user: Option<UserId>,
    pub(crate) total: i32,
    /// 1 for first, also when it is shared.
    pub(crate) place: u8,
    /// Gold left outside purses.
    pub(crate) gold: u8,
    /// Whether it goes onto the record of this player.
    pub(crate) counted: bool,
}

/// A running game as it was written down.
pub(crate) struct SavedGame {
    pub(crate) id: GameId,
    pub(crate) sheet: Sheet,
    /// All of them, from the deal on.
    pub(crate) steps: Vec<Step>,
}

/// Where a running game is played: what the hall has to know to open its table again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Place {
    pub(crate) game: GameId,
    pub(crate) table: TableId,
    pub(crate) code: Option<String>,
    pub(crate) open: bool,
}

/// Why something was not written or read. It never says what the record holds.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum StoreError {
    /// The database refused, or could not be reached.
    #[error("the database failed: {0}")]
    Database(String),
    /// The database didn't answer in time. It may still have done what it was asked.
    #[error("the database took too long")]
    Slow,
    /// The record is further on than the table that writes to it, or the game is over there.
    #[error("the record is ahead of the table")]
    Behind,
    /// Somebody at this table already sits at a running game.
    #[error("a player already sits at a running game")]
    Seated,
    /// What is stored is no game.
    #[error("the record can't be read")]
    Unreadable,
}

/// An answer that may take a while.
pub(crate) type Kept<'a, T> = BoxFuture<'a, Result<T, StoreError>>;

// Human: The server keeps its games in Postgres (`store`). The tests of the clock keep theirs in memory, because a database takes real time and those tests let hours pass in none.
// Agent: every method leaves the record as it was when it fails, except after Slow, where nobody knows; only `load` hands out hidden cards, and only to the task of a table.
/// Whoever keeps the games.
pub(crate) trait Keeper: Send + Sync {
    /// Writes all of `entry` down, or nothing of it.
    fn write<'a>(&'a self, entry: &'a Entry) -> Kept<'a, ()>;

    /// The home page of somebody: their record, and the game they sit at.
    fn home<'a>(&'a self, user: &'a UserId) -> Kept<'a, Home>;

    /// Where the running game of this account is played.
    fn place<'a>(&'a self, user: &'a UserId) -> Kept<'a, Option<Place>>;

    /// Every running game that is not a solo game.
    fn online(&self) -> Kept<'_, Vec<Place>>;

    /// A game with all its steps. `None` when it is not running.
    fn load<'a>(&'a self, game: &'a GameId) -> Kept<'a, Option<SavedGame>>;

    /// The game at this table has brought the table down. The first time it may be tried again, and
    /// is returned. The second time it ends without a result.
    fn failed<'a>(&'a self, table: &'a TableId) -> Kept<'a, Option<Place>>;
}

#[cfg(test)]
mod tests {
    use super::own_turn;

    #[test]
    fn your_own_turn_counts_from_one_to_nine() {
        for seats in 2..=5u8 {
            for first in 0..seats {
                let mut done = vec![0u8; usize::from(seats)];
                for turn in 0..u16::from(seats) * 9 {
                    let round = u8::try_from(turn % u16::from(seats)).expect("small");
                    let active = (first + round) % seats;
                    for (seat, done) in (0u8..).zip(&done) {
                        let expected = (done + 1).min(9);
                        let own = own_turn(turn, active, seat, seats);
                        assert_eq!(own, expected, "turn {turn} of {seats}, seat {seat}");
                    }
                    done[usize::from(active)] += 1;
                }
            }
        }
    }
}
