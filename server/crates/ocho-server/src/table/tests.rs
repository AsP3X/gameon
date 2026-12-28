//! Whom the table waits for, and what happens to those who don't come. The time is handed in, so
//! nothing here sleeps.

use std::time::Duration;

use ocho_engine::{BotLevel, Color, Game, Intent, Must, Phase, PlayerView, Rng};
use tokio::time::Instant;

use super::{Change, SeatStatus, Sitting, Table};

struct Seeded(u32);

impl Rng for Seeded {
    fn next_u32(&mut self) -> u32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        self.0 ^ (self.0 >> 16)
    }
}

fn sitting(name: &str, bot: Option<BotLevel>) -> Sitting {
    Sitting {
        user: name.to_owned(),
        name: name.to_owned(),
        bot,
        connected: true,
    }
}

/// A match of `people` (p0, p1 and so on) and `bots` behind them, all connected.
fn table(people: u8, bots: u8, allow_bots: bool, now: Instant) -> Table {
    seated(people, bots, allow_bots, false, now)
}

fn seated(people: u8, bots: u8, allow_bots: bool, teams: bool, now: Instant) -> Table {
    let game = Game::create(people + bots, teams, true, &mut Seeded(11)).expect("game");
    let mut seats: Vec<Sitting> = (0..people)
        .map(|n| sitting(&format!("p{n}"), None))
        .collect();
    seats.extend((0..bots).map(|n| sitting(&format!("bot{n}"), Some(BotLevel::Normal))));
    Table::deal(game, seats, allow_bots, now, &mut Seeded(5))
}

fn view(table: &Table) -> PlayerView {
    table.view(0).expect("view")
}

fn turn(table: &Table) -> usize {
    usize::from(view(table).turn)
}

fn name(seat: usize) -> String {
    format!("p{seat}")
}

fn status(table: &Table, seat: usize) -> SeatStatus {
    table.standing(Instant::now()).seats[seat].status
}

/// How long the table waits from `now`, and for whom.
fn waits(table: &Table, now: Instant) -> Option<(u64, Option<u8>)> {
    let due = table.due()?;
    let clock = table.standing(now).clock;
    let left = u64::try_from((due - now).as_millis()).expect("wait");
    Some((left, clock.map(|clock| clock.seat)))
}

/// Lets the time run until the table does something. Returns when that was, and who lost a seat.
fn wake(table: &mut Table) -> (Instant, Option<String>) {
    let at = table.due().expect("the table waits for something");
    let woke = table.wake(at, &mut Seeded(9)).expect("it was time");
    (at, woke.lost)
}

/// A move the seat on turn may make.
fn a_move(table: &Table, seat: usize) -> Intent {
    let view = table.view(u8::try_from(seat).expect("seat")).expect("view");
    match view.must {
        Must::ChooseColor => Intent::Choose { color: Color::Blue },
        Must::PlayDrawnOrKeep => Intent::Keep,
        Must::NextHand => Intent::Next,
        Must::None => panic!("seat {seat} has no move"),
        Must::AnswerStack => Intent::Draw,
        Must::PlayOrDraw => match view.hand.iter().find(|card| view.legal.contains(&card.id)) {
            Some(card) => Intent::Play {
                card: card.id,
                color: card.color.is_none().then_some(Color::Green),
            },
            None => Intent::Draw,
        },
    }
}

/// Plays whole turns, one after another, until it is `seat`'s turn. Everybody answers in time.
fn play_to(table: &mut Table, seat: usize, now: Instant) {
    for _ in 0..200 {
        let on = turn(table);
        if on == seat && view(table).phase == Phase::Turn {
            return;
        }
        let intent = a_move(table, on);
        table
            .act(&name(on), intent, now, &mut Seeded(3))
            .expect("move");
    }
    panic!("it is never the turn of seat {seat}");
}

/// Somebody goes out on this hand: `seat` wins it.
fn between(table: &mut Table, now: Instant) -> usize {
    for _ in 0..2000 {
        let on = turn(table);
        if view(table).phase == Phase::Between {
            return on;
        }
        let intent = a_move(table, on);
        table
            .act(&name(on), intent, now, &mut Seeded(3))
            .expect("move");
    }
    panic!("nobody goes out");
}

