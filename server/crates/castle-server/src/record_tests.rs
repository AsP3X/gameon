//! What a table does when its game can't be written down or read, and how games come back. In tokio's
//! paused time, with a record in memory.

use std::sync::Arc;

use castle_engine::{BotLevel, Deck, Intent, Phase, choose};
use tokio::time::sleep;

use crate::clock::Waits;
use crate::hall::{Hall, House};
use crate::memory::{Memory, Trouble};
use crate::record::{Outcome, StoreError};
use crate::table::Ending;
use crate::testing::{
    ASKING, Endings, Guest, MOMENT, NoDice, anna_goes_away, away, clear, clock, face_down,
    just_before, keep_endings, kinds, laid_out, last_home, last_lobby, last_view, listen_in, look,
    playing, refusals, secs, start, views, waiting,
};
use crate::wire::{ClientFrame, ErrorCode, Level, MessageId};

const QUIET: &str = "farmer shepherd monk";
const FIVE: [&str; 5] = ["Anna", "Ben", "Cleo", "Dora", "Emil"];
/// The database is there again some other time.
const FAILS: Trouble = Trouble::Fails(StoreError::Slow);

/// A server with this record. Every game is dealt with these cards in the Village row, seat 0 first.
fn server(memory: &Arc<Memory>, village: &'static str) -> (Arc<Hall>, Endings) {
    let mut house = House::new(Waits::default(), Arc::<Memory>::clone(memory));
    house.deal = Box::new(move |seats, _, _| {
        let castle = "princess judge professor";
        Ok(laid_out(seats, castle, village, Deck::Village))
    });
    let endings = keep_endings(&mut house);
    (Hall::new(house), endings)
}

/// A server that starts with what the first one has written down by now.
async fn restarted(memory: &Arc<Memory>) -> (Arc<Memory>, Arc<Hall>, Endings) {
    let found = memory.as_found();
    let (hall, endings) = server(&found, QUIET);
    hall.reopen().await.expect("the running games");
    (found, hall, endings)
}

fn endings(endings: &Endings) -> Vec<Ending> {
    endings.lock().expect("lock").clone()
}

/// What is written down of this seat: deadlines missed in a row, cards the server took, and whether
/// the server plays the rest of its turn.
fn missed(memory: &Memory, seat: usize) -> (u64, u64, bool) {
    let seats = serde_json::to_value(memory.seats()).expect("json");
    let number = |name: &str| seats[seat][name].as_u64().expect("a number");
    let covered = seats[seat]["covered"].as_bool().expect("yes or no");
    (number("missedInARow"), number("missedTurns"), covered)
}

const fn solo(id: MessageId) -> ClientFrame {
    ClientFrame::Solo {
        id,
        bots: 1,
        level: Level::Normal,
        extra: false,
    }
}

const fn leave(id: MessageId) -> ClientFrame {
    ClientFrame::Leave { id }
}

// ---------------------------------------------------------------- the server's own moves

#[tokio::test(start_paused = true)]
async fn a_missed_turn_that_is_not_stored_is_played_later_and_counted_once() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let before = memory.tried();
    memory.writes(FAILS);
    sleep(secs(60) + MOMENT).await;
    assert_eq!(memory.tried(), before + 1);
    sleep(secs(29)).await;
    assert_eq!(memory.tried(), before + 6, "every five seconds, not more");
    assert_eq!(guests[1].heard(), [], "nothing has happened");
    assert_eq!(look(&mut guests[1]).await.0.turn, 0);
    assert_eq!(missed(&memory, 0), (0, 0, false));

    memory.heal();
    sleep(secs(5)).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.turn, view.active), (1, 1));
    assert_eq!(away(&table), [false, false], "it was one deadline");
    assert_eq!(missed(&memory, 0), (1, 1, false));
    let (left, length) = clock(&table).expect("Ben's clock");
    assert_eq!((left, length), (60_000, 60_000));
}

