//! One match: who sits where, whether they are there, and whom the table waits for.
//!
//! The rules for a player who is gone are Skull King's, as `docs/ocho-protocol.md` writes them down.
//! Nothing here sleeps or sends. The room hands the time in, and wakes the table when it is due.

use std::time::Duration;

use ocho_engine::{BotLevel, Game, Intent, Must, Phase, PlayerView, Rng, StepError, choose};
use serde::Serialize;
use tokio::time::Instant;

/// How long a person has for a turn.
const TURN: Duration = Duration::from_secs(30);
/// How long the winner of a hand has to deal the next one.
const DEAL: Duration = Duration::from_secs(20);
/// How long the score stays up when nobody is there to deal.
const SERVER_DEAL: Duration = Duration::from_secs(4);
/// How long a played card stays on the discard before the server plays over it.
/// The flight onto the discard is 420ms (`FLIGHT` in `web/src/ocho/motion.ts`). The rest is time to read the card.
const SERVER_PLAY: Duration = Duration::from_millis(1500);
/// Turns missed in a row, after which a player is away or loses the seat.
const TOO_MANY: u8 = 2;

/// Whether a seat's player is there. Everybody at the table is told.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SeatStatus {
    /// A person with a connection.
    Online,
    /// A person without one. The clock runs on.
    Offline,
    /// A person with a connection who does not answer.
    Away,
    /// A bot since the deal.
    Bot,
    /// The player is gone for good, and a bot plays the seat.
    Out,
    /// The player is gone for good, and nobody plays the seat.
    Gone,
}

impl SeatStatus {
    /// The seat still belongs to the person who sat down.
    const fn is_theirs(self) -> bool {
        matches!(self, Self::Online | Self::Offline | Self::Away)
    }
}

/// Who sits down when the hand is dealt.
pub struct Sitting {
    /// Account id, or the id of a bot.
    pub user: String,
    /// Display name.
    pub name: String,
    /// The level of a bot. `None` is a person.
    pub bot: Option<BotLevel>,
    /// Whether this person has a connection right now.
    pub connected: bool,
}

struct Seat {
    user: String,
    name: String,
    bot: Option<BotLevel>,
    status: SeatStatus,
    /// Turns missed in a row.
    missed: u8,
}

/// Whom the table waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Why {
    /// A person, to play.
    Turn,
    /// A person, to deal the next hand.
    Deal,
    /// Nobody. The server moves, and leaves time to see what was there before.
    Server,
}

#[derive(Debug, Clone, Copy)]
struct Wait {
    why: Why,
    seat: u8,
    at: Instant,
    of: Duration,
}

/// What a call changed, so that the room knows what to send.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    /// Nothing anybody can see.
    Nothing,
    /// Who is there, or the clock. The cards are as they were.
    Seats,
    /// The match itself.
    Game,
}

/// What the server did when the time was up.
#[derive(Debug, PartialEq, Eq)]
pub struct Woke {
    /// The account that lost its seat with this.
    pub lost: Option<String>,
}

/// Who is at the table, and whom it waits for. The same for everybody, and nothing in it is hidden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Standing {
    /// The index is the seat.
    pub seats: Vec<SeatView>,
    /// The wait for a person. `None` when the table waits for nobody or has no clock.
    pub clock: Option<ClockView>,
}

/// One seat of the match.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeatView {
    /// The name the player sat down with. It stays when they leave.
    pub name: String,
    /// Whether they are there.
    pub status: SeatStatus,
}

/// How long the table still waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClockView {
    /// Whom it waits for.
    pub seat: u8,
    /// What is left, in milliseconds, when this is sent.
    pub left: u64,
    /// The whole wait, in milliseconds.
    pub of: u64,
}

/// One match. The cards leave it only through [`Table::view`].
pub struct Table {
    game: Game,
    seats: Vec<Seat>,
    /// A bot plays for whoever is gone. Without, nobody does.
    bots_stand_in: bool,
    /// One person sat down with bots. Nobody else waits for them, so they have no clock.
    alone: bool,
    /// The seat on turn missed it, and the server has not finished that turn yet.
    finishing: bool,
    wait: Option<Wait>,
}