#[test]
fn the_clock_of_a_turn_runs_for_the_seat_that_has_it() {
    let now = Instant::now();
    let table = table(3, 1, true, now);
    let seat = view(&table).turn;
    assert_eq!(waits(&table, now), Some((30_000, Some(seat))));
    let later = now + Duration::from_secs(12);
    let clock = table.standing(later).clock.expect("clock");
    assert_eq!((clock.left, clock.of), (18_000, 30_000));
}

#[test]
fn a_move_starts_the_clock_of_the_next() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    let on = turn(&table);
    let intent = a_move(&table, on);
    let later = now + Duration::from_secs(20);
    table
        .act(&name(on), intent, later, &mut Seeded(3))
        .expect("move");
    assert_eq!(
        waits(&table, later),
        Some((30_000, Some(view(&table).turn)))
    );
}

#[test]
fn a_seat_that_moves_twice_gets_the_whole_time_twice() {
    let mut now = Instant::now();
    let mut table = table(2, 0, false, now);
    let mut twice = 0;
    for _ in 0..300 {
        let on = turn(&table);
        if view(&table).phase == Phase::Between {
            break;
        }
        now += Duration::from_secs(10);
        let intent = a_move(&table, on);
        table
            .act(&name(on), intent, now, &mut Seeded(3))
            .expect("move");
        if view(&table).phase != Phase::Between && turn(&table) == on {
            twice += 1;
            assert_eq!(waits(&table, now).map(|(left, _)| left), Some(30_000));
        }
    }
    assert!(twice > 0, "no seat ever moved twice");
}

/// A bot that draws a card it can play has not finished the turn it was given.
#[test]
fn a_missed_turn_is_finished_at_a_bots_pace_and_is_one_missed_turn() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    for _ in 0..800 {
        let start = table.due().expect("a wait");
        let on = turn(&table);
        let must = table
            .view(u8::try_from(on).expect("seat"))
            .expect("view")
            .must;
        let intent = a_move(&table, on);
        if must != Must::PlayOrDraw || !matches!(intent, Intent::Draw) {
            table
                .act(&name(on), intent, start, &mut Seeded(3))
                .expect("move");
            continue;
        }
        let (at, _) = wake(&mut table);
        if view(&table).phase == Phase::Drawn {
            assert_eq!(turn(&table), on);
            assert_eq!(waits(&table, at), Some((1500, None)));
            wake(&mut table);
            assert_ne!(view(&table).phase, Phase::Drawn);
            assert_eq!(status(&table, on), SeatStatus::Online);
            return;
        }
        // The next turn of this seat is played: the count of its missed turns is not the matter here.
        table.disconnect(&name(on), at);
        table.connect(&name(on), at);
    }
    panic!("nobody ever drew a card that could be played");
}

#[test]
fn a_refused_move_changes_neither_the_clock_nor_a_status() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    let due = table.due();
    let other = (turn(&table) + 1) % 3;
    let later = now + Duration::from_secs(9);
    table
        .act(&name(other), Intent::Draw, later, &mut Seeded(3))
        .expect_err("not their turn");
    table
        .act("stranger", Intent::Draw, later, &mut Seeded(3))
        .expect_err("not at the table");
    assert_eq!(table.due(), due);
}

#[test]
fn a_lost_connection_shows_and_does_not_stop_the_clock() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    let on = turn(&table);
    let due = table.due();
    let later = now + Duration::from_secs(10);
    assert_eq!(table.disconnect(&name(on), later), Change::Seats);
    assert_eq!(status(&table, on), SeatStatus::Offline);
    assert_eq!(table.due(), due);
    assert_eq!(table.disconnect(&name(on), later), Change::Nothing);
    assert_eq!(table.connect(&name(on), later), Change::Seats);
    assert_eq!(status(&table, on), SeatStatus::Online);
    assert_eq!(table.due(), due);
    assert_eq!(table.connect(&name(on), later), Change::Nothing);
    assert_eq!(table.disconnect("stranger", later), Change::Nothing);
}

