//! The turn, choices, refills and the record, against Appendix A of the design.
//!
//! Games are set up by hand with [`stage`]. A row is written as its open cards from left to right
//! and, after a bar, the next cards of its deck; every card named nowhere follows below those.

use std::collections::BTreeSet;

use serde_json::json;

use crate::card_tests::{holding, id, info, placed, spot};
use crate::rng::{index_below, shuffle};
use crate::stage::{self, Setup};
use crate::{
    Applied, CardId, CreateError, Deck, Effect, Game, Happening, Intent, KeyUse, Phase, Player,
    Rejection, ReplayError, Rng, Step, StepError, card, cards, gains, points_so_far, price,
};

const CASTLE_ROW: &str = "knight jester banker | princess nun judge";
const VILLAGE_ROW: &str = "philosopher woodcutter monk | vicar farmer baker";

// ---------------------------------------------------------------- the key

#[test]
fn a_key_moves_the_messenger_or_brings_three_new_cards_once_a_turn() {
    let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    assert_eq!(
        play(&mut game, 0, key(KeyUse::Move)),
        [
            Happening::Key {
                seat: 0,
                kind: KeyUse::Move
            },
            walked(Deck::Castle),
        ]
    );
    assert_eq!(game.messenger, Deck::Castle);
    assert_eq!(counters(&game), [(15, 1), (15, 2)]);
    // It is still the same turn, and the key is used.
    assert_eq!(now(&game), (0, 0, Phase::Turn));
    refuse(&mut game, 0, key(KeyUse::Move), Rejection::KeyUsed);
    refuse(&mut game, 0, key(KeyUse::Cards), Rejection::KeyUsed);
    // The next player has their own.
    play(&mut game, 0, up("jester", 0, 0));
    play(&mut game, 1, key(KeyUse::Cards));

    let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    assert_eq!(
        play(&mut game, 0, key(KeyUse::Cards)),
        [
            Happening::Key {
                seat: 0,
                kind: KeyUse::Cards
            },
            thrown(None, Deck::Village, 2),
            thrown(None, Deck::Village, 1),
            thrown(None, Deck::Village, 0),
            filled(Deck::Village, 0, "vicar"),
            filled(Deck::Village, 1, "farmer"),
            filled(Deck::Village, 2, "baker"),
        ]
    );
    assert_eq!(open(&game, Deck::Village), ["vicar", "farmer", "baker"]);
    assert_eq!(
        open(&game, Deck::Castle),
        ["knight", "jester", "banker"],
        "the other row stays"
    );
    assert_eq!(game.messenger, Deck::Village);
    assert_eq!(game.row(Deck::Village).discard.len(), 3);
    assert_eq!(counters(&game), [(15, 1), (15, 2)]);
    refuse(&mut game, 0, key(KeyUse::Move), Rejection::KeyUsed);

    let poor = vec![holding("", 15, 0), holding("", 15, 2)];
    let mut game = staged(setup(poor, CASTLE_ROW, VILLAGE_ROW, Deck::Village));
    refuse(&mut game, 0, key(KeyUse::Move), Rejection::NoKey);
    refuse(&mut game, 0, key(KeyUse::Cards), Rejection::NoKey);
}

#[test]
fn a_key_after_taking_a_card_is_refused() {
    // The Barbarian asks, so the turn is still on.
    let mut game = start(CASTLE_ROW, "barbarian woodcutter monk", Deck::Village);
    play(&mut game, 0, up("barbarian", 0, 0));
    for kind in [KeyUse::Move, KeyUse::Cards] {
        refuse(&mut game, 0, key(kind), Rejection::NotNow);
    }
    // Without a question the turn has passed.
    let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    play(&mut game, 0, up("woodcutter", 0, 0));
    for kind in [KeyUse::Move, KeyUse::Cards] {
        refuse(&mut game, 0, key(kind), Rejection::NotYourTurn);
    }
}

// ---------------------------------------------------------------- taking a card

#[test]
fn only_the_messengers_row_is_in_reach() {
    let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    for up in [true, false] {
        for slug in ["knight", "jester", "banker", "vicar", "steward"] {
            let take = Intent::Take {
                card: id(slug),
                spot: spot(0, 0),
                up,
            };
            refuse(&mut game, 0, take, Rejection::NotInReach);
        }
        let unknown = Intent::Take {
            card: CardId(78),
            spot: spot(0, 0),
            up,
        };
        refuse(&mut game, 0, unknown, Rejection::NotInReach);
    }
    play(&mut game, 0, key(KeyUse::Move));
    refuse(&mut game, 0, up("woodcutter", 0, 0), Rejection::NotInReach);
    play(&mut game, 0, up("knight", 0, 0));
}

#[test]
fn a_card_goes_only_where_it_touches_and_fits() {
    let players = vec![holding("judge nun prince", 15, 2), holding("", 15, 2)];
    let mut game = staged(setup(
        players,
        "knight jester banker",
        VILLAGE_ROW,
        Deck::Village,
    ));
    // Taken, a fourth column, a corner that touches nothing, far away.
    for (row, col) in [(0, 0), (0, 3), (0, -1), (2, 0), (i8::MIN, i8::MAX)] {
        refuse(&mut game, 0, up("woodcutter", row, col), Rejection::BadSpot);
        refuse(
            &mut game,
            0,
            down("woodcutter", row, col),
            Rejection::BadSpot,
        );
    }
    play(&mut game, 0, down("woodcutter", 1, 2));
    // The first card has one spot.
    refuse(&mut game, 1, down("monk", 0, 1), Rejection::BadSpot);
}

#[test]
fn a_card_is_paid_with_the_discounts_already_there() {
    // The Judge costs 4, less 1 each for the Princess and the Squire.
    let players = vec![holding("princess squire", 2, 0), holding("", 15, 2)];
    let row = "judge prince knight";
    let mut game = staged(setup(players, row, VILLAGE_ROW, Deck::Castle));
    // The Prince is 6 − 2, the Knight 5 − 2.
    refuse(&mut game, 0, up("prince", 1, 0), Rejection::CannotPay);
    refuse(&mut game, 0, up("knight", 1, 0), Rejection::CannotPay);
    let happened = play(&mut game, 0, up("judge", 1, 0));
    assert_eq!(happened[0], took(0, "judge", 0, (1, 0), 2));
    assert_eq!((game.players[0].gold, game.players[0].paid), (0, 2));
}

#[test]
fn face_down_is_always_allowed_and_gives_six_gold_and_two_keys() {
    // Any card of the row, with nothing in hand. Two of them have the Messenger's sign.
    let row = "farmer mercenary witch | brigand";
    for (slot, slug) in [(0, "farmer"), (1, "mercenary"), (2, "witch")] {
        let players = vec![holding("", 0, 0), holding("", 15, 2)];
        let mut game = staged(setup(players, CASTLE_ROW, row, Deck::Village));
        refuse(&mut game, 0, up(slug, 0, 0), Rejection::CannotPay);
        assert_eq!(
            play(&mut game, 0, down(slug, 0, 0)),
            [
                Happening::Take {
                    seat: 0,
                    deck: Deck::Village,
                    slot,
                    up: false,
                    card: None,
                    row: 0,
                    col: 0,
                    paid: 0,
                },
                gained(0, 6, 2),
                filled(Deck::Village, 2, "brigand"),
            ],
            "{slug}"
        );
        assert_eq!(counters(&game), [(6, 2), (15, 2)]);
        assert_eq!(
            game.players[0].castle.cards(),
            [placed(id(slug), 0, 0, false)]
        );
        assert_eq!(game.players[0].paid, 0);
        assert_eq!(game.messenger, Deck::Village);
    }
}

#[test]
fn a_card_with_the_sign_moves_the_messenger_only_face_up() {
    for (take, messenger) in [
        (up("monk", 0, 0), Deck::Castle),
        (down("monk", 0, 0), Deck::Village),
        (up("woodcutter", 0, 0), Deck::Village),
    ] {
        let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Village);
        let happened = play(&mut game, 0, take);
        assert_eq!(game.messenger, messenger, "{take:?}");
        assert_eq!(
            happened.contains(&walked(Deck::Castle)),
            messenger == Deck::Castle
        );
    }
    // And back again.
    let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Castle);
    play(&mut game, 0, up("jester", 0, 0));
    assert_eq!(game.messenger, Deck::Village);
}

