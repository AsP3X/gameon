//! The gold that is left after the last turn: its owner says what goes on which purse, and nobody
//! else does. "The end" in Appendix A of the design, "Leftover gold" in `docs/castle-protocol.md`.

use serde_json::json;

use crate::testing::{
    Dice, Habits, NoDice, before_turn_four, choose, holding, key, play, play_out, setup, staged,
    stow, stow_everything, up, with_card_in_reach,
};
use crate::{
    BotLevel, Deck, Game, Happening, Intent, KeyUse, Phase, Player, Rejection, Room, View,
    final_points, points_so_far, stage,
};

/// All turns are played, and nobody has decided about their gold yet.
fn after_the_turns(players: Vec<Player>) -> Game {
    let turn = 9 * u16::try_from(players.len()).expect("small");
    let castle = "astronomer captain officer";
    let village = "bombardier master-at-arms militiaman";
    staged(stage::Setup {
        turn,
        ..setup(players, castle, village, Deck::Village)
    })
}

fn view(game: &Game, seat: u8) -> View {
    game.view(seat, &[]).expect("a view")
}

/// Gold held and gold on each card, by its place.
fn gold_of(game: &Game, seat: usize) -> (u8, Vec<u8>) {
    let player = &game.players[seat];
    let purses = player.castle.cards().iter().map(|placed| placed.purse);
    (player.gold, purses.collect())
}

#[track_caller]
fn refuse(game: &mut Game, seat: u8, intent: Intent, why: Rejection) {
    let before = game.clone();
    let error = game.apply(seat, intent, &mut NoDice).err();
    assert_eq!(error, Some(why.into()), "seat {seat}: {intent:?}");
    assert_eq!(*game, before, "{intent:?} left a trace");
}

// ---------------------------------------------------------------- who is asked

#[test]
fn only_gold_that_finds_room_is_asked_about() {
    // Castle and gold of seat 0, and whether they have something to decide.
    for (castle, gold, asked) in [
        ("judge vicar", 1, true),
        ("judge vicar:4", 9, true),
        ("judge vicar:5", 9, false),
        ("judge vicar", 0, false),
        ("judge #vicar", 9, false),
        ("judge", 9, false),
    ] {
        let game = after_the_turns(vec![holding(castle, gold, 0), holding("nun", 4, 0)]);
        let expected: (Phase, &[u8]) = if asked {
            (Phase::Purses, &[0])
        } else {
            (Phase::Over, &[])
        };
        assert_eq!(
            (game.phase(), game.deciding()),
            expected,
            "{castle}, {gold}"
        );
        assert_eq!(view(&game, 0).count.is_some(), !asked);
    }
}

/// The last card of the game can still give the others gold, so nobody is asked before it lies.
#[test]
fn gold_that_the_last_card_gives_the_others_is_theirs_to_place() {
    let players = vec![holding("vicar", 0, 0), holding("judge", 9, 0)];
    let mut game = with_card_in_reach(players, 1, "innkeeper");
    game.turn = game.turns() - 1;
    let happened = play(&mut game, 1, up("innkeeper", 0, 1));
    assert!(
        !happened
            .iter()
            .any(|told| matches!(told, Happening::Stow { .. }))
    );
    // 2 gold from the Innkeeper lie beside the Vicar, not on him.
    assert_eq!(gold_of(&game, 0), (2, vec![0]));
    assert_eq!(
        (game.phase(), game.deciding()),
        (Phase::Purses, &[0, 1][..])
    );
}

// ---------------------------------------------------------------- what they say is done

#[test]
fn gold_goes_exactly_where_its_owner_says() {
    let game = || {
        let you = holding("vicar:1 judge steward / banker", 6, 2);
        after_the_turns(vec![you, holding("nun", 4, 0)])
    };
    // What is said; what is held and lies on the cards then; the points: 2 for each gold on the
    // Vicar and the Steward and 1 for the Banker, the Judge's 3 for a pair, 2 keys.
    for (on, left, purses, points) in [
        (&[(0, 4), (2, 2)][..], 0, [5, 0, 2, 0], 7 * 3 + 3 + 2),
        (&[(2, 3)], 3, [1, 0, 3, 0], 4 * 3 + 3 + 2),
        (&[(0, 1)], 5, [2, 0, 0, 0], 2 * 3 + 3 + 2),
        // All of it kept, though there is room.
        (&[], 6, [1, 0, 0, 0], 3 + 3 + 2),
    ] {
        let mut game = game();
        // Before that nothing lies there that wasn't there.
        assert_eq!(gold_of(&game, 0), (6, vec![1, 0, 0, 0]));
        assert_eq!(view(&game, 0).mine.points, 3 + 3 + 2);

        let happened = play(&mut game, 0, stow(on));
        assert_eq!(gold_of(&game, 0), (left, purses.to_vec()), "{on:?}");
        let mut expected = vec![Happening::Stow {
            seat: 0,
            gold: 6 - left,
            left,
        }];
        expected.extend(on.iter().map(|&(at, gold)| Happening::Purse {
            seat: 0,
            at: u8::try_from(at).expect("small"),
            gold,
        }));
        assert_eq!(happened, expected);

        assert_eq!(game.phase(), Phase::Over);
        let view = view(&game, 0);
        assert_eq!(view.mine.points, points, "{on:?}");
        let castle = &view.count.expect("the count").castles[0];
        assert_eq!((castle.total, castle.gold), (points, left), "{on:?}");
    }
}

