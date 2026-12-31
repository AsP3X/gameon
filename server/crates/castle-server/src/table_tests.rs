//! Tables without sockets or a database, in tokio's paused time: an hour passes in no time, and
//! always the same way.

use std::sync::Arc;
use std::time::Duration;

use castle_engine::{BotLevel, CreateError, Deck, Happening, Intent, KeyUse, Phase, View, choose};
use tokio::time::sleep;

use crate::clock::Waits;
use crate::hall::{Hall, House};
use crate::line::QUEUE;
use crate::memory::{Memory, Trouble};
use crate::play::Deal;
use crate::record::{Keeper, Outcome};
use crate::socket::Visitor;
use crate::table::{Ending, Order};
use crate::testing::{
    ASKING, Endings, Guest, MOMENT, NoDice, anna_goes_away, away, clear, clock, face_down,
    first_thing, frame, id, just_before, keep_endings, kinds, laid_out, last_home, last_lobby,
    last_view, look, playing, refusals, secs, staged, start, views, waiting,
};
use crate::wire::{ClientFrame, ErrorCode, Level, MessageId, Running, ServerFrame, TableId};

/// Village cards of which none asks for a decision.
const QUIET: &str = "farmer shepherd monk";

/// A house where every game is dealt like this, seat 0 first, with the endings it has seen.
fn house(castle: &'static str, village: &'static str, messenger: Deck) -> (Arc<Hall>, Endings) {
    let mut house = House::new(Waits::default(), Memory::new());
    house.deal = Box::new(move |seats, _, _| Ok(laid_out(seats, castle, village, messenger)));
    let endings = keep_endings(&mut house);
    (Hall::new(house), endings)
}

/// The rows of most tests. The Messenger's row has no card that asks for a decision.
fn quiet_house() -> (Arc<Hall>, Endings) {
    house("princess judge professor", QUIET, Deck::Village)
}

/// The same, with a record to look into.
fn quiet_house_with(memory: &Arc<Memory>) -> Arc<Hall> {
    let record: Arc<dyn Keeper> = Arc::<Memory>::clone(memory);
    let mut house = House::new(Waits::default(), record);
    house.deal = Box::new(|seats, _, _| {
        let castle = "princess judge professor";
        Ok(laid_out(seats, castle, QUIET, Deck::Village))
    });
    Hall::new(house)
}

/// The same, and the bots of this table are hard ones.
async fn hard_table(hall: &Arc<Hall>, names: &[&str]) -> Vec<Guest> {
    let mut guests = waiting(hall, names).await;
    let level = |id| ClientFrame::Bots {
        id,
        level: Level::Hard,
    };
    guests[0].say(level).await;
    guests
}

fn who_took(view: &View) -> Option<u8> {
    view.happened.iter().find_map(|event| match event {
        Happening::Take { seat, .. } => Some(*seat),
        _ => None,
    })
}

// ---------------------------------------------------------------- the clock

#[tokio::test(start_paused = true)]
async fn a_missed_turn_is_played_by_a_normal_bot() {
    let (hall, _) = house("princess judge professor", TELLING, Deck::Village);
    let mut guests = hard_table(&hall, &["Anna", "Ben"]).await;
    start(&mut guests).await;
    let (before, table) = look(&mut guests[0]).await;
    assert_eq!(before.active, 0);
    assert_eq!(clock(&table), Some((60_000, 60_000)));
    let expected = choose(&before, BotLevel::Normal, &mut NoDice).expect("a move");
    let better = choose(&before, BotLevel::Hard, &mut NoDice).expect("a move");
    assert_ne!(expected, better, "or this would prove nothing");

    sleep(just_before(secs(60))).await;
    assert_eq!(guests[1].heard(), [], "the turn is not over yet");
    sleep(MOMENT * 2).await;
    let heard = guests[1].heard();
    let first = views(&heard).first().map(|(view, _)| (*view).clone());
    let first = first.expect("a view");
    let Intent::Take { card, spot, up } = expected else {
        panic!("a normal bot takes a card here");
    };
    assert_eq!(who_took(&first), Some(0));
    let placed = first.seats[0].castle[0];
    assert_eq!((placed.row, placed.col), (spot.row, spot.col));
    assert_eq!(placed.card, up.then_some(card));
    let (after, table) = last_view(&heard);
    assert_eq!((after.turn, after.active, after.phase), (1, 1, Phase::Turn));
    assert_eq!(clock(&table), Some((60_000, 60_000)), "Ben's own minute");
    assert_eq!(away(&table), [false, false], "once is not away");
}

#[tokio::test(start_paused = true)]
async fn a_missed_choice_is_decided_after_thirty_seconds() {
    let castle = "banker judge professor";
    let (hall, _) = house(castle, "farmer shepherd monk", Deck::Castle);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (view, _) = look(&mut guests[0]).await;
    let offer = view
        .mine
        .offers
        .iter()
        .find(|offer| offer.card == id("banker"));
    let spot = &offer.expect("the Banker").spots[0];
    let intent = Intent::Take {
        card: id("banker"),
        spot: castle_engine::Spot {
            row: spot.row,
            col: spot.col,
        },
        up: true,
    };
    sleep(secs(50)).await;
    let (view, table) = last_view(&guests[0].play(0, intent).await);
    assert_eq!((view.phase, view.active, view.turn), (Phase::Choice, 0, 0));
    assert_eq!(clock(&table), Some((30_000, 30_000)), "a clock of its own");
    let (theirs, _) = last_view(&guests[1].heard());
    let choice = theirs.choice.expect("Ben sees that Anna is choosing");
    assert_eq!((choice.seat, choice.options), (0, None));
    // Without a purse the Banker's gold is worth nothing, so a normal bot takes the keys.
    let normal = choose(&view, BotLevel::Normal, &mut NoDice);
    assert_eq!(normal, Ok(Intent::Choose { option: 1 }));
    let options = view.choice.expect("Anna's choice").options;
    let options = options.expect("she sees the options");
    assert_eq!([options[0].keys, options[1].keys], [0, 3]);
    let keys = view.seats[0].keys;

    sleep(just_before(secs(30))).await;
    assert_eq!(guests[1].heard(), []);
    sleep(MOMENT * 2).await;
    let (view, _) = last_view(&guests[1].heard());
    assert_eq!((view.phase, view.active, view.turn), (Phase::Turn, 1, 1));
    assert_eq!(view.seats[0].castle.len(), 1);
    assert_eq!(view.seats[0].keys, keys + 3, "the option of a normal bot");
}

/// The first card face up, at the first spot there is.
fn placed(view: &View, slug: &str) -> Intent {
    let mut offers = view.mine.offers.iter();
    let offer = offers.find(|offer| offer.card == id(slug));
    let spot = &offer.expect("the card").spots[0];
    Intent::Take {
        card: id(slug),
        spot: castle_engine::Spot {
            row: spot.row,
            col: spot.col,
        },
        up: true,
    }
}

/// Anna has the Cartographer, who gives gold for every Castle card, and Ben has moved. Nobody but
/// Anna is told what her padlock can do.
async fn with_a_padlock() -> Vec<Guest> {
    let castle = "cartographer judge professor";
    let (hall, _) = house(castle, QUIET, Deck::Castle);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (view, _) = look(&mut guests[0]).await;
    assert!(view.extra);
    guests[0].play(0, placed(&view, "cartographer")).await;
    guests
}