#[test]
fn both_rows_are_full_again_before_the_next_player() {
    let mut game = start(
        CASTLE_ROW,
        "executioner woodcutter monk | vicar",
        Deck::Village,
    );
    play(&mut game, 0, up("executioner", 0, 0));
    // While the choice is open the row the card came from holds two.
    assert_eq!(open(&game, Deck::Village), ["woodcutter", "monk"]);
    assert_eq!(open(&game, Deck::Castle), ["knight", "jester", "banker"]);
    // The Jester costs 3. The gap closes to the left, and the new card comes in on the right.
    assert_eq!(
        play(&mut game, 0, choose(1)),
        [
            thrown(Some(0), Deck::Castle, 1),
            gained(0, 3, 0),
            walked(Deck::Castle),
            filled(Deck::Castle, 2, "princess"),
            filled(Deck::Village, 2, "vicar"),
        ]
    );
    assert_eq!(open(&game, Deck::Castle), ["knight", "banker", "princess"]);
    assert_eq!(open(&game, Deck::Village), ["woodcutter", "monk", "vicar"]);
    assert_eq!(game.row(Deck::Castle).discard, [id("jester")]);
    assert_eq!(counters(&game), [(18, 2), (15, 2)]);
    assert_eq!(now(&game), (1, 1, Phase::Turn));
}

// ---------------------------------------------------------------- choices

#[test]
fn the_effect_comes_before_the_messenger_and_the_new_cards() {
    // Neither the Vicar, who comes next, nor a gap in the Village row can be chosen.
    let village = "philosopher woodcutter monk | vicar";
    let mut game = start(
        "gravedigger jester banker | princess",
        village,
        Deck::Castle,
    );
    assert_eq!(
        play(&mut game, 0, up("gravedigger", 0, 0)),
        [took(0, "gravedigger", 0, (0, 0), 4)]
    );
    refuse(&mut game, 0, choose(3), Rejection::BadOption);
    refuse(&mut game, 0, choose(u8::MAX), Rejection::BadOption);
    assert_eq!(
        play(&mut game, 0, choose(2)),
        [
            thrown(Some(0), Deck::Village, 2),
            gained(0, 4, 0),
            filled(Deck::Castle, 2, "princess"),
            filled(Deck::Village, 2, "vicar"),
        ]
    );
    assert_eq!(counters(&game)[0], (15, 2));

    // The Guildmaster has the sign: the Messenger waits for the decision too.
    let mut game = start(
        "guildmaster jester banker | princess",
        village,
        Deck::Castle,
    );
    play(&mut game, 0, up("guildmaster", 0, 0));
    assert_eq!(game.messenger, Deck::Castle);
    assert_eq!(
        play(&mut game, 0, choose(0)),
        [
            thrown(Some(0), Deck::Village, 0),
            gained(0, 0, 2),
            walked(Deck::Village),
            filled(Deck::Castle, 2, "princess"),
            filled(Deck::Village, 2, "vicar"),
        ]
    );
}

#[test]
fn a_choice_waits_and_nobody_else_can_act() {
    let mut game = start(CASTLE_ROW, "barbarian woodcutter monk", Deck::Village);
    refuse(&mut game, 0, choose(0), Rejection::NotNow);
    play(&mut game, 0, up("barbarian", 0, 0));
    assert_eq!(now(&game), (0, 0, Phase::Choice));
    for intent in [
        choose(0),
        key(KeyUse::Move),
        key(KeyUse::Cards),
        up("woodcutter", 0, 0),
        down("woodcutter", 0, 0),
    ] {
        for other in [1, 2, u8::MAX] {
            refuse(&mut game, other, intent, Rejection::NotYourTurn);
        }
    }
    // The one who chooses can do nothing else.
    refuse(&mut game, 0, down("woodcutter", 0, 1), Rejection::NotNow);
    play(&mut game, 0, choose(0));
    assert_eq!(now(&game), (1, 1, Phase::Turn));
}

#[test]
fn the_steward_asks_only_when_more_than_two_purses_have_room() {
    let row = "steward jester banker";
    let with = |castle: &str| {
        let players = vec![holding(castle, 15, 2), holding("", 15, 2)];
        let village = "philosopher woodcutter monk";
        let mut game = staged(setup(players, row, village, Deck::Castle));
        let happened = play(&mut game, 0, up("steward", 1, 0));
        (game, happened)
    };
    let purses = |game: &Game| -> Vec<u8> {
        let cards = game.players[0].castle.cards();
        cards.iter().map(|placed| placed.purse).collect()
    };
    let onto = |at: u8, gold: u8| Happening::Purse { seat: 0, at, gold };

    // The Vicar is full. The Farmhand has room for 4, the Steward for his own 3: both are filled.
    let (game, happened) = with("vicar:5 farmhand:1");
    assert_eq!(game.phase(), Phase::Turn);
    assert_eq!(happened[1..3], [onto(1, 4), onto(2, 3)]);
    assert_eq!(purses(&game), [5, 5, 3]);
    assert_eq!(counters(&game)[0], (15, 2), "none of it is loose gold");
    // Only his own.
    let (game, happened) = with("judge");
    assert_eq!(game.phase(), Phase::Turn);
    assert_eq!(happened[1], onto(1, 3));

    // The Beekeeper is full. Vicar (for one gold), Farmhand and Steward have room: 0·1, 0·3, 1·3.
    for (option, filled, after) in [
        (0, [onto(0, 1), onto(1, 4)], [5, 5, 9, 0]),
        (1, [onto(0, 1), onto(3, 3)], [5, 1, 9, 3]),
        (2, [onto(1, 4), onto(3, 3)], [4, 5, 9, 3]),
    ] {
        let (mut game, happened) = with("vicar:4 farmhand:1 beekeeper:9");
        assert_eq!(happened.len(), 1);
        assert_eq!(game.phase(), Phase::Choice);
        refuse(&mut game, 0, choose(3), Rejection::BadOption);
        assert_eq!(play(&mut game, 0, choose(option))[..2], filled);
        assert_eq!(purses(&game), after);
    }
    // Four with room make six pairs, by the first and then by the second.
    for (option, after) in (0..).zip([
        [5, 5, 0, 0],
        [5, 0, 9, 0],
        [5, 0, 0, 3],
        [0, 5, 9, 0],
        [0, 5, 0, 3],
        [0, 0, 9, 3],
    ]) {
        let (mut game, _) = with("vicar farmhand beekeeper");
        refuse(&mut game, 0, choose(6), Rejection::BadOption);
        play(&mut game, 0, choose(option));
        assert_eq!(purses(&game), after);
    }
}

#[test]
fn an_or_card_asks_even_when_one_side_gives_nothing() {
    // The neighbour has no Sch, so the first side is worth nothing. A gain of nothing isn't told.
    for (option, after, told) in [(0, (13, 2), None), (1, (13, 4), Some(gained(0, 0, 2)))] {
        let mut game = start(
            CASTLE_ROW,
            "barbarian woodcutter monk | vicar",
            Deck::Village,
        );
        assert_eq!(
            play(&mut game, 0, up("barbarian", 0, 0)),
            [took(0, "barbarian", 0, (0, 0), 2)]
        );
        assert_eq!(game.phase(), Phase::Choice);
        refuse(&mut game, 0, choose(2), Rejection::BadOption);
        let expected: Vec<Happening> = told
            .into_iter()
            .chain([walked(Deck::Castle), filled(Deck::Village, 2, "vicar")])
            .collect();
        assert_eq!(play(&mut game, 0, choose(option)), expected);
        assert_eq!(counters(&game), [after, (15, 2)]);
    }
    // The Banker without a purse, in the order printed: purses, then keys.
    for (option, after) in [(0, (8, 2)), (1, (8, 5))] {
        let mut game = start(CASTLE_ROW, VILLAGE_ROW, Deck::Castle);
        play(&mut game, 0, up("banker", 0, 0));
        play(&mut game, 0, choose(option));
        assert_eq!(counters(&game)[0], after);
    }
}

/// The game looks for one question on a card. A card with two would need more than that.
#[test]
fn no_card_asks_twice() {
    for card in cards() {
        let asking = card
            .effects
            .iter()
            .filter(|effect| matches!(effect, Effect::FillTwo | Effect::Discard { .. }))
            .count();
        assert!(
            asking + usize::from(card.either) <= 1,
            "{} asks more than once",
            card.slug
        );
    }
}

// ---------------------------------------------------------------- effects that reach further

