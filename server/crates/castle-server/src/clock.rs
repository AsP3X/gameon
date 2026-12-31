//! Time at a table: how long it waits for whom, and who has stopped answering.
//!
//! Nothing here sleeps. The table passes the time in, and its task does the waiting.

use std::time::Duration;

use castle_engine::Phase;
use rand::Rng as _;
use serde::{Deserialize, Serialize};
use tokio::time::Instant;

/// How long a table waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Waits {
    /// For a turn.
    pub turn: Duration,
    /// For a decision, also for the one about leftover gold.
    pub choice: Duration,
    /// Before the server moves for somebody who is away.
    pub away: Duration,
    /// Before a bot moves: at least, and at most.
    pub bot: (Duration, Duration),
    /// For a guest without a connection to come back to a waiting room, before the seat is free.
    pub guest: Duration,
    /// For its host to come back, while somebody else is there who could be the host.
    pub host: Duration,
    /// For somebody to come back to a table nobody is at.
    pub empty: Duration,
    /// Before the server tries again what the record didn't take.
    pub retry: Duration,
}

impl Default for Waits {
    /// The times of the contract.
    fn default() -> Self {
        Self {
            turn: Duration::from_secs(60),
            choice: Duration::from_secs(30),
            away: Duration::from_millis(1500),
            bot: (Duration::from_millis(800), Duration::from_millis(1500)),
            guest: Duration::from_mins(2),
            host: Duration::from_mins(5),
            empty: Duration::from_mins(10),
            retry: Duration::from_secs(5),
        }
    }
}

impl Waits {
    /// A twentieth of every wait, for browser tests (`CASTLE_FAST=1`).
    #[must_use]
    pub fn fast() -> Self {
        const TIMES: u32 = 20;
        let waits = Self::default();
        Self {
            turn: waits.turn / TIMES,
            choice: waits.choice / TIMES,
            away: waits.away / TIMES,
            bot: (waits.bot.0 / TIMES, waits.bot.1 / TIMES),
            guest: waits.guest / TIMES,
            host: waits.host / TIMES,
            empty: waits.empty / TIMES,
            retry: waits.retry / TIMES,
        }
    }
}

/// Who makes the next move.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Mover {
    /// The server, for a bot, a seat that was given up, or the rest of a missed turn.
    Bot,
    /// The server, for somebody who is away.
    Away,
    /// Somebody with a clock.
    Person,
    /// Somebody who may take as long as they like: the one person of a solo game.
    Unhurried,
}

/// What a game waits for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Wait {
    /// The turn being played.
    pub(crate) turn: u16,
    /// Whether it waits for a card or for a decision.
    pub(crate) phase: Phase,
    /// Who makes the move. Several people who decide about their gold have one clock together.
    pub(crate) mover: Mover,
}

/// The clock of one game.
#[derive(Debug)]
pub(crate) struct Clock {
    waits: Waits,
    running: Option<Running>,
}

#[derive(Debug)]
struct Running {
    wait: Wait,
    until: Instant,
    length: Duration,
}

impl Clock {
    pub(crate) const fn new(waits: Waits) -> Self {
        Self {
            waits,
            running: None,
        }
    }

    // Human: The clock belongs to a turn or a decision, not to a move. A key is spent within the same turn, so the minute runs on; so does it when somebody else goes away or comes back.
    // Agent: READS wait, the running clock; WRITES running unless the same wait is already running; a clock that has rung is gone, so the next bot move of the same turn gets a new one.
    /// Brings the clock in line with what the game waits for now. `None`: for nothing.
    pub(crate) fn wait_for(&mut self, wait: Option<Wait>, now: Instant) {
        if self.running.as_ref().map(|running| running.wait) == wait {
            return;
        }
        self.running = wait.and_then(|wait| {
            let length = self.length(wait)?;
            Some(Running {
                wait,
                until: now + length,
                length,
            })
        });
    }

    fn length(&self, wait: Wait) -> Option<Duration> {
        match (wait.mover, wait.phase) {
            (Mover::Unhurried, _) => None,
            (Mover::Bot, _) => {
                let (least, most) = self.waits.bot;
                Some(rand::rng().random_range(least..=most.max(least)))
            }
            (Mover::Away, _) => Some(self.waits.away),
            (Mover::Person, Phase::Choice | Phase::Padlock | Phase::Purses) => {
                Some(self.waits.choice)
            }
            (Mover::Person, Phase::Turn | Phase::Over) => Some(self.waits.turn),
        }
    }