#[tokio::test(start_paused = true)]
async fn a_turn_waits_thirty_seconds_for_a_padlock() {
    let mut guests = with_a_padlock().await;
    let (hers, table) = look(&mut guests[0]).await;
    assert_eq!((hers.phase, hers.active, hers.turn), (Phase::Padlock, 0, 0));
    assert_eq!(clock(&table), Some((30_000, 30_000)), "a clock of its own");
    assert_eq!(
        (hers.padlocks[0].at, hers.padlocks[0].options[0].gold),
        (0, 1)
    );
    let (theirs, _) = last_view(&guests[1].heard());
    assert_eq!((theirs.phase, theirs.active), (Phase::Padlock, 0));
    assert_eq!(theirs.padlocks, []);
    assert!(theirs.seats[0].castle[0].key, "everybody sees the key");
    for (intent, code) in [
        (Intent::EndTurn, ErrorCode::NotYourTurn),
        (Intent::Unlock { at: 0, option: 0 }, ErrorCode::NotYourTurn),
    ] {
        assert_eq!(refusals(&guests[1].play(0, intent).await), [code]);
    }

    // A gold piece is not worth the key to a normal bot, so the turn just ends.
    sleep(just_before(secs(30))).await;
    assert_eq!(guests[1].heard(), []);
    sleep(MOMENT * 2).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.phase, view.active, view.turn), (Phase::Turn, 1, 1));
    assert_eq!(view.happened, [Happening::EndTurn { seat: 0 }]);
    assert!(view.seats[0].castle[0].key);
    assert_eq!(away(&table), [false, false]);
}

#[tokio::test(start_paused = true)]
async fn a_padlock_is_used_or_left_by_who_owns_it() {
    let mut guests = with_a_padlock().await;
    let unlock = Intent::Unlock { at: 0, option: 0 };
    let bad = Intent::Unlock { at: 0, option: 1 };
    let heard = guests[0].play(0, bad).await;
    assert_eq!(refusals(&heard), [ErrorCode::IllegalMove]);
    let (view, _) = last_view(&guests[0].play(0, unlock).await);
    assert_eq!((view.phase, view.active, view.turn), (Phase::Turn, 1, 1));
    assert_eq!(
        (view.seats[0].gold, view.seats[0].castle[0].key),
        (13, false)
    );

    let mut guests = with_a_padlock().await;
    let (view, _) = last_view(&guests[0].play(0, Intent::EndTurn).await);
    assert_eq!((view.phase, view.active, view.turn), (Phase::Turn, 1, 1));
    // The same frame again belongs to a turn that has passed.
    let heard = guests[0].play(0, Intent::EndTurn).await;
    assert_eq!(refusals(&heard), [ErrorCode::Stale]);
}

/// Whoever takes their own cards has played, also when they let every question after that run out. And
/// a whole missed turn is one missed deadline, though the server has a padlock to decide about too.
#[tokio::test(start_paused = true)]
async fn letting_padlocks_run_out_makes_nobody_away() {
    let mut guests = with_a_padlock().await;
    for turn in [0, 2, 4] {
        sleep(secs(30) + MOMENT).await;
        let (view, table) = last_view(&guests[1].heard());
        assert_eq!((view.turn, away(&table)), (turn + 1, vec![false, false]));
        guests[1].play(turn + 1, face_down(&view)).await;
        let (view, _) = look(&mut guests[0]).await;
        let heard = guests[0].play(turn + 2, face_down(&view)).await;
        assert_eq!(last_view(&heard).0.phase, Phase::Padlock);
    }
    guests[0].play(6, Intent::EndTurn).await;
    let (view, _) = look(&mut guests[1]).await;
    guests[1].play(7, face_down(&view)).await;
    clear(&mut guests);
    sleep(secs(60) + MOMENT).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.turn, away(&table)), (9, vec![false, false]));
    guests[1].play(9, face_down(&view)).await;
    sleep(secs(60) + MOMENT).await;
    let (_, table) = last_view(&guests[1].heard());
    assert_eq!(away(&table), [true, false], "the second in a row");
}

#[tokio::test(start_paused = true)]
async fn a_key_does_not_restart_the_minute() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    sleep(secs(40)).await;
    let key = Intent::Key { kind: KeyUse::Move };
    let (view, table) = last_view(&guests[0].play(0, key).await);
    assert_eq!((view.turn, view.messenger), (0, Deck::Castle));
    assert_eq!(clock(&table), Some((20_000, 60_000)));
    clear(&mut guests);
    sleep(just_before(secs(20))).await;
    assert_eq!(guests[1].heard(), []);
    sleep(MOMENT * 2).await;
    assert_eq!(last_view(&guests[1].heard()).0.turn, 1);
}

#[tokio::test(start_paused = true)]
async fn two_misses_in_a_row_mark_a_seat_away_and_it_is_played_after_a_second_and_a_half() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    anna_goes_away(&mut guests).await;
    let (view, table) = look(&mut guests[1]).await;
    assert_eq!((view.turn, view.active), (4, 0));
    assert_eq!(away(&table), [true, false]);
    assert_eq!(table.deadline, None, "nobody waits for a clock here");
    sleep(just_before(Duration::from_millis(1500))).await;
    assert_eq!(guests[1].heard(), []);
    sleep(MOMENT * 2).await;
    let heard = guests[1].heard();
    assert!(!views(&heard).is_empty(), "the server has moved for Anna");
    assert_ne!(views(&heard)[0].0.happened, []);
}

#[tokio::test(start_paused = true)]
async fn im_back_ends_being_away_and_brings_a_whole_minute() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    anna_goes_away(&mut guests).await;
    sleep(secs(1)).await;
    let heard = guests[0].say(|id| ClientFrame::Back { id }).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    let (view, table) = last_view(&heard);
    assert_eq!(view.happened, [], "no move did this");
    assert_eq!(away(&table), [false, false]);
    assert_eq!(clock(&table), Some((60_000, 60_000)));
    assert_eq!(away(&last_view(&guests[1].heard()).1), [false, false]);
    sleep(secs(59)).await;
    assert_eq!(guests[1].heard(), [], "it is Anna's turn again");

    // When you are not away it is `ok` and nothing else, also for the others.
    let heard = guests[0].say(|id| ClientFrame::Back { id }).await;
    assert_eq!(kinds(&heard), ["ok"]);
    assert_eq!(guests[1].heard(), []);

    // One more miss is the first in a row again.
    sleep(secs(1) + MOMENT).await;
    assert_eq!(away(&last_view(&guests[1].heard()).1), [false, false]);
}

#[tokio::test(start_paused = true)]
async fn an_accepted_move_ends_being_away_and_a_refused_one_does_not() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    anna_goes_away(&mut guests).await;
    let (view, _) = look(&mut guests[0]).await;
    let heard = guests[0].play(4, Intent::Choose { option: 0 }).await;
    assert_eq!(refusals(&heard), [ErrorCode::IllegalMove]);
    assert_eq!(guests[1].heard(), []);
    assert_eq!(away(&look(&mut guests[0]).await.1), [true, false]);
    let heard = guests[0].play(4, face_down(&view)).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    assert_eq!(away(&last_view(&heard).1), [false, false]);
}