#[test]
fn a_gain_names_the_cards_that_earned_it() {
    // Card, the castle it joins at 1,0, then those of the player after and the one before.
    // Each gain: gold, keys, whose castle, which places in it.
    type Row = (
        &'static str,
        [&'static str; 3],
        &'static [(u8, u8, u8, &'static [u8])],
    );
    let rows: [Row; 10] = [
        // Sch and Pea: Winemaker one each, Fisherman 2, the Doctor himself.
        (
            "doctor",
            ["winemaker knight fisherman", "", ""],
            &[(5, 0, 0, &[0, 2, 3])],
        ),
        // Fai and Pea from the Monk, nothing new from the Farmer, Nob, Sch.
        (
            "professor",
            ["monk farmer duchess", "", ""],
            &[(4, 0, 0, &[0, 2, 3])],
        ),
        // A face-down card fills its spot, but it is no Castle card.
        ("beggar", ["judge #nun", "", ""], &[(3, 0, 0, &[0, 1, 2])]),
        ("cardinal", ["judge #nun", "", ""], &[(0, 2, 0, &[0, 2])]),
        // Six spots are empty, five types are missing. No card earns that.
        ("shepherd", ["judge #nun", "", ""], &[(6, 0, 0, &[])]),
        ("carpenter", ["spice-merchant", "", ""], &[(0, 5, 0, &[])]),
        ("duchess", ["judge", "", ""], &[(0, 2, 0, &[])]),
        // The player before has more Fai. The second line counts Mil at home.
        (
            "templar",
            ["judge", "monk", "nun mother-superior knight"],
            &[(3, 0, 2, &[0, 1]), (0, 1, 0, &[1])],
        ),
        // Both have one: it is counted at the next player's.
        (
            "templar",
            ["judge", "knight monk", "nun"],
            &[(1, 0, 1, &[1]), (0, 1, 0, &[1])],
        ),
        // Gold per Pea, then keys per Village card.
        (
            "baker",
            ["farmer vicar", "", ""],
            &[(3, 0, 0, &[0, 2]), (0, 3, 0, &[0, 1, 2])],
        ),
    ];
    for (slug, castles, expected) in rows {
        let players = castles.map(|castle| holding(castle, 15, 2)).to_vec();
        let mut game = with_card_in_reach(players, 0, slug);
        let told: Vec<Happening> = play(&mut game, 0, up(slug, 1, 0))
            .into_iter()
            .filter(|happening| matches!(happening, Happening::Gain { .. }))
            .collect();
        let expected: Vec<Happening> = expected
            .iter()
            .map(|&(gold, keys, whose, from)| Happening::Gain {
                seat: 0,
                gold,
                keys,
                whose,
                from: from.to_vec(),
            })
            .collect();
        assert_eq!(told, expected, "{slug} in {castles:?}");
    }
}

#[test]
fn opponents_gain_and_the_player_who_placed_the_card_does_not() {
    // Card, own gold and keys after paying, what every other player gets.
    for (slug, own, theirs) in [
        ("his-majesty", (15 - 6, 2), (1, 0)),
        ("his-holiness", (15 - 7, 2 + 3), (0, 1)),
        ("patron", (15 - 7, 2), (2, 0)),
        ("innkeeper", (15, 2), (2, 0)),
    ] {
        let mut game = with_card_in_reach(vec![holding("", 15, 2); 3], 1, slug);
        let happened = play(&mut game, 1, up(slug, 0, 0));
        let other = (15 + theirs.0, 2 + theirs.1);
        assert_eq!(counters(&game), [other, own, other], "{slug}");
        // One line for each of them, round the table from the player after.
        let told: Vec<Happening> = happened
            .into_iter()
            .filter(|told| matches!(told, Happening::Gain { seat, .. } if *seat != 1))
            .collect();
        assert_eq!(
            told,
            [2, 0].map(|seat| gained(seat, theirs.0, theirs.1)),
            "{slug}"
        );
    }
}

#[test]
fn everyone_gains_a_key_from_the_royal_guard() {
    let mut game = with_card_in_reach(vec![holding("", 15, 2); 3], 1, "royal-guard");
    let happened = play(&mut game, 1, up("royal-guard", 0, 0));
    assert_eq!(counters(&game), [(15, 3), (11, 3), (15, 3)]);
    assert_eq!(happened[1..4], [1, 2, 0].map(|seat| gained(seat, 0, 1)));
}

#[test]
fn a_discard_pays_the_printed_price_of_the_card_thrown_away() {
    // The Squire makes cards cheaper, not less worth throwing away.
    for (slug, paid, far, costs) in [
        ("gravedigger", 3, "vicar philosopher farmer", [0, 2, 5]),
        ("guildmaster", 4, "vicar philosopher farmer", [0, 2, 5]),
        ("executioner", 0, "steward judge patron", [0, 4, 7]),
    ] {
        let from = other(info(slug).deck);
        for (slot, cost) in (0u8..).zip(costs) {
            let players = vec![holding("squire", 15, 2), holding("", 15, 2)];
            let (castle, village) = match from {
                Deck::Castle => (far.into(), format!("{slug} monk witch")),
                Deck::Village => (format!("{slug} nun prince"), far.into()),
            };
            let mut game = staged(setup(players, &castle, &village, other(from)));
            play(&mut game, 0, up(slug, 1, 0));
            let happened = play(&mut game, 0, choose(slot));

            let (gold, keys) = if slug == "guildmaster" {
                (0, cost)
            } else {
                (cost, 0)
            };
            assert_eq!(counters(&game)[0], (15 - paid + gold, 2 + keys), "{slug}");
            assert_eq!(happened[0], thrown(Some(0), from, slot));
            // A gain of nothing isn't told.
            assert_eq!(happened.contains(&gained(0, gold, keys)), cost > 0);
            let thrown_away = ids(far)[usize::from(slot)];
            assert_eq!(game.row(from).discard, [thrown_away]);
            assert_eq!(game.row(from).cards.len(), 3);
        }
    }
}

// ---------------------------------------------------------------- the end, and refusals

#[test]
fn everyone_plays_nine_turns_and_then_it_is_over() {
    for seats in 2..=5u8 {
        let mut dice = Dice(u64::from(seats));
        let mut taken = vec![0; usize::from(seats)];
        let mut game = play_out(seats, Habits::ANY, &mut dice, |before, applied, after| {
            if let Happening::Take { seat, .. } = applied.happened[0] {
                assert_eq!(seat, before.active());
                assert!(before.turn() < 9 * u16::from(seats));
                taken[usize::from(seat)] += 1;
            }
            if after.turn() > before.turn() && after.phase() != Phase::Over {
                assert_eq!(after.active(), (before.active() + 1) % seats);
            }
        });
        assert_eq!(taken, vec![9; usize::from(seats)]);
        assert_eq!(game.turn(), 9 * u16::from(seats));
        assert_eq!(game.phase(), Phase::Over);
        for seat in 0..=seats {
            let card = game.row(game.messenger).cards[0];
            let take = Intent::Take {
                card,
                spot: spot(0, 0),
                up: false,
            };
            for intent in [key(KeyUse::Cards), key(KeyUse::Move), take, choose(0)] {
                refuse(&mut game, seat, intent, Rejection::NotNow);
            }
        }
    }
}

#[test]
fn a_refused_move_changes_nothing() {
    let mut dice = Dice(3);
    let mut seen = BTreeSet::new();
    // Those who spend every key are left without one.
    let spenders = Habits {
        face_up: 100,
        key: Some(KeyUse::Cards),
    };
    for (seats, habits) in [
        (2, spenders),
        (3, Habits::ANY),
        (4, spenders),
        (5, Habits::ANY),
    ] {
        let (mut game, deal) = Game::new(seats, &mut dice).expect("a game");
        let mut steps = vec![deal];
        while game.phase() != Phase::Over {
            let seat = game.active();
            let near = game.row(game.messenger).cards.clone();
            let far = game.row(other(game.messenger)).cards.clone();
            let everything = near.iter().chain(&far).flat_map(|&card| {
                (-3..=3).flat_map(move |row| {
                    (-3..=3).flat_map(move |col| {
                        [true, false].map(|up| Intent::Take {
                            card,
                            spot: spot(row, col),
                            up,
                        })
                    })
                })
            });
            let more = [key(KeyUse::Move), key(KeyUse::Cards)]
                .into_iter()
                .chain((0..12).map(choose));
            for intent in everything.chain(more) {
                // On a copy, so that a move that is allowed doesn't change the game either.
                let mut copy = game.clone();
                if let Err(refusal) = copy.apply(seat, intent, &mut Dice(1)) {
                    let StepError::Rejected(why) = refusal else {
                        panic!("{intent:?} broke the game");
                    };
                    seen.insert(why.message());
                    refuse(&mut game, seat, intent, why);
                }
                let next = (seat + 1) % seats;
                refuse(&mut game, next, intent, Rejection::NotYourTurn);
            }
            assert_eq!(Game::replay(&steps).as_ref(), Ok(&game));
            let intent = any_move(&game, habits, &mut dice);
            let applied = game.apply(seat, intent, &mut dice);
            steps.extend(applied.expect("allowed").steps);
        }
    }
    // Every reason but the one for the wrong seat came up.
    assert_eq!(seen.len(), 7, "{seen:?}");
}