#[tokio::test(start_paused = true)]
async fn a_move_of_a_bot_that_is_not_stored_is_made_later() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let (view, _) = last_view(&anna.say(solo).await);
    anna.play(0, face_down(&view)).await;
    let before = memory.tried();
    memory.writes(FAILS);
    sleep(secs(60)).await;
    let tried = memory.tried() - before;
    assert!((11..=12).contains(&tried), "{tried}");
    assert_eq!(anna.heard(), []);
    memory.heal();
    sleep(secs(5)).await;
    let heard = anna.heard();
    assert_eq!(views(&heard)[0].0.turn, 2);
}

#[tokio::test(start_paused = true)]
async fn a_move_for_somebody_away_that_is_not_stored_counts_once() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    anna_goes_away(&mut guests).await;
    assert_eq!(missed(&memory, 0), (2, 2, false));
    memory.writes(FAILS);
    sleep(secs(30)).await;
    assert_eq!(guests[1].heard(), []);
    memory.heal();
    sleep(secs(5)).await;
    assert_eq!(last_view(&guests[1].heard()).0.turn, 5);
    assert_eq!(missed(&memory, 0), (2, 3, false));
}

/// Anna misses her turn. The server takes a card for her that asks for a decision, and that is all
/// that gets stored.
async fn anna_is_covered(memory: &Arc<Memory>) -> Vec<Guest> {
    let (hall, _) = server(memory, ASKING);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (view, _) = look(&mut guests[0]).await;
    let taken = choose(&view, BotLevel::Normal, &mut NoDice);
    assert!(matches!(taken, Ok(Intent::Take { up: true, .. })));
    memory.writes_after(1, FAILS);
    sleep(secs(60) + MOMENT).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.phase, view.turn), (Phase::Choice, 0));
    assert_eq!(clock(&table), None, "she has no second clock");
    assert_eq!(missed(memory, 0), (1, 1, true));
    guests
}

#[tokio::test(start_paused = true)]
async fn the_rest_of_a_missed_turn_is_played_when_it_can_be_stored() {
    let memory = Memory::new();
    let mut guests = anna_is_covered(&memory).await;
    let tried = memory.tried();
    sleep(secs(30)).await;
    assert!(memory.tried() - tried <= 7);
    assert_eq!(guests[1].heard(), []);
    memory.heal();
    sleep(secs(5)).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.phase, view.turn, view.active), (Phase::Turn, 1, 1));
    assert_eq!(away(&table), [false, false]);
    assert_eq!(missed(&memory, 0), (1, 1, false));
}

#[tokio::test(start_paused = true)]
async fn the_rest_of_a_missed_turn_is_played_after_a_restart() {
    let memory = Memory::new();
    anna_is_covered(&memory).await;
    let (found, hall, _) = restarted(&memory).await;
    let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
    let (view, table) = last_view(&heard);
    assert_eq!((view.phase, view.turn), (Phase::Choice, 0));
    assert_eq!(clock(&table), None);
    sleep(secs(2)).await;
    assert_eq!(last_view(&ben.heard()).0.turn, 1);
    assert_eq!(missed(&found, 0), (1, 1, false));
}

#[tokio::test(start_paused = true)]
async fn somebody_can_play_the_rest_of_a_missed_turn_themselves() {
    let memory = Memory::new();
    let mut guests = anna_is_covered(&memory).await;
    memory.heal();
    let heard = guests[0].play(0, Intent::Choose { option: 1 }).await;
    assert_eq!(kinds(&heard)[..2], ["view", "ok"]);
    assert_eq!(last_view(&heard).0.turn, 1);
    assert_eq!(missed(&memory, 0), (0, 1, false));
}

// ---------------------------------------------------------------- an answer that was lost