#[tokio::test(start_paused = true)]
async fn a_move_that_comes_after_the_turn_was_played_for_you_is_stale() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (view, _) = look(&mut guests[0]).await;
    let mine = face_down(&view);
    sleep(secs(60) + MOMENT).await;
    clear(&mut guests);
    let heard = guests[0].play(0, mine).await;
    assert_eq!(refusals(&heard), [ErrorCode::Stale]);
    assert_eq!(kinds(&heard), ["err"]);
    assert_eq!(guests[1].heard(), [], "nobody else hears of it");
}

#[tokio::test(start_paused = true)]
async fn a_solo_game_has_no_clock_and_bots_take_their_time() {
    let (hall, _) = quiet_house();
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let heard = anna
        .say(|id| ClientFrame::Solo {
            id,
            bots: 1,
            level: Level::Hard,
            extra: false,
        })
        .await;
    let (view, table) = last_view(&heard);
    assert_eq!((view.you, view.active), (0, 0));
    assert_eq!(
        (table.solo, table.code.clone(), table.deadline),
        (true, None, None)
    );
    sleep(secs(3600)).await;
    assert!(anna.heard().is_empty(), "it is still Anna's turn");

    let heard = anna.play(0, face_down(&view)).await;
    let (view, table) = last_view(&heard);
    assert_eq!((view.turn, view.active), (1, 1));
    assert_eq!(table.deadline, None, "a bot is about to move");
    sleep(just_before(Duration::from_millis(800))).await;
    assert!(anna.heard().is_empty(), "a bot takes at least 0.8 s");
    sleep(Duration::from_millis(700) + MOMENT * 2).await;
    let heard = anna.heard();
    assert!(!views(&heard).is_empty(), "and at most 1.5 s");
}

// ---------------------------------------------------------------- nobody there

#[tokio::test(start_paused = true)]
async fn an_online_game_without_anybody_for_ten_minutes_ends_without_a_result() {
    let (hall, endings) = quiet_house();
    let names = ["Anna", "Ben", "Cleo", "Dora", "Emil"];
    let mut guests = playing(&hall, &names).await;
    sleep(secs(30)).await;
    for guest in &guests {
        guest.drop_line();
    }
    // Ten minutes are ten turns for five people who all let their first two pass.
    sleep(just_before(secs(600))).await;
    assert_eq!(*endings.lock().expect("lock"), []);
    sleep(MOMENT * 2).await;
    assert_eq!(*endings.lock().expect("lock"), [Ending::NoResult]);
    assert_eq!(hall.left_behind(), (0, 0, 0));

    // A page that comes back is told that its table is gone, and can sit down again.
    let (mut anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    assert_eq!(last_home(&heard).running, None);
    guests.clear();
    let heard = anna
        .say(|id| ClientFrame::Open {
            id,
            seats: 2,
            open: false,
            extra: false,
        })
        .await;
    assert_eq!(kinds(&heard), ["ok", "lobby"]);
}

#[tokio::test(start_paused = true)]
async fn somebody_who_comes_back_in_time_finds_the_same_game() {
    let (hall, endings) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (before, _) = look(&mut guests[0]).await;
    let (mine, _) = last_view(&guests[0].play(0, face_down(&before)).await);
    for guest in &guests {
        guest.drop_line();
    }
    sleep(secs(50)).await;
    let (mut anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    let running = Running {
        solo: false,
        turn: 2,
        bots: 0,
        people: 2,
    };
    assert_eq!(last_home(&heard).running, Some(running));
    let (after, table) = last_view(&heard);
    assert_eq!(after.happened, [], "no move is behind this view");
    assert_eq!(after.seats, mine.seats);
    assert_eq!(clock(&table), Some((10_000, 60_000)), "the clock ran on");
    // With her there the ten minutes don't count. Ben is away, and she plays on.
    loop {
        let (view, _) = look(&mut anna).await;
        if view.phase == Phase::Over {
            break;
        }
        if view.active == 0 {
            anna.play(view.turn, face_down(&view)).await;
        }
        sleep(secs(20)).await;
    }
    let counted = vec![true, false];
    assert_eq!(
        *endings.lock().expect("lock"),
        [Ending::Finished { counted }]
    );
}

#[tokio::test(start_paused = true)]
async fn a_solo_game_without_anybody_for_ten_minutes_is_put_away() {
    let (hall, endings) = quiet_house();
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    anna.say(|id| ClientFrame::Solo {
        id,
        bots: 4,
        level: Level::Easy,
        extra: false,
    })
    .await;
    anna.drop_line();
    sleep(secs(500)).await;
    // Ten minutes in a row: whoever looks in has all of them again.
    let (anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    sleep(secs(3600)).await;
    anna.drop_line();
    sleep(just_before(secs(600))).await;
    assert_eq!(*endings.lock().expect("lock"), []);
    sleep(MOMENT * 2).await;
    assert_eq!(*endings.lock().expect("lock"), [Ending::PutAway]);
    assert_eq!(hall.left_behind(), (0, 0, 0));
}

#[tokio::test(start_paused = true)]
async fn an_empty_waiting_room_disappears_and_a_guest_who_was_away_is_told() {
    let (hall, endings) = quiet_house();
    let guests = waiting(&hall, &["Anna", "Ben"]).await;
    assert_eq!(hall.tables().len(), 1);
    for guest in &guests {
        guest.drop_line();
    }
    sleep(secs(600) + MOMENT).await;
    assert_eq!(hall.tables(), []);
    assert_eq!(hall.left_behind(), (0, 0, 0));
    assert_eq!(*endings.lock().expect("lock"), [], "no game was played");
    let (_, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
}

/// Who sits in this waiting room, as a frame that has just arrived says.
fn seated(frames: &[ServerFrame]) -> Vec<(String, bool)> {
    let members = last_lobby(frames).members;
    let seated = members.into_iter();
    seated.map(|member| (member.name, member.ready)).collect()
}

fn who(name: &str, ready: bool) -> (String, bool) {
    (name.to_owned(), ready)
}

#[tokio::test(start_paused = true)]
async fn a_lost_guest_gives_up_the_seat_after_two_minutes_and_the_others_can_start() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben", "Cleo"]).await;
    clear(&mut guests);
    guests[1].drop_line();
    sleep(just_before(secs(120))).await;
    assert_eq!(guests[0].heard(), []);
    sleep(MOMENT * 2).await;
    for seat in [0, 2] {
        let heard = guests[seat].heard();
        assert_eq!(kinds(&heard), ["lobby"]);
        assert_eq!(seated(&heard), [who("Anna", false), who("Cleo", false)]);
    }

    // Ben is told when he comes back, and can sit down elsewhere.
    let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    let open = |id| ClientFrame::Open {
        id,
        seats: 2,
        open: false,
        extra: false,
    };
    assert_eq!(kinds(&ben.say(open).await), ["ok", "lobby"]);

    // And the others play with a bot in his place.
    guests.remove(1);
    guests[0].say(|id| ClientFrame::AddBot { id }).await;
    start(&mut guests).await;
    let (_, table) = look(&mut guests[1]).await;
    let bots: Vec<bool> = table.players.iter().map(|player| player.bot).collect();
    assert_eq!(bots, [false, false, true]);
}

#[tokio::test(start_paused = true)]
async fn a_guest_who_is_back_in_time_keeps_the_seat_and_every_loss_has_its_own_two_minutes() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    guests[1]
        .say(|id| ClientFrame::Ready { id, ready: true })
        .await;
    clear(&mut guests);
    guests[1].drop_line();
    sleep(secs(119)).await;
    let (ben, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "lobby"]);
    let both = [who("Anna", false), who("Ben", true)];
    assert_eq!(seated(&heard), both);
    sleep(secs(3600)).await;
    assert_eq!(guests[0].heard(), []);

    ben.drop_line();
    sleep(just_before(secs(120))).await;
    assert_eq!(guests[0].heard(), []);
    sleep(MOMENT * 2).await;
    assert_eq!(seated(&guests[0].heard()), [who("Anna", false)]);
}

/// Who the host is, as a frame that has just arrived says.
fn host(frames: &[ServerFrame]) -> String {
    last_lobby(frames).host.0
}

#[tokio::test(start_paused = true)]
async fn a_lost_host_gives_up_the_seat_after_five_minutes_and_the_next_one_can_start() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben", "Cleo"]).await;
    clear(&mut guests);
    guests[0].drop_line();
    sleep(just_before(secs(300))).await;
    assert_eq!(guests[1].heard(), []);
    assert_eq!(hall.tables()[0].host_name, "Anna");
    sleep(MOMENT * 2).await;
    for guest in &mut guests[1..] {
        let heard = guest.heard();
        assert_eq!(kinds(&heard), ["lobby"]);
        assert_eq!(seated(&heard), [who("Ben", false), who("Cleo", false)]);
        assert_eq!(host(&heard), "ben");
    }
    let listed = &hall.tables()[0];
    assert_eq!((&listed.host_name[..], listed.seated), ("Ben", 2));

    // Anna is told when she comes back, as a guest is, and can sit down elsewhere.
    let (mut anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    let open = |id| ClientFrame::Open {
        id,
        seats: 2,
        open: false,
        extra: false,
    };
    assert_eq!(kinds(&anna.say(open).await), ["ok", "lobby"]);

    // Ben does what only a host can.
    guests.remove(0);
    let add = guests[0].say(|id| ClientFrame::AddBot { id }).await;
    assert_eq!(kinds(&add), ["ok", "lobby"]);
    start(&mut guests).await;
    assert_eq!(look(&mut guests[1]).await.1.players.len(), 3);
}

#[tokio::test(start_paused = true)]
async fn a_host_who_is_back_in_time_stays_the_host_and_every_loss_has_its_own_five_minutes() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    clear(&mut guests);
    guests[0].drop_line();
    sleep(secs(299)).await;
    let (anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "lobby"]);
    assert_eq!(host(&heard), "anna");
    sleep(secs(3600)).await;
    assert_eq!(guests[1].heard(), []);

    anna.drop_line();
    sleep(just_before(secs(300))).await;
    assert_eq!(guests[1].heard(), []);
    sleep(MOMENT * 2).await;
    let heard = guests[1].heard();
    assert_eq!(seated(&heard), [who("Ben", false)]);
    assert_eq!(host(&heard), "ben");
}