impl Table {
    /// Sits everybody down at a hand that has just been dealt. Bots play up to the first person.
    pub fn deal(
        game: Game,
        sitting: Vec<Sitting>,
        bots_stand_in: bool,
        now: Instant,
        rng: &mut impl Rng,
    ) -> Self {
        let seats: Vec<Seat> = sitting
            .into_iter()
            .map(|one| Seat {
                user: one.user,
                name: one.name,
                bot: one.bot,
                status: match one.bot {
                    Some(_) => SeatStatus::Bot,
                    None if one.connected => SeatStatus::Online,
                    None => SeatStatus::Offline,
                },
                missed: 0,
            })
            .collect();
        let mut table = Self {
            alone: seats.iter().filter(|seat| seat.bot.is_none()).count() == 1,
            game,
            seats,
            bots_stand_in,
            finishing: false,
            wait: None,
        };
        table.run_bots(rng);
        table.arm(now);
        table
    }

    /// The match is over, and nobody waits for anybody.
    pub const fn is_over(&self) -> bool {
        self.game.is_over()
    }

    /// When [`Table::wake`] has something to do.
    pub fn due(&self) -> Option<Instant> {
        self.wait.map(|wait| wait.at)
    }

    /// What `seat` may see of the cards.
    ///
    /// # Errors
    ///
    /// [`StepError::Broken`] when there is no such seat or an invariant fails.
    pub fn view(&self, seat: u8) -> Result<PlayerView, StepError> {
        self.game.view(seat)
    }

    /// The seat this account has, for as long as it is theirs.
    pub fn seat_of(&self, user: &str) -> Option<u8> {
        let at = self
            .seats
            .iter()
            .position(|seat| seat.user == user && seat.bot.is_none() && seat.status.is_theirs())?;
        u8::try_from(at).ok()
    }

    /// What everybody at the table is told besides the cards.
    pub fn standing(&self, now: Instant) -> Standing {
        // Human: Who is there and how long the table waits are public. A bot's pause is not a wait for anybody, so it has no clock.
        // Agent: READS seats and wait; RETURNS names, statuses and one clock; no account id, no card, no count of missed turns.
        Standing {
            seats: self
                .seats
                .iter()
                .map(|seat| SeatView {
                    name: seat.name.clone(),
                    status: seat.status,
                })
                .collect(),
            clock: self
                .wait
                .filter(|wait| wait.why != Why::Server)
                .map(|wait| ClockView {
                    seat: wait.seat,
                    left: millis(wait.at.saturating_duration_since(now)),
                    of: millis(wait.of),
                }),
        }
    }

    /// A move of this account.
    ///
    /// # Errors
    ///
    /// The engine's refusal, or [`Refused::NotSeated`] when the account has no seat. Nothing has
    /// changed then.
    pub fn act(
        &mut self,
        user: &str,
        intent: Intent,
        now: Instant,
        rng: &mut impl Rng,
    ) -> Result<(), Refused> {
        let seat = self.seat_of(user).ok_or(Refused::NotSeated)?;
        self.game.act(seat, intent, rng)?;
        self.is_there(seat);
        self.finishing = false;
        self.wait = None;
        self.arm(now);
        Ok(())
    }

    /// This account has a connection.
    pub fn connect(&mut self, user: &str, now: Instant) -> Change {
        self.arrive(user, now, |status| status != SeatStatus::Online)
    }

    /// This account says it is here again. That only matters to somebody who is away.
    pub fn back(&mut self, user: &str, now: Instant) -> Change {
        self.arrive(user, now, |status| status == SeatStatus::Away)
    }

    fn arrive(&mut self, user: &str, now: Instant, counts: fn(SeatStatus) -> bool) -> Change {
        let Some(seat) = self.seat_of(user).filter(|_| !self.is_over()) else {
            return Change::Nothing;
        };
        if !self.status(seat).is_some_and(counts) {
            return Change::Nothing;
        }
        self.is_there(seat);
        if self.turn() == Some(seat) {
            // They may finish the turn themselves.
            self.finishing = false;
        }
        self.arm(now);
        Change::Seats
    }