#[test]
fn every_rejection_has_its_code_and_message() {
    for (rejection, message) in [
        (Rejection::NotYourTurn, "It isn't your turn."),
        (Rejection::NotNow, "That isn't possible right now."),
        (Rejection::NotInReach, "That card is no longer in reach."),
        (Rejection::CannotPay, "You don't have enough gold for that."),
        (Rejection::BadSpot, "That card can't go there."),
        (Rejection::NoKey, "You have no key left."),
        (Rejection::KeyUsed, "You have used your key this turn."),
        (Rejection::BadOption, "Choose one of the options."),
    ] {
        let code = match rejection {
            Rejection::NotYourTurn => "NOT_YOUR_TURN",
            _ => "ILLEGAL_MOVE",
        };
        assert_eq!((rejection.code(), rejection.message()), (code, message));
        assert_eq!(rejection.to_string(), message);
    }
}

// ---------------------------------------------------------------- empty decks

#[test]
fn an_empty_deck_is_refilled_from_its_discards() {
    let mut dice = Dice(7);
    let mut dry = setup(newcomers(2), CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    dry.village.discard = ids("farmer baker squire potter");
    dry.village.deck.clear();
    let mut game = staged(dry.clone());
    let applied = game
        .apply(0, up("woodcutter", 0, 0), &mut dice)
        .expect("allowed");
    let [
        Step::Move { .. },
        Step::Shuffled {
            deck: Deck::Village,
            cards: order,
        },
    ] = applied.steps.as_slice()
    else {
        panic!("one shuffle: {:?}", applied.steps);
    };
    assert_eq!(sorted(order), sorted(&ids("farmer baker squire potter")));
    let village = game.row(Deck::Village);
    assert_eq!(village.cards, [id("philosopher"), id("monk"), order[0]]);
    assert_eq!(village.deck, &order[1..]);
    assert!(village.discard.is_empty() && !village.closed);
    // The new order is a matter of chance.
    let next: BTreeSet<CardId> = (0..40)
        .map(|number| {
            let mut game = staged(dry.clone());
            let take = game.apply(0, up("woodcutter", 0, 0), &mut Dice(number));
            take.expect("allowed");
            game.row(Deck::Village).cards[2]
        })
        .collect();
    assert_eq!(next.len(), 4);

    // One card left in the deck: it is turned up first. Then the row just thrown away is shuffled
    // in with the discards.
    dry.village.deck = ids("vicar");
    let mut game = staged(dry);
    let applied = game
        .apply(0, key(KeyUse::Cards), &mut dice)
        .expect("allowed");
    let [_, Step::Shuffled { cards: order, .. }] = applied.steps.as_slice() else {
        panic!("one shuffle: {:?}", applied.steps);
    };
    let back = ids("farmer baker squire potter philosopher woodcutter monk");
    assert_eq!(sorted(order), sorted(&back));
    let village = game.row(Deck::Village);
    assert_eq!(village.cards, [id("vicar"), order[0], order[1]]);
    assert_eq!((village.deck.len(), village.discard.len()), (5, 0));
}

#[test]
fn a_row_that_cannot_be_filled_closes() {
    let last_three = |messenger: Deck, discard: &str| {
        let mut setup = setup(newcomers(2), CASTLE_ROW, VILLAGE_ROW, messenger);
        setup.village.deck.clear();
        setup.village.discard = ids(discard);
        staged(setup)
    };
    let closed = Happening::Closed {
        deck: Deck::Village,
    };
    let gone = |game: &Game| {
        let village = game.row(Deck::Village);
        village.closed
            && village.cards.is_empty()
            && village.deck.is_empty()
            && village.discard.is_empty()
    };

    // Two cards are left and nothing to shuffle. The Messenger leaves with them.
    let mut game = last_three(Deck::Village, "");
    let happened = play(&mut game, 0, up("woodcutter", 0, 0));
    assert_eq!(happened[2..], [closed.clone(), walked(Deck::Castle)]);
    assert!(gone(&game));
    assert_eq!(game.messenger, Deck::Castle);
    assert_eq!(open(&game, Deck::Castle).len(), 3);
    // For the rest of the game a key only brings new cards, with keys or without.
    refuse(&mut game, 1, key(KeyUse::Move), Rejection::NotNow);
    play(&mut game, 1, key(KeyUse::Cards));
    refuse(&mut game, 1, key(KeyUse::Move), Rejection::NotNow);
    // The Jester's sign leads nowhere.
    game.castle.cards[0] = id("jester");
    let happened = play(&mut game, 1, up("jester", 0, 0));
    assert_eq!(game.messenger, Deck::Castle);
    assert!(!happened.contains(&walked(Deck::Village)));
    game.players[0].keys = 0;
    refuse(&mut game, 0, key(KeyUse::Move), Rejection::NotNow);
    assert!(gone(&game));

    // With the sign he is at the other row before this one closes, and stays there.
    let mut game = last_three(Deck::Village, "");
    let happened = play(&mut game, 0, up("monk", 0, 0));
    assert_eq!(happened[2..], [walked(Deck::Castle), closed.clone()]);
    assert_eq!(game.messenger, Deck::Castle);

    // One discard is enough to go on.
    let mut game = last_three(Deck::Village, "farmer");
    let applied = game
        .apply(0, up("woodcutter", 0, 0), &mut Dice(1))
        .expect("allowed");
    assert_eq!(applied.steps.len(), 2);
    assert_eq!(
        open(&game, Deck::Village),
        ["philosopher", "monk", "farmer"]
    );
    // The next card is one too many.
    let happened = play(&mut game, 1, down("farmer", 0, 0));
    assert_eq!(happened[2..], [closed, walked(Deck::Castle)]);
    assert!(gone(&game));
}

#[test]
fn a_card_that_discards_from_a_closed_row_asks_nothing_and_gives_nothing() {
    for (slug, near, messenger) in [
        ("gravedigger", "jester banker | princess", Deck::Castle),
        ("guildmaster", "jester banker | princess", Deck::Castle),
        ("executioner", "woodcutter monk | vicar", Deck::Village),
    ] {
        let near = format!("{slug} {near}");
        let mut setup = setup(newcomers(2), &near, &near, messenger);
        let next = match messenger {
            Deck::Castle => {
                setup.village = stage::Row::default();
                "princess"
            }
            Deck::Village => {
                setup.castle = stage::Row::default();
                "vicar"
            }
        };
        let mut game = staged(setup);
        // The Guildmaster and the Executioner have the sign, but there is no other row.
        assert_eq!(
            play(&mut game, 0, up(slug, 0, 0)),
            [
                Happening::Take {
                    seat: 0,
                    deck: messenger,
                    slot: 0,
                    up: true,
                    card: Some(id(slug)),
                    row: 0,
                    col: 0,
                    paid: info(slug).cost,
                },
                filled(messenger, 2, next),
            ]
        );
        assert_eq!(counters(&game)[0], (15 - info(slug).cost, 2));
        assert_eq!(game.messenger, messenger);
        assert_eq!(now(&game), (1, 1, Phase::Turn));
    }
}

#[test]
fn a_five_player_game_with_every_key_spent_on_new_cards_finishes() {
    let (mut shuffles, mut closings) = (0, 0);
    for number in 0..500u64 {
        // Never, half of the time, always face up. If nobody ever does, the Messenger stays put and
        // his row runs dry.
        let habits = Habits {
            face_up: [0, 50, 100][usize::try_from(number % 3).expect("small")],
            key: Some(KeyUse::Cards),
        };
        let game = play_out(5, habits, &mut Dice(number), |_, applied, after| {
            shuffles += applied.steps.len() - 1;
            closings += applied
                .happened
                .iter()
                .filter(|told| matches!(told, Happening::Closed { .. }))
                .count();
            assert!(!after.row(after.messenger).closed);
        });
        assert_eq!((game.turn(), game.phase()), (45, Phase::Over));
        assert!(game.players.iter().all(|one| one.castle.cards().len() == 9));
        assert!(!(game.castle.closed && game.village.closed));
    }
    assert!(shuffles > 500 && closings > 100, "{shuffles}, {closings}");
}

// ---------------------------------------------------------------- the sample game

/// "Done when" in the design. The design counts rows and columns from 1 in the finished castle;
/// here they count from the Farmer. Before each turn the rows and the Messenger are set, because
/// the other players move him in between.
#[test]
fn the_sample_game_scores_81() {
    // Card, gold paid, spot; the Messenger and the key; both rows; gold and keys after it.
    let turns = [
        "farmer 5 0 0; village; knight nun judge; baker farmer spy; 10 4",
        "princess 3 -1 0; castle cards; baron nun knight | judge princess; baker witch spy; 7 3",
        "vicar 0 -2 0; village; knight nun judge; vicar witch spy; 9 3",
        "monk 4 0 -1; village; knight jester banker; philosopher woodcutter monk; 5 5",
        "philosopher 2 -2 1; village; knight nun judge; philosopher witch spy; 3 5",
        "jester 1 -1 1; castle; knight jester banker; baker witch spy; 6 5",
        "professor 2 -2 -1; village move; knight nun professor; baker witch spy; 8 4",
        "shepherd 5 0 1; village; knight nun judge; shepherd witch spy; 4 4",
        "queen-mother 1 -1 -1; castle; queen-mother nun judge; baker witch spy; 3 4",
    ];
    let mut you = holding("", 15, 2);
    let mut points = Vec::new();
    for (number, turn) in (0u16..).zip(turns) {
        let fields: Vec<&str> = turn.split(';').collect();
        let words = |field: usize| fields[field].split_whitespace().collect::<Vec<_>>();
        let count = |word: &str| word.parse::<u8>().expect("a count");
        let line = |word: &str| word.parse::<i8>().expect("a row or a column");
        let (what, how, after) = (words(0), words(1), words(4));
        let messenger = match how[0] {
            "castle" => Deck::Castle,
            _ => Deck::Village,
        };
        // Two seats, and yours is the last, so your ninth turn ends the game.
        let mut game = staged(Setup {
            turn: 2 * number + 1,
            ..setup(
                vec![you, holding("", 15, 2)],
                fields[2],
                fields[3],
                messenger,
            )
        });
        match how.get(1) {
            Some(&"cards") => drop(play(&mut game, 0, key(KeyUse::Cards))),
            Some(_) => drop(play(&mut game, 0, key(KeyUse::Move))),
            None => {}
        }
        let happened = play(&mut game, 0, up(what[0], line(what[2]), line(what[3])));
        let Happening::Take { paid, .. } = happened[0] else {
            panic!("{turn}: {happened:?}");
        };
        assert_eq!(paid, count(what[1]), "{turn}");
        assert_eq!(
            counters(&game)[0],
            (count(after[0]), count(after[1])),
            "{turn}"
        );
        assert_eq!(game.phase() == Phase::Over, number == 8);
        you = game.players[0].clone();
        points.push(points_so_far(&you).total);
    }

    // After the Vicar: 5 gold × 2, the Princess 1 Nob × 3, the Farmer 7, 3 keys.
    // The Monk adds 3 Pea × 2, and 2 keys.
    assert_eq!((points[2], points[3], points[8]), (23, 31, 81));
    let last = points_so_far(&you);
    let scored: Vec<(&str, i32)> = you
        .castle
        .cards()
        .iter()
        .map(|placed| card(placed.card).expect("a card").slug)
        .zip(last.cards)
        .collect();
    assert_eq!(
        scored,
        [
            ("farmer", 7),
            ("princess", 12),
            ("vicar", 10),
            ("monk", 8),
            ("philosopher", 10),
            ("jester", 8),
            ("professor", 6),
            ("shepherd", 12),
            ("queen-mother", 4),
        ]
    );
    assert_eq!(last.keys, 4);
    // 2 gold on each purse, and all that was paid: 5+3+0+4+2+1+2+5+1.
    let purses = [2, 8].map(|at: usize| you.castle.cards()[at].purse);
    assert_eq!((purses, you.paid), ([2, 2], 23));
}

// ---------------------------------------------------------------- the record

#[test]
fn replaying_the_steps_gives_the_same_game() {
    for number in 0..200u64 {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let habits = Habits {
            // Every fifth game runs a deck dry.
            face_up: if number % 5 == 0 { 0 } else { 70 },
            key: (number % 3 == 0).then_some(KeyUse::Cards),
        };
        let mut dice = Dice(1000 + number);
        let (mut game, deal) = Game::new(seats, &mut dice).expect("a game");
        let mut steps = vec![deal];
        assert_eq!(Game::replay(&steps).as_ref(), Ok(&game));
        while game.phase() != Phase::Over {
            let intent = any_move(&game, habits, &mut dice);
            let applied = game
                .apply(game.active(), intent, &mut dice)
                .expect("allowed");
            steps.extend(applied.steps);
            assert_eq!(Game::replay(&steps).as_ref(), Ok(&game));
        }
        // And out of storage.
        let stored = serde_json::to_string(&steps).expect("json");
        let steps: Vec<Step> = serde_json::from_str(&stored).expect("steps");
        assert_eq!(Game::replay(&steps).as_ref(), Ok(&game));
    }
}

/// Stored games are read for years, so the shape of a step doesn't change.
#[test]
fn the_record_keeps_its_shape() {
    let steps = [
        Step::Deal {
            seats: 2,
            first: 1,
            castle: vec![CardId(6)],
            village: vec![CardId(48), CardId(39)],
        },
        Step::Shuffled {
            deck: Deck::Castle,
            cards: vec![CardId(4), CardId(3)],
        },
        Step::Move {
            seat: 1,
            intent: key(KeyUse::Cards),
        },
        Step::Move {
            seat: 1,
            intent: up("princess", -1, 0),
        },
        Step::Move {
            seat: 0,
            intent: choose(2),
        },
    ];
    let stored = json!([
        { "t": "deal", "seats": 2, "first": 1, "castle": [6], "village": [48, 39] },
        { "t": "shuffled", "deck": "castle", "cards": [4, 3] },
        { "t": "move", "seat": 1, "intent": { "t": "key", "kind": "cards" } },
        { "t": "move", "seat": 1, "intent":
            { "t": "take", "card": 6, "spot": { "row": -1, "col": 0 }, "up": true } },
        { "t": "move", "seat": 0, "intent": { "t": "choose", "option": 2 } },
    ]);
    assert_eq!(serde_json::to_value(&steps).expect("json"), stored);
    let read: Vec<Step> = serde_json::from_value(stored).expect("steps");
    assert_eq!(read, steps);
}

#[test]
fn a_record_that_does_not_fit_is_refused() {
    let mut dice = Dice(5);
    // Everybody goes face down, so the Village deck runs dry and is shuffled again.
    let habits = Habits {
        face_up: 0,
        key: Some(KeyUse::Cards),
    };
    let (mut game, deal) = Game::new(5, &mut dice).expect("a game");
    let mut steps = vec![deal];
    while !matches!(steps.last(), Some(Step::Shuffled { .. })) {
        let intent = any_move(&game, habits, &mut dice);
        let applied = game.apply(game.active(), intent, &mut dice);
        steps.extend(applied.expect("allowed").steps);
    }
    assert_eq!(Game::replay(&steps).as_ref(), Ok(&game));

    // Without a whole deal.
    assert_eq!(Game::replay(&[]).err(), Some(ReplayError::Deal));
    assert_eq!(Game::replay(&steps[1..]).err(), Some(ReplayError::Deal));
    for broken in [
        |deal: &mut Deal| *deal.0 = 1,
        |deal: &mut Deal| *deal.0 = 6,
        |deal: &mut Deal| *deal.1 = 5,
        |deal: &mut Deal| deal.2.truncate(38),
        |deal: &mut Deal| deal.2[0] = deal.2[1],
        |deal: &mut Deal| std::mem::swap(&mut deal.2[0], &mut deal.3[0]),
        |deal: &mut Deal| deal.3[0] = CardId(78),
    ] {
        let mut steps = steps.clone();
        if let Step::Deal {
            seats,
            first,
            castle,
            village,
        } = &mut steps[0]
        {
            broken(&mut (seats, first, castle, village));
        }
        assert_eq!(Game::replay(&steps).err(), Some(ReplayError::Deal));
    }
    // The first move by the wrong seat. Then the last shuffle: missing, of too few cards, of the
    // other deck, there twice. And a second deal.
    let last = steps.len() - 1;
    let changes: [(usize, Change<Vec<Step>>); 6] = [
        (1, &|steps| {
            if let Step::Move { seat, .. } = &mut steps[1] {
                *seat = (*seat + 1) % 5;
            }
        }),
        (last - 1, &|steps| steps.truncate(last)),
        (last - 1, &|steps| {
            if let Step::Shuffled { cards, .. } = &mut steps[last] {
                cards.truncate(cards.len() - 1);
            }
        }),
        (last - 1, &|steps| {
            if let Step::Shuffled { deck, .. } = &mut steps[last] {
                *deck = other(*deck);
            }
        }),
        (last + 1, &|steps| steps.push(steps[last].clone())),
        (last + 1, &|steps| steps.push(steps[0].clone())),
    ];
    for (misfit, change) in changes {
        let mut steps = steps.clone();
        change(&mut steps);
        assert_eq!(Game::replay(&steps).err(), Some(ReplayError::Step(misfit)));
    }
}

/// Seats, first player, and both decks of a [`Step::Deal`].
type Deal<'a> = (
    &'a mut u8,
    &'a mut u8,
    &'a mut Vec<CardId>,
    &'a mut Vec<CardId>,
);