#[test]
fn nothing_happens_before_it_is_time() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    let before = view(&table);
    let early = now + Duration::from_millis(29_999);
    assert!(table.wake(early, &mut Seeded(9)).is_none());
    assert_eq!(view(&table), before);
    assert_eq!(waits(&table, early).map(|(left, _)| left), Some(1));
}

/// The turns go by until `seat` has missed one more. Returns who lost a seat with it.
fn miss(table: &mut Table, seat: usize) -> Option<String> {
    let start = table.due().expect("a wait");
    play_to(table, seat, start);
    let (at, mut lost) = wake(table);
    // The server finishes a turn it has begun, at its own pace.
    let mut at = at;
    while turn(table) == seat && view(table).phase == Phase::Drawn {
        let (next, more) = wake(table);
        assert_eq!(next - at, Duration::from_millis(1500));
        at = next;
        lost = lost.or(more);
    }
    lost
}

#[test]
fn a_bot_plays_a_missed_turn_where_bots_are_allowed() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    play_to(&mut table, 2, now);
    let before = view(&table);
    let playable = table
        .view(2)
        .expect("view")
        .legal
        .first()
        .copied()
        .is_some();
    assert_eq!(miss(&mut table, 2), None);
    assert_ne!(turn(&table), 2);
    if playable {
        assert_ne!(view(&table).top, before.top);
    }
    assert_eq!(status(&table, 2), SeatStatus::Online);
}

#[test]
fn two_missed_turns_in_a_row_are_away_and_away_is_played_for() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    miss(&mut table, 2);
    assert_eq!(miss(&mut table, 2), None);
    assert_eq!(status(&table, 2), SeatStatus::Away);
    let start = table.due().expect("a wait");
    play_to(&mut table, 2, start);
    // Nobody is waited for: there is no clock to show.
    assert_eq!(waits(&table, start), Some((1500, None)));
}

#[test]
fn a_move_in_between_starts_the_count_of_missed_turns_anew() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    miss(&mut table, 2);
    let later = table.due().expect("a wait");
    play_to(&mut table, 2, later);
    let intent = a_move(&table, 2);
    table
        .act("p2", intent, later, &mut Seeded(3))
        .expect("move");
    miss(&mut table, 2);
    assert_eq!(status(&table, 2), SeatStatus::Online);
}

#[test]
fn who_is_away_is_back_with_a_word_and_gets_a_whole_turn() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    miss(&mut table, 2);
    miss(&mut table, 2);
    let later = table.due().expect("a wait");
    play_to(&mut table, 2, later);
    assert_eq!(table.back("p2", later), Change::Seats);
    assert_eq!(status(&table, 2), SeatStatus::Online);
    assert_eq!(waits(&table, later), Some((30_000, Some(2))));
    assert_eq!(table.back("p2", later), Change::Nothing);
}

#[test]
fn two_turns_missed_without_a_connection_cost_the_seat_and_a_bot_plays_it() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    table.disconnect("p2", now);
    assert_eq!(miss(&mut table, 2), None);
    assert_eq!(status(&table, 2), SeatStatus::Offline);
    assert_eq!(miss(&mut table, 2), Some("p2".to_owned()));
    assert_eq!(status(&table, 2), SeatStatus::Out);
    let start = table.due().expect("a wait");
    play_to(&mut table, 2, start);
    assert_eq!(waits(&table, start), Some((1500, None)));
    let cards = table.view(2).expect("view").hand.len();
    assert!(cards > 0, "the seat keeps its cards");
    // It is not theirs any more.
    assert_eq!(table.connect("p2", start), Change::Nothing);
    let intent = a_move(&table, 2);
    table
        .act("p2", intent, start, &mut Seeded(3))
        .expect_err("the seat is lost");
    assert_eq!(wake(&mut table).1, None);
}

#[test]
fn coming_back_starts_the_count_of_missed_turns_anew() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    table.disconnect("p2", now);
    miss(&mut table, 2);
    let later = table.due().expect("a wait");
    table.connect("p2", later);
    table.disconnect("p2", later);
    assert_eq!(miss(&mut table, 2), None);
    assert_eq!(status(&table, 2), SeatStatus::Offline);
}

