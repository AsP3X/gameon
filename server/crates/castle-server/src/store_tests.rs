//! The record in a real database, a fresh one for each test. A restart is a second hall over the
//! same database; the first one is left waiting for somebody who has all the time in the world.

use std::cell::Cell;
use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use castle_engine::{Deck, Game, Intent, Phase, Step, View};
use sqlx::{ConnectOptions as _, PgPool};
use tokio::time::{Instant, sleep};

use crate::clock::Waits;
use crate::door::App;
use crate::hall::{Hall, House, User};
use crate::play::{Deal, Play};
use crate::record::{Keeper as _, StoreError};
use crate::room::{Plan, Room};
use crate::store::{MIGRATIONS, Store};
use crate::testing::{
    ASKING, Guest, away, clear, clock, face_down, first_thing, kinds, laid_out, last_home,
    last_lobby, last_view, look, refusals, start, waiting, waiting_with,
};
use crate::wire::{
    ClientFrame, ErrorCode, Home, Level, Record, Running, ServerFrame, TableId, TableInfo, UserId,
};

/// People have all the time in the world, and bots take none.
fn unhurried() -> Waits {
    Waits {
        turn: Duration::from_secs(600),
        away: Duration::from_secs(600),
        bot: (Duration::from_millis(1), Duration::from_millis(2)),
        ..Waits::default()
    }
}

fn house(pool: &PgPool, waits: Waits) -> House {
    House::new(waits, Arc::new(Store::new(pool.clone())))
}

/// A server that starts with what the database holds.
async fn started(house: House) -> Arc<Hall> {
    let hall = Hall::new(house);
    hall.reopen().await.expect("the running games");
    hall
}

async fn sign_up(pool: &PgPool, names: &[&str]) {
    for name in names {
        sqlx::query("INSERT INTO users (id, name, color, guest) VALUES ($1, $2, 'red', TRUE)")
            .bind(name.to_lowercase())
            .bind(name)
            .execute(pool)
            .await
            .expect("a user");
    }
}

/// A server on which these people have signed up.
async fn opened(pool: &PgPool, names: &[&str]) -> Arc<Hall> {
    sign_up(pool, names).await;
    started(house(pool, unhurried())).await
}

fn id(name: &str) -> UserId {
    UserId(name.to_lowercase())
}

async fn count(pool: &PgPool, query: &'static str) -> i64 {
    let count = sqlx::query_scalar(query).fetch_one(pool).await;
    count.expect("a number")
}

/// How every game stands, the oldest first.
async fn outcomes(pool: &PgPool) -> Vec<String> {
    let query = "SELECT outcome FROM castle_games ORDER BY started_at";
    let outcomes = sqlx::query_scalar(query).fetch_all(pool).await;
    outcomes.expect("the games")
}

/// The steps of the only game there is, as they are stored.
async fn log(pool: &PgPool) -> Vec<String> {
    let rows: Vec<(i32, String)> = sqlx::query_as("SELECT seq, body FROM castle_log ORDER BY seq")
        .fetch_all(pool)
        .await
        .expect("the log");
    for (nth, (seq, _)) in (0..).zip(&rows) {
        assert_eq!(*seq, nth, "no step is missing");
    }
    rows.into_iter().map(|(_, body)| body).collect()
}

/// Seat, user, total, place, gold and whether it counts, of the only finished game there is.
type ResultRow = (i32, Option<String>, i32, i32, i32, bool);

async fn results(pool: &PgPool) -> Vec<ResultRow> {
    let query = "SELECT seat, user_id, total, place, gold, counted FROM castle_results \
                 ORDER BY seat";
    let results = sqlx::query_as(query).fetch_all(pool).await;
    results.expect("the results")
}

/// From now on no step can be written, and the database complains about the whole row.
async fn refuse_steps(pool: &PgPool) {
    sqlx::query("ALTER TABLE castle_log ADD CONSTRAINT refused CHECK (false) NOT VALID")
        .execute(pool)
        .await
        .expect("a table that takes nothing");
}

async fn take_steps(pool: &PgPool) {
    sqlx::query("ALTER TABLE castle_log DROP CONSTRAINT refused")
        .execute(pool)
        .await
        .expect("a table that takes steps");
}

/// The people in the first seats play like this until one of them is to move and `stop` says so, or
/// the game is over.
async fn play_until(
    guests: &mut [Guest],
    policy: impl Fn(&View) -> Intent,
    stop: impl Fn(&View) -> bool,
) {
    loop {
        let (view, _) = look(&mut guests[0]).await;
        let Some(guest) = guests.get_mut(usize::from(view.active)) else {
            if view.phase == Phase::Over {
                return;
            }
            sleep(Duration::from_millis(1)).await;
            continue;
        };
        if view.phase == Phase::Over || stop(&view) {
            return;
        }
        let (view, _) = look(guest).await;
        guest.just_play(view.turn, policy(&view)).await;
        assert_eq!(refusals(&guest.heard()), []);
    }
}