#[test]
fn everybody_decides_for_themselves_and_in_any_order() {
    let mut game = after_the_turns(vec![
        holding("vicar", 3, 0),
        holding("judge", 8, 0),
        holding("steward", 2, 0),
        holding("farmhand", 1, 0),
    ]);
    assert_eq!((game.active(), game.deciding()), (0, &[0, 2, 3][..]));
    play(&mut game, 2, stow(&[(0, 2)]));
    assert_eq!((game.active(), game.deciding()), (0, &[0, 3][..]));
    // The others' gold hasn't moved.
    assert_eq!(gold_of(&game, 0), (3, vec![0]));
    assert_eq!(gold_of(&game, 3), (1, vec![0]));
    play(&mut game, 0, stow(&[]));
    assert_eq!((game.active(), game.deciding()), (3, &[3][..]));
    assert_eq!((game.phase(), game.turn()), (Phase::Purses, 36));
    play(&mut game, 3, stow(&[(0, 1)]));
    assert_eq!((game.phase(), game.deciding()), (Phase::Over, &[][..]));
}

#[test]
fn gold_kept_breaks_a_tie() {
    // The Vicar's owner needs none of their gold for 10 points, so all 8 can break the tie.
    let mut game = after_the_turns(vec![
        holding("vicar:4 / judge", 8, 0),
        holding("philosopher / locksmith", 7, 1),
    ]);
    play(&mut game, 0, stow(&[]));
    let count = view(&game, 0).count.expect("the count");
    let places = count
        .castles
        .iter()
        .map(|one| (one.total, one.gold, one.place));
    assert_eq!(places.collect::<Vec<_>>(), [(11, 8, 2), (12, 7, 1)]);
    let mut game = after_the_turns(vec![
        holding("vicar:4 / judge", 8, 1),
        holding("philosopher / prince", 6, 0),
    ]);
    play(&mut game, 0, stow(&[]));
    let count = view(&game, 0).count.expect("the count");
    let places = count
        .castles
        .iter()
        .map(|one| (one.total, one.gold, one.place));
    assert_eq!(places.collect::<Vec<_>>(), [(12, 8, 2), (14, 6, 1)]);
}

// ---------------------------------------------------------------- what is refused

#[test]
fn what_cannot_be_is_refused() {
    let mut game = after_the_turns(vec![
        holding("vicar:3 judge #steward / beekeeper", 4, 2),
        holding("farmhand", 9, 0),
        holding("nun", 9, 0),
    ]);
    // More than the purse holds; on a card without one; on one that lies face down; on no card.
    for on in [(0, 3), (1, 1), (2, 1), (4, 1), (8, 1), (0, u8::MAX)] {
        refuse(&mut game, 0, stow(&[on]), Rejection::NoRoom);
    }
    // More than they hold, on one purse or on all of them.
    refuse(&mut game, 0, stow(&[(3, 5)]), Rejection::CannotPay);
    refuse(&mut game, 0, stow(&[(0, 2), (3, 3)]), Rejection::CannotPay);
    // The turns are over, whoever asks.
    for seat in 0..4 {
        for intent in [key(KeyUse::Move), up("bombardier", 1, 0), choose(0)] {
            refuse(&mut game, seat, intent, Rejection::NotNow);
        }
    }
    // Nothing to decide; no such seat; and nobody decides twice.
    refuse(&mut game, 2, stow(&[]), Rejection::NotNow);
    refuse(&mut game, 9, stow(&[]), Rejection::NotNow);
    play(&mut game, 0, stow(&[(3, 1)]));
    refuse(&mut game, 0, stow(&[(3, 1)]), Rejection::NotNow);
    play(&mut game, 1, stow(&[(0, 5)]));
    refuse(&mut game, 1, stow(&[]), Rejection::NotNow);
}

