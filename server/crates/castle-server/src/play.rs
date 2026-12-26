//! One game being played: the engine's game, who holds which seat, and the clock.
//!
//! What leaves here for a player is [`Play::view`], the engine's view for their own seat, and
//! [`Play::info`], which is the same for everybody.

use std::time::{SystemTime, UNIX_EPOCH};

use castle_engine::{
    BotLevel, CreateError, Game, Happening, Intent, Phase, StepError, View, choose,
};
use rand::rngs::StdRng;
use rand::{RngCore as _, SeedableRng as _};
use tokio::time::Instant;

use crate::clock::{Attendance, Clock, Mover, Wait, Waits};
use crate::line::Refusal;
use crate::room::Room;
use crate::wire::{Deadline, ErrorCode, Level, Player, Running, TableInfo, UserId};

/// Turns of each player.
const TURNS_EACH: u16 = 9;

/// The random numbers of one game, seeded by the operating system. Nothing about them is ever sent
/// or logged.
pub(crate) struct GameRng(StdRng);

impl GameRng {
    fn new() -> Self {
        Self(StdRng::from_os_rng())
    }
}

impl castle_engine::Rng for GameRng {
    fn next_u32(&mut self) -> u32 {
        self.0.next_u32()
    }
}

/// How a game for this many seats begins. The server shuffles; tests lay the cards out.
pub(crate) type Deal =
    Box<dyn Fn(u8, &mut GameRng) -> Result<Game, CreateError> + Send + Sync + 'static>;

impl From<Level> for BotLevel {
    fn from(level: Level) -> Self {
        match level {
            Level::Easy => Self::Easy,
            Level::Normal => Self::Normal,
            Level::Hard => Self::Hard,
        }
    }
}

/// Who plays a seat.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Holder {
    Person(UserId),
    Bot,
    /// Somebody gave it up, and a Normal bot plays it to the end.
    GivenUp,
}

/// One seat of the game.
#[derive(Debug)]
struct Sitting {
    name: String,
    holder: Holder,
    attendance: Attendance,
    /// They left after the end. The castle and the result are still theirs.
    left: bool,
}

/// A game, from the deal until everybody has left its result.
pub(crate) struct Play {
    game: Game,
    rng: GameRng,
    level: BotLevel,
    solo: bool,
    /// By seat.
    seats: Vec<Sitting>,
    clock: Clock,
    /// The active seat has missed its deadline, and the server plays the rest of this turn.
    covered: bool,
}

impl Play {
    /// Deals a game for everybody in the room, in the order they sit there.
    pub(crate) fn new(room: &Room, waits: Waits, deal: &Deal) -> Result<Self, CreateError> {
        let members = room.members();
        let seats = u8::try_from(members.len()).map_err(|_| CreateError::Seats)?;
        let mut rng = GameRng::new();
        let game = deal(seats, &mut rng)?;
        let seats = members.iter().map(|member| Sitting {
            name: member.name.clone(),
            holder: if member.bot {
                Holder::Bot
            } else {
                Holder::Person(member.user.clone())
            },
            attendance: Attendance::default(),
            left: false,
        });
        Ok(Self {
            game,
            rng,
            level: room.level().into(),
            solo: room.solo(),
            seats: seats.collect(),
            clock: Clock::new(waits),
            covered: false,
        })
    }

    pub(crate) fn is_over(&self) -> bool {
        self.game.phase() == Phase::Over
    }

    // ------------------------------------------------------------ moves

    // Human: The turn number is what makes a move safe to send twice: once the turn has passed, the same frame means nothing any more.
    // Agent: READS turn from the frame, the seat from the session's user; RETURNS STALE before NOT_YOUR_TURN, then what the rules say; WRITES the game and attendance only when the move is accepted.
    /// Somebody at the table makes a move.
    pub(crate) fn person_moves(
        &mut self,
        user: &UserId,
        turn: u16,
        intent: Intent,
    ) -> Result<Vec<Happening>, Refusal> {
        let seat = self.seat_of(user).ok_or(ErrorCode::NotSeated)?;
        if turn != self.game.turn() {
            return Err(ErrorCode::Stale.into());
        }
        let happened = self.apply(seat, intent)?;
        if let Some(sitting) = self.seats.get_mut(usize::from(seat)) {
            sitting.attendance.here();
        }
        Ok(happened)
    }

    /// Takes note when the time of the active seat is up. True: the server has to move now.
    pub(crate) fn ring(&mut self, now: Instant) -> bool {
        let Some(mover) = self.clock.ring(now) else {
            return false;
        };
        if mover == Mover::Person {
            if let Some(sitting) = self.seats.get_mut(usize::from(self.game.active())) {
                sitting.attendance.miss();
            }
            self.covered = true;
        }
        true
    }

    // Human: A bot decides from the same view a player in that seat gets. Whoever is stood in for, a missed deadline, an away seat or one that was given up, is played by a Normal bot.
    // Agent: READS game.view(active) only; CALLS choose, apply once; WRITES attendance for a card, covered=false when the turn has passed; an error means the engine is broken.
    /// The server makes one move for the active seat.
    pub(crate) fn server_moves(&mut self) -> Result<Vec<Happening>, StepError> {
        let (seat, turn) = (self.game.active(), self.game.turn());
        let sitting = self.seats.get(usize::from(seat));
        let level = match sitting.map(|sitting| &sitting.holder) {
            Some(Holder::Bot) => self.level,
            Some(Holder::Person(_) | Holder::GivenUp) | None => BotLevel::Normal,
        };
        let view = self.game.view(seat, &[]).ok_or(StepError::Broken)?;
        let intent = choose(&view, level, &mut self.rng)?;
        let happened = self.apply(seat, intent)?;
        if matches!(intent, Intent::Take { .. })
            && let Some(sitting) = self.seats.get_mut(usize::from(seat))
        {
            sitting.attendance.card_taken();
        }
        self.covered &= self.game.turn() == turn;
        Ok(happened)
    }