/// What does not change by itself: everything but the time that is left.
fn standing(seen: (View, TableInfo)) -> (View, TableInfo, Option<u32>) {
    let (view, mut table) = seen;
    let length = table.deadline.take().map(|deadline| deadline.length_ms);
    (view, table, length)
}

async fn all_standing(guests: &mut [Guest]) -> Vec<(View, TableInfo, Option<u32>)> {
    let mut all = Vec::new();
    for guest in guests {
        all.push(standing(look(guest).await));
    }
    all
}

/// These people connect to another server.
async fn come_back(hall: &Arc<Hall>, names: &[&str]) -> Vec<Guest> {
    let mut guests = Vec::new();
    for name in names {
        let (guest, heard) = Guest::arrive(hall, name).await;
        assert_eq!(kinds(&heard), ["ok", "home", "view"], "{name}");
        guests.push(guest);
    }
    guests
}

const fn solo(bots: u8) -> impl Fn(crate::wire::MessageId) -> ClientFrame + Copy {
    move |id| ClientFrame::Solo {
        id,
        bots,
        level: Level::Hard,
    }
}

// ---------------------------------------------------------------- what is stored

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_finished_game_can_be_replayed_from_the_record(pool: PgPool) {
    let names = ["Anna", "Ben", "Cleo"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting_with(&hall, &names, 2).await;
    start(&mut guests).await;
    play_until(&mut guests, first_thing, |_| false).await;
    let (last, _) = look(&mut guests[0]).await;
    let count = last.count.expect("the count");

    let steps: Vec<Step> = log(&pool)
        .await
        .iter()
        .map(|body| serde_json::from_str(body).expect("a step"))
        .collect();
    assert!(matches!(steps.first(), Some(Step::Deal { seats: 5, .. })));
    let game = Game::replay(&steps).expect("a whole game");
    assert_eq!(game.phase(), Phase::Over);
    for seat in 0..5 {
        let view = game.view(seat, &[]).expect("a seat");
        assert_eq!(view.count.as_ref(), Some(&count));
        assert_eq!(view.seats, last.seats);
    }

    // And the result says the same.
    let expected: Vec<ResultRow> = (0..)
        .zip(&count.castles)
        .map(|(seat, castle)| {
            let user = names.get(usize::try_from(seat).expect("small"));
            (
                seat,
                user.map(|name| name.to_lowercase()),
                castle.total,
                castle.place.into(),
                castle.gold.into(),
                user.is_some(),
            )
        })
        .collect();
    assert_eq!(results(&pool).await, expected);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn the_result_is_written_once_and_whole(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    play_until(&mut guests, face_down, |view| view.turn == 17).await;
    let before = log(&pool).await;
    let (view, _) = look(&mut guests[0]).await;
    let last = usize::from(view.active);
    let (view, _) = look(&mut guests[last]).await;

    // The same move once more, as a second writer would have it.
    let store = Store::new(pool.clone());
    let place = Store::place(&store, &id("Anna")).await.expect("a read");
    let place = place.expect("her game");
    let saved = Store::load(&store, &place.game).await.expect("a read");
    let saved = saved.expect("a running game");
    let (room, mut play) = Play::restore(&saved, unhurried()).expect("a whole game");
    let change = play
        .person_moves(&id(names[last]), 17, face_down(&view))
        .unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let entry = play.entry(&room, &change);

    // Without its result, the last move isn't there either.
    sqlx::query("ALTER TABLE castle_results RENAME TO elsewhere")
        .execute(&pool)
        .await
        .expect("no place for results");
    let heard = guests[last].play(17, face_down(&view)).await;
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(log(&pool).await, before);
    assert_eq!(outcomes(&pool).await, ["running"]);
    sqlx::query("ALTER TABLE elsewhere RENAME TO castle_results")
        .execute(&pool)
        .await
        .expect("a place for results");

    let heard = guests[last].play(17, face_down(&view)).await;
    assert_eq!(kinds(&heard), ["ok", "view", "home"]);
    let whole = (log(&pool).await, results(&pool).await);
    assert_eq!((whole.0.len(), whole.1.len()), (before.len() + 1, 2));
    assert_eq!(outcomes(&pool).await, ["finished"]);
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_seated").await, 0);

    assert_eq!(Store::write(&store, &entry).await, Err(StoreError::Behind));
    assert_eq!((log(&pool).await, results(&pool).await), whole);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_failed_write_refuses_the_move_and_keeps_the_table(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    play_until(&mut guests, face_down, |view| view.turn == 3).await;
    let before = all_standing(&mut guests).await;
    let stored = log(&pool).await;
    let mover = usize::from(before[0].0.active);
    let take = face_down(&before[mover].0);

    refuse_steps(&pool).await;
    let heard = guests[mover].play(3, take).await;
    assert_eq!(kinds(&heard), ["err"]);
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    assert_eq!(guests[1 - mover].heard(), [], "nobody is sent the new view");
    assert_eq!(all_standing(&mut guests).await, before);
    assert_eq!(log(&pool).await, stored);

    take_steps(&pool).await;
    let heard = guests[mover].play(3, take).await;
    assert_eq!(kinds(&heard), ["ok", "view"]);
    assert_eq!(last_view(&guests[1 - mover].heard()).0.turn, 4);
    assert_eq!(log(&pool).await.len(), stored.len() + 1);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn one_account_has_one_seat_in_the_database_too(pool: PgPool) {
    sign_up(&pool, &["Anna", "Ben", "Cleo"]).await;
    let store = Store::new(pool.clone());
    let deal: Deal = Box::new(Game::new);
    let entry = |table: &str, people: [&str; 2]| {
        let plan = Plan::Online {
            seats: 2,
            open: true,
        };
        let code = Some(table.to_uppercase());
        let mut room = Room::new(TableId(table.to_owned()), code, id(people[0]), plan);
        for name in people {
            let user = User {
                id: id(name),
                name: name.to_owned(),
            };
            room.sit(&user).expect("a free seat");
        }
        let (play, first) = Play::new(&room, unhurried(), &deal).expect("a deal");
        play.entry(&room, &first)
    };
    let first = entry("one", ["Anna", "Ben"]);
    assert_eq!(Store::write(&store, &first).await, Ok(()));
    // Ben can't be at a second one, and then Cleo isn't either: nothing of it is stored.
    let second = entry("two", ["Cleo", "Ben"]);
    assert_eq!(Store::write(&store, &second).await, Err(StoreError::Seated));
    assert_eq!(outcomes(&pool).await, ["running"]);
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_seated").await, 2);
    assert_eq!(Store::place(&store, &id("Cleo")).await, Ok(None));
    // Nor does a table play two games at once.
    let again = entry("one", ["Cleo", "Cleo"]);
    assert_eq!(Store::write(&store, &again).await, Err(StoreError::Behind));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn an_account_stays_as_long_as_the_record_names_it(pool: PgPool) {
    let hall = opened(&pool, &["Anna"]).await;
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    anna.say(solo(1)).await;
    let delete = "DELETE FROM users WHERE id = 'anna'";
    let refused = sqlx::query(delete).execute(&pool).await;
    assert!(refused.is_err(), "she sits at a running game");
    let mut anna = [anna];
    play_until(&mut anna, face_down, |_| false).await;
    let refused = sqlx::query(delete).execute(&pool).await;
    assert!(refused.is_err(), "she has a result");
    // The result of an account that is no more can stay without its name.
    sqlx::query("UPDATE castle_results SET user_id = NULL WHERE user_id = 'anna'")
        .execute(&pool)
        .await
        .expect("a result without a name");
    let gone = sqlx::query(delete).execute(&pool).await;
    assert_eq!(gone.expect("nothing names her").rows_affected(), 1);
}

// ---------------------------------------------------------------- after a restart

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_running_game_survives_a_restart(pool: PgPool) {
    let names = ["Anna", "Ben", "Cleo"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting_with(&hall, &names, 2).await;
    let level = |id| ClientFrame::Bots {
        id,
        level: Level::Hard,
    };
    guests[0].say(level).await;
    start(&mut guests).await;
    play_until(&mut guests, first_thing, |view| view.turn > 20).await;
    let before = all_standing(&mut guests).await;
    assert!(before[0].0.turn > 20 && before[0].0.phase != Phase::Over);

    let hall = started(house(&pool, unhurried())).await;
    let mut guests = come_back(&hall, &names).await;
    assert_eq!(all_standing(&mut guests).await, before);

    // It goes on to its end, and then the same people sit in the same waiting room.
    play_until(&mut guests, first_thing, |_| false).await;
    assert_eq!(outcomes(&pool).await, ["finished"]);
    let heard = guests[1].say(|id| ClientFrame::Again { id }).await;
    let lobby = last_lobby(&heard);
    assert_eq!(Some(&lobby.code), before[0].1.code.as_ref());
    assert_eq!(lobby.id, before[0].1.id);
    assert_eq!((lobby.host, lobby.seats), (id("Anna"), 5));
    assert_eq!((lobby.open, lobby.level), (true, Level::Hard));
    let bots: Vec<bool> = lobby.members.iter().map(|member| member.bot).collect();
    assert_eq!(bots, [false, false, false, true, true]);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_restart_during_a_choice_brings_the_same_options_back(pool: PgPool) {
    let names = ["Anna", "Ben"];
    sign_up(&pool, &names).await;
    let mut first = house(&pool, unhurried());
    first.deal = Box::new(|seats, _| {
        let castle = "princess judge professor";
        Ok(laid_out(seats, castle, ASKING, Deck::Village))
    });
    let hall = started(first).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    let (view, _) = look(&mut guests[0]).await;
    let (view, _) = last_view(&guests[0].play(0, first_thing(&view)).await);
    assert_eq!((view.phase, view.active), (Phase::Choice, 0));
    let options = view.choice.as_ref().and_then(|it| it.options.clone());
    assert!(options.expect("her options").len() > 1);
    sleep(Duration::from_millis(400)).await;
    let (left, _) = clock(&look(&mut guests[0]).await.1).expect("her clock");
    assert!(left <= 29_600, "{left}");
    let before = all_standing(&mut guests).await;

    let restart = Instant::now();
    let hall = started(house(&pool, unhurried())).await;
    let mut guests = come_back(&hall, &names).await;
    let (left, length) = clock(&look(&mut guests[0]).await.1).expect("her clock");
    assert_eq!(length, 30_000);
    // However long that took, nothing else is gone of the 30 seconds, and above all not the 400
    // milliseconds from before. A few may be lost in rounding.
    let gone = u64::try_from(restart.elapsed().as_millis()).expect("small");
    assert!(
        left + gone > 29_900,
        "{left} are left {gone} after the restart"
    );
    assert_eq!(all_standing(&mut guests).await, before);

    let heard = guests[0].play(0, Intent::Choose { option: 1 }).await;
    let (view, _) = last_view(&heard);
    assert_eq!((view.phase, view.turn, view.active), (Phase::Turn, 1, 1));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_waiting_room_is_gone_after_a_restart(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let _guests = waiting(&hall, &names).await;
    let hall = started(house(&pool, unhurried())).await;
    for name in names {
        let (mut guest, heard) = Guest::arrive(&hall, name).await;
        assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
        assert_eq!(kinds(&guest.say(solo(1)).await), ["ok", "view"]);
    }
}

/// Anna lets two turns pass and is away, and the server plays `more` turns for her after that. It is
/// Ben's turn then.
async fn anna_misses(guests: &mut [Guest], more: u16) {
    loop {
        let (view, table) = look(&mut guests[1]).await;
        let taken = view.seats[0].castle.len();
        if view.active == 1 && taken == usize::from(2 + more) {
            assert!(away(&table)[0]);
            return;
        }
        if view.active == 1 {
            guests[1].play(view.turn, face_down(&view)).await;
        } else {
            sleep(Duration::from_millis(5)).await;
        }
    }
}

/// Turns are short, but long enough for those who want to play.
fn impatient() -> Waits {
    Waits {
        turn: Duration::from_secs(1),
        away: Duration::from_millis(1),
        ..unhurried()
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn five_missed_turns_leave_no_result_and_four_do(pool: PgPool) {
    sign_up(&pool, &["Anna", "Ben"]).await;
    for (more, counts) in [(2, true), (3, false)] {
        let hall = started(house(&pool, impatient())).await;
        let mut guests = waiting(&hall, &["Anna", "Ben"]).await;
        start(&mut guests).await;
        anna_misses(&mut guests, more).await;

        // The count is not lost when the server starts again, nor that she is away.
        let hall = started(house(&pool, unhurried())).await;
        let mut guests = come_back(&hall, &["Anna", "Ben"]).await;
        assert_eq!(away(&look(&mut guests[1]).await.1), [true, false]);
        guests[0].say(|id| ClientFrame::Back { id }).await;
        play_until(&mut guests, face_down, |_| false).await;
        let last: Vec<ResultRow> = results(&pool).await;
        let anna = last.iter().filter(|row| row.0 == 0 && row.5 == counts);
        assert_eq!(anna.count(), 1);
        let home = Store::home(&Store::new(pool.clone()), &id("Anna")).await;
        let games = home.expect("a read").record.map(|record| record.games);
        assert_eq!(games, Some(1), "the second game never counts");
        for guest in &guests {
            guest.drop_line();
        }
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_seat_that_was_given_up_stays_given_up_after_a_restart(pool: PgPool) {
    let names = ["Anna", "Ben", "Cleo"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    // The host leaves while it is Ben's turn, so that the old server has nothing to do.
    play_until(&mut guests, face_down, |view| {
        view.turn > 3 && view.active == 1
    })
    .await;
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    guests.remove(0);
    let before = all_standing(&mut guests).await;
    let bots: Vec<bool> = before[0].1.players.iter().map(|who| who.bot).collect();
    assert_eq!(bots, [true, false, false]);

    let hall = started(house(&pool, unhurried())).await;
    let (mut anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
    assert_eq!(kinds(&anna.say(solo(1)).await), ["ok", "view"]);
    let mut guests = come_back(&hall, &["Ben", "Cleo"]).await;
    assert_eq!(all_standing(&mut guests).await, before);
    let running = Running {
        solo: false,
        turn: 2,
        bots: 1,
        people: 2,
    };
    let home = last_home(&guests[1].hello().await);
    assert_eq!(
        home.running.map(|it| Running { turn: 2, ..it }),
        Some(running)
    );
}

// ---------------------------------------------------------------- the record of a player

/// The home page as the database has it.
async fn home(pool: &PgPool, name: &str) -> Home {
    let store = Store::new(pool.clone());
    Store::home(&store, &id(name)).await.expect("a read")
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn giving_up_leaves_no_result(pool: PgPool) {
    let names = ["Anna", "Ben", "Cleo"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    play_until(&mut guests, face_down, |view| view.turn == 7).await;
    clear(&mut guests);
    let heard = guests[2].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_seated").await, 2);
    guests.pop();
    play_until(&mut guests, face_down, |_| false).await;
    let counted: Vec<bool> = results(&pool).await.iter().map(|row| row.5).collect();
    assert_eq!(counted, [true, true, false]);
    assert_eq!(home(&pool, "Cleo").await.record, None);
    assert!(home(&pool, "Ben").await.record.is_some());

    // When everybody gives up there is no result at all.
    guests[0].say(|id| ClientFrame::Leave { id }).await;
    guests[1].say(|id| ClientFrame::Leave { id }).await;
    let mut guests = Vec::new();
    for name in ["Anna", "Ben"] {
        guests.push(Guest::arrive(&hall, name).await.0);
    }
    let opened = guests[0]
        .say(|id| ClientFrame::Open {
            id,
            seats: 2,
            open: false,
        })
        .await;
    let code = last_lobby(&opened).code;
    guests[1].say(|id| ClientFrame::Join { id, code }).await;
    start(&mut guests).await;
    for guest in &mut guests {
        guest.say(|id| ClientFrame::Leave { id }).await;
    }
    assert_eq!(outcomes(&pool).await, ["finished", "ended"]);
    assert_eq!(results(&pool).await.len(), 3);
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_seated").await, 0);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_solo_game_replaced_by_a_new_one_leaves_no_result(pool: PgPool) {
    let hall = opened(&pool, &["Anna"]).await;
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    anna.say(solo(2)).await;
    let heard = anna.say(solo(2)).await;
    assert_eq!(refusals(&heard), [ErrorCode::AlreadySeated]);
    let mut anna = [anna];
    play_until(&mut anna, face_down, |view| view.turn > 4).await;
    let heard = anna[0].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(last_home(&heard).running, None);
    assert_eq!(kinds(&anna[0].say(solo(3)).await), ["ok", "view"]);
    assert_eq!(outcomes(&pool).await, ["ended", "running"]);
    assert_eq!(results(&pool).await, []);
    let home = home(&pool, "Anna").await;
    assert_eq!(home.record, None);
    assert_eq!(home.running.map(|running| running.bots), Some(3));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn the_record_counts_games_wins_and_the_best_castle(pool: PgPool) {
    sign_up(&pool, &["Anna", "Ben"]).await;
    let nothing = Home {
        record: None,
        running: None,
    };
    assert_eq!(home(&pool, "Anna").await, nothing);
    // Anna's total and place, Ben's, and whether Anna's result counts.
    let games = [
        ((40, 1), (31, 2), true),
        ((52, 1), (52, 1), true),
        ((61, 2), (70, 1), true),
        ((99, 1), (12, 2), false),
    ];
    for (nth, (anna, ben, counted)) in games.into_iter().enumerate() {
        let game = format!("game-{nth}");
        sqlx::query(
            "INSERT INTO castle_games \
             (id, table_id, code, solo, open, host, turn, active, seats, steps, outcome, ended_at) \
             VALUES ($1, 't', 'QK7M2P', FALSE, TRUE, 'anna', 18, 1, '[]', 19, 'finished', now())",
        )
        .bind(&game)
        .execute(&pool)
        .await
        .expect("a game");
        for (seat, user, (total, place), counted) in
            [(0, "anna", anna, counted), (1, "ben", ben, true)]
        {
            sqlx::query("INSERT INTO castle_results VALUES ($1, $2, $3, $4, $5, 0, $6)")
                .bind(&game)
                .bind(seat)
                .bind(user)
                .bind(total)
                .bind(place)
                .bind(counted)
                .execute(&pool)
                .await
                .expect("a result");
        }
    }
    let record = |games, wins, best| Some(Record { games, wins, best });
    assert_eq!(home(&pool, "Anna").await.record, record(3, 2, 61));
    assert_eq!(home(&pool, "Ben").await.record, record(4, 2, 70));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_solo_game_counts_and_the_new_record_follows_the_last_view(pool: PgPool) {
    let hall = opened(&pool, &["Anna"]).await;
    let (mut anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(last_home(&heard).record, None);
    let mut seen = anna.say(solo(1)).await;
    while last_view(&seen).0.phase != Phase::Over {
        let (view, _) = last_view(&seen);
        if view.active == 0 {
            seen = anna.play(view.turn, face_down(&view)).await;
        } else {
            sleep(Duration::from_millis(1)).await;
        }
        seen.extend(anna.heard());
        if kinds(&seen).iter().all(|kind| *kind != "view") {
            seen = vec![look_again(&mut anna).await];
        }
    }
    while !kinds(&seen).contains(&"home") {
        sleep(Duration::from_millis(1)).await;
        seen.extend(anna.heard());
    }
    assert!(
        kinds(&seen).ends_with(&["view", "home"]),
        "{:?}",
        kinds(&seen)
    );
    let count = last_view(&seen).0.count.expect("the count");
    let castle = &count.castles[0];
    let record = Record {
        games: 1,
        wins: u32::from(castle.place == 1),
        best: castle.total,
    };
    let home = last_home(&seen);
    assert_eq!((home.record, home.running), (Some(record), None));
}

/// The view as it is now, as a frame.
async fn look_again(guest: &mut Guest) -> ServerFrame {
    let (view, table) = look(guest).await;
    ServerFrame::View {
        view: Box::new(view),
        table,
    }
}

// ---------------------------------------------------------------- put away, and failures

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_solo_game_that_was_put_away_is_still_on_the_home_page(pool: PgPool) {
    sign_up(&pool, &["Anna"]).await;
    let waits = Waits {
        empty: Duration::from_millis(50),
        ..unhurried()
    };
    let hall = started(house(&pool, waits)).await;
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    anna.say(solo(1)).await;
    let mut anna = [anna];
    play_until(&mut anna, face_down, |view| view.turn >= 6).await;
    let before = all_standing(&mut anna).await;
    anna[0].drop_line();
    while hall.left_behind() != (0, 0, 0) {
        sleep(Duration::from_millis(5)).await;
    }
    assert_eq!(outcomes(&pool).await, ["running"]);
    let running = home(&pool, "Anna").await.running.expect("her game");
    assert_eq!((running.solo, running.bots, running.people), (true, 1, 1));

    let (anna, heard) = Guest::arrive(&hall, "Anna").await;
    assert_eq!(kinds(&heard), ["ok", "home", "view"]);
    assert_eq!(last_home(&heard).running, Some(running));
    assert_eq!(all_standing(&mut [anna]).await, before);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_game_that_fails_twice_is_ended(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    let store = Store::new(pool.clone());
    let place = Store::place(&store, &id("Ben")).await.expect("a read");
    let place = place.expect("his game");
    assert_eq!(Store::online(&store).await, Ok(vec![place.clone()]));
    // A restart is not a failure, however many there are.
    for _ in 0..3 {
        started(house(&pool, unhurried())).await;
    }
    let first = Store::failed(&store, &place.table).await;
    assert_eq!(first, Ok(Some(place.clone())));
    assert_eq!(outcomes(&pool).await, ["running"]);
    assert_eq!(Store::failed(&store, &place.table).await, Ok(None));
    assert_eq!(outcomes(&pool).await, ["ended"]);
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_seated").await, 0);
    assert_eq!(Store::online(&store).await, Ok(vec![]));
    assert!(matches!(Store::load(&store, &place.game).await, Ok(None)));
    // A table without a running game has nothing to end.
    assert_eq!(Store::failed(&store, &place.table).await, Ok(None));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_record_that_makes_no_sense_ends_its_game(pool: PgPool) {
    let first = opened(&pool, &["Anna"]).await;
    let store = Store::new(pool.clone());
    // A step that is none, one that is missing, and no step at all.
    for damage in [
        "UPDATE castle_log SET body = '{\"t\":\"deal\",\"seats\":77}' WHERE seq = 0",
        "DELETE FROM castle_log WHERE seq = 1",
        "DELETE FROM castle_log",
    ] {
        let (mut anna, heard) = Guest::arrive(&first, "Anna").await;
        assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
        let (view, _) = last_view(&anna.say(solo(1)).await);
        let mut anna = [anna];
        play_until(&mut anna, face_down, |now| now.turn > view.turn + 1).await;
        let place = Store::place(&store, &id("Anna")).await.expect("a read");
        let game = place.expect("her game").game;
        sqlx::query(damage).execute(&pool).await.expect("damage");
        let read = Store::load(&store, &game).await;
        assert!(matches!(read, Err(StoreError::Unreadable)), "{damage}");

        // It is tried twice, and then she is free.
        let hall = started(house(&pool, unhurried())).await;
        for _ in 0..2 {
            let hello = Guest::arrive(&hall, "Anna");
            let hello = tokio::time::timeout(Duration::from_secs(5), hello).await;
            let (mut guest, _) = hello.expect("an answer");
            guest.heard();
            assert_eq!(guest.closed, Some(1011));
            guest.drop_line();
        }
        let (guest, heard) = Guest::arrive(&hall, "Anna").await;
        assert_eq!(kinds(&heard), ["ok", "home", "no lobby"]);
        guest.drop_line();
        assert_eq!(
            outcomes(&pool).await.last().map(String::as_str),
            Some("ended")
        );
        // The first server knows nothing of that. Its table finds out with the next move.
        anna[0].say(|id| ClientFrame::Leave { id }).await;
        anna[0].drop_line();
        while first.left_behind() != (0, 0, 0) {
            sleep(Duration::from_millis(5)).await;
        }
        let clean = sqlx::query("DELETE FROM castle_log").execute(&pool);
        clean.await.expect("a clean log");
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_table_that_has_missed_a_move_changes_nothing(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    let store = Store::new(pool.clone());
    let place = Store::place(&store, &id("Ben")).await.expect("a read");
    let game = place.expect("his game").game;
    let saved = Store::load(&store, &game).await.expect("a read");
    let (room, play) = Play::restore(&saved.expect("a game"), unhurried()).expect("a game");
    play_until(&mut guests, face_down, |view| view.turn == 1).await;

    // It writes no step itself, so no step is in its way.
    let change = play.give_up(&id("Ben"));
    let entry = play.entry(&room, &change);
    assert_eq!(Store::write(&store, &entry).await, Err(StoreError::Behind));
    let saved = Store::load(&store, &game).await.expect("a read");
    let sheet = saved.expect("a game").sheet;
    assert_eq!((sheet.turn, sheet.people().count()), (1, 2));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn whoever_plays_on_has_a_seat_in_the_record(pool: PgPool) {
    let names = ["Anna", "Ben"];
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    // Ben gives up, and nobody gets to hear that it was stored. So he still sits there.
    let store = Store::new(pool.clone());
    let place = Store::place(&store, &id("Ben")).await.expect("a read");
    let saved = Store::load(&store, &place.expect("his game").game).await;
    let saved = saved.expect("a read").expect("a running game");
    let (room, play) = Play::restore(&saved, unhurried()).expect("a whole game");
    let change = play.give_up(&id("Ben"));
    let entry = play.entry(&room, &change);
    assert_eq!(Store::write(&store, &entry).await, Ok(()));
    assert_eq!(Store::place(&store, &id("Ben")).await, Ok(None));

    play_until(&mut guests, face_down, |view| view.turn == 2).await;
    let place = Store::place(&store, &id("Ben")).await.expect("a read");
    assert!(place.is_some());
    let hall = started(house(&pool, unhurried())).await;
    come_back(&hall, &names).await;
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_table_that_waits_for_the_database_holds_up_nobody_else(pool: PgPool) {
    sign_up(&pool, &["Anna", "Ben"]).await;
    // Anna's move waits for as long as Ben's whole game takes, on a slow machine too.
    let mut store = Store::new(pool.clone());
    store.patience = Duration::from_secs(600);
    let hall = started(House::new(unhurried(), Arc::new(store))).await;
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let (mut ben, _) = Guest::arrive(&hall, "Ben").await;
    // One bot each, and whoever begins, it is Anna's turn in the end.
    anna.say(solo(1)).await;
    let mut anna = [anna];
    play_until(&mut anna, face_down, |_| true).await;
    let [mut anna] = anna;
    let (view, table) = look(&mut anna).await;
    let mut lock = pool.begin().await.expect("a transaction");
    sqlx::query("SELECT id FROM castle_games WHERE table_id = $1 FOR UPDATE")
        .bind(&table.id.0)
        .execute(&mut *lock)
        .await
        .expect("her game is locked");
    let done = Cell::new(false);
    let waits = async {
        let heard = anna.play(view.turn, face_down(&view)).await;
        done.set(true);
        heard
    };
    let others = async {
        // A whole game goes by at the next table.
        ben.say(solo(1)).await;
        let mut ben = [ben];
        play_until(&mut ben, face_down, |_| false).await;
        assert!(!done.get(), "Anna's move is still on its way");
        lock.rollback().await.expect("the lock is gone");
    };
    let (heard, ()) = tokio::join!(waits, others);
    assert_eq!(kinds(&heard)[..2], ["ok", "view"]);
}

// ---------------------------------------------------------------- what nobody may see

/// Everything that is logged on this thread, as text.
#[derive(Clone, Default)]
struct Lines(Arc<Mutex<Vec<u8>>>);

impl Write for Lines {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().expect("lock").write(bytes)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn hidden_cards_are_in_no_frame_no_error_and_no_log_line(pool: PgPool) {
    let lines = Lines::default();
    let writer = lines.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_ansi(false)
        .with_writer(move || writer.clone())
        .finish();
    // As long as there is only one subscriber, the first thread that comes to a log statement decides
    // for good whether anybody listens to it, and the other tests have none. With two, both are asked.
    let _second = tracing::Dispatch::new(tracing_subscriber::fmt().finish());
    let _guard = tracing::subscriber::set_default(subscriber);

    let names = ["Anna", "Ben"];
    sign_up(&pool, &["Cleo"]).await;
    let hall = opened(&pool, &names).await;
    let mut guests = waiting_with(&hall, &names, 1).await;
    start(&mut guests).await;
    play_until(&mut guests, face_down, |view| view.turn > 5).await;
    // The database names the whole row when it refuses it.
    refuse_steps(&pool).await;
    let (view, _) = look(&mut guests[0]).await;
    let mover = usize::from(view.active);
    let heard = guests[mover].play(view.turn, face_down(&view)).await;
    assert_eq!(refusals(&heard), [ErrorCode::Internal]);
    let store = Store::new(pool.clone());
    let place = Store::place(&store, &id("Anna")).await.expect("a read");
    let place = place.expect("her game");
    let saved = Store::load(&store, &place.game).await.expect("a read");
    let saved = saved.expect("a running game");
    let (room, mut play) = Play::restore(&saved, unhurried()).expect("a whole game");
    let (view, _) = look(&mut guests[mover]).await;
    let change = play
        .person_moves(&id(names[mover]), view.turn, face_down(&view))
        .unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let error = Store::write(&store, &play.entry(&room, &change)).await;
    let first_error = format!("{error:?}");
    // The whole order of both decks is refused here.
    let (mut cleo, _) = Guest::arrive(&hall, "Cleo").await;
    assert_eq!(refusals(&cleo.say(solo(1)).await), [ErrorCode::Internal]);
    let plan = Plan::Solo {
        bots: 1,
        level: Level::Easy,
    };
    let mut room = Room::new(TableId("t".to_owned()), None, id("Cleo"), plan);
    let user = User {
        id: id("Cleo"),
        name: "Cleo".to_owned(),
    };
    room.sit(&user).expect("a free seat");
    room.fill_with_bots();
    let deal: Deal = Box::new(Game::new);
    let (play, dealt) = Play::new(&room, unhurried(), &deal).expect("a deal");
    let refused = play.entry(&room, &dealt);
    let error = Store::write(&store, &refused).await;
    let error = error.expect_err("the table takes nothing");
    let errors = format!("{first_error} {error} {error:?}");
    assert!(errors.contains("castle_log"), "{errors}");
    take_steps(&pool).await;
    let bodies = log(&pool).await;
    let hall = started(house(&pool, unhurried())).await;
    let mut guests = come_back(&hall, &names).await;
    let mut frames = Vec::new();
    for guest in &mut guests {
        frames.extend(guest.hello().await);
    }
    // The first is no step any more, and the other one is a step that can't come here.
    for body in ["body || ','", "(SELECT body FROM castle_log WHERE seq = 0)"] {
        let damage = format!("UPDATE castle_log SET body = {body} WHERE seq = 2");
        let again = "UPDATE castle_games SET outcome = 'running', ended_at = NULL, failures = 0";
        for query in [damage.as_str(), again] {
            sqlx::query(query).execute(&pool).await.expect("damage");
        }
        started(house(&pool, unhurried())).await;
        while outcomes(&pool).await != ["ended"] {
            sleep(Duration::from_millis(5)).await;
        }
    }

    let logged = String::from_utf8(lines.0.lock().expect("lock").clone()).expect("text");
    assert!(logged.contains("castle_log"), "the statements are logged");
    assert!(logged.contains("was not stored"), "and what we say of it");
    assert!(logged.contains("the record can't be read"));
    assert!(logged.contains("can't be replayed"));
    let frames = serde_json::to_string(&frames).expect("json");
    let mut decks = Vec::new();
    let first: Step = serde_json::from_str(&bodies[0]).expect("a step");
    for step in [&first, &refused.steps[0]] {
        let Step::Deal {
            castle, village, ..
        } = step
        else {
            panic!("the first step is the deal");
        };
        decks.extend([castle, village]);
    }
    for (place, text) in [("log", &logged), ("frames", &frames), ("errors", &errors)] {
        // Quotes may be escaped, once or twice.
        let text = text.replace('\\', "");
        for step in ["deal", "move", "shuffled"] {
            let step = format!("\"t\":\"{step}\"");
            assert!(!text.contains(&step), "{step} in the {place}");
        }
        // Three cards that follow each other may lie open in a row. A fourth is still to come.
        for some in decks.iter().flat_map(|deck| deck.windows(4)) {
            let ids: Vec<String> = some.iter().map(|card| card.0.to_string()).collect();
            for between in [",", ", ", "), CardId("] {
                assert!(!text.contains(&ids.join(between)), "{ids:?} in the {place}");
            }
        }
    }
    clear(&mut guests);
}

// ---------------------------------------------------------------- the start of the server

#[sqlx::test(migrations = false)]
async fn it_migrates_an_empty_database_when_it_starts(pool: PgPool) {
    let url = pool.connect_options().to_url_lossy();
    // Two servers at once don't get in each other's way.
    let start = || App::connect(url.as_str(), Waits::default(), None);
    let (one, other) = tokio::join!(start(), start());
    one.expect("the first server");
    other.expect("the second server");
    assert_eq!(count(&pool, "SELECT count(*) FROM castle_games").await, 0);
    let version = "SELECT max(version) FROM _sqlx_migrations";
    let newest = MIGRATIONS.iter().last().expect("a migration").version;
    assert_eq!(count(&pool, version).await, newest);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn it_brings_the_online_games_back_when_it_starts(pool: PgPool) {
    let names = ["Anna", "Ben"];
    sign_up(&pool, &["Cleo"]).await;
    let hall = opened(&pool, &names).await;
    let mut guests = waiting(&hall, &names).await;
    start(&mut guests).await;
    let (mut cleo, _) = Guest::arrive(&hall, "Cleo").await;
    cleo.say(solo(1)).await;
    let url = pool.connect_options().to_url_lossy();
    let app = App::connect(url.as_str(), unhurried(), None).await;
    let app = app.expect("a server");
    // Nobody has said hello yet. The solo game waits for that.
    assert_eq!(app.0.hall.left_behind(), (0, 1, 1));
    come_back(&app.0.hall, &["Anna", "Ben", "Cleo"]).await;
    assert_eq!(app.0.hall.left_behind(), (3, 2, 1));
}
