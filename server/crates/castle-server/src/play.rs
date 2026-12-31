//! One game being played: the engine's game, who holds which seat, and the clock.
//!
//! What leaves here for a player is [`Play::view`], the engine's view for their own seat, and
//! [`Play::info`], which is the same for everybody.
//!
//! Nothing changes a game in one go. A move, or a seat that is given up, makes a [`Change`]: the
//! game as it will be, and what to add to the record. Only once the record has it does
//! [`Play::accept`] make it the game that people see.

use std::time::{SystemTime, UNIX_EPOCH};

use castle_engine::{
    Applied, BotLevel, CreateError, Game, Happening, Intent, Phase, ReplayError, Step, StepError,
    View, choose,
};
use rand::rngs::StdRng;
use rand::{Rng as _, RngCore as _, SeedableRng as _};
use tokio::time::Instant;

use crate::clock::{Attendance, Clock, Mover, Wait, Waits};
use crate::line::Refusal;
use crate::record::{Entry, GameId, Outcome, SavedGame, SavedResult, SavedSeat, Sheet};
use crate::room::Room;
use crate::wire::{Deadline, ErrorCode, Level, Player, TableInfo, UserId};

/// The random numbers of one game, seeded by the operating system. Nothing about them is ever sent
/// or logged. They are not stored: what they led to is in the record.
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

/// How a game for this many seats begins, with the extra cards or without, and the first step of its
/// record. The server shuffles; tests lay the cards out.
pub(crate) type Deal = Box<
    dyn Fn(u8, bool, &mut GameRng) -> Result<(Game, Step), CreateError> + Send + Sync + 'static,
>;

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
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Holder {
    Person,
    Bot,
    /// Somebody gave it up, and a Normal bot plays it to the end.
    GivenUp,
}

/// One seat of the game.
#[derive(Debug, Clone)]
struct Sitting {
    /// Whose seat it is, or was before they gave it up.
    user: UserId,
    name: String,
    holder: Holder,
    attendance: Attendance,
    /// They left after the end. The castle and the result are still theirs.
    left: bool,
}

/// All of a game that a move or a seat changes, and so all that has to be stored.
#[derive(Clone)]
struct State {
    game: Game,
    /// By seat.
    seats: Vec<Sitting>,
    /// The active seat has missed its deadline, and the server plays the rest of this turn. When the
    /// turns are over: the time is up for everybody who has not decided about their gold.
    covered: bool,
}

/// What comes next in a game. It is worked out, but nobody may see it before it is stored.
///
/// No `Debug`: the steps hold what nobody may see.
pub(crate) struct Change {
    next: State,
    steps: Vec<Step>,
    happened: Vec<Happening>,
    outcome: Outcome,
}

impl Change {
    /// How the game stands after it.
    pub(crate) const fn outcome(&self) -> &Outcome {
        &self.outcome
    }
}

/// A game, from the deal until everybody has left its result.
pub(crate) struct Play {
    id: GameId,
    now: State,
    /// How many steps of it the record has.
    stored: usize,
    rng: GameRng,
    level: BotLevel,
    solo: bool,
    clock: Clock,
}

impl Play {
    /// Deals a game for everybody in the room, in the order they sit there. The change is the deal,
    /// and has to be stored like any other.
    pub(crate) fn new(
        room: &Room,
        waits: Waits,
        deal: &Deal,
    ) -> Result<(Self, Change), CreateError> {
        let members = room.members();
        let seats = u8::try_from(members.len()).map_err(|_| CreateError::Seats)?;
        let mut rng = GameRng::new();
        let (game, step) = deal(seats, room.extra(), &mut rng)?;
        let seats = members.iter().map(|member| Sitting {
            user: member.user.clone(),
            name: member.name.clone(),
            holder: if member.bot {
                Holder::Bot
            } else {
                Holder::Person
            },
            attendance: Attendance::default(),
            left: false,
        });
        let now = State {
            game,
            seats: seats.collect(),
            covered: false,
        };
        let first = Change {
            next: now.clone(),
            steps: vec![step],
            happened: Vec::new(),
            outcome: Outcome::Running,
        };
        let play = Self {
            id: GameId(format!("{:032x}", rand::rng().random::<u128>())),
            now,
            stored: 0,
            rng,
            level: room.level().into(),
            solo: room.solo(),
            clock: Clock::new(waits),
        };
        Ok((play, first))
    }