#[test]
fn gold_stays_in_hand_while_turns_are_played() {
    // 9 gold and the Vicar's empty purse.
    let mut game = before_turn_four();
    refuse(&mut game, 0, stow(&[(2, 1)]), Rejection::NotNow);
    refuse(&mut game, 1, stow(&[(0, 1)]), Rejection::NotYourTurn);
    play(&mut game, 0, key(KeyUse::Move));
    play(&mut game, 0, up("banker", 0, 1));
    assert_eq!(game.phase(), Phase::Choice);
    refuse(&mut game, 0, stow(&[(2, 1)]), Rejection::NotNow);
    assert_eq!(gold_of(&game, 0), (3, vec![0; 4]));
}

// ---------------------------------------------------------------- what is sent

#[test]
fn you_are_sent_your_purses_with_room_and_what_gold_brings_there() {
    let game = after_the_turns(vec![
        holding("vicar:3 judge banker / steward:3 beekeeper", 4, 2),
        holding("farmhand", 9, 0),
        holding("nun", 9, 0),
    ]);
    let leftover = |seat| json!(view(&game, seat))["leftover"].clone();
    assert_eq!(
        leftover(0),
        json!({
            "seats": [0, 1],
            "purses": [
                { "at": 0, "room": 2,
                  "gives": [{ "at": 0, "points": 2 }, { "at": 2, "points": 1 }] },
                { "at": 4, "room": 9,
                  "gives": [{ "at": 2, "points": 1 }, { "at": 4, "points": 2 }] },
            ]
        })
    );
    assert_eq!(leftover(2), json!({ "seats": [0, 1], "purses": null }));
    assert_eq!(json!(view(&game, 0))["phase"], json!("purses"));
    assert_eq!(leftover(1)["purses"][0]["room"], json!(5));
    // A purse shows what lies on it.
    let purses = view(&game, 1).seats[0].castle.clone();
    let purses: Vec<Option<u8>> = purses.iter().map(|placed| placed.purse).collect();
    assert_eq!(purses, [Some(3), None, None, Some(3), Some(0)]);
    // No leftover gold is spoken of while turns are played.
    assert_eq!(view(&before_turn_four(), 0).leftover, None);
}

/// In whole games: the points of the last view are those before gold was placed and what each gold
/// was said to bring. Nobody's gold or purses change but by their own decision.
#[test]
fn gold_brings_what_was_said() {
    let (mut decided, mut kept) = (0, 0);
    for number in 0..200u64 {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        play_out(
            seats,
            Habits::ANY,
            &mut Dice(number),
            |before, applied, after| {
                let [crate::Step::Move { seat, intent }] = applied.steps[..] else {
                    return;
                };
                let Intent::Stow { gold } = intent else {
                    return;
                };
                decided += 1;
                let (then, now) = (view(before, seat), view(after, seat));
                let rooms: Vec<Room> = then.leftover.and_then(|all| all.purses).expect("purses");
                for card in &then.mine.cards {
                    let more: i32 = rooms
                        .iter()
                        .flat_map(|purse| {
                            let on = i32::from(gold[usize::from(purse.at)]);
                            purse.gives.iter().map(move |gives| (gives, on))
                        })
                        .filter(|(gives, _)| gives.at == card.at)
                        .map(|(gives, on)| gives.points * on)
                        .sum();
                    let points = now.mine.cards[usize::from(card.at)].points;
                    assert_eq!(points, card.points + more, "{applied:?}");
                }
                for other in 0..usize::from(seats) {
                    if other != usize::from(seat) {
                        assert_eq!(after.players[other], before.players[other]);
                    }
                }
                kept += i32::from(now.seats[usize::from(seat)].gold > 0);
            },
        );
    }
    assert!(decided > 100 && kept > 50, "{decided}, {kept}");
}

// ---------------------------------------------------------------- when the server decides

/// A bot, and the server for whoever is away or out of time: all that fits, so that a castle is worth
/// what "points so far" said.
#[test]
fn a_bot_puts_all_it_can_on_its_purses() {
    let mut game = after_the_turns(vec![
        holding("vicar:4 judge steward / beekeeper", 6, 0),
        holding("farmhand", 9, 0),
        holding("nun", 9, 0),
    ]);
    let promised: Vec<i32> = game
        .players
        .iter()
        .map(|one| points_so_far(one).total)
        .collect();
    let asked = |seat, level| crate::choose(&view(&game, seat), level, &mut NoDice);
    for level in [BotLevel::Easy, BotLevel::Normal, BotLevel::Hard] {
        // The first two purses are full, and 2 are left for the third.
        assert_eq!(asked(0, level), Ok(stow(&[(0, 1), (2, 3), (3, 2)])));
        assert_eq!(asked(1, level), Ok(stow(&[(0, 5)])));
        assert_eq!(asked(2, level), Err(Rejection::NotNow.into()));
    }
    stow_everything(&mut game);
    let points: Vec<i32> = game
        .players
        .iter()
        .map(|one| final_points(one).total)
        .collect();
    assert_eq!(points, promised);
    assert_eq!(game.players[1].gold, 4);
}
