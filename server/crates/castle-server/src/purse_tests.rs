//! The leftover gold at a table: everybody who has some says where it goes, at the same time and on
//! one clock, and the server decides only for those who don't. In tokio's paused time.

use std::sync::Arc;
use std::time::Duration;

use castle_engine::stage::{self, Row, Setup};
use castle_engine::{
    CardId, Deck, Game, Happening, Intent, Phase, Placed, Player, Spot, View, card,
};
use tokio::time::sleep;

use crate::clock::Waits;
use crate::hall::{Hall, House};
use crate::memory::{Memory, Trouble};
use crate::record::StoreError;
use crate::table::Ending;
use crate::testing::{
    Endings, Guest, MOMENT, away, clear, clock, face_down, id, just_before, keep_endings, kinds,
    laid_out, last_view, look, playing, refusals, secs, waiting_with,
};
use crate::wire::{ClientFrame, ErrorCode, Level, ServerFrame};

// ---------------------------------------------------------------- tables whose turns are over

/// A castle of one card, face up.
fn owner(slug: &str, gold: u8) -> Player {
    Player {
        gold,
        keys: 0,
        castle: stage::castle(vec![Placed {
            spot: Spot { row: 0, col: 0 },
            card: id(slug),
            up: true,
            purse: 0,
        }]),
        paid: 0,
    }
}

/// Everybody has had nine turns. The Vicar and the Farmhand hold 5, the Steward 3, the Judge has no purse.
fn turns_over(players: Vec<Player>) -> Game {
    let row = |slugs: &str| Row {
        cards: slugs.split_whitespace().map(id).collect(),
        ..Row::default()
    };
    stage::game(Setup {
        turn: 9 * u16::try_from(players.len()).expect("small"),
        players,
        castle: row("princess professor queen-mother"),
        village: row("farmer shepherd monk"),
        messenger: Deck::Village,
        active: 0,
    })
    .expect("a game that can be")
}

/// A house where every game begins after its last turn, with these castles of one card.
fn house(castles: &'static [(&'static str, u8)]) -> (Arc<Hall>, Endings, Arc<Memory>) {
    let memory = Memory::new();
    let mut house = House::new(Waits::default(), Arc::<Memory>::clone(&memory));
    house.deal = Box::new(move |seats, _| {
        let players = castles.iter().map(|(slug, gold)| owner(slug, *gold));
        let players: Vec<Player> = players.take(usize::from(seats)).collect();
        // What the record says of the cards is not looked at here.
        let (_, step) = laid_out(
            seats,
            "princess judge professor",
            "farmer shepherd monk",
            Deck::Village,
        );
        Ok((turns_over(players), step))
    });
    let endings = keep_endings(&mut house);
    (Hall::new(house), endings, memory)
}

const fn first(gold: u8) -> Intent {
    Intent::Stow {
        gold: [gold, 0, 0, 0, 0, 0, 0, 0, 0],
    }
}

/// Gold held and gold on the first card, by seat.
fn gold(view: &View) -> Vec<(u8, Option<u8>)> {
    let seats = view.seats.iter();
    seats
        .map(|seat| (seat.gold, seat.castle[0].purse))
        .collect()
}

fn undecided(view: &View) -> Vec<u8> {
    let leftover = view.leftover.as_ref();
    leftover.map_or_else(Vec::new, |leftover| leftover.seats.clone())
}

fn finished(endings: &Endings, counted: &[bool]) {
    let counted = counted.to_vec();
    assert_eq!(
        *endings.lock().expect("lock"),
        [Ending::Finished { counted }]
    );
}

// ---------------------------------------------------------------- deciding

#[tokio::test(start_paused = true)]
async fn everybody_decides_at_the_same_time_and_gets_what_they_said() {
    let (hall, endings, _) = house(&[("vicar", 7), ("farmhand", 4), ("judge", 9)]);
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    let (view, table) = look(&mut guests[0]).await;
    assert_eq!((view.phase, undecided(&view)), (Phase::Purses, vec![0, 1]));
    assert_eq!(clock(&table), Some((30_000, 30_000)));
    // Nothing is on a purse that nobody put there.
    assert_eq!(gold(&view), [(7, Some(0)), (4, Some(0)), (9, None)]);
    clear(&mut guests);

    sleep(secs(10)).await;
    let heard = guests[1].play(27, first(3)).await;
    assert_eq!(kinds(&heard), ["ok", "view"], "Ben needn't wait for Anna");
    let (view, table) = last_view(&guests[0].heard());
    assert_eq!(undecided(&view), [0]);
    assert_eq!(gold(&view), [(7, Some(0)), (1, Some(3)), (9, None)]);
    let stow = Happening::Stow {
        seat: 1,
        gold: 3,
        left: 1,
    };
    assert_eq!(view.happened[0], stow);
    let (left, length) = clock(&table).expect("a clock");
    assert!(
        left <= 20_000 && length == 30_000,
        "one clock for all: {left}"
    );
    // Once is enough, and whoever has no purse has nothing to say.
    let again = guests[1].play(27, first(1)).await;
    assert_eq!(refusals(&again), [ErrorCode::IllegalMove]);
    let none = guests[2].play(27, first(0)).await;
    assert_eq!(refusals(&none), [ErrorCode::IllegalMove]);
    for (turn, much, why) in [
        (27, 6, ErrorCode::IllegalMove),
        (27, 8, ErrorCode::IllegalMove),
        (26, 5, ErrorCode::Stale),
    ] {
        assert_eq!(refusals(&guests[0].play(turn, first(much)).await), [why]);
    }
    assert!(guests[1].heard().is_empty(), "a refusal changes nothing");

    let heard = guests[0].play(27, first(2)).await;
    assert_eq!(kinds(&heard), ["ok", "view", "home"]);
    let (view, table) = last_view(&heard);
    assert_eq!((view.phase, view.leftover.clone()), (Phase::Over, None));
    assert_eq!(gold(&view), [(5, Some(2)), (1, Some(3)), (9, None)]);
    assert_eq!(clock(&table), None);
    let count = view.count.expect("the count");
    let totals: Vec<i32> = count.castles.iter().map(|castle| castle.total).collect();
    assert_eq!(totals, [4, 6, 0]);
    finished(&endings, &[true, true, true]);
}