    // Human: The game comes out of its steps by the same rules it was played with, so an open choice is there again with the same options. Only the clock starts anew.
    // Agent: READS the hidden cards of the record; CALLS Game::replay; RETURNS ReplayError, which names no card.
    /// The game that was written down, and the room of those who sit at it.
    pub(crate) fn restore(saved: &SavedGame, waits: Waits) -> Result<(Room, Self), ReplayError> {
        let game = Game::replay(&saved.steps)?;
        let room = Room::of_game(&saved.sheet, game.extra());
        let seats = saved.sheet.seats.iter();
        let play = Self {
            id: saved.id.clone(),
            now: State {
                game,
                covered: seats.clone().any(|seat| seat.covered),
                seats: seats
                    .map(|seat| Sitting {
                        user: seat.user.clone(),
                        name: seat.name.clone(),
                        holder: match (seat.bot, seat.gave_up) {
                            (true, _) => Holder::Bot,
                            (false, true) => Holder::GivenUp,
                            (false, false) => Holder::Person,
                        },
                        attendance: seat.attendance,
                        left: false,
                    })
                    .collect(),
            },
            stored: saved.steps.len(),
            rng: GameRng::new(),
            level: room.level().into(),
            solo: room.solo(),
            clock: Clock::new(waits),
        };
        Ok((room, play))
    }

    pub(crate) const fn id(&self) -> &GameId {
        &self.id
    }

    pub(crate) fn is_over(&self) -> bool {
        self.now.is_over()
    }

    // ------------------------------------------------------------ changes

    /// What to write down before this change counts.
    pub(crate) fn entry(&self, room: &Room, change: &Change) -> Entry {
        Entry {
            game: self.id.clone(),
            sheet: change.next.sheet(room),
            first: self.stored,
            steps: change.steps.clone(),
            outcome: change.outcome.clone(),
        }
    }

    /// The record has this change, so now it is the game. Gives what everybody may be told of it.
    pub(crate) fn accept(&mut self, change: Change) -> Vec<Happening> {
        self.now = change.next;
        self.stored += change.steps.len();
        change.happened
    }

    // Human: The turn number is what makes a move safe to send twice: once the turn has passed, the same frame means nothing any more.
    // Agent: READS turn from the frame, the seat from the session's user; RETURNS STALE before NOT_YOUR_TURN, then what the rules say, or the change to store; WRITES nothing but used random numbers.
    /// Somebody at the table makes a move.
    pub(crate) fn person_moves(
        &mut self,
        user: &UserId,
        turn: u16,
        intent: Intent,
    ) -> Result<Change, Refusal> {
        let seat = self.now.seat_of(user).ok_or(ErrorCode::NotSeated)?;
        if turn != self.now.game.turn() {
            return Err(ErrorCode::Stale.into());
        }
        let mut next = self.now.clone();
        let applied = next.game.apply(seat, intent, &mut self.rng)?;
        if let Some(sitting) = next.sitting_mut(user) {
            sitting.attendance.here();
        }
        // Whoever moves is there, and plays the rest of the turn themselves.
        next.covered = false;
        Ok(next.after(applied)?)
    }

    /// Whose time is up, if it is. Then the server has to move now.
    pub(crate) fn ring(&mut self, now: Instant) -> Option<Mover> {
        self.clock.ring(now)
    }