// ---------------------------------------------------------------- what happened

/// The shapes under "What happened" in `docs/castle-protocol.md`.
#[test]
fn what_happened_reads_as_the_contract_says() {
    let told = [
        Happening::Key {
            seat: 1,
            kind: KeyUse::Move,
        },
        took(0, "princess", 2, (-1, 0), 3),
        Happening::Take {
            seat: 0,
            deck: Deck::Village,
            slot: 0,
            up: false,
            card: None,
            row: 0,
            col: 1,
            paid: 0,
        },
        Happening::Gain {
            seat: 0,
            gold: 2,
            keys: 0,
            whose: 1,
            from: vec![0, 3],
        },
        Happening::Purse {
            seat: 0,
            at: 4,
            gold: 2,
        },
        thrown(Some(2), Deck::Village, 1),
        thrown(None, Deck::Castle, 0),
        walked(Deck::Castle),
        filled(Deck::Village, 2, "vicar"),
        Happening::Closed { deck: Deck::Castle },
    ];
    let sent = json!([
        { "t": "key", "seat": 1, "use": "move" },
        { "t": "take", "seat": 0, "deck": "castle", "slot": 2, "up": true, "card": 6,
          "row": -1, "col": 0, "paid": 3 },
        { "t": "take", "seat": 0, "deck": "village", "slot": 0, "up": false, "card": null,
          "row": 0, "col": 1, "paid": 0 },
        { "t": "gain", "seat": 0, "gold": 2, "keys": 0, "whose": 1, "from": [0, 3] },
        { "t": "purse", "seat": 0, "at": 4, "gold": 2 },
        { "t": "discard", "seat": 2, "deck": "village", "slot": 1 },
        { "t": "discard", "seat": null, "deck": "castle", "slot": 0 },
        { "t": "messenger", "to": "castle" },
        { "t": "fill", "deck": "village", "slot": 2, "card": 48 },
        { "t": "closed", "deck": "castle" },
    ]);
    assert_eq!(serde_json::to_value(&told).expect("json"), sent);
    let read: Vec<Happening> = serde_json::from_value(sent).expect("happenings");
    assert_eq!(read, told);
}