#[tokio::test(start_paused = true)]
async fn a_table_catches_up_with_a_record_that_is_ahead() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    memory.writes(Trouble::AnswerLost);
    sleep(secs(60) + MOMENT).await;
    assert_eq!(guests[1].heard(), [], "nobody knows that it was stored");
    memory.heal();
    sleep(secs(5)).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!((view.turn, view.active), (1, 1));
    assert_eq!(clock(&table), Some((60_000, 60_000)));
    // Ben has the whole of his minute.
    sleep(secs(55)).await;
    assert_eq!(look(&mut guests[1]).await.0.turn, 1);
    assert_eq!(missed(&memory, 0), (1, 1, false));
    let heard = guests[1].play(1, face_down(&view)).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
}

#[tokio::test(start_paused = true)]
async fn a_table_that_is_behind_overwrites_nothing() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    anna_goes_away(&mut guests).await;
    // The server spends a key for her, and then it takes the card.
    memory.writes_after(1, Trouble::AnswerLost);
    sleep(secs(4)).await;
    assert_eq!(missed(&memory, 0), (2, 3, false));
    memory.heal();
    clear(&mut guests);
    // The table still thinks that the server took two cards for her.
    let back = |id| ClientFrame::Back { id };
    let heard = guests[0].say(back).await;
    assert_eq!(kinds(&heard), ["view", "err"]);
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(last_view(&heard).0.turn, 5);
    assert_eq!(missed(&memory, 0), (2, 3, false));
    assert_eq!(kinds(&guests[0].say(back).await), ["ok", "view"]);
    assert_eq!(missed(&memory, 0), (0, 3, false));
}

#[tokio::test(start_paused = true)]
async fn a_deal_that_was_stored_after_all_is_played() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    memory.writes(Trouble::AnswerLost);
    assert_eq!(kinds(&anna.say(solo).await), ["ok", "view"]);
    memory.heal();
    let (view, _) = look(&mut anna).await;
    let heard = anna.play(0, face_down(&view)).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    assert_eq!(memory.outcomes(), [Outcome::Running]);
}

// ---------------------------------------------------------------- what people ask for

#[tokio::test(start_paused = true)]
async fn a_game_that_cannot_be_stored_does_not_begin() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    for guest in &mut guests {
        guest.say(|id| ClientFrame::Ready { id, ready: true }).await;
    }
    clear(&mut guests);
    memory.writes(FAILS);
    let heard = guests[0].say(|id| ClientFrame::Start { id }).await;
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(kinds(&guests[1].hello().await), ["ok", "home", "lobby"]);

    let (mut cleo, _) = Guest::arrive(&hall, "Cleo").await;
    let heard = cleo.say(solo).await;
    assert_eq!(kinds(&heard), ["err"]);
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(kinds(&cleo.hello().await), ["ok", "home", "no lobby"]);
    memory.heal();
    assert_eq!(kinds(&cleo.say(solo).await), ["ok", "view"]);
    start(&mut guests).await;
    let running = [Outcome::Running, Outcome::Running];
    assert_eq!(memory.outcomes(), running);
}

/// Anna wants to play alone. The deal is stored, but the database is gone before it can say so, and
/// from then on only the record knows of her game.
async fn anna_loses_sight_of_a_game(memory: &Memory, hall: &Arc<Hall>) -> Guest {
    let (mut anna, _) = Guest::arrive(hall, "Anna").await;
    memory.writes(Trouble::AnswerLost);
    memory.reads(StoreError::Slow);
    assert_eq!(refusals(&anna.say(solo).await), [ErrorCode::Internal]);
    memory.heal();
    assert_eq!(memory.outcomes(), [Outcome::Running]);
    assert_eq!(anna.closed, None);
    anna
}

/// The connection was closed, and the page makes another one and finds the game.
async fn finds_the_game(mut guest: Guest) {
    guest.heard();
    assert_eq!(guest.closed, Some(1011));
    guest.drop_line();
    let (mut back, heard) = Guest::arrive(&guest.hall, &guest.visitor.user.name).await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    let (view, table) = last_view(&heard);
    assert!(table.solo);
    let heard = back.play(view.turn, face_down(&view)).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
}