#[test]
fn losing_the_connection_starts_the_count_of_missed_turns_anew() {
    let now = Instant::now();
    let mut table = table(4, 0, true, now);
    miss(&mut table, 2);
    let later = table.due().expect("a wait");
    table.disconnect("p2", later);
    assert_eq!(miss(&mut table, 2), None);
    assert_eq!(status(&table, 2), SeatStatus::Offline);
}

#[test]
fn without_bots_a_missed_turn_draws_a_card_and_plays_none() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    play_to(&mut table, 2, now);
    let before = view(&table);
    let (_, lost) = wake(&mut table);
    let after = view(&table);
    assert_eq!(lost, None);
    assert_eq!(after.top, before.top);
    assert_eq!(after.counts[2], before.counts[2] + 1);
    assert_ne!(after.turn, 2);
}

#[test]
fn without_bots_the_match_goes_on_without_a_seat_that_is_lost() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    table.disconnect("p2", now);
    miss(&mut table, 2);
    assert_eq!(miss(&mut table, 2), Some("p2".to_owned()));
    assert_eq!(status(&table, 2), SeatStatus::Gone);
    let after = view(&table);
    assert_eq!(after.counts[2], 0);
    assert_ne!(after.phase, Phase::Over);
    let start = table.due().expect("the match goes on");
    let on = turn(&table);
    let intent = a_move(&table, on);
    table
        .act(&name(on), intent, start, &mut Seeded(3))
        .expect("move");
    assert_ne!(turn(&table), 2);
}

#[test]
fn without_bots_the_match_ends_when_one_player_is_left() {
    let now = Instant::now();
    let mut table = table(2, 0, false, now);
    assert_eq!(table.leave("p1", now), Change::Game);
    assert_eq!(status(&table, 1), SeatStatus::Gone);
    let end = view(&table);
    assert_eq!(end.phase, Phase::Over);
    assert_eq!(end.match_winner, None);
    assert_eq!(table.due(), None);
    assert!(table.is_over());
}

#[test]
fn a_team_without_bots_ends_when_somebody_leaves_and_with_bots_goes_on() {
    let now = Instant::now();
    let mut without = seated(4, 0, false, true, now);
    without.leave("p3", now);
    assert!(without.is_over());
    let mut with = seated(4, 0, true, true, now);
    with.leave("p3", now);
    assert!(!with.is_over());
    assert_eq!(status(&with, 3), SeatStatus::Out);
}

#[test]
fn who_leaves_where_bots_are_allowed_is_out_and_the_hand_does_not_change() {
    let now = Instant::now();
    let mut table = table(3, 1, true, now);
    let before = view(&table);
    let on = turn(&table);
    assert_eq!(table.leave(&name(on), now), Change::Seats);
    assert_eq!(status(&table, on), SeatStatus::Out);
    assert_eq!(view(&table), before);
    assert_eq!(waits(&table, now), Some((1500, None)));
    assert_eq!(table.leave(&name(on), now), Change::Nothing);
}

#[test]
fn the_winner_has_twenty_seconds_to_deal_and_does_not_miss_a_turn_with_it() {
    let now = Instant::now();
    let mut table = table(3, 0, true, now);
    let winner = between(&mut table, now);
    assert_eq!(
        waits(&table, now),
        Some((20_000, Some(u8::try_from(winner).expect("seat"))))
    );
    let hand = view(&table).hand_no;
    let (at, _) = wake(&mut table);
    assert_eq!(at - now, Duration::from_secs(20));
    assert_eq!(view(&table).hand_no, hand + 1);
    miss(&mut table, winner);
    assert_eq!(status(&table, winner), SeatStatus::Online);
}

#[test]
fn a_winner_who_is_not_there_is_not_waited_for() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    let winner = between(&mut table, now);
    let later = now + Duration::from_secs(5);
    table.disconnect(&name(winner), later);
    assert_eq!(waits(&table, later), Some((4000, None)));
    let back = later + Duration::from_secs(1);
    table.connect(&name(winner), back);
    assert_eq!(
        waits(&table, back),
        Some((20_000, Some(u8::try_from(winner).expect("seat"))))
    );
    table.disconnect(&name(winner), back);
    let hand = view(&table).hand_no;
    wake(&mut table);
    assert_eq!(view(&table).hand_no, hand + 1);
}