#[tokio::test(start_paused = true)]
async fn when_the_time_is_up_the_server_fills_the_purses_of_everybody_who_is_left() {
    let (hall, endings, _) = house(&[("vicar", 7), ("farmhand", 4), ("steward", 2)]);
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    // Ben keeps all of it.
    guests[1].play(27, first(0)).await;
    clear(&mut guests);
    sleep(just_before(secs(30))).await;
    assert_eq!(guests[1].heard(), [], "there is still time");
    sleep(MOMENT * 2).await;
    let heard = guests[1].heard();
    assert_eq!(kinds(&heard), ["view", "view", "home"]);
    let (view, table) = last_view(&heard);
    assert_eq!(view.phase, Phase::Over);
    assert_eq!(gold(&view), [(2, Some(5)), (4, Some(0)), (0, Some(2))]);
    assert_eq!(away(&table), [false; 3], "once is not away");
    // No card was taken for them, so everybody has their result.
    finished(&endings, &[true, true, true]);
}

#[tokio::test(start_paused = true)]
async fn bots_decide_first_and_solo_there_is_no_clock() {
    let (hall, endings, _) = house(&[("vicar", 3), ("farmhand", 4), ("steward", 9)]);
    let (mut anna, _) = Guest::arrive(&hall, "Anna").await;
    let solo = |id| ClientFrame::Solo {
        id,
        bots: 2,
        level: Level::Easy,
    };
    let (view, table) = last_view(&anna.say(solo).await);
    assert_eq!((undecided(&view), clock(&table)), (vec![0, 1, 2], None));
    sleep(secs(3) + MOMENT).await;
    let (view, _) = last_view(&anna.heard());
    assert_eq!(undecided(&view), [0]);
    assert_eq!(gold(&view), [(3, Some(0)), (0, Some(4)), (6, Some(3))]);
    sleep(secs(300)).await;
    assert_eq!(anna.heard(), [], "nobody decides for her");
    let (view, _) = last_view(&anna.play(27, first(3)).await);
    assert_eq!((view.phase, gold(&view)[0]), (Phase::Over, (0, Some(3))));
    finished(&endings, &[true, false, false]);
}

/// The clock of the people begins when the bots have decided, and is a whole one.
#[tokio::test(start_paused = true)]
async fn people_have_their_whole_time_beside_bots() {
    let (hall, _, _) = house(&[("vicar", 3), ("farmhand", 4), ("steward", 9)]);
    let mut guests = waiting_with(&hall, &["Anna", "Ben"], 1).await;
    crate::testing::start(&mut guests).await;
    let (view, table) = look(&mut guests[0]).await;
    assert_eq!((undecided(&view), clock(&table)), (vec![0, 1, 2], None));
    clear(&mut guests);
    // Anna doesn't have to wait for the bot.
    guests[0].play(27, first(3)).await;
    sleep(secs(1) + MOMENT * 101).await;
    let (view, table) = last_view(&guests[1].heard());
    assert_eq!(undecided(&view), [1]);
    assert_eq!(clock(&table), Some((30_000, 30_000)));
}

#[tokio::test(start_paused = true)]
async fn whoever_leaves_now_leaves_their_gold_to_a_bot() {
    let (hall, endings, _) = house(&[("vicar", 7), ("farmhand", 4)]);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let heard = guests[0].say(|id| ClientFrame::Leave { id }).await;
    assert_eq!(kinds(&heard), ["ok", "no lobby", "home"]);
    sleep(Duration::from_millis(1500) + MOMENT).await;
    let (view, _) = last_view(&guests[1].heard());
    assert_eq!(undecided(&view), [1]);
    assert_eq!(gold(&view)[0], (2, Some(5)));
    guests[1].play(18, first(4)).await;
    finished(&endings, &[false, true]);
}

// ---------------------------------------------------------------- games that were really played