#[tokio::test(start_paused = true)]
async fn whoever_sits_at_a_game_that_only_the_record_knows_is_led_to_it() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut anna = anna_loses_sight_of_a_game(&memory, &hall).await;
    let heard = anna.say(solo).await;
    assert_eq!(kinds(&heard), ["err"]);
    assert_eq!(refusals(&heard), [ErrorCode::AlreadySeated]);
    finds_the_game(anna).await;
    assert_eq!(memory.outcomes(), [Outcome::Running]);
}

#[tokio::test(start_paused = true)]
async fn a_guest_with_a_game_that_only_the_record_knows_does_not_hold_up_the_others() {
    for anna_hosts in [false, true] {
        let memory = Memory::new();
        let (hall, _) = server(&memory, QUIET);
        let anna = anna_loses_sight_of_a_game(&memory, &hall).await;
        let (ben, _) = Guest::arrive(&hall, "Ben").await;
        let mut guests = if anna_hosts { [anna, ben] } else { [ben, anna] };
        let open = |id| ClientFrame::Open {
            id,
            seats: 2,
            open: true,
            extra: false,
        };
        let code = last_lobby(&guests[0].say(open).await).code;
        guests[1].say(|id| ClientFrame::Join { id, code }).await;
        for guest in &mut guests {
            guest.say(|id| ClientFrame::Ready { id, ready: true }).await;
        }
        clear(&mut guests);
        let start = |id| ClientFrame::Start { id };
        let mut heard = guests[0].say(start).await;
        let refused = if anna_hosts {
            ErrorCode::AlreadySeated
        } else {
            ErrorCode::NotReady
        };
        assert_eq!(refusals(&heard), [refused]);
        let [host, guest] = guests;
        let (anna, mut ben) = if anna_hosts {
            (host, guest)
        } else {
            (guest, host)
        };
        heard.extend(ben.heard());
        let lobby = last_lobby(&heard);
        assert_eq!((lobby.members.len(), &lobby.host.0[..]), (1, "ben"));
        assert_eq!(ben.closed, None);
        finds_the_game(anna).await;
        // A bot takes the seat, and Ben can play.
        ben.say(|id| ClientFrame::AddBot { id }).await;
        assert_eq!(kinds(&ben.say(start).await), ["ok", "view"]);
        assert_eq!(memory.outcomes(), [Outcome::Running, Outcome::Running]);
    }
}

#[tokio::test(start_paused = true)]
async fn a_lost_deal_of_an_online_table_is_found_once_the_table_no_longer_waits() {
    let begin = |id| ClientFrame::Start { id };
    for starts_again in [false, true] {
        let memory = Memory::new();
        let (hall, _) = server(&memory, QUIET);
        let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
        for guest in &mut guests {
            guest.say(|id| ClientFrame::Ready { id, ready: true }).await;
        }
        memory.writes(Trouble::AnswerLost);
        memory.reads(StoreError::Slow);
        let heard = guests[0].say(begin).await;
        assert_eq!(refusals(&heard), [ErrorCode::Internal]);
        memory.heal();

        // Ben leaves the room that still waits, and wants to play alone.
        let mut ben = guests.pop().expect("Ben");
        ben.say(leave).await;
        assert_eq!(refusals(&ben.say(solo).await), [ErrorCode::AlreadySeated]);
        assert_eq!(ben.closed, Some(1011));
        ben.drop_line();
        let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
        assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);

        let anna = &mut guests[0];
        if starts_again {
            anna.say(|id| ClientFrame::AddBot { id }).await;
            let heard = anna.say(begin).await;
            assert_eq!(refusals(&heard), [ErrorCode::Internal]);
            sleep(MOMENT).await;
            anna.heard();
            assert_eq!(anna.closed, Some(1011));
        } else {
            anna.say(leave).await;
        }
        assert_eq!(kinds(&ben.hello().await), ["ok", "home", "view"]);
        assert_eq!(memory.outcomes(), [Outcome::Running]);
    }
}