    /// When it rings.
    pub(crate) fn rings_at(&self) -> Option<Instant> {
        self.running.as_ref().map(|running| running.until)
    }

    /// Who was waited for, when the time is up. The clock then stands still.
    pub(crate) fn ring(&mut self, now: Instant) -> Option<Mover> {
        let rung = self.running.take_if(|running| running.until <= now)?;
        Some(rung.wait.mover)
    }

    // Human: The move the clock asked for could not be stored, so for everybody it has not been made. It is asked for again after a pause, of the same mover: a missed deadline is still one missed deadline, and nobody gets a new minute out of it.
    // Agent: WRITES running with the wait of the unchanged game; `wait_for` with the same wait keeps it.
    /// Rings again soon for the same wait.
    pub(crate) fn ring_again(&mut self, wait: Option<Wait>, now: Instant) {
        self.running = wait.and_then(|wait| {
            let length = self.length(wait)?;
            Some(Running {
                wait,
                until: now + self.waits.retry,
                length,
            })
        });
    }

    /// The deadline players see, and its full length. Only a person has one.
    pub(crate) fn deadline(&self) -> Option<(Instant, Duration)> {
        let running = self.running.as_ref()?;
        (running.wait.mover == Mover::Person).then_some((running.until, running.length))
    }
}

/// Missed deadlines in a row that mark a seat away.
const AWAY_AFTER: u8 = 2;
/// Cards of the nine that leave a player without a result when the server took them.
const TOO_MANY: u8 = 5;

/// How well somebody keeps to the clock. It is stored with the game, so its JSON stays as it is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub(crate) struct Attendance {
    /// Deadlines missed since the last sign of life, for a card or for a decision.
    #[serde(rename = "missedInARow")]
    in_a_row: u8,
    /// Cards the server took for them, one a turn.
    #[serde(rename = "missedTurns")]
    taken: u8,
}

impl Attendance {
    /// They let a deadline pass.
    pub(crate) const fn miss(&mut self) {
        self.in_a_row = self.in_a_row.saturating_add(1);
    }

    // Human: Only the card counts against a player, not the deadline. Whoever takes their own card has played that turn, also when they let the decision after it run out.
    // Agent: CALLED once per turn at most, from Play::server_moves after an accepted Intent::Take.
    /// The server took a card for them, after a missed deadline or while they were away.
    pub(crate) const fn card_taken(&mut self) {
        self.taken = self.taken.saturating_add(1);
    }

    /// They made a move, or said that they are back.
    pub(crate) const fn here(&mut self) {
        self.in_a_row = 0;
    }

    pub(crate) const fn away(self) -> bool {
        self.in_a_row >= AWAY_AFTER
    }