#[tokio::test(start_paused = true)]
async fn a_host_who_is_gone_for_too_long_is_replaced_by_the_first_one_who_is_there() {
    let (hall, _) = quiet_house();
    let guests = waiting(&hall, &["Anna", "Ben"]).await;
    guests[0].drop_line();
    sleep(secs(299)).await;
    guests[1].drop_line();
    // Seven minutes after Anna. Ben's own two are not over, and what he hears first is true already.
    sleep(secs(119)).await;
    let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "lobby"]);
    assert_eq!(seated(&heard), [who("Ben", false)]);
    assert_eq!(host(&heard), "ben");
    sleep(secs(3600)).await;
    assert_eq!(ben.heard(), []);

    // The same for somebody new. Until then the room is still that of its host.
    ben.drop_line();
    sleep(secs(420)).await;
    assert_eq!(hall.tables()[0].host_name, "Ben");
    let (mut cleo, _) = Guest::arrive(&hall, "Cleo").await;
    let table = hall.tables()[0].id.clone();
    let heard = cleo.say(|id| ClientFrame::JoinOpen { id, table }).await;
    assert_eq!(kinds(&heard), ["ok", "lobby"]);
    assert_eq!(seated(&heard), [who("Cleo", false)]);
    assert_eq!(host(&heard), "cleo");
}

#[tokio::test(start_paused = true)]
async fn a_host_keeps_the_seat_as_long_as_nobody_else_is_there() {
    let (hall, _) = quiet_house();
    let guests = waiting(&hall, &["Anna"]).await;
    guests[0].drop_line();
    sleep(just_before(secs(600))).await;
    let (anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "lobby"]);
    assert_eq!(host(&heard), "anna");
    anna.drop_line();
    sleep(secs(600) + MOMENT).await;
    assert_eq!(hall.left_behind(), (0, 0, 0));
}

#[tokio::test(start_paused = true)]
async fn after_play_again_a_lost_host_is_replaced_too() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    play_out(&mut guests, |_, _| false).await;
    // Anna looks at the result for longer than a host may be gone, and then loses her connection.
    sleep(secs(400)).await;
    guests[1].say(|id| ClientFrame::Again { id }).await;
    clear(&mut guests);
    for (lost, next) in [(0, "ben"), (1, "cleo")] {
        guests[lost].drop_line();
        sleep(just_before(secs(300))).await;
        assert_eq!(guests[2].heard(), []);
        sleep(MOMENT * 2).await;
        let heard = guests[2].heard();
        assert_eq!(kinds(&heard), ["lobby"]);
        assert_eq!(host(&heard), next);
    }
}

#[tokio::test(start_paused = true)]
async fn a_lost_guest_who_becomes_the_host_does_not_hold_the_room() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben", "Cleo"]).await;
    guests[1].drop_line();
    guests[2].drop_line();
    // Nobody else is there, so it is Ben without a connection.
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    sleep(secs(100)).await;
    let (mut cleo, heard) = Guest::arrive(&hall, "Cleo").await;
    assert_eq!(host(&heard), "ben");
    sleep(just_before(secs(200))).await;
    assert_eq!(cleo.heard(), []);
    sleep(MOMENT * 2).await;
    let heard = cleo.heard();
    assert_eq!(seated(&heard), [who("Cleo", false)]);
    assert_eq!(host(&heard), "cleo");
}

#[tokio::test(start_paused = true)]
async fn a_host_who_leaves_hands_over_to_somebody_who_is_there() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben", "Cleo"]).await;
    clear(&mut guests);
    guests[1].drop_line();
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    let heard = guests[2].heard();
    assert_eq!(seated(&heard), [who("Ben", false), who("Cleo", false)]);
    // With Ben as the host the room would wait for him for no reason.
    assert_eq!(host(&heard), "cleo");
    sleep(secs(120) + MOMENT).await;
    assert_eq!(seated(&guests[2].heard()), [who("Cleo", false)]);
}