#[tokio::test(start_paused = true)]
async fn a_seat_is_kept_when_giving_it_up_cannot_be_stored() {
    let memory = Memory::new();
    let (hall, seen) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    memory.writes(FAILS);
    let heard = guests[0].say(leave).await;
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(guests[1].heard(), []);
    let (_, table) = look(&mut guests[0]).await;
    assert!(!table.players[0].bot);
    memory.heal();
    let heard = guests[0].say(leave).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    assert!(last_view(&guests[1].heard()).1.players[0].bot);

    // The same for the last one, whose leaving ends the game.
    memory.writes(FAILS);
    assert_eq!(refusals(&guests[1].say(leave).await), [ErrorCode::Internal]);
    assert_eq!(
        (endings(&seen), memory.outcomes()),
        (vec![], vec![Outcome::Running])
    );
    memory.heal();
    guests[1].say(leave).await;
    assert_eq!(endings(&seen), [Ending::NoResult]);
    assert_eq!(memory.outcomes(), [Outcome::Ended]);
}

#[tokio::test(start_paused = true)]
async fn a_seat_with_nothing_to_store_is_free_without_the_database() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
    clear(&mut guests);
    memory.reads(StoreError::Slow);
    memory.writes(FAILS);
    let heard = guests[0].say(leave).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby"]);
    assert_eq!(last_lobby(&guests[1].heard()).members.len(), 1);
    // She can sit down again at once, and gives up a result just as easily.
    let open = |id| ClientFrame::Open {
        id,
        seats: 2,
        open: false,
        extra: false,
    };
    assert_eq!(kinds(&guests[0].say(open).await), ["ok", "lobby"]);
    memory.heal();
    guests[0].say(leave).await;
    guests[1].say(leave).await;

    let mut guests = playing(&hall, &["Cleo", "Dora"]).await;
    while look(&mut guests[0]).await.0.phase != Phase::Over {
        let active = usize::from(look(&mut guests[0]).await.0.active);
        let (view, _) = look(&mut guests[active]).await;
        guests[active].play(view.turn, face_down(&view)).await;
    }
    clear(&mut guests);
    memory.reads(StoreError::Slow);
    memory.writes(FAILS);
    let heard = guests[0].say(leave).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby"]);
    assert_eq!(away(&last_view(&guests[1].heard()).1), [true, false]);
    assert_eq!(guests[0].closed, None);
}