/// A server on this record. The Beekeeper and the Innkeeper, who have purses, lie first in the Village
/// row.
fn server(memory: &Arc<Memory>) -> Arc<Hall> {
    let mut house = House::new(Waits::default(), Arc::<Memory>::clone(memory));
    house.deal = Box::new(|seats, _| {
        let village = "beekeeper innkeeper monk";
        Ok(laid_out(
            seats,
            "princess judge professor",
            village,
            Deck::Village,
        ))
    });
    Hall::new(house)
}

/// The first card is one with a purse, face up. All others lie face down.
fn a_purse_first(view: &View) -> Intent {
    let mut offers = view.mine.offers.iter();
    let purse = |of: CardId| card(of).is_some_and(|card| card.purse.is_some());
    let empty = view.seats[usize::from(view.you)].castle.is_empty();
    match offers.find(|offer| offer.reach && offer.payable && purse(offer.card)) {
        Some(offer) if empty => Intent::Take {
            card: offer.card,
            spot: Spot { row: 0, col: 0 },
            up: true,
        },
        _ => face_down(view),
    }
}

/// Anna and Ben play all their turns. Anna `sits_out` some.
async fn all_turns(guests: &mut [Guest], sits_out: impl Fn(u16) -> bool) -> View {
    loop {
        let (view, _) = look(&mut guests[0]).await;
        if view.phase != Phase::Turn {
            return view;
        }
        if view.active == 0 && sits_out(view.turn) {
            sleep(secs(60) + MOMENT).await;
            continue;
        }
        let guest = &mut guests[usize::from(view.active)];
        let (view, _) = look(guest).await;
        let heard = guest.play(view.turn, a_purse_first(&view)).await;
        assert_eq!(refusals(&heard), []);
    }
}

#[tokio::test(start_paused = true)]
async fn an_away_seat_does_not_hold_up_the_others() {
    let memory = Memory::new();
    let hall = server(&memory);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let view = all_turns(&mut guests, |turn| turn >= 14).await;
    assert_eq!(view.phase, Phase::Purses);
    assert!(undecided(&view).contains(&0), "{:?}", undecided(&view));
    clear(&mut guests);
    sleep(Duration::from_millis(1500) + MOMENT).await;
    let heard: Vec<ServerFrame> = guests[1].heard();
    let (view, table) = last_view(&heard);
    assert_eq!(away(&table), [true, false]);
    assert!(!undecided(&view).contains(&0));
    assert_eq!(
        view.seats[0].castle[0].purse,
        Some(9),
        "the Beekeeper is full"
    );
}

/// A restart in the middle of it: who has decided has decided, and the others are asked again.
#[tokio::test(start_paused = true)]
async fn after_a_restart_the_rest_is_still_to_decide() {
    let memory = Memory::new();
    let hall = server(&memory);
    let mut guests = playing(&hall, &["Anna", "Ben"]).await;
    let view = all_turns(&mut guests, |_| false).await;
    assert_eq!(undecided(&view), [0, 1]);
    let before = gold(&view);
    let (held, on_it) = (before[0].0, before[0].1.expect("a purse"));
    guests[0].play(18, first(1)).await;

    let found = memory.as_found();
    let hall = server(&found);
    hall.reopen().await.expect("the running games");
    let (mut ben, heard) = Guest::arrive(&hall, "Ben").await;
    let (view, table) = last_view(&heard);
    assert_eq!((view.phase, undecided(&view)), (Phase::Purses, vec![1]));
    assert_eq!(gold(&view)[0], (held - 1, Some(on_it + 1)));
    assert_eq!(clock(&table), Some((30_000, 30_000)));
    let (view, _) = last_view(&ben.play(18, first(2)).await);
    assert_eq!(view.phase, Phase::Over);
    assert_eq!(gold(&view)[1].1, before[1].1.map(|gold| gold + 2));
}

/// The time is up for two, and only the first decision can be stored. The second follows when the
/// database is back, and not before.
#[tokio::test(start_paused = true)]
async fn a_decision_that_is_not_stored_is_made_later() {
    let (hall, endings, memory) = house(&[("vicar", 7), ("farmhand", 4), ("judge", 0)]);
    let mut guests = playing(&hall, &["Anna", "Ben", "Cleo"]).await;
    memory.writes_after(1, Trouble::Fails(StoreError::Slow));
    sleep(secs(30) + MOMENT).await;
    let (view, table) = last_view(&guests[2].heard());
    assert_eq!((view.phase, undecided(&view)), (Phase::Purses, vec![1]));
    assert_eq!(clock(&table), None, "there is no second clock");
    sleep(secs(20)).await;
    assert_eq!(guests[2].heard(), []);
    memory.heal();
    sleep(secs(5)).await;
    let (view, table) = last_view(&guests[2].heard());
    assert_eq!(view.phase, Phase::Over);
    assert_eq!(gold(&view), [(2, Some(5)), (0, Some(4)), (0, None)]);
    assert_eq!(away(&table), [false; 3]);
    finished(&endings, &[true, true, true]);
}