    /// The connection of this account is gone.
    pub fn disconnect(&mut self, user: &str, now: Instant) -> Change {
        let Some(seat) = self.seat_of(user).filter(|_| !self.is_over()) else {
            return Change::Nothing;
        };
        if self.status(seat) == Some(SeatStatus::Offline) {
            return Change::Nothing;
        }
        if let Some(seat) = self.seats.get_mut(usize::from(seat)) {
            seat.status = SeatStatus::Offline;
            seat.missed = 0;
        }
        self.arm(now);
        Change::Seats
    }

    /// This account gives up its seat for good. After the match there is nothing to give up.
    pub fn leave(&mut self, user: &str, now: Instant) -> Change {
        let Some(seat) = self.seat_of(user).filter(|_| !self.is_over()) else {
            return Change::Nothing;
        };
        self.vacate(seat, now)
    }

    /// Does what the time that is up asks for. `None` when it is not time yet.
    pub fn wake(&mut self, now: Instant, rng: &mut impl Rng) -> Option<Woke> {
        let wait = self.wait.filter(|wait| wait.at <= now)?;
        self.wait = None;
        let mut lost = None;
        match self.game.view(wait.seat).map(|view| view.phase) {
            Ok(Phase::Between) => self.deal_next(wait.seat, rng),
            Ok(_) => {
                self.play_for(wait.seat, rng);
                if wait.why == Why::Turn {
                    lost = self.missed(wait.seat, now);
                }
            }
            Err(err) => tracing::error!("ocho table could not see its own hand: {err}"),
        }
        self.arm(now);
        Some(Woke { lost })
    }

    /// The seat has missed one more turn. Returns the account that lost its seat with it.
    fn missed(&mut self, seat: u8, now: Instant) -> Option<String> {
        // Human: Two turns missed in a row cost the seat, but only while the connection is gone. Who is still connected is away, and can come back.
        // Agent: WRITES missed and status; CALLS vacate for an offline seat; RETURNS the account id only then.
        let one = self.seats.get_mut(usize::from(seat))?;
        one.missed = one.missed.saturating_add(1);
        if one.missed < TOO_MANY {
            return None;
        }
        match one.status {
            SeatStatus::Online => {
                one.status = SeatStatus::Away;
                None
            }
            SeatStatus::Offline => {
                let user = one.user.clone();
                self.vacate(seat, now);
                Some(user)
            }
            SeatStatus::Away | SeatStatus::Bot | SeatStatus::Out | SeatStatus::Gone => None,
        }
    }

    /// Nobody comes back to this seat. A bot plays it from here on, or it is out of the match.
    fn vacate(&mut self, seat: u8, now: Instant) -> Change {
        let had_turn = self.turn() == Some(seat);
        let (status, change) = if self.bots_stand_in {
            (SeatStatus::Out, Change::Seats)
        } else {
            if let Err(err) = self.game.drop_seat(seat) {
                tracing::error!("ocho could not go on without a seat: {err}");
            }
            (SeatStatus::Gone, Change::Game)
        };
        if let Some(one) = self.seats.get_mut(usize::from(seat)) {
            one.status = status;
            one.missed = 0;
        }
        if had_turn && change == Change::Game {
            self.finishing = false;
            self.wait = None;
        }
        self.arm(now);
        change
    }

    /// The player of this seat has just done something.
    fn is_there(&mut self, seat: u8) {
        if let Some(seat) = self.seats.get_mut(usize::from(seat)) {
            seat.status = SeatStatus::Online;
            seat.missed = 0;
        }
    }

    fn status(&self, seat: u8) -> Option<SeatStatus> {
        self.seats.get(usize::from(seat)).map(|seat| seat.status)
    }

    /// The seat that must act. `None` once the match is over.
    fn turn(&self) -> Option<u8> {
        if self.is_over() {
            return None;
        }
        self.game.view(0).ok().map(|view| view.turn)
    }