#[tokio::test(start_paused = true)]
async fn once_the_game_has_begun_a_lost_guest_keeps_the_seat() {
    let (hall, _) = quiet_house();
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    let ready = |id| ClientFrame::Ready { id, ready: true };
    guests[1].say(ready).await;
    guests[1].drop_line();
    sleep(secs(100)).await;
    guests[0].say(ready).await;
    guests[0].say(|id| ClientFrame::Start { id }).await;
    sleep(secs(50)).await;
    let (_, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    assert!(!last_view(&heard).1.players[1].bot);
}

#[tokio::test(start_paused = true)]
async fn a_hello_right_behind_a_leave_finds_no_seat() {
    let (hall, _) = quiet_house();
    let guests = playing(&hall, &["Anna", "Ben"]).await;
    let Visitor { user, line, .. } = &guests[0].visitor;
    // The table hears of both one after the other, and the hall still had a seat for the second.
    let left = hall.order(user, line, MessageId(9), Order::Leave);
    let (_, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    let left = left.expect("she sat there").await;
    assert_eq!(left.expect("an answer"), Ok(()));
}

#[tokio::test(start_paused = true)]
async fn the_list_has_the_hundred_newest_open_tables() {
    let (hall, _) = quiet_house();
    let mut hosts = Vec::new();
    for number in 0..=101 {
        let (mut host, _) = Guest::arrive(&hall, &format!("Host {number}")).await;
        let open = |id| ClientFrame::Open {
            id,
            seats: 2,
            open: true,
            extra: false,
        };
        host.say(open).await;
        hosts.push(host);
    }
    let names = |numbers: std::ops::RangeInclusive<u8>| -> Vec<String> {
        numbers.map(|number| format!("Host {number}")).collect()
    };
    let listed = async |host: &mut Guest| -> Vec<String> {
        let heard = host.say(|id| ClientFrame::Tables { id }).await;
        let [ServerFrame::Tables { tables }, ServerFrame::Ok { .. }] = &heard[..] else {
            panic!("no list: {heard:?}");
        };
        tables.iter().map(|table| table.host_name.clone()).collect()
    };
    // The oldest of them first, as ever.
    assert_eq!(listed(&mut hosts[0]).await, names(2..=101));
    // One that goes makes room for the one before.
    hosts[101].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(listed(&mut hosts[0]).await, names(1..=100));
    // Nobody needs the list to get in.
    let code = last_lobby(&hosts[0].hello().await).code;
    let join = hosts[101].say(|id| ClientFrame::Join { id, code }).await;
    assert_eq!(kinds(&join), ["ok", "lobby"]);
}

// ---------------------------------------------------------------- how well bots play

/// These cards let a hard bot use a key where a normal one takes a card.
const TELLING: &str = "farmer shepherd usurper";

/// What a bot of this level does in seat 1, after seat 0 took the first card face down.
fn second_move(level: BotLevel) -> Intent {
    let mut game = staged(2, "princess judge professor", TELLING, Deck::Village);
    let view = game.view(0, &[]).expect("seat 0");
    game.apply(0, face_down(&view), &mut NoDice)
        .expect("a move");
    let view = game.view(1, &[]).expect("seat 1");
    choose(&view, level, &mut NoDice).expect("a move")
}

/// Whether this view shows that a key was used, and not that a card was taken.
fn shows_a_key(view: &View) -> bool {
    matches!(view.happened.first(), Some(Happening::Key { .. }))
}

#[tokio::test(start_paused = true)]
async fn a_bot_plays_at_the_level_of_the_table_and_a_stand_in_at_normal() {
    assert!(matches!(second_move(BotLevel::Normal), Intent::Take { .. }));
    assert!(matches!(second_move(BotLevel::Hard), Intent::Key { .. }));
    for (level, key) in [(Level::Normal, false), (Level::Hard, true)] {
        let (hall, _) = house("princess judge professor", TELLING, Deck::Village);
        let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
        let solo = |id| ClientFrame::Solo {
            id,
            bots: 1,
            level,
            extra: false,
        };
        let (view, _) = last_view(&anna.say(solo).await);
        anna.play(0, face_down(&view)).await;
        sleep(Duration::from_millis(1500) + MOMENT).await;
        let heard = anna.heard();
        assert_eq!(shows_a_key(views(&heard)[0].0), key, "{level:?}");
    }

    let (hall, _) = house("princess judge professor", TELLING, Deck::Village);
    let mut guests = hard_table(&hall, &["Anna", "Ben"]).await;
    start(&mut guests).await;
    guests[1].say(|id| ClientFrame::Leave { id }).await;
    let (view, _) = look(&mut guests[0]).await;
    guests[0].play(0, face_down(&view)).await;
    sleep(Duration::from_millis(1500) + MOMENT).await;
    let heard = guests[0].heard();
    assert!(!shows_a_key(views(&heard)[0].0), "Ben's stand-in");
}

// ---------------------------------------------------------------- the end of a game

/// Plays the game to its end. A guest who `sits_out` this turn lets the clock run out.
async fn play_out(
    guests: &mut [Guest],
    sits_out: impl Fn(u16, u8) -> bool,
) -> Vec<Vec<ServerFrame>> {
    loop {
        let (view, _) = look(&mut guests[0]).await;
        let active = usize::from(view.active);
        clear(guests);
        if sits_out(view.turn, view.active) {
            sleep(secs(60) + MOMENT).await;
        } else {
            let (view, _) = look(&mut guests[active]).await;
            guests[active].just_play(view.turn, face_down(&view)).await;
        }
        let heard: Vec<_> = guests.iter_mut().map(Guest::heard).collect();
        if last_view(&heard[0]).0.phase == Phase::Over {
            return heard;
        }
    }
}

#[tokio::test(start_paused = true)]
async fn a_finished_game_has_a_result_and_home_follows_the_last_view() {
    let (hall, endings) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let heard = play_out(&mut guests, |_, _| false).await;
    assert_eq!(kinds(&heard[0]), ["view", "home"]);
    assert_eq!(
        kinds(&heard[1]),
        ["ok", "view", "home"],
        "Ben made the last move"
    );
    let (view, table) = last_view(&heard[0]);
    assert!(view.count.is_some());
    assert_eq!(table.deadline, None);
    assert_eq!(last_home(&heard[0]).running, None);
    let counted = vec![true, true];
    assert_eq!(
        *endings.lock().expect("lock"),
        [Ending::Finished { counted }]
    );
}

/// Anna misses her last two turns and Ben makes the last move: the game is over, and she is away.
async fn over_without_anna(guests: &mut [Guest]) {
    let heard = play_out(guests, |turn, seat| seat == 0 && turn >= 14).await;
    let (view, table) = last_view(&heard[0]);
    assert_eq!((view.turn, view.phase), (18, Phase::Over));
    assert_eq!(away(&table), [true, false]);
}

#[tokio::test(start_paused = true)]
async fn im_back_after_the_end_leaves_the_table_as_it_is() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    over_without_anna(&mut guests).await;
    let heard = guests[0].say(|id| ClientFrame::Back { id }).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    assert_eq!(away(&last_view(&heard).1), [false, false]);
    assert_eq!(kinds(&guests[1].heard()), ["view"]);
    for guest in &mut guests {
        assert_eq!(kinds(&guest.hello().await), ["ok", "home", "view"]);
        assert_eq!(guest.closed, None);
    }
}

/// The number of a frame that nobody looks at.
const SOME: MessageId = MessageId(7);

/// Every frame that sits down at a table, this one among them.
fn to_sit_down(table: &TableId, code: &str) -> Vec<ClientFrame> {
    vec![
        ClientFrame::Solo {
            id: SOME,
            bots: 1,
            level: Level::Easy,
            extra: false,
        },
        ClientFrame::Open {
            id: SOME,
            seats: 2,
            open: true,
            extra: false,
        },
        ClientFrame::Join {
            id: SOME,
            code: code.to_owned(),
        },
        ClientFrame::JoinOpen {
            id: SOME,
            table: table.clone(),
        },
    ]
}

/// Every frame that belongs into a waiting room.
fn to_get_ready() -> Vec<ClientFrame> {
    vec![
        ClientFrame::Ready {
            id: SOME,
            ready: true,
        },
        ClientFrame::AddBot { id: SOME },
        ClientFrame::RemoveBot { id: SOME, index: 0 },
        ClientFrame::Bots {
            id: SOME,
            level: Level::Hard,
        },
        ClientFrame::Extra {
            id: SOME,
            extra: true,
        },
        ClientFrame::Start { id: SOME },
    ]
}

/// Every kind of move, in this turn.
fn to_move(turn: u16) -> Vec<ClientFrame> {
    let spot = castle_engine::Spot { row: 0, col: 0 };
    let card = id("farmer");
    let moves = [
        Intent::Key { kind: KeyUse::Move },
        Intent::Take {
            card,
            spot,
            up: true,
        },
        Intent::Take {
            card,
            spot,
            up: false,
        },
        Intent::Choose { option: 0 },
        Intent::Unlock { at: 0, option: 0 },
        Intent::EndTurn,
    ];
    let moves = moves.into_iter();
    moves.map(|intent| frame(SOME, turn, intent)).collect()
}

/// Each of these frames is refused like this, and nothing else comes of it.
async fn all_refused(guest: &mut Guest, frames: Vec<ClientFrame>, code: ErrorCode) {
    for frame in frames {
        let sent = format!("{frame:?}");
        let heard = guest.say(|_| frame).await;
        assert_eq!(kinds(&heard), ["err"], "{sent}");
        assert_eq!(refusals(&heard), [code], "{sent}");
    }
    assert_eq!(guest.closed, None);
}

/// Another tab says hello, and the one before is told.
async fn next_tab(guest: &mut Guest) -> Vec<ServerFrame> {
    let name = guest.visitor.user.name.clone();
    let (next, heard) = Guest::arrive(&guest.hall, &name).await;
    let mut old = std::mem::replace(guest, next);
    assert_eq!(kinds(&old.heard()), ["superseded"]);
    assert_eq!(old.closed, Some(4001));
    heard
}

#[tokio::test(start_paused = true)]
async fn after_the_end_no_frame_writes_anything_or_takes_the_table_away() {
    let memory = Memory::new();
    let hall = quiet_house_with(&memory);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    over_without_anna(&mut guests).await;
    // Whatever is written from here on brings the table down.
    memory.writes(Trouble::Panics);
    let written = memory.tried();
    let (last, table) = look(&mut guests[0]).await;
    let code = table.code.clone().expect("an online table");
    let seen = |heard: &[ServerFrame]| last_view(heard).0 == last;

    for guest in &mut guests {
        all_refused(guest, to_move(18), ErrorCode::IllegalMove).await;
        all_refused(guest, to_move(17), ErrorCode::Stale).await;
        all_refused(guest, to_get_ready(), ErrorCode::GameRunning).await;
        let sit = to_sit_down(&table.id, &code);
        all_refused(guest, sit, ErrorCode::AlreadySeated).await;
        let heard = guest.say(|id| ClientFrame::Tables { id }).await;
        assert_eq!(kinds(&heard), ["tables", "ok"]);
    }
    clear(&mut guests);
    // She was away, and says it twice. Ben never was.
    for expected in [&["ok", "view"][..], &["ok"]] {
        let heard = guests[0].say(|id| ClientFrame::Back { id }).await;
        assert_eq!(kinds(&heard), expected);
    }
    assert_eq!(away(&last_view(&guests[1].heard()).1), [false, false]);
    let heard = guests[1].say(|id| ClientFrame::Back { id }).await;
    assert_eq!(kinds(&heard), ["ok"]);
    let heard = next_tab(&mut guests[0]).await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    assert!(seen(&heard));
    // Nobody else gets in, and that changes nothing either.
    let (mut cleo, _) = Guest::arrive(&hall, "Cleo").await;
    let join = |id| ClientFrame::Join {
        id,
        code: code.clone(),
    };
    assert_eq!(refusals(&cleo.say(join).await), [ErrorCode::LobbyFull]);
    assert!(seen(&guests[0].hello().await));

    let heard = guests[1].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    all_refused(&mut guests[1], to_move(18), ErrorCode::NotSeated).await;
    let (view, table) = last_view(&guests[0].heard());
    assert_eq!((view == last, away(&table)), (true, vec![false, true]));
    let heard = guests[0].say(|id| ClientFrame::Again { id }).await;
    assert_eq!(kinds(&heard), ["ok", "lobby"]);
    assert_eq!(memory.tried(), written);
    assert_eq!(guests[0].closed, None);

    // It is the same table as before, and the next game is written down like the first.
    memory.heal();
    assert_eq!(kinds(&guests[1].say(join).await), ["ok", "lobby"]);
    start(&mut guests).await;
    assert_eq!(memory.outcomes().last(), Some(&Outcome::Running));
}

#[tokio::test(start_paused = true)]
async fn in_a_waiting_room_no_frame_writes_anything_or_takes_the_table_away() {
    let memory = Memory::new();
    let hall = quiet_house_with(&memory);
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    let lobby = last_lobby(&guests[0].hello().await);
    memory.writes(Trouble::Panics);
    for guest in &mut guests {
        all_refused(guest, to_move(0), ErrorCode::NotStarted).await;
        let sit = to_sit_down(&lobby.id, &lobby.code);
        all_refused(guest, sit, ErrorCode::AlreadySeated).await;
        let again = vec![ClientFrame::Again { id: SOME }];
        all_refused(guest, again, ErrorCode::GameRunning).await;
        let heard = guest.say(|id| ClientFrame::Back { id }).await;
        assert_eq!(kinds(&heard), ["ok"]);
        let heard = next_tab(guest).await;
        assert_eq!(kinds(&heard), ["ok", "home", "lobby"]);
        assert_eq!(last_lobby(&heard), lobby);
    }
    let bots = to_get_ready().into_iter();
    let bots = bots.filter(|frame| !matches!(frame, ClientFrame::Ready { .. }));
    all_refused(&mut guests[1], bots.collect(), ErrorCode::NotHost).await;
    let start = vec![ClientFrame::Start { id: SOME }];
    all_refused(&mut guests[0], start, ErrorCode::NotReady).await;
    clear(&mut guests);
    let heard = guests[0].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    assert_eq!(last_lobby(&guests[1].heard()).members.len(), 1);
    assert_eq!(memory.tried(), 0);
}

#[tokio::test(start_paused = true)]
async fn five_cards_taken_by_the_server_leave_no_result_and_four_do() {
    for (missed, counts) in [(4, true), (5, false)] {
        let (hall, endings) = quiet_house();
        let mut guests = playing(&hall, &["Anna", "Ben"]).await;
        // Every other turn of Anna's, so that she is never away.
        let misses =
            move |turn: u16, seat| seat == 0 && turn.is_multiple_of(4) && turn / 4 < missed;
        let heard = play_out(&mut guests, misses).await;
        assert_eq!(away(&last_view(&heard[0]).1), [false, false]);
        let counted = vec![counts, true];
        assert_eq!(
            *endings.lock().expect("lock"),
            [Ending::Finished { counted }]
        );
    }
}

#[tokio::test(start_paused = true)]
async fn cards_taken_after_a_missed_deadline_and_while_away_add_up() {
    for (while_away, counts) in [(2, true), (3, false)] {
        let (hall, endings) = quiet_house();
        let mut guests = playing(&hall, &["Anna", "Ben"]).await;
        // Two turns after a missed deadline, and then these.
        anna_goes_away(&mut guests).await;
        for _ in 0..while_away {
            while look(&mut guests[1]).await.0.active == 0 {
                sleep(Duration::from_millis(1500) + MOMENT).await;
            }
            let (view, table) = look(&mut guests[1]).await;
            assert_eq!(away(&table), [true, false]);
            guests[1].play(view.turn, face_down(&view)).await;
        }
        guests[0].say(|id| ClientFrame::Back { id }).await;
        play_out(&mut guests, |_, _| false).await;
        let counted = vec![counts, true];
        assert_eq!(
            *endings.lock().expect("lock"),
            [Ending::Finished { counted }]
        );
    }
}

/// Places a card of [`ASKING`] face up if there is one, with a key when it lies in the other row.
/// Otherwise any other card goes face down.
fn asks_when_it_can(view: &View, wants: bool) -> Intent {
    let asks = |card| ASKING.split(' ').any(|slug| id(slug) == card);
    let offer = view.mine.offers.iter().find(|offer| asks(offer.card));
    if let Some(offer) = offer.filter(|offer| wants && offer.payable) {
        if !offer.reach && view.key_uses.contains(&KeyUse::Move) {
            return Intent::Key { kind: KeyUse::Move };
        }
        if offer.reach {
            let spot = &offer.spots[0];
            let spot = castle_engine::Spot {
                row: spot.row,
                col: spot.col,
            };
            return Intent::Take {
                card: offer.card,
                spot,
                up: true,
            };
        }
    }
    let Intent::Take { card, spot, up } = face_down(view) else {
        panic!("face_down takes a card");
    };
    let mut reach = view.mine.offers.iter().filter(|offer| offer.reach);
    let other = reach.find(|offer| !asks(offer.card));
    Intent::Take {
        card: other.map_or(card, |offer| offer.card),
        spot,
        up,
    }
}

#[tokio::test(start_paused = true)]
async fn whoever_took_all_nine_cards_keeps_the_result_without_ever_deciding() {
    let (hall, endings) = house("princess judge professor", ASKING, Deck::Village);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let mut missed = 0;
    loop {
        let (view, table) = look(&mut guests[0]).await;
        assert_eq!(
            away(&table),
            [false, false],
            "her own cards are signs of life"
        );
        match (view.phase, view.active) {
            (Phase::Over, _) => break,
            (Phase::Choice, 0) => {
                missed += 1;
                sleep(secs(30) + MOMENT).await;
            }
            (_, seat) => {
                let guest = &mut guests[usize::from(seat)];
                let (view, _) = look(guest).await;
                let intent = asks_when_it_can(&view, seat == 0);
                assert_eq!(refusals(&guest.play(view.turn, intent).await), []);
            }
        }
    }
    assert_eq!(missed, 5);
    let counted = vec![true, true];
    assert_eq!(
        *endings.lock().expect("lock"),
        [Ending::Finished { counted }]
    );
}

#[tokio::test(start_paused = true)]
async fn a_result_goes_only_to_those_who_kept_their_seat() {
    let (hall, endings) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    let mut cleo = guests.pop().expect("Cleo");
    let heard = cleo.say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    let (view, table) = last_view(&guests[0].heard());
    assert_eq!(view.happened, []);
    let bots: Vec<bool> = table.players.iter().map(|player| player.bot).collect();
    assert_eq!(bots, [false, false, true]);
    loop {
        let (view, _) = look(&mut guests[0]).await;
        match view.active {
            _ if view.phase == Phase::Over => break,
            2 => sleep(secs(2)).await,
            seat => {
                let guest = &mut guests[usize::from(seat)];
                let (view, _) = look(guest).await;
                guest.play(view.turn, face_down(&view)).await;
            }
        }
    }
    let counted = vec![true, true, false];
    assert_eq!(
        *endings.lock().expect("lock"),
        [Ending::Finished { counted }]
    );
    assert!(
        cleo.heard().is_empty(),
        "Cleo has nothing to do with it any more"
    );
}

#[tokio::test(start_paused = true)]
async fn the_last_one_to_leave_ends_the_table() {
    let (hall, endings) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(*endings.lock().expect("lock"), []);
    guests[1].say(|id| ClientFrame::Leave { id }).await;
    tokio::task::yield_now().await;
    assert_eq!(*endings.lock().expect("lock"), [Ending::NoResult]);
    for guest in &guests {
        guest.drop_line();
    }
    assert_eq!(hall.left_behind(), (0, 0, 0));
}

#[tokio::test(start_paused = true)]
async fn leaving_a_solo_game_ends_it_without_a_result() {
    let (hall, endings) = quiet_house();
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let solo = |id| ClientFrame::Solo {
        id,
        bots: 2,
        level: Level::Normal,
        extra: false,
    };
    anna.say(solo).await;
    assert_eq!(refusals(&anna.say(solo).await), [ErrorCode::AlreadySeated]);
    let heard = anna.say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    assert_eq!(*endings.lock().expect("lock"), [Ending::NoResult]);
    let heard = anna.say(solo).await;
    assert_eq!(
        kinds(&heard),
        ["ok", "view"],
        "and a new one starts at once"
    );
}

#[tokio::test(start_paused = true)]
async fn play_again_leaves_out_who_is_no_longer_there() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    play_out(&mut guests, |_, _| false).await;
    guests[0].drop_line();
    let heard = guests[1].say(|id| ClientFrame::Again { id }).await;
    assert_eq!(kinds(&heard), ["ok", "lobby"]);
    let lobby = last_lobby(&heard);
    let names: Vec<&str> = lobby.members.iter().map(|who| who.name.as_str()).collect();
    assert_eq!(names, ["Ben", "Cleo"]);
    assert!(lobby.members.iter().all(|member| !member.ready));
    assert_eq!(lobby.host.0, "ben", "somebody who is there is the host");
    let (_, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
}

#[tokio::test(start_paused = true)]
async fn a_solo_game_starts_again_with_the_same_bots() {
    let (hall, _) = quiet_house();
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let heard = anna
        .say(|id| ClientFrame::Solo {
            id,
            bots: 2,
            level: Level::Easy,
            extra: false,
        })
        .await;
    let (_, first) = last_view(&heard);
    let early = anna.say(|id| ClientFrame::Again { id }).await;
    assert_eq!(refusals(&early), [ErrorCode::GameRunning]);
    loop {
        let (view, _) = look(&mut anna).await;
        if view.phase == Phase::Over {
            break;
        }
        if view.active == 0 {
            anna.play(view.turn, face_down(&view)).await;
        }
        sleep(secs(2)).await;
    }
    anna.heard();
    let heard = anna.say(|id| ClientFrame::Again { id }).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    let (view, second) = last_view(&heard);
    assert_eq!((view.turn, view.happened.len()), (0, 0));
    assert_eq!(second, first);
}

/// The cards of a game that nobody has a card of yet.
fn dealt(view: &View) -> usize {
    let rows = [&view.rows.castle, &view.rows.village];
    let cards = rows.map(|row| row.cards.len() + usize::from(row.deck));
    cards.iter().sum()
}

#[tokio::test(start_paused = true)]
async fn a_solo_game_has_the_extra_cards_only_when_it_is_asked_for() {
    for (extra, all) in [(false, 78), (true, 90)] {
        let hall = Hall::new(House::new(Waits::default(), Memory::new()));
        let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
        let solo = |id| ClientFrame::Solo {
            id,
            bots: 1,
            level: Level::Easy,
            extra,
        };
        let (view, _) = last_view(&anna.say(solo).await);
        assert_eq!((view.extra, dealt(&view)), (extra, all));
        loop {
            let (view, _) = look(&mut anna).await;
            if view.phase == Phase::Over {
                break;
            }
            if view.active == 0 {
                anna.play(view.turn, face_down(&view)).await;
            }
            sleep(secs(2)).await;
        }
        let heard = anna.say(|id| ClientFrame::Again { id }).await;
        let (view, _) = last_view(&heard);
        assert_eq!((view.turn, view.extra, dealt(&view)), (0, extra, all));
    }
}

#[tokio::test(start_paused = true)]
async fn the_host_turns_the_extra_cards_on_and_off_in_the_waiting_room() {
    let hall = Hall::new(House::new(Waits::default(), Memory::new()));
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    clear(&mut guests);
    let on = |id| ClientFrame::Extra { id, extra: true };
    let off = |id| ClientFrame::Extra { id, extra: false };
    assert_eq!(refusals(&guests[1].say(on).await), [ErrorCode::NotHost]);
    assert_eq!(guests[0].heard(), [], "nothing has changed");
    for (frame, extra) in [(true, true), (false, false), (true, true)] {
        let heard = if frame {
            guests[0].say(on).await
        } else {
            guests[0].say(off).await
        };
        assert_eq!(kinds(&heard), ["ok", "lobby"]);
        assert_eq!(last_lobby(&heard).extra, extra);
        assert_eq!(last_lobby(&guests[1].heard()).extra, extra, "Ben sees it");
        assert_eq!(hall.tables()[0].extra, extra, "and who looks for a table");
    }
    start(&mut guests).await;
    let (view, _) = look(&mut guests[1]).await;
    assert_eq!((view.extra, dealt(&view)), (true, 90));
    assert_eq!(
        refusals(&guests[0].say(off).await),
        [ErrorCode::GameRunning]
    );

    play_out(&mut guests, |_, _| false).await;
    let heard = guests[1].say(|id| ClientFrame::Again { id }).await;
    assert!(last_lobby(&heard).extra, "the table keeps its settings");
}

// ---------------------------------------------------------------- trouble

#[tokio::test(start_paused = true)]
async fn a_connection_that_was_replaced_does_not_win_the_seat_back() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (mut second, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    let anna = &mut guests[0];
    assert_eq!(kinds(&anna.heard()), ["superseded"]);
    // What it still says before it is closed counts for nothing, another hello included.
    assert_eq!(refusals(&anna.hello().await), [ErrorCode::Forbidden]);
    let (view, _) = look(&mut second).await;
    let take = face_down(&view);
    let heard = anna.play(view.turn, take).await;
    assert_eq!(refusals(&heard), [ErrorCode::Forbidden]);
    // Nor does its end.
    anna.drop_line();
    let heard = second.play(view.turn, take).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
}

#[tokio::test(start_paused = true)]
async fn a_game_that_cannot_be_dealt_leaves_no_table_behind() {
    let deals: [Deal; 2] = [
        Box::new(|_, _, _| Err(CreateError::Cards)),
        Box::new(|_, _, _| panic!("a test lets this table crash")),
    ];
    for deal in deals {
        let mut house = House::new(Waits::default(), Memory::new());
        house.deal = deal;
        let hall = Hall::new(house);
        let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
        let solo = |id| ClientFrame::Solo {
            id,
            bots: 1,
            level: Level::Easy,
            extra: false,
        };
        assert_eq!(refusals(&anna.say(solo).await), [ErrorCode::Internal]);
        sleep(MOMENT).await;
        let (_, tables, codes) = hall.left_behind();
        assert_eq!((tables, codes), (0, 0));
    }
}

#[tokio::test(start_paused = true)]
async fn a_crash_frees_every_seat() {
    let mut house = House::new(Waits::default(), Memory::new());
    house.on_ending = Box::new(|_, _| panic!("a test lets this table crash"));
    let hall = Hall::new(house);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    guests[1].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(hall.tables(), []);
    assert_eq!(guests[0].closed, None, "she had left before");
    assert_eq!(guests[1].closed, Some(1011));
    // Ben's connection is closed, so his page comes back by itself and finds the way home.
    let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    let heard = ben
        .say(|id| ClientFrame::Open {
            id,
            seats: 2,
            open: true,
            extra: false,
        })
        .await;
    assert_eq!(kinds(&heard), ["ok", "lobby"]);
}

#[tokio::test(start_paused = true)]
async fn a_connection_that_does_not_read_is_cut_and_the_game_goes_on() {
    let (hall, _) = quiet_house();
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let mut asleep = guests.remove(0);
    let mut ben = guests.remove(0);
    // Anna's line is nearly full, and she takes nothing off it.
    for _ in 0..QUEUE - 5 {
        asleep
            .visitor
            .line
            .send(&ServerFrame::Ok { re: MessageId(0) });
    }
    assert!(!asleep.is_cut());
    loop {
        let (view, _) = look(&mut ben).await;
        if view.phase == Phase::Over {
            break;
        }
        if view.active == 1 {
            assert_eq!(refusals(&ben.play(view.turn, face_down(&view)).await), []);
        }
        sleep(secs(20)).await;
    }
    assert!(asleep.is_cut(), "her connection is given up");
    asleep.heard();
}

#[tokio::test(start_paused = true)]
async fn every_seat_gets_its_own_view_and_nobody_elses() {
    let hall = Hall::new(House::new(Waits::default(), Memory::new()));
    let names = ["Anna", "Ben", "Cleo"];
    let mut guests = playing(&hall, &names).await;
    loop {
        let (view, _) = look(&mut guests[0]).await;
        if view.phase == Phase::Over {
            break;
        }
        clear(&mut guests);
        let active = usize::from(view.active);
        let (view, _) = look(&mut guests[active]).await;
        guests[active]
            .just_play(view.turn, first_thing(&view))
            .await;
        for (seat, guest) in (0u8..).zip(&mut guests) {
            let heard = guest.heard();
            for (view, _) in views(&heard) {
                assert_eq!(view.you, seat);
                let open = view
                    .choice
                    .as_ref()
                    .map(|choice| (choice.seat, choice.options.is_some()));
                assert!(open.is_none_or(|(chooses, told)| told == (chooses == seat)));
            }
        }
    }
}