    // Human: A bot decides from the same view a player in that seat gets. Whoever is stood in for, a missed deadline, an away seat or one that was given up, is played by a Normal bot. When the turns are over and the time is up, everybody who has not decided about their gold has missed it, one after the other in the same go.
    // Agent: READS game.view of the seat State::next_mover names, and no other; CALLS choose, apply once; `missed` counts the deadline in the same change as the move, so a change that is not stored has not counted it; covered=false once the turn has passed or the game is over; an error means the engine is broken.
    /// The server makes one move for the seat it waits for. `missed`: a deadline has just passed.
    pub(crate) fn server_moves(&mut self, missed: bool) -> Result<Change, StepError> {
        let mut next = self.now.clone();
        next.covered |= missed;
        let (seat, _) = next.next_mover(self.solo).ok_or(StepError::Broken)?;
        let (turn, phase) = (next.game.turn(), next.game.phase());
        let sitting = next.seats.get_mut(usize::from(seat));
        let sitting = sitting.ok_or(StepError::Broken)?;
        let level = match sitting.holder {
            Holder::Bot => self.level,
            Holder::Person | Holder::GivenUp => BotLevel::Normal,
        };
        let view = next.game.view(seat, &[]).ok_or(StepError::Broken)?;
        let intent = choose(&view, level, &mut self.rng)?;
        let applied = next.game.apply(seat, intent, &mut self.rng)?;
        // An away seat is played for, and misses nothing more.
        let late = phase == Phase::Purses && next.covered && !sitting.attendance.away();
        if missed || (late && sitting.holder == Holder::Person) {
            sitting.attendance.miss();
        }
        if sitting.holder == Holder::Person && matches!(intent, Intent::Take { .. }) {
            sitting.attendance.card_taken();
        }
        next.covered = next.covered && next.game.turn() == turn && !next.is_over();
        next.after(applied)
    }

    /// True while the server still has to finish a turn whose deadline was missed.
    pub(crate) const fn covered(&self) -> bool {
        self.now.covered
    }

    /// "I'm back." `None` when they were not away.
    pub(crate) fn back(&self, user: &UserId) -> Option<Change> {
        let mut next = self.now.clone();
        let sitting = next.sitting_mut(user);
        let sitting = sitting.filter(|sitting| sitting.attendance.away())?;
        sitting.attendance.here();
        Some(next.with_other_seats(Outcome::Running))
    }

    /// Somebody gives up their seat while the game is played, and a bot takes it. Without a person
    /// left the game ends.
    pub(crate) fn give_up(&self, user: &UserId) -> Change {
        let mut next = self.now.clone();
        if let Some(sitting) = next.sitting_mut(user) {
            sitting.holder = Holder::GivenUp;
        }
        let mut seats = next.seats.iter();
        let goes_on = seats.any(|sitting| sitting.holder == Holder::Person);
        next.with_other_seats(if goes_on {
            Outcome::Running
        } else {
            Outcome::Ended
        })
    }

    /// Nobody is there any more, and the game ends as it is.
    pub(crate) fn abandon(&self) -> Change {
        self.now.clone().with_other_seats(Outcome::Ended)
    }

    /// Somebody leaves the result. The game is over and stored, so this is only for the others.
    pub(crate) fn leave_result(&mut self, user: &UserId) {
        if let Some(sitting) = self.now.sitting_mut(user) {
            sitting.left = true;
        }
    }

    // ------------------------------------------------------------ the clock

    /// Brings the clock in line with the game and its seats. To be called after every change, and
    /// before anybody is told of it.
    pub(crate) fn run_clock(&mut self, now: Instant) {
        let wait = self.wait();
        self.clock.wait_for(wait, now);
    }

    // Human: When the table has caught up with the record in between, the clock runs for another turn already, and that one keeps its whole time.
    // Agent: WRITES the clock only while it stands still, which it does after it has rung.
    /// The move the clock asked for could not be stored. It is made a little later.
    pub(crate) fn put_off(&mut self, now: Instant) {
        if self.clock.rings_at().is_none() {
            let wait = self.wait();
            self.clock.ring_again(wait, now);
        }
    }

    /// When the server has to do something next.
    pub(crate) fn rings_at(&self) -> Option<Instant> {
        self.clock.rings_at()
    }

    fn wait(&self) -> Option<Wait> {
        if self.is_over() {
            return None;
        }
        let (_, mover) = self.now.next_mover(self.solo)?;
        Some(Wait {
            turn: self.now.game.turn(),
            phase: self.now.game.phase(),
            mover,
        })
    }

    // ------------------------------------------------------------ what players are sent

    /// The game as this person's seat sees it. `None` when they have no seat, or the engine is
    /// broken.
    pub(crate) fn view(&self, user: &UserId, happened: &[Happening]) -> Option<View> {
        self.now.game.view(self.now.seat_of(user)?, happened)
    }