/// Somebody who saw the table before a move and follows `happened` line by line sees the table
/// after it. That holds for each `slot`, each price and each gain.
#[test]
fn what_happened_retells_every_move() {
    let mut kinds = BTreeSet::new();
    for number in 0..300u64 {
        let habits = Habits {
            face_up: [0, 60, 100][usize::try_from(number % 3).expect("small")],
            key: (number % 4 == 0).then_some(KeyUse::Cards),
        };
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let mut dice = Dice(number);
        play_out(seats, habits, &mut dice, |before, applied, after| {
            let mut table = Table::seen(before);
            for told in &applied.happened {
                table.follow(told);
                kinds.insert(serde_json::to_value(told).expect("json")["t"].to_string());
            }
            assert_eq!(table, Table::seen(after), "{:?}", applied.happened);

            // An open row holds three; during a choice the one the card came from holds two.
            for deck in [Deck::Castle, Deck::Village] {
                let row = after.row(deck);
                let expected = match (row.closed, after.phase()) {
                    (true, _) => 0,
                    (false, Phase::Choice) if deck == after.messenger => 2,
                    (false, _) => 3,
                };
                assert_eq!(row.cards.len(), expected);
            }
            assert_each_card_is_somewhere_once(after);
        });
    }
    assert_eq!(kinds.len(), 8, "{kinds:?}");
}

/// [`gains`] is what a player is shown before a move. It has to be what the move then gives.
#[test]
fn gains_are_what_a_move_really_gives() {
    let on_purses = |player: &Player| -> u8 {
        let cards = player.castle.cards();
        cards.iter().map(|placed| placed.purse).sum()
    };
    let mut checked = BTreeSet::new();
    for number in 0..300u64 {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let mut dice = Dice(5000 + number);
        play_out(seats, Habits::ANY, &mut dice, |before, applied, after| {
            let Happening::Take {
                card: Some(taken),
                row,
                col,
                paid,
                ..
            } = applied.happened[0]
            else {
                return;
            };
            if after.phase() == Phase::Choice {
                return;
            }
            let seat = usize::from(before.active());
            let mut players = before.players.clone();
            let you = &mut players[seat];
            you.castle.0.push(placed(taken, row, col, true));
            you.gold -= paid;
            let card = card(taken).expect("a card");
            let gain = gains(card, &players, seat)[0];

            let (you, then) = (&players[seat], &after.players[seat]);
            assert_eq!(then.gold, you.gold + gain.gold, "{}", card.slug);
            assert_eq!(then.keys, you.keys + gain.keys, "{}", card.slug);
            let purses = on_purses(you) + gain.purses;
            assert_eq!(on_purses(then), purses, "{}", card.slug);
            checked.insert(card.slug);
        });
    }
    // All but the five "or" cards and the three that discard. The Steward doesn't always ask.
    assert_eq!(checked.len(), 70, "{checked:?}");
}

// ---------------------------------------------------------------- hidden cards, and set-ups

#[test]
fn a_log_line_shows_no_hidden_card() {
    let mut face = placed(CardId(55), 0, 1, true);
    assert!(format!("{face:?}").contains("55"));
    face.up = false;
    assert!(!format!("{face:?}").contains("55"));
    let mut player = holding("", 11, 22);
    player.castle.0.push(face);
    assert!(!format!("{player:?}").contains("55"));

    let (mut game, _) = Game::new(3, &mut Dice(1)).expect("a game");
    game.active = 2;
    game.turn = 8;
    assert_eq!(
        format!("{game:?}"),
        "Game { turn: 8, active: 2, phase: Turn, .. }"
    );
}

#[test]
fn a_new_game_starts_as_the_rules_say() {
    let mut first_players = BTreeSet::new();
    let mut first_cards = BTreeSet::new();
    for number in 0..60 {
        let (game, deal) = Game::new(5, &mut Dice(number)).expect("a game");
        assert_eq!(counters(&game), [(15, 2); 5]);
        assert_eq!(game.messenger, Deck::Village);
        assert_eq!((game.turn(), game.phase()), (0, Phase::Turn));
        let Step::Deal {
            seats: 5,
            first,
            castle,
            village,
        } = deal
        else {
            panic!("a deal for five");
        };
        assert_eq!(game.active(), first);
        first_players.insert(first);
        first_cards.insert(village[0]);
        for (deck, cards) in [(Deck::Castle, castle), (Deck::Village, village)] {
            assert_eq!(game.row(deck).cards, cards[..3]);
            assert_eq!(game.row(deck).deck, &cards[3..]);
            assert_eq!(cards.len(), 39);
        }
        assert_each_card_is_somewhere_once(&game);
    }
    assert_eq!(first_players.len(), 5);
    assert!(first_cards.len() > 20);
    for seats in [0, 1, 6, u8::MAX] {
        assert_eq!(
            Game::new(seats, &mut Dice(1)).err(),
            Some(CreateError::Seats)
        );
    }
}