    /// One move of the server for `seat`. Where bots are allowed it is a bot's, from that seat's own
    /// view. Where they are not, the turn goes by.
    fn play_for(&mut self, seat: u8, rng: &mut impl Rng) {
        // Human: A bot that stands in for a person sees what that person would see, and plays Normal. A table without bots plays no card for anybody.
        // Agent: READS one seat's PlayerView; CALLS choose and Game::act, or Game::miss; WRITES finishing while that turn is not over.
        let bot = self
            .seats
            .get(usize::from(seat))
            .and_then(|seat| seat.bot)
            .or_else(|| self.bots_stand_in.then_some(BotLevel::Normal));
        let played = match bot {
            Some(level) => self.play_bot(seat, level, rng),
            None => self.game.miss(rng).map(|()| false),
        };
        self.finishing = match played {
            Ok(goes_on) => goes_on,
            Err(err) => {
                tracing::error!("ocho could not play for a seat: {err}");
                // The table must not stand still for that.
                if let Err(err) = self.game.miss(rng) {
                    tracing::error!("ocho could not pass a turn either: {err}");
                }
                false
            }
        };
    }

    /// One move of a bot. True while its turn is not over: it named a colour, or drew a card it may play.
    fn play_bot(
        &mut self,
        seat: u8,
        level: BotLevel,
        rng: &mut impl Rng,
    ) -> Result<bool, StepError> {
        let view = self.game.view(seat)?;
        let intent = choose(&view, level, rng)?;
        self.game.act(seat, intent, rng)?;
        let drew = self.game.view(seat)?.must == Must::PlayDrawnOrKeep;
        Ok(drew || matches!(intent, Intent::Choose { .. }))
    }

    /// The server deals the next hand for `seat`, who had to. Bots play up to the first person.
    fn deal_next(&mut self, seat: u8, rng: &mut impl Rng) {
        if let Err(err) = self.game.act(seat, Intent::Next, rng) {
            tracing::error!("ocho could not deal the next hand: {err}");
            return;
        }
        self.run_bots(rng);
    }

    /// Plays the bots who begin a hand, so that it opens with a person. A seat whose person is gone
    /// takes its own time.
    fn run_bots(&mut self, rng: &mut impl Rng) {
        for _ in 0..1_024 {
            let Some(seat) = self.turn() else { return };
            let Some(level) = self.seats.get(usize::from(seat)).and_then(|seat| seat.bot) else {
                return;
            };
            let between = self
                .game
                .view(seat)
                .map_or(true, |view| view.must == Must::NextHand);
            if between {
                return;
            }
            if let Err(err) = self.play_bot(seat, level, rng) {
                tracing::error!("ocho bot could not move: {err}");
                return;
            }
        }
        tracing::error!("ocho bots did not reach a player");
    }

    /// Starts the wait for whoever is next. One that runs already for the same seat runs on.
    fn arm(&mut self, now: Instant) {
        let Some((why, seat, of)) = self.next_wait() else {
            self.wait = None;
            return;
        };
        if self
            .wait
            .is_some_and(|wait| wait.why == why && wait.seat == seat)
        {
            return;
        }
        self.wait = Some(Wait {
            why,
            seat,
            at: now + of,
            of,
        });
    }

    fn next_wait(&self) -> Option<(Why, u8, Duration)> {
        // Human: A person who is there is waited for. A bot, and whoever is away or gone, is not. A person alone with bots has all the time they want, and without them the table stands still.
        // Agent: READS turn, phase, status, alone, finishing; RETURNS None when nothing is to happen by itself.
        let seat = self.turn()?;
        let status = self.status(seat)?;
        if self.alone
            && self
                .seats
                .iter()
                .any(|seat| seat.status == SeatStatus::Offline)
        {
            return None;
        }
        let between = self.game.view(seat).ok()?.phase == Phase::Between;
        let person = |why, of| (!self.alone).then_some((why, seat, of));
        let server = |of| Some((Why::Server, seat, of));
        match status {
            SeatStatus::Online | SeatStatus::Away if between => person(Why::Deal, DEAL),
            _ if between => server(SERVER_DEAL),
            _ if self.finishing => server(SERVER_PLAY),
            SeatStatus::Online | SeatStatus::Offline => person(Why::Turn, TURN),
            SeatStatus::Away | SeatStatus::Bot | SeatStatus::Out | SeatStatus::Gone => {
                server(SERVER_PLAY)
            }
        }
    }
}

/// Why a move was not taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refused {
    /// The account has no seat in this match.
    #[error("not at this table")]
    NotSeated,
    /// The engine did not take it.
    #[error(transparent)]
    Step(#[from] StepError),
}

fn millis(time: Duration) -> u64 {
    u64::try_from(time.as_millis()).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests;