#[tokio::test(start_paused = true)]
async fn a_result_stays_until_the_next_game_is_stored() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    anna.say(solo).await;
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
    let result = look(&mut anna).await;
    memory.writes(FAILS);
    let heard = anna.say(|id| ClientFrame::Again { id }).await;
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(look(&mut anna).await, result);
    memory.heal();
    let heard = anna.say(|id| ClientFrame::Again { id }).await;
    assert_eq!(last_view(&heard).0.turn, 0);
    assert_eq!(memory.outcomes().len(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_hello_that_cannot_be_answered_closes_the_connection() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let guests = playing(&hall, &["Anna", "Ben"]).await;
    memory.reads(StoreError::Slow);
    // With a seat, and without one.
    for name in ["Anna", "Cleo"] {
        let (guest, heard) = Guest::arrive(&hall, name).await;
        assert_eq!(kinds(&heard), ["err"]);
        assert_eq!(refusals(&heard), [ErrorCode::Internal]);
        assert_eq!(guest.closed, Some(1011));
        guest.drop_line();
    }
    guests[1].drop_line();
    memory.heal();
    let (_, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
}

// ---------------------------------------------------------------- crashes

#[test]
fn a_server_that_is_stopped_reports_no_crash() {
    let (lines, _listening) = listen_in();
    let memory = Memory::new();
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .start_paused(true)
        .build()
        .expect("a runtime");
    // A game, a waiting room, and a table nobody needs any more.
    let _guests = runtime.block_on(async {
        let (hall, _) = server(&memory, QUIET);
        let mut guests = playing(&hall, &["Anna", "Ben"]).await;
        guests.extend(waiting(&hall, &["Cleo", "Dora"]).await);
        let (mut emil, _) = Guest::arrive(&hall, "Emil").await;
        emil.say(solo).await;
        emil.say(leave).await;
        guests
    });
    tracing::info!("the server stops");
    drop(runtime);
    let logged = lines.text();
    assert!(logged.contains("the server stops"), "or nobody listens");
    assert!(!logged.contains("ERROR"), "{logged}");
}

#[tokio::test(start_paused = true)]
async fn each_crash_is_reported_once() {
    let (lines, _listening) = listen_in();
    let crashes = || lines.text().matches("a table has crashed").count();
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let (view, _) = look(&mut guests[0]).await;
    memory.writes(Trouble::Panics);
    guests[0].play(view.turn, face_down(&view)).await;
    sleep(MOMENT).await;
    assert_eq!(crashes(), 1);
    // The next server can't read what it finds.
    let found = memory.as_found();
    found.reads(StoreError::Unreadable);
    let (hall, _) = server(&found, QUIET);
    hall.reopen().await.expect("the running games");
    sleep(MOMENT).await;
    assert_eq!(crashes(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_table_that_crashes_comes_back_once() {
    let memory = Memory::new();
    let (hall, seen) = server(&memory, QUIET);
    let names = ["Anna", "Ben"];
    let mut guests = playing(&hall, &names).await;
    for outcome in [Outcome::Running, Outcome::Ended] {
        let (view, _) = look(&mut guests[0]).await;
        let mover = usize::from(view.active);
        let (view, _) = look(&mut guests[mover]).await;
        let heard = guests[mover].play(view.turn, face_down(&view)).await;
        assert_eq!(kinds(&heard), ["ok", "view"]);
        clear(&mut guests);
        let before = look(&mut guests[1 - mover]).await.0;
        memory.writes(Trouble::Panics);
        let heard = guests[1 - mover]
            .play(before.turn, face_down(&before))
            .await;
        assert_eq!(refusals(&heard), [ErrorCode::Internal]);
        memory.heal();
        sleep(MOMENT).await;
        assert_eq!(memory.outcomes(), std::slice::from_ref(&outcome));
        for (guest, name) in guests.iter_mut().zip(names) {
            guest.heard();
            assert_eq!(guest.closed, Some(1011));
            // Whatever it still sends counts for nothing.
            assert_eq!(refusals(&guest.say(solo).await), [ErrorCode::Forbidden]);
            guest.drop_line();
            let (back, heard) = Guest::arrive(&hall, name).await;
            *guest = back;
            if outcome == Outcome::Ended {
                assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
                assert_eq!(last_home(&heard).running, None);
                assert_eq!(kinds(&guest.say(solo).await), ["ok", "view"]);
            } else {
                assert_eq!(kinds(&heard), ["ok", "home", "view"]);
                let view = last_view(&heard).0;
                assert_eq!((view.turn, &view.seats), (before.turn, &before.seats));
            }
        }
    }
    assert_eq!(endings(&seen), [], "it never ended by the rules");
}

#[tokio::test(start_paused = true)]
async fn crashes_do_not_go_round_in_circles() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let guests = playing(&hall, &["Anna", "Ben"]).await;
    let before = memory.tried();
    memory.writes(Trouble::Panics);
    for guest in &guests {
        guest.drop_line();
    }
    sleep(secs(3600)).await;
    assert_eq!((memory.tried() - before, memory.loaded()), (2, 1));
    assert_eq!(memory.outcomes(), [Outcome::Ended]);
    assert_eq!(hall.left_behind(), (0, 0, 0));
}

#[tokio::test(start_paused = true)]
async fn a_solo_game_that_crashed_waits_for_its_player() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let (view, _) = last_view(&anna.say(solo).await);
    memory.writes(Trouble::Panics);
    anna.play(0, face_down(&view)).await;
    memory.heal();
    sleep(secs(1)).await;
    anna.drop_line();
    assert_eq!(hall.left_behind(), (0, 0, 0));
    let (_, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    assert_eq!(last_view(&heard).0.seats, view.seats);
}

// ---------------------------------------------------------------- after a restart

#[tokio::test(start_paused = true)]
async fn a_record_that_cannot_be_read_ends_its_game() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let _guests = playing(&hall, &["Anna", "Ben"]).await;
    let found = memory.as_found();
    found.reads(StoreError::Unreadable);
    let (hall, _) = server(&found, QUIET);
    hall.reopen().await.expect("the running games");
    sleep(secs(3600)).await;
    assert_eq!(
        (found.loaded(), found.outcomes()),
        (2, vec![Outcome::Ended])
    );
    found.heal();
    let (_, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
}

#[tokio::test(start_paused = true)]
async fn a_game_is_read_again_when_the_database_did_not_answer() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let before = look(&mut guests[0]).await;
    let found = memory.as_found();
    found.reads(StoreError::Slow);
    let (hall, _) = server(&found, QUIET);
    hall.reopen().await.expect("the running games");
    let healed = async {
        sleep(secs(12)).await;
        found.heal();
    };
    let ((_, heard), ()) = tokio::join!(Guest::arrive(&hall, "Anna"), healed);
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    assert_eq!(last_view(&heard).0, before.0);
    assert_eq!(found.loaded(), 4);
    assert_eq!(found.outcomes(), [Outcome::Running], "that was no failure");
}

#[tokio::test(start_paused = true)]
async fn nobody_for_ten_minutes_after_a_restart_ends_an_online_game() {
    let memory = Memory::new();
    let (hall, _) = server(&memory, QUIET);
    let guests = playing(&hall, &FIVE).await;
    let (mut finn, _) = Guest::arrive(&hall, "Finn").await;
    finn.say(solo).await;
    for guest in &guests {
        guest.drop_line();
    }
    sleep(secs(30)).await;

    let (found, hall, seen) = restarted(&memory).await;
    sleep(just_before(secs(600))).await;
    assert_eq!(found.outcomes(), [Outcome::Running, Outcome::Running]);
    sleep(MOMENT * 2).await;
    assert_eq!(found.outcomes(), [Outcome::Ended, Outcome::Running]);
    assert_eq!(endings(&seen), [Ending::NoResult]);
    assert_eq!(hall.left_behind(), (0, 0, 0));
    // The solo game has nobody waiting for it, and is there when Finn says hello.
    let (_, heard) = Guest::arrive(&hall, "Finn").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
}

#[tokio::test(start_paused = true)]
async fn a_game_that_is_left_ends_once_that_can_be_stored() {
    let memory = Memory::new();
    let (hall, seen) = server(&memory, QUIET);
    let guests = playing(&hall, &FIVE).await;
    for guest in &guests {
        guest.drop_line();
    }
    sleep(just_before(secs(600))).await;
    let before = memory.tried();
    memory.writes(FAILS);
    sleep(secs(12)).await;
    assert_eq!(
        (endings(&seen), memory.outcomes()),
        (vec![], vec![Outcome::Running])
    );
    assert!(memory.tried() - before <= 6);
    memory.heal();
    sleep(secs(5)).await;
    assert_eq!(endings(&seen), [Ending::NoResult]);
    assert_eq!(memory.outcomes(), [Outcome::Ended]);
    assert_eq!(hall.left_behind(), (0, 0, 0));
}