#[test]
fn a_person_alone_with_bots_has_no_clock_and_the_table_stands_still_without_them() {
    let now = Instant::now();
    let mut table = table(1, 3, true, now);
    for _ in 0..200 {
        let on = view(&table);
        if on.turn == 0 && on.phase != Phase::Between {
            break;
        }
        if on.turn == 0 {
            assert_eq!(table.due(), None, "nor to deal the next hand");
            table
                .act("p0", Intent::Next, now, &mut Seeded(3))
                .expect("deal");
            continue;
        }
        wake(&mut table);
    }
    assert_eq!(turn(&table), 0);
    assert_eq!(table.due(), None);
    let intent = a_move(&table, 0);
    table.act("p0", intent, now, &mut Seeded(3)).expect("move");
    if turn(&table) == 0 {
        table
            .act("p0", Intent::Keep, now, &mut Seeded(3))
            .expect("keep");
    }
    assert_eq!(waits(&table, now), Some((1500, None)));
    table.disconnect("p0", now);
    assert_eq!(table.due(), None);
    let later = now + Duration::from_secs(3600);
    table.connect("p0", later);
    assert_eq!(waits(&table, later), Some((1500, None)));
}

#[test]
fn bots_begin_a_hand_so_that_it_opens_with_a_person() {
    let now = Instant::now();
    for bots in [1, 7] {
        let table = table(1, bots, true, now);
        let view = view(&table);
        assert!(view.turn == 0 || view.phase == Phase::Between || view.phase == Phase::Over);
    }
}

#[test]
fn a_bot_leaves_the_card_before_its_own_on_the_discard_for_a_while() {
    let now = Instant::now();
    let mut table = table(2, 1, true, now);
    for _ in 0..200 {
        let before = view(&table);
        if before.turn == 2 {
            break;
        }
        let intent = a_move(&table, usize::from(before.turn));
        table
            .act(&name(usize::from(before.turn)), intent, now, &mut Seeded(3))
            .expect("move");
        if let Intent::Play { card, .. } = intent {
            assert_eq!(view(&table).top.id, card);
        }
    }
    assert_eq!(turn(&table), 2);
    assert_eq!(waits(&table, now), Some((1500, None)));
}

#[test]
fn somebody_who_never_had_a_connection_is_offline_from_the_deal() {
    let now = Instant::now();
    let game = Game::create(2, false, false, &mut Seeded(11)).expect("game");
    let mut seats = vec![sitting("p0", None), sitting("p1", None)];
    seats[1].connected = false;
    let table = Table::deal(game, seats, false, now, &mut Seeded(5));
    assert_eq!(status(&table, 0), SeatStatus::Online);
    assert_eq!(status(&table, 1), SeatStatus::Offline);
}

#[test]
fn after_the_match_nobody_is_offline_or_out() {
    let now = Instant::now();
    let mut table = table(3, 0, false, now);
    table.leave("p1", now);
    table.leave("p2", now);
    assert!(table.is_over());
    assert_eq!(table.disconnect("p0", now), Change::Nothing);
    assert_eq!(table.leave("p0", now), Change::Nothing);
    assert_eq!(status(&table, 0), SeatStatus::Online);
}

/// What everybody at the table is told holds nothing but the names, who is there, and the clock.
#[test]
fn the_standing_says_nothing_about_cards_or_accounts() {
    let now = Instant::now();
    let table = table(2, 1, true, now);
    let told = serde_json::to_value(table.standing(now)).expect("json");
    let keys = |value: &serde_json::Value| -> Vec<String> {
        value.as_object().expect("object").keys().cloned().collect()
    };
    assert_eq!(keys(&told), ["clock", "seats"]);
    assert_eq!(keys(&told["clock"]), ["left", "of", "seat"]);
    for seat in told["seats"].as_array().expect("seats") {
        assert_eq!(keys(seat), ["name", "status"]);
    }
    assert_eq!(told["seats"][2]["status"], "bot");
}