#[test]
fn a_shuffle_is_fair() {
    /// Gives these numbers, one after the other.
    struct Fixed(Vec<u32>);
    impl Rng for Fixed {
        fn next_u32(&mut self) -> u32 {
            self.0.remove(0)
        }
    }
    // 2³² is one more than a multiple of 3 and of 5, so the highest number would favour 0. It is
    // drawn again. For 4 nothing is left over.
    assert_eq!(index_below(&mut Fixed(vec![u32::MAX, 5]), 3), 2);
    assert_eq!(index_below(&mut Fixed(vec![u32::MAX, u32::MAX, 9]), 5), 4);
    assert_eq!(index_below(&mut Fixed(vec![u32::MAX - 1, 0]), 3), 2);
    assert_eq!(index_below(&mut Fixed(vec![u32::MAX]), 4), 3);
    assert_eq!(index_below(&mut Fixed(vec![]), 1), 0);
    // Every way the dice can fall gives another of the six orders.
    let orders: BTreeSet<Vec<CardId>> = (0..3)
        .flat_map(|one| (0..2).map(move |two| vec![one, two]))
        .map(|dice| {
            let mut cards = ids("vicar monk farmer");
            shuffle(&mut Fixed(dice), &mut cards);
            cards
        })
        .collect();
    assert_eq!(orders.len(), 6);
}

#[test]
fn a_stage_refuses_what_cannot_be() {
    // Each player has two cards, so 14 of 18 turns are still to come.
    let good = || {
        let players = vec![holding("vicar monk", 3, 1), holding("steward scribe", 0, 0)];
        let village = "philosopher woodcutter farmer";
        setup(players, CASTLE_ROW, village, Deck::Village)
    };
    let with = |change: Change<Setup>| {
        let mut setup = good();
        change(&mut setup);
        stage::game(setup)
    };
    let castle = |cards: &[(&str, i8, i8, bool, u8)]| {
        let cards = cards
            .iter()
            .map(|&(slug, row, col, up, purse)| crate::Placed {
                purse,
                ..placed(id(slug), row, col, up)
            });
        stage::castle(cards.collect())
    };
    let cases: [(CreateError, Change<Setup>); 21] = [
        (CreateError::Seats, &|it| it.players.truncate(1)),
        (CreateError::Seats, &|it| it.players = newcomers(6)),
        (CreateError::Turn, &|it| it.active = 2),
        (CreateError::Turn, &|it| it.turn = 19),
        // In a castle too, twice in a deck, not a card, in the wrong row, no such card in a castle.
        (CreateError::Cards, &|it| it.village.discard = ids("vicar")),
        (CreateError::Cards, &|it| it.castle.deck.push(id("knight"))),
        (CreateError::Cards, &|it| it.castle.deck.push(CardId(78))),
        (CreateError::Cards, &|it| it.castle.cards[0] = id("baker")),
        (CreateError::Cards, &|it| {
            it.players[1].castle.0[0].card = CardId(200);
        }),
        // Two open cards; none, but some in the deck; the Messenger at a closed row.
        (CreateError::Rows, &|it| it.castle.cards.truncate(2)),
        (CreateError::Rows, &|it| it.castle.cards.clear()),
        (CreateError::Rows, &|it| it.village = stage::Row::default()),
        // Both would close: 1 card to take from the one and 13 from the other.
        (CreateError::Rows, &|it| {
            it.castle.deck.clear();
            it.village.deck.truncate(12);
        }),
        (CreateError::Rows, &|it| {
            it.castle = stage::Row::default();
            it.village.deck.truncate(13);
        }),
        // Room for seven more cards, and nine turns to go.
        (CreateError::Castle, &|it| it.turn = 0),
        (CreateError::Castle, &|it| it.turn = 3),
        // The first card not at 0,0; the second touches nothing.
        (CreateError::Castle, &|it| {
            it.players[1].castle = castle(&[("steward", 0, 1, true, 0)]);
        }),
        (CreateError::Castle, &|it| {
            let apart = [("steward", 0, 0, true, 3), ("scribe", 1, 1, true, 0)];
            it.players[1].castle = castle(&apart);
        }),
        // More than the purse holds; on a card without one; on a card that lies face down.
        (CreateError::Castle, &|it| {
            it.players[1].castle = castle(&[("steward", 0, 0, true, 4)]);
        }),
        (CreateError::Castle, &|it| {
            it.players[1].castle = castle(&[("scribe", 0, 0, true, 1)]);
        }),
        (CreateError::Castle, &|it| {
            it.players[1].castle = castle(&[("steward", 0, 0, false, 1)]);
        }),
    ];
    for (nth, (error, change)) in cases.into_iter().enumerate() {
        assert_eq!(with(change).err(), Some(error), "case {nth}");
    }

    // One card more is enough for the 14 turns.
    assert!(
        with(&|it| {
            it.castle.deck.clear();
            it.village.deck.truncate(13);
        })
        .is_ok()
    );
    // Who has just moved has a card more than the one to move, not the other way round.
    let after_a_move = |active: u8| {
        with(&|it| {
            it.turn = 5;
            it.active = active;
            let three = [("vicar", 0, 0), ("monk", 0, 1), ("scribe", 1, 1)];
            it.players[0].castle = castle(&three.map(|(slug, row, col)| (slug, row, col, true, 0)));
            it.players[1].castle = castle(&[("steward", 0, 0, true, 0)]);
        })
    };
    assert!(after_a_move(1).is_ok());
    assert_eq!(after_a_move(0).err(), Some(CreateError::Castle));
    let game = with(&|_| {}).expect("a game");
    assert_eq!(now(&game), (4, 0, Phase::Turn));
    // After the last turn the game is over.
    let game = with(&|it| it.turn = 18).expect("a game");
    assert_eq!(now(&game), (18, 0, Phase::Over));
}

// ---------------------------------------------------------------- setting up and playing

/// A generator for tests: `SplitMix64`.
struct Dice(u64);

impl Rng for Dice {
    fn next_u32(&mut self) -> u32 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        u32::try_from((z ^ (z >> 31)) >> 32).expect("32 bits")
    }
}

/// For moves that need no shuffle.
struct NoDice;

impl Rng for NoDice {
    fn next_u32(&mut self) -> u32 {
        panic!("nothing is shuffled here");
    }
}

/// A way to spoil something that was good.
type Change<'a, T> = &'a dyn Fn(&mut T);

fn ids(slugs: &str) -> Vec<CardId> {
    slugs.split_whitespace().map(id).collect()
}

fn sorted(cards: &[CardId]) -> Vec<CardId> {
    let mut cards = cards.to_vec();
    cards.sort_unstable();
    cards
}

const fn other(deck: Deck) -> Deck {
    match deck {
        Deck::Castle => Deck::Village,
        Deck::Village => Deck::Castle,
    }
}

fn newcomers(seats: usize) -> Vec<Player> {
    vec![holding("", 15, 2); seats]
}

/// Seat 0 is to move, in the first turn for which the largest castle has room.
fn setup(players: Vec<Player>, castle: &str, village: &str, messenger: Deck) -> Setup {
    let named: BTreeSet<CardId> = players
        .iter()
        .flat_map(|player| player.castle.cards())
        .map(|placed| placed.card)
        .chain(ids(&castle.replace('|', " ")))
        .chain(ids(&village.replace('|', " ")))
        .collect();
    let row = |text: &str, deck: Deck| {
        let (open, next) = text.split_once('|').unwrap_or((text, ""));
        let below = cards()
            .iter()
            .filter(|card| card.deck == deck && !named.contains(&card.id))
            .map(|card| card.id);
        stage::Row {
            cards: ids(open),
            deck: ids(next).into_iter().chain(below).collect(),
            discard: Vec::new(),
        }
    };
    let largest = players.iter().map(|player| player.castle.cards().len());
    let turn = largest.max().unwrap_or(0) * players.len();
    Setup {
        castle: row(castle, Deck::Castle),
        village: row(village, Deck::Village),
        players,
        messenger,
        active: 0,
        turn: u16::try_from(turn).expect("small"),
    }
}

fn staged(setup: Setup) -> Game {
    stage::game(setup).expect("a game that can be")
}

/// Two players who have nothing yet.
fn start(castle: &str, village: &str, messenger: Deck) -> Game {
    staged(setup(newcomers(2), castle, village, messenger))
}

/// `slug` lies first in its row, the Messenger is there, and `active` is to move.
fn with_card_in_reach(players: Vec<Player>, active: u8, slug: &str) -> Game {
    let deck = info(slug).deck;
    let (castle, village) = match deck {
        Deck::Castle => (
            format!("{slug} astronomer lookout"),
            "potter armorer spy".into(),
        ),
        Deck::Village => (
            "astronomer lookout captain".into(),
            format!("{slug} potter spy"),
        ),
    };
    staged(Setup {
        active,
        ..setup(players, &castle, &village, deck)
    })
}

fn up(slug: &str, row: i8, col: i8) -> Intent {
    Intent::Take {
        card: id(slug),
        spot: spot(row, col),
        up: true,
    }
}

fn down(slug: &str, row: i8, col: i8) -> Intent {
    Intent::Take {
        card: id(slug),
        spot: spot(row, col),
        up: false,
    }
}