    /// Whether they have played enough of the game themselves for a result.
    pub(crate) const fn counts(self) -> bool {
        self.taken < TOO_MANY
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use castle_engine::Phase;
    use tokio::time::Instant;

    use super::{Attendance, Clock, Mover, Wait, Waits};

    const fn wait(turn: u16, phase: Phase, mover: Mover) -> Wait {
        Wait { turn, phase, mover }
    }

    fn left(clock: &Clock, now: Instant) -> Option<Duration> {
        clock.rings_at().map(|at| at - now)
    }

    #[test]
    fn each_case_has_its_time() {
        let now = Instant::now();
        let cases = [
            (Phase::Turn, Mover::Person, Some(60_000)),
            (Phase::Choice, Mover::Person, Some(30_000)),
            (Phase::Padlock, Mover::Person, Some(30_000)),
            (Phase::Padlock, Mover::Away, Some(1_500)),
            (Phase::Padlock, Mover::Unhurried, None),
            (Phase::Purses, Mover::Person, Some(30_000)),
            (Phase::Purses, Mover::Unhurried, None),
            (Phase::Turn, Mover::Away, Some(1_500)),
            (Phase::Choice, Mover::Away, Some(1_500)),
            (Phase::Turn, Mover::Unhurried, None),
            (Phase::Choice, Mover::Unhurried, None),
        ];
        for (phase, mover, millis) in cases {
            let mut clock = Clock::new(Waits::default());
            clock.wait_for(Some(wait(3, phase, mover)), now);
            let expected = millis.map(Duration::from_millis);
            assert_eq!(left(&clock, now), expected, "{phase:?} {mover:?}");
            let shown = clock.deadline().map(|(_, length)| length);
            let expected = expected.filter(|_| mover == Mover::Person);
            assert_eq!(shown, expected, "{phase:?} {mover:?}");
        }
        for _ in 0..100 {
            let mut clock = Clock::new(Waits::default());
            clock.wait_for(Some(wait(3, Phase::Turn, Mover::Bot)), now);
            let millis = left(&clock, now).expect("a pause").as_millis();
            assert!((800..=1500).contains(&millis), "{millis}");
            assert_eq!(clock.deadline(), None);
        }
    }

    #[test]
    fn a_clock_runs_on_until_the_wait_is_another_one() {
        let start = Instant::now();
        let later = start + Duration::from_secs(20);
        let mut clock = Clock::new(Waits::default());
        clock.wait_for(Some(wait(0, Phase::Turn, Mover::Person)), start);
        clock.wait_for(Some(wait(0, Phase::Turn, Mover::Person)), later);
        assert_eq!(left(&clock, later), Some(Duration::from_secs(40)));
        clock.wait_for(Some(wait(0, Phase::Choice, Mover::Person)), later);
        assert_eq!(left(&clock, later), Some(Duration::from_secs(30)));
        clock.wait_for(Some(wait(1, Phase::Turn, Mover::Person)), later);
        assert_eq!(left(&clock, later), Some(Duration::from_secs(60)));
        clock.wait_for(None, later);
        assert_eq!(clock.rings_at(), None);
    }

    #[test]
    fn it_rings_once_and_only_when_the_time_is_up() {
        let start = Instant::now();
        let mut clock = Clock::new(Waits::default());
        let away = wait(4, Phase::Turn, Mover::Away);
        clock.wait_for(Some(away), start);
        assert_eq!(clock.ring(start + Duration::from_millis(1499)), None);
        let up = start + Duration::from_millis(1500);
        assert_eq!(clock.ring(up), Some(Mover::Away));
        assert_eq!(clock.ring(up), None);
        // The same seat still has to move, after a key for example: it is waited for again.
        clock.wait_for(Some(away), up);
        assert_eq!(left(&clock, up), Some(Duration::from_millis(1500)));
    }

    #[test]
    fn a_clock_that_rang_for_nothing_rings_again_for_the_same_wait() {
        let start = Instant::now();
        let mut clock = Clock::new(Waits::default());
        let turn = Some(wait(4, Phase::Turn, Mover::Person));
        clock.wait_for(turn, start);
        let up = start + Duration::from_secs(60);
        assert_eq!(clock.ring(up), Some(Mover::Person));
        clock.ring_again(turn, up);
        // Somebody connects in between: no new minute.
        clock.wait_for(turn, up);
        assert_eq!(left(&clock, up), Some(Duration::from_secs(5)));
        assert_eq!(clock.ring(up + Duration::from_millis(4999)), None);
        let later = up + Duration::from_secs(5);
        assert_eq!(clock.ring(later), Some(Mover::Person));
        clock.ring_again(None, later);
        assert_eq!(clock.rings_at(), None);
    }

    #[test]
    fn two_misses_in_a_row_are_away_until_a_sign_of_life() {
        let mut attendance = Attendance::default();
        attendance.miss();
        assert!(!attendance.away());
        attendance.here();
        attendance.miss();
        assert!(!attendance.away(), "not in a row");
        attendance.miss();
        assert!(attendance.away());
        attendance.here();
        assert!(!attendance.away());
    }

    #[test]
    fn five_cards_taken_by_the_server_are_too_many_and_missed_deadlines_are_none() {
        let mut attendance = Attendance::default();
        for _ in 0..9 {
            attendance.miss();
        }
        assert!(attendance.counts());
        for _ in 0..4 {
            attendance.card_taken();
        }
        assert!(attendance.counts());
        attendance.here();
        attendance.card_taken();
        assert!(!attendance.counts());
    }

    #[test]
    fn fast_divides_every_wait_by_twenty() {
        let millis = Duration::from_millis;
        let fast = Waits {
            turn: millis(3000),
            choice: millis(1500),
            away: millis(75),
            bot: (millis(40), millis(75)),
            guest: millis(6000),
            host: millis(15_000),
            empty: millis(30_000),
            retry: millis(250),
        };
        assert_eq!(Waits::fast(), fast);
    }
}