    /// What goes with everybody's view.
    pub(crate) fn info(&self, room: &Room, now: Instant) -> TableInfo {
        let players = self.now.seats.iter().map(|sitting| {
            let person = sitting.holder == Holder::Person;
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
}

impl State {
    fn is_over(&self) -> bool {
        self.game.phase() == Phase::Over
    }

    // Human: In a turn that is the active seat. When the turns are over several seats decide about their gold at the same time: the server first makes the decisions that are its own, so that the clock of the people starts when only they are left, and is the same for all of them.
    // Agent: READS game.active, game.deciding, seats, covered; RETURNS the first seat the server plays for, else the first person; None once nobody is waited for.
    /// The seat that is waited for, and who makes its move.
    fn next_mover(&self, solo: bool) -> Option<(u8, Mover)> {
        let active = [self.game.active()];
        let waiting: &[u8] = match self.game.phase() {
            Phase::Turn | Phase::Choice | Phase::Padlock => &active,
            Phase::Purses => self.game.deciding(),
            Phase::Over => &[],
        };
        let movers = waiting.iter().filter_map(|seat| {
            let sitting = self.seats.get(usize::from(*seat))?;
            let mover = match sitting.holder {
                Holder::Bot | Holder::GivenUp => Mover::Bot,
                Holder::Person if self.covered => Mover::Bot,
                Holder::Person if solo => Mover::Unhurried,
                Holder::Person if sitting.attendance.away() => Mover::Away,
                Holder::Person => Mover::Person,
            };
            Some((*seat, mover))
        });
        let the_servers = |(_, mover): &(u8, Mover)| matches!(mover, Mover::Bot | Mover::Away);
        movers
            .clone()
            .find(the_servers)
            .or_else(|| movers.clone().next())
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

    /// The change that a move has led to. The last one brings the results with it.
    fn after(self, applied: Applied) -> Result<Change, StepError> {
        let outcome = if self.is_over() {
            Outcome::Finished(self.results()?)
        } else {
            Outcome::Running
        };
        Ok(Change {
            next: self,
            steps: applied.steps,
            happened: applied.happened,
            outcome,
        })
    }

    /// A change that is no move.
    const fn with_other_seats(self, outcome: Outcome) -> Change {
        Change {
            next: self,
            steps: Vec::new(),
            happened: Vec::new(),
            outcome,
        }
    }

    /// What each seat came to. A bot has no result of its own, nor somebody who gave the seat up or
    /// left too many cards to the server.
    fn results(&self) -> Result<Vec<SavedResult>, StepError> {
        let view = self.game.view(0, &[]).ok_or(StepError::Broken)?;
        let count = view.count.ok_or(StepError::Broken)?;
        let castles = count.castles.iter().map(|castle| {
            let sitting = self.seats.get(usize::from(castle.seat));
            let sitting = sitting.ok_or(StepError::Broken)?;
            Ok(SavedResult {
                user: (sitting.holder != Holder::Bot).then(|| sitting.user.clone()),
                total: castle.total,
                place: castle.place,
                gold: castle.gold,
                counted: sitting.holder == Holder::Person && sitting.attendance.counts(),
            })
        });
        castles.collect()
    }

    /// The game but for its cards, as it is stored.
    fn sheet(&self, room: &Room) -> Sheet {
        let (turn, active) = (self.game.turn(), self.game.active());
        let seats = (0u8..).zip(&self.seats).map(|(seat, sitting)| SavedSeat {
            user: sitting.user.clone(),
            name: sitting.name.clone(),
            bot: sitting.holder == Holder::Bot,
            level: room.level(),
            attendance: sitting.attendance,
            covered: self.covered && seat == active,
            gave_up: sitting.holder == Holder::GivenUp,
        });
        Sheet {
            table: room.id().clone(),
            code: room.code().map(str::to_owned),
            open: room.open(),
            host: room.host().clone(),
            turn,
            active,
            seats: seats.collect(),
        }
    }
}

impl Sitting {
    fn is_held_by(&self, user: &UserId) -> bool {
        self.holder == Holder::Person && self.user == *user
    }
}