const fn key(kind: KeyUse) -> Intent {
    Intent::Key { kind }
}

const fn choose(option: u8) -> Intent {
    Intent::Choose { option }
}

/// An allowed move that needs no shuffle.
fn play(game: &mut Game, seat: u8, intent: Intent) -> Vec<Happening> {
    let applied = game
        .apply(seat, intent, &mut NoDice)
        .unwrap_or_else(|error| panic!("{intent:?}: {error}"));
    assert_eq!(applied.steps, [Step::Move { seat, intent }]);
    applied.happened
}

/// A move that isn't allowed, for this reason. It leaves the game as it was and asks for no random
/// number.
#[track_caller]
fn refuse(game: &mut Game, seat: u8, intent: Intent, why: Rejection) {
    let before = game.clone();
    let error = game.apply(seat, intent, &mut NoDice).err();
    assert_eq!(error, Some(why.into()), "seat {seat}: {intent:?}");
    assert_eq!(*game, before, "{intent:?} left a trace");
}

/// Turn, active seat and phase.
fn now(game: &Game) -> (u16, u8, Phase) {
    (game.turn, game.active, game.phase)
}

fn counters(game: &Game) -> Vec<(u8, u8)> {
    let players = game.players.iter();
    players.map(|player| (player.gold, player.keys)).collect()
}

fn open(game: &Game, deck: Deck) -> Vec<&'static str> {
    let cards = game.row(deck).cards.iter();
    cards.map(|id| card(*id).expect("a card").slug).collect()
}

fn took(seat: u8, slug: &str, slot: u8, (row, col): (i8, i8), paid: u8) -> Happening {
    Happening::Take {
        seat,
        deck: info(slug).deck,
        slot,
        up: true,
        card: Some(id(slug)),
        row,
        col,
        paid,
    }
}

/// A gain no counted card earned.
const fn gained(seat: u8, gold: u8, keys: u8) -> Happening {
    Happening::Gain {
        seat,
        gold,
        keys,
        whose: seat,
        from: Vec::new(),
    }
}

const fn thrown(seat: Option<u8>, deck: Deck, slot: u8) -> Happening {
    Happening::Discard { seat, deck, slot }
}

const fn walked(to: Deck) -> Happening {
    Happening::Messenger { to }
}

fn filled(deck: Deck, slot: u8, slug: &str) -> Happening {
    Happening::Fill {
        deck,
        slot,
        card: id(slug),
    }
}

// ---------------------------------------------------------------- random games

/// How the players of a random game behave.
#[derive(Clone, Copy)]
struct Habits {
    /// How many of a hundred cards they can pay go face up.
    face_up: usize,
    /// `Some`: a key is spent on this whenever there is one. `None`: now and then, on either.
    key: Option<KeyUse>,
}

impl Habits {
    const ANY: Self = Self {
        face_up: 80,
        key: None,
    };
}

/// A move the rules allow, for the seat that is to act.
fn any_move(game: &Game, habits: Habits, dice: &mut Dice) -> Intent {
    let seat = usize::from(game.active());
    let player = &game.players[seat];
    if game.phase() == Phase::Choice {
        let options = game.options(seat).len();
        assert!(options > 1, "a choice has something to choose from");
        return choose(u8::try_from(index_below(dice, options)).expect("small"));
    }
    if player.keys > 0 && !game.key_used {
        let either = [KeyUse::Cards, KeyUse::Move][index_below(dice, 2)];
        let other_closed = game.row(other(game.messenger)).closed;
        match habits.key {
            Some(kind) => return key(kind),
            None if index_below(dice, 4) > 0 => {}
            None if other_closed => return key(KeyUse::Cards),
            None => return key(either),
        }
    }
    let row = &game.row(game.messenger).cards;
    let taken = row[index_below(dice, row.len())];
    let spots = player.castle.open_spots();
    let payable = price(player, card(taken).expect("a card")) <= player.gold;
    Intent::Take {
        card: taken,
        spot: spots[index_below(dice, spots.len())],
        up: payable && index_below(dice, 100) < habits.face_up,
    }
}

/// Play a whole game and show `look` each move, with the game before and after it.
fn play_out(
    seats: u8,
    habits: Habits,
    dice: &mut Dice,
    mut look: impl FnMut(&Game, &Applied, &Game),
) -> Game {
    let (mut game, _) = Game::new(seats, dice).expect("a game");
    while game.phase() != Phase::Over {
        let before = game.clone();
        let intent = any_move(&game, habits, dice);
        let applied = game
            .apply(game.active(), intent, dice)
            .unwrap_or_else(|error| panic!("{intent:?}: {error}"));
        look(&before, &applied, &game);
    }
    game
}

/// All 78 cards are there, none twice, except what left the game with a closed row.
fn assert_each_card_is_somewhere_once(game: &Game) {
    let mut seen = BTreeSet::new();
    let castles = game.players.iter().flat_map(|player| player.castle.cards());
    let mut all: Vec<CardId> = castles.map(|placed| placed.card).collect();
    for row in [&game.castle, &game.village] {
        all.extend(row.cards.iter().chain(&row.deck).chain(&row.discard));
    }
    assert!(all.iter().all(|card| seen.insert(*card)), "a card is twice");
    let gone = game.castle.closed || game.village.closed;
    assert_eq!(seen.len(), if gone { 76 } else { 78 });
}

/// A card in a castle as everyone sees it: row, column, front, purse.
type Seen = (i8, i8, Option<CardId>, u8);

/// What everyone at the table can see.
#[derive(Debug, PartialEq)]
struct Table {
    messenger: Deck,
    /// The Castle row, then the Village row; `None` once it is closed.
    rows: [Option<Vec<CardId>>; 2],
    /// Gold, keys and castle.
    seats: Vec<(u8, u8, Vec<Seen>)>,
}

impl Table {
    fn seen(game: &Game) -> Self {
        let row = |deck| {
            let row = game.row(deck);
            (!row.closed).then(|| row.cards.clone())
        };
        Self {
            messenger: game.messenger,
            rows: [row(Deck::Castle), row(Deck::Village)],
            seats: game
                .players
                .iter()
                .map(|player| {
                    let cards = player.castle.cards().iter().map(|placed| {
                        let front = placed.up.then_some(placed.card);
                        (placed.spot.row, placed.spot.col, front, placed.purse)
                    });
                    (player.gold, player.keys, cards.collect())
                })
                .collect(),
        }
    }

    fn row(&mut self, deck: Deck) -> &mut Vec<CardId> {
        let [castle, village] = &mut self.rows;
        let row = match deck {
            Deck::Castle => castle,
            Deck::Village => village,
        };
        row.as_mut().expect("an open row")
    }

    fn follow(&mut self, told: &Happening) {
        match *told {
            Happening::Key { seat, .. } => self.seats[usize::from(seat)].1 -= 1,
            Happening::Take {
                seat,
                deck,
                slot,
                up,
                card,
                row,
                col,
                paid,
            } => {
                assert_eq!(deck, self.messenger);
                let taken = self.row(deck).remove(usize::from(slot));
                assert_eq!(card, up.then_some(taken));
                let seat = &mut self.seats[usize::from(seat)];
                seat.0 -= paid;
                seat.2.push((row, col, card, 0));
            }
            Happening::Gain {
                seat,
                gold,
                keys,
                whose,
                ref from,
            } => {
                assert!(gold > 0 || keys > 0, "a gain of nothing is told");
                assert!(!from.is_empty() || whose == seat);
                let there = self.seats[usize::from(whose)].2.len();
                assert!(from.iter().all(|at| usize::from(*at) < there));
                assert!(from.is_sorted_by(|one, next| one < next));
                let seat = &mut self.seats[usize::from(seat)];
                seat.0 += gold;
                seat.1 += keys;
            }
            Happening::Purse { seat, at, gold } => {
                assert!(gold > 0, "nothing on a purse is told");
                self.seats[usize::from(seat)].2[usize::from(at)].3 += gold;
            }
            Happening::Discard { deck, slot, .. } => {
                self.row(deck).remove(usize::from(slot));
            }
            Happening::Messenger { to } => {
                assert_ne!(self.messenger, to);
                self.messenger = to;
            }
            Happening::Fill { deck, slot, card } => {
                let row = self.row(deck);
                assert_eq!(usize::from(slot), row.len(), "at the right end");
                row.push(card);
            }
            Happening::Closed { deck } => {
                let [castle, village] = &mut self.rows;
                *match deck {
                    Deck::Castle => castle,
                    Deck::Village => village,
                } = None;
            }
        }
    }
}