    /// True while the server still has to finish a turn whose deadline was missed.
    pub(crate) const fn covered(&self) -> bool {
        self.covered
    }

    /// The one place where a game changes. `Applied::steps`, which holds what nobody may see, stops
    /// here: it is for the record.
    fn apply(&mut self, seat: u8, intent: Intent) -> Result<Vec<Happening>, StepError> {
        let applied = self.game.apply(seat, intent, &mut self.rng)?;
        Ok(applied.happened)
    }

    // ------------------------------------------------------------ people

    /// "I'm back." True when they were away.
    pub(crate) fn back(&mut self, user: &UserId) -> bool {
        let sitting = self.sitting_mut(user);
        let Some(sitting) = sitting.filter(|sitting| sitting.attendance.away()) else {
            return false;
        };
        sitting.attendance.here();
        true
    }

    /// Somebody leaves the table. While the game is played, a bot takes the seat.
    pub(crate) fn leave(&mut self, user: &UserId) {
        let over = self.is_over();
        if let Some(sitting) = self.sitting_mut(user) {
            if over {
                sitting.left = true;
            } else {
                sitting.holder = Holder::GivenUp;
            }
        }
    }

    /// By seat: whether its player gets a result. A bot never does, nor somebody who gave the seat
    /// up or left too many cards to the server.
    pub(crate) fn counted(&self) -> Vec<bool> {
        let seats = self.seats.iter();
        seats
            .map(|sitting| {
                matches!(sitting.holder, Holder::Person(_)) && sitting.attendance.counts()
            })
            .collect()
    }

    fn seat_of(&self, user: &UserId) -> Option<u8> {
        let mut seats = (0u8..).zip(&self.seats);
        let found = seats.find(|(_, sitting)| sitting.is_held_by(user));
        found.map(|(seat, _)| seat)
    }

    fn sitting_mut(&mut self, user: &UserId) -> Option<&mut Sitting> {
        let mut seats = self.seats.iter_mut();
        seats.find(|sitting| sitting.is_held_by(user))
    }

    // ------------------------------------------------------------ the clock

    /// Brings the clock in line with the game and its seats. To be called after every change, and
    /// before anybody is told of it.
    pub(crate) fn run_clock(&mut self, now: Instant) {
        let wait = self.wait();
        self.clock.wait_for(wait, now);
    }

    /// When the server has to do something next.
    pub(crate) fn rings_at(&self) -> Option<Instant> {
        self.clock.rings_at()
    }

    fn wait(&self) -> Option<Wait> {
        if self.is_over() {
            return None;
        }
        let sitting = self.seats.get(usize::from(self.game.active()))?;
        let mover = match sitting.holder {
            Holder::Bot | Holder::GivenUp => Mover::Bot,
            Holder::Person(_) if self.covered => Mover::Bot,
            Holder::Person(_) if self.solo => Mover::Unhurried,
            Holder::Person(_) if sitting.attendance.away() => Mover::Away,
            Holder::Person(_) => Mover::Person,
        };
        Some(Wait {
            turn: self.game.turn(),
            phase: self.game.phase(),
            mover,
        })
    }

    // ------------------------------------------------------------ what players are sent

    /// The game as this person's seat sees it. `None` when they have no seat, or the engine is
    /// broken.
    pub(crate) fn view(&self, user: &UserId, happened: &[Happening]) -> Option<View> {
        self.game.view(self.seat_of(user)?, happened)
    }

    /// What goes with everybody's view.
    pub(crate) fn info(&self, room: &Room, now: Instant) -> TableInfo {
        let players = self.seats.iter().map(|sitting| {
            let person = matches!(sitting.holder, Holder::Person(_));
            Player {
                name: sitting.name.clone(),
                bot: !person,
                away: person && (sitting.left || sitting.attendance.away()),
            }
        });
        TableInfo {
            id: room.id().clone(),
            code: room.code().map(str::to_owned),
            solo: self.solo,
            players: players.collect(),
            deadline: self.deadline(now),
        }
    }

    // Human: The page shows how much is left as `at` minus `now`, so both are taken from the same look at the wall clock.
    // Agent: READS the running clock, SystemTime; RETURNS Unix milliseconds; None unless a person has a deadline.
    fn deadline(&self, now: Instant) -> Option<Deadline> {
        let (until, length) = self.clock.deadline()?;
        let wall = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
        let left = until.saturating_duration_since(now);
        Some(Deadline {
            at: u64::try_from((wall + left).as_millis()).ok()?,
            now: u64::try_from(wall.as_millis()).ok()?,
            length_ms: u32::try_from(length.as_millis()).ok()?,
        })
    }

    /// The game this person can jump back into. `None` once it is over.
    pub(crate) fn running(&self, user: &UserId) -> Option<Running> {
        if self.is_over() {
            return None;
        }
        let seat = self.seat_of(user)?;
        let seats = u8::try_from(self.seats.len()).ok()?;
        let people = self.seats.iter();
        let people = people.filter(|sitting| matches!(sitting.holder, Holder::Person(_)));
        let people = u8::try_from(people.count()).ok()?;
        Some(Running {
            solo: self.solo,
            turn: own_turn(self.game.turn(), self.game.active(), seat, seats),
            bots: seats.saturating_sub(people),
            people,
        })
    }
}

impl Sitting {
    fn is_held_by(&self, user: &UserId) -> bool {
        matches!(&self.holder, Holder::Person(holder) if holder == user)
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
