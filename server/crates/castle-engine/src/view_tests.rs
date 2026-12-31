//! What a seat is sent, against "The view", "Your numbers" and "What is never sent" in
//! `docs/castle-protocol.md`, and "Points so far" in the design.
//!
//! The expected numbers of a set-up are worked out by hand from the design; the sums stand beside
//! them. In random games the expected numbers come from really making each move.

use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use ts_rs::TS;

use crate::rng::{index_below, shuffle};
use crate::sums::{changes, losses};
use crate::testing::{
    Dice, Habits, any_move, before_turn_four, choose, down, holding, id, ids, info, key, newcomers,
    play, play_out, setup, staged, start, up, with_card_in_reach,
};
use crate::{
    Award, AwardGiven, CardId, CardInfo, CastleCount, Change, Choice, ChoiceOption, Count, Deck,
    Effect, Gain, Game, Happening, Held, Intent, KeyUse, Leftover, Mine, Offer, Outcome, Part,
    PartKind, Phase, Placed, PlacedView, Player, Points, Row, Score, Seat, Spot, View, card, cards,
    final_points, points_so_far, price, stage,
};

/// Random games of a test. The plan's 300 are played in a release build. A debug build is much
/// slower and plays fewer: they still make over 5,000 views, and each test says below what has to
/// come up in them.
const GAMES: u64 = if cfg!(debug_assertions) { 40 } else { 300 };

// ---------------------------------------------------------------- the numbers of the sample game

#[test]
fn before_turn_four_every_number_is_as_the_design_says() {
    let game = before_turn_four();
    let view = view(&game, 0);
    // The Farmer 7 in the bottom row, the Princess 3 for herself, the Vicar 5 of the 9 gold × 2,
    // and 3 keys.
    assert_eq!((view.mine.points, view.mine.keys), (23, 3));
    let now: Vec<(u8, i32)> = view
        .mine
        .cards
        .iter()
        .map(|at| (at.at, at.points))
        .collect();
    assert_eq!(now, [(0, 7), (1, 3), (2, 10)]);

    // The Monk scores 2 per Pea in his cross: his own, and the Farmer's two in the bottom row.
    // The Vicar and he are two Fai, so there are 2 keys. 5 gold are left, enough for the Vicar.
    let monk = offer(&view, "monk");
    assert_eq!((monk.price, monk.reach, monk.payable), (4, true, true));
    assert_eq!(monk.now, [gain(0, 2, 0)]);
    assert_eq!((monk.least, monk.most), (2, 6));
    assert_eq!(monk.loses, []);
    assert_eq!(
        adds(monk),
        [
            ((-2, -1), 4),
            ((-2, 1), 4),
            ((-1, -1), 4),
            ((-1, 1), 4),
            ((0, -1), 8),
            ((0, 1), 8)
        ]
    );
    assert_eq!(
        monk.spots[4],
        Outcome {
            row: 0,
            col: -1,
            gold: 5,
            keys: 5,
            points: 31,
            adds: 8,
            parts: vec![placed_up("monk", 6), keys(2)],
        }
    );

    // The Philosopher scores 10 without a Mil. 7 gold still fill the Vicar.
    let philosopher = offer(&view, "philosopher");
    assert_eq!((philosopher.price, philosopher.least), (2, 10));
    assert!(philosopher.spots.iter().all(|spot| spot.adds == 10));

    // The Princess takes 1 gold off each Castle card. They are out of reach, and can be paid.
    for (slug, price) in [("knight", 4), ("jester", 2), ("banker", 6)] {
        let offer = offer(&view, slug);
        assert_eq!(
            (offer.price, offer.reach, offer.payable),
            (price, false, true)
        );
        assert_eq!(offer.spots.len(), 6);
    }
    // The Jester beside the Princess counts both Nob twice, and gives her one more.
    let jester = offer(&view, "jester");
    assert_eq!(jester.now, [gain(4, 0, 0)]);
    assert_eq!((jester.least, jester.most), (2, 4));
    let beside = &jester.spots[2];
    assert_eq!((beside.gold, beside.adds), (9 - 2 + 4, 7));
    assert_eq!(
        beside.parts,
        [placed_up("jester", 4), changed("princess", 3, None)]
    );
    // A card that scores nothing there still has its part.
    assert_eq!(
        offer(&view, "knight").spots[0].parts,
        [placed_up("knight", 0)]
    );

    // Face down: 6 gold and 2 keys. The Vicar is full already.
    assert_eq!(view.mine.down.len(), 6);
    for (outcome, there) in view.mine.down.iter().zip(&monk.spots) {
        assert_eq!((outcome.row, outcome.col), (there.row, there.col));
        assert_eq!((outcome.gold, outcome.keys), (15, 5));
        assert_eq!((outcome.points, outcome.adds), (25, 2));
        assert_eq!(outcome.parts, [face_down(), keys(2)]);
    }

    // The rows in the order they lie, the Castle row first.
    let offered: Vec<&str> = view
        .mine
        .offers
        .iter()
        .map(|offer| slug(offer.card))
        .collect();
    assert_eq!(
        offered,
        [
            "knight",
            "jester",
            "banker",
            "philosopher",
            "woodcutter",
            "monk"
        ]
    );
}

#[test]
fn a_card_that_loses_points_says_so_and_why() {
    let mut game = before_turn_four();
    play(&mut game, 0, up("monk", 0, -1));
    let view = view(&game, 0);
    assert_eq!(view.mine.points, 31);
    // The Monk took one of the six spots and opened another to his left.
    let philosopher = offer(&view, "philosopher");
    assert_eq!(philosopher.spots.len(), 6);
    // 5 gold, and the Philosopher costs 2: the Vicar keeps 3 × 2 of his 5 × 2.
    for outcome in &philosopher.spots {
        assert_eq!((outcome.adds, outcome.points, outcome.gold), (6, 37, 3));
        assert_eq!(
            outcome.parts,
            [placed_up("philosopher", 10), changed("vicar", -4, Some(2))]
        );
    }
    let vicar = Change {
        at: 2,
        before: 10,
        after: 6,
    };
    assert_eq!(philosopher.loses, [vicar]);
}

/// No card of today loses more on one spot than on another, so this is tested on made-up points.
#[test]
fn only_a_loss_on_every_spot_is_certain_and_only_the_smallest() {
    // Four cards now, and on three spots: always 4 less, 4 to 6 less, less on two spots only, more.
    let before = [10, 10, 10, 10];
    let scores = [[6, 4, 5, 12], [6, 6, 10, 10], [6, 5, 3, 11]].map(Vec::from);
    let loss = |at| Change {
        at,
        before: 10,
        after: 6,
    };
    assert_eq!(losses(&before, &scores), [loss(0), loss(1)]);
}

#[test]
fn gold_is_the_reason_only_when_it_explains_the_whole_change() {
    // Castle and gold, the card, then the part of another card.
    let parts = |castle: &str, gold: u8, taken: &str| -> Vec<Part> {
        let players = vec![holding(castle, gold, 0), holding("", 15, 2)];
        let game = with_card_in_reach(players, 0, taken);
        let view = view(&game, 0);
        let parts = &offer(&view, taken).spots[0].parts;
        parts.iter().skip(1).copied().collect()
    };
    // The Jester costs 3 and gives 2 for his own Nob: 1 gold of 4 has gone in the end.
    assert_eq!(parts("vicar", 4, "jester"), [changed("vicar", -2, Some(1))]);
    // The Traveler gives 3 for himself, and 3 for the Vicar who costs 0 too: 4 × 2 more.
    assert_eq!(
        parts("vicar", 1, "traveler"),
        [changed("vicar", 8, Some(-6))]
    );
    // The Innkeeper costs nothing. His 2 gold for the purse never were on the counter.
    assert_eq!(parts("vicar", 1, "innkeeper"), [changed("vicar", 4, None)]);
    // The Queen Mother costs 3 of 5, and puts 2 on the Vicar: 2 + 2 instead of 5.
    assert_eq!(
        parts("vicar", 5, "queen-mother"),
        [changed("vicar", -2, None)]
    );
    // Two purses, and the Banker who counts both, all lose by the same 2 gold. The Vicar, who was
    // placed first, is still full.
    assert_eq!(
        parts("vicar sculptor banker", 9, "philosopher"),
        [
            changed("sculptor", -4, Some(2)),
            changed("banker", -2, Some(2))
        ]
    );
    // The Locksmith scores the 2 keys, which are a part of their own too. 1 per key each.
    assert_eq!(
        parts("locksmith", 15, "judge"),
        [keys(2), changed("locksmith", 2, None)]
    );
    // The Philosopher minds the Mil, whatever it costs.
    assert_eq!(
        parts("philosopher", 15, "knight"),
        [changed("philosopher", -10, None)]
    );

    // Face down, gold comes in.
    let game = staged(setup(
        vec![holding("vicar", 1, 0), holding("", 15, 2)],
        "knight jester banker",
        "philosopher woodcutter monk",
        Deck::Village,
    ));
    let down = &view(&game, 0).mine.down[0];
    assert_eq!(
        down.parts,
        [face_down(), keys(2), changed("vicar", 8, Some(-6))]
    );
    assert_eq!(down.adds, 10);
}

#[test]
fn a_card_you_cannot_pay_has_its_numbers_but_no_spots() {
    // 1 gold. The Vicar has it on his purse as long as it isn't spent.
    let players = vec![holding("vicar farmhand", 1, 0), holding("", 15, 2)];
    let game = staged(setup(
        players,
        "knight jester banker",
        "philosopher woodcutter monk",
        Deck::Castle,
    ));
    let view = view(&game, 0);
    let monk = offer(&view, "monk");
    // The Farmhand makes him cost 3, which is still too much.
    assert_eq!((monk.price, monk.reach, monk.payable), (3, false, false));
    assert_eq!(monk.spots, []);
    assert_eq!(monk.now, [gain(0, 2, 0)]);
    // Below the Vicar 2 for his own Pea, 4 with the Farmhand's.
    assert_eq!((monk.least, monk.most), (2, 4));
    let vicar = Change {
        at: 0,
        before: 2,
        after: 0,
    };
    assert_eq!(monk.loses, [vicar]);
    // Paid down to 0, the Jester's 2 gold per Nob come after that.
    let jester = offer(&view, "jester");
    assert!(jester.reach && !jester.payable);
    assert_eq!(
        (&jester.now[..], &jester.loses[..]),
        (&[gain(2, 0, 0)][..], &[][..])
    );
    // To pay exactly is enough.
    let game = with_card_in_reach(vec![holding("", 4, 0), holding("", 15, 2)], 0, "judge");
    assert!(offer(&self::view(&game, 0), "judge").payable);
}

#[test]
fn the_other_row_is_shown_as_if_he_stood_there() {
    // The same card from the same row, with the Messenger beside it and across from it.
    let game = |messenger| {
        let players = vec![holding("vicar", 9, 2), holding("", 15, 2)];
        let castle = "knight jester banker";
        staged(setup(
            players,
            castle,
            "philosopher woodcutter monk",
            messenger,
        ))
    };
    let (near, far) = (view(&game(Deck::Castle), 0), view(&game(Deck::Village), 0));
    for (here, there) in near.mine.offers.iter().zip(&far.mine.offers) {
        assert_ne!(here.reach, there.reach);
        let reach = there.reach;
        assert_eq!(
            Offer {
                reach,
                ..here.clone()
            },
            *there
        );
    }
}

// ---------------------------------------------------------------- cards that ask

/// The Banker costs 7. With his purses the Vicar keeps 2 gold of the purse, 4 points, and the
/// Banker 2: 6 in all. With his 3 keys the Vicar has nothing, but the Locksmith, the Templar and
/// the keys have 3 each: 9 in all, so that is the best option.
#[test]
fn a_loss_is_certain_only_when_no_option_avoids_it() {
    let banker = |gold| {
        let players = vec![
            holding("vicar locksmith templar", gold, 0),
            holding("", 15, 2),
        ];
        let game = with_card_in_reach(players, 0, "banker");
        offer(&view(&game, 0), "banker").clone()
    };
    let seven = banker(7);
    let vicar = Change {
        at: 0,
        before: 10,
        after: 4,
    };
    assert_eq!(seven.loses, [vicar]);
    // The card's own points are those of the best option.
    assert_eq!((seven.least, seven.most), (0, 0));
    // With 11 gold 4 are left. The keys are still best, 17 against 15, and leave the Vicar 8. With
    // the purses 2 and 3 fill it, so he need not lose anything.
    assert_eq!(banker(11).loses, []);
}

#[test]
fn a_card_that_asks_shows_its_best_option() {
    let mut game = before_turn_four();
    play(&mut game, 0, key(KeyUse::Move));
    let before = view(&game, 0);
    assert_eq!(before.mine.points, 22);
    // 9 − 6 = 3 gold. With the purses: Vicar 5 × 2, Banker 5. With the keys: 3 × 2, 3 and 3 keys.
    let banker = offer(&before, "banker");
    assert_eq!(banker.now, [gain(0, 0, 2), gain(0, 3, 0)]);
    assert_eq!((banker.least, banker.most), (5, 5));
    assert_eq!(banker.loses, []);
    for outcome in &banker.spots {
        assert_eq!((outcome.points, outcome.adds), (27, 5));
        assert_eq!((outcome.gold, outcome.keys), (3, 2));
        assert_eq!(outcome.parts, [placed_up("banker", 5)]);
    }

    play(&mut game, 0, up("banker", 0, 1));
    let after = view(&game, 0);
    assert_eq!((after.phase, after.mine.points), (Phase::Choice, 21));
    // The gold stays on the purses: Vicar 3 × 2 to 5 × 2, Banker 3 to 5. The keys are 3 more points,
    // and then you would have 5.
    let purses = ChoiceOption {
        gold: 0,
        keys: 0,
        purses: 2,
        points: 27,
        adds: 6,
        have: Held { gold: 3, keys: 2 },
        changes: vec![change(2, 6, 10), change(3, 3, 5)],
        discard: None,
        fill: Vec::new(),
        beside: None,
        row: None,
    };
    let keys = ChoiceOption {
        keys: 3,
        purses: 0,
        points: 24,
        adds: 3,
        have: Held { gold: 3, keys: 5 },
        changes: Vec::new(),
        ..purses.clone()
    };
    assert_eq!(
        after.choice,
        Some(Choice {
            seat: 0,
            card: id("banker"),
            options: Some(vec![purses, keys]),
        })
    );
    // Everybody else sees who decides about what.
    let theirs = view(&game, 1).choice.expect("a choice");
    assert_eq!((theirs.seat, theirs.card), (0, id("banker")));
    assert_eq!(theirs.options, None);
}

#[test]
fn an_offer_with_purses_or_a_discard_to_choose_has_one_gain_the_best() {
    // Vicar room 1, Farmhand 4, Beekeeper 9, the Steward's own 3. No loose gold.
    let players = vec![
        holding("vicar:4 farmhand:1 beekeeper", 0, 0),
        holding("", 15, 2),
    ];
    let mut game = with_card_in_reach(players, 0, "steward");
    let steward = offer(&view(&game, 0), "steward").clone();
    assert_eq!(steward.now, [gain(0, 0, 13)]);
    assert!(steward.spots.iter().all(|spot| spot.adds == 26));
    play(&mut game, 0, up("steward", 1, 0));
    let options = options(&game);
    // The Farmhand's 4 and the Beekeeper's 9, the bigger one first. Nothing reaches the counters.
    assert_eq!(options[3].changes, [change(2, 0, 18), change(1, 2, 10)]);
    assert!(
        options
            .iter()
            .all(|option| option.have == Held { gold: 0, keys: 0 })
    );
    let filled: Vec<(&[u8], u8, i32)> = options
        .iter()
        .map(|option| (&option.fill[..], option.purses, option.adds))
        .collect();
    assert_eq!(
        filled,
        [
            (&[0, 1][..], 5, 10),
            (&[0, 2], 10, 20),
            (&[0, 3], 4, 8),
            (&[1, 2], 13, 26),
            (&[1, 3], 7, 14),
            (&[2, 3], 12, 24),
        ]
    );

    // The Executioner throws away a Castle card for its cost in gold: 0, 7 or 4. The Vicar holds 5,
    // so 7 gold are 10 points and 4 are 8.
    let players = || vec![holding("vicar", 0, 0), holding("", 15, 2)];
    let village = "executioner woodcutter monk";
    let game = |castle: &str| staged(setup(players(), castle, village, Deck::Village));
    let mut cheap = game("steward patron judge");
    let executioner = offer(&view(&cheap, 0), "executioner").clone();
    assert_eq!(executioner.now, [gain(7, 0, 0)]);
    assert_eq!(executioner.spots[0].gold, 7);
    assert_eq!(executioner.spots[0].adds, 10);
    play(&mut cheap, 0, up("executioner", 0, 1));
    // Of the Patron's 7 gold the Vicar holds 5 at the end; the Steward's cost is 0.
    let gold: Vec<(Held, Vec<Change>)> = self::options(&cheap)
        .into_iter()
        .map(|option| (option.have, option.changes))
        .collect();
    assert_eq!(
        gold,
        [
            (Held { gold: 0, keys: 0 }, vec![]),
            (Held { gold: 7, keys: 0 }, vec![change(0, 0, 10)]),
            (Held { gold: 4, keys: 0 }, vec![change(0, 0, 8)]),
        ]
    );
    let thrown: Vec<(Option<&str>, u8, i32)> = self::options(&cheap)
        .iter()
        .map(|option| (option.discard.map(slug), option.gold, option.points))
        .collect();
    assert_eq!(
        thrown,
        [
            (Some("steward"), 0, 0),
            (Some("patron"), 7, 10),
            (Some("judge"), 4, 8)
        ]
    );
    // Of equals the first: 5 gold and 7 fill the Vicar alike. The most he can bring is 7 all the same.
    let equal = view(&game("steward knight patron"), 0);
    let executioner = offer(&equal, "executioner");
    assert_eq!(executioner.now, [gain(5, 0, 0)]);
    assert_eq!(executioner.up_to, Some(gain(7, 0, 0)));
    // The Barbarian: 2 gold for the Sch next door, or 2 keys. On the Vicar the gold is 4 points;
    // with a full Vicar it is nothing, and the keys are 2.
    for (vicar, best) in [("vicar", (2, 0)), ("vicar:5", (0, 2))] {
        let players = vec![holding(vicar, 2, 0), holding("inventor", 15, 2)];
        let game = with_card_in_reach(players, 0, "barbarian");
        let barbarian = offer(&view(&game, 0), "barbarian").clone();
        assert_eq!(barbarian.now, [gain(2, 0, 0), gain(0, 2, 0)]);
        let there = &barbarian.spots[0];
        assert_eq!((there.gold, there.keys), best, "{vicar}");
    }
}

/// No option of today takes points from a card, so this is tested on made-up points.
#[test]
fn the_biggest_change_comes_first_up_or_down_then_the_lower_place() {
    let before = [3, 7, 5, 1, 8, 4];
    let after = [5, 7, 1, 3, 11, 0];
    assert_eq!(
        changes(&before, &after),
        [
            change(2, 5, 1),
            change(5, 4, 0),
            change(4, 8, 11),
            change(0, 3, 5),
            change(3, 1, 3),
        ]
    );
}

#[test]
fn the_most_a_card_can_bring_is_said_only_when_you_choose() {
    let up_to = |yours: &str, castle: &str, village: &str, taken: &str| {
        let players = vec![holding(yours, 9, 0), holding("", 15, 2)];
        let game = staged(setup(players, castle, village, Deck::Castle));
        let view = view(&game, 0);
        let offer = offer(&view, taken);
        (offer.now.clone(), offer.up_to)
    };
    // Without a purse no gold is a point, so the first card is as good as any, and it is free.
    let (castle, village) = ("steward knight patron", "executioner barbarian philosopher");
    assert_eq!(
        up_to("", castle, village, "executioner"),
        (vec![gain(0, 0, 0)], Some(gain(7, 0, 0)))
    );
    // Keys are points, so there the best is the most: the Philosopher's 2.
    let own = "guildmaster knight patron";
    assert_eq!(
        up_to("", own, "executioner woodcutter philosopher", "guildmaster"),
        (vec![gain(0, 2, 0)], Some(gain(0, 2, 0)))
    );
    // Purses with room for 4, 1 and the Steward's own 3. The 9 loose gold fill what he does not, so
    // any two are as good as the first. With one purse besides his, nothing is asked.
    assert_eq!(
        up_to("farmhand:1 vicar:4", castle, village, "steward"),
        (vec![gain(0, 0, 5)], Some(gain(0, 0, 7)))
    );
    assert_eq!(
        up_to("farmhand:1", castle, village, "steward"),
        (vec![gain(0, 0, 7)], None)
    );
    // An "or" card has both ways in `now`, and any other card gives what it gives.
    assert_eq!(up_to("vicar", castle, village, "barbarian").1, None);
    assert_eq!(up_to("vicar", castle, village, "patron").1, None);
}

#[test]
fn a_card_that_gives_nothing_has_one_gain_of_nothing() {
    let game = start("princess knight judge", "monk vicar baker", Deck::Castle);
    assert_eq!(offer(&view(&game, 0), "princess").now, [gain(0, 0, 0)]);
    // It discards from a row that has left the game.
    let mut closed = setup(
        newcomers(2),
        "gravedigger knight judge",
        "monk vicar baker",
        Deck::Castle,
    );
    closed.village = stage::Row::default();
    let view = view(&staged(closed), 0);
    let gravedigger = offer(&view, "gravedigger");
    assert_eq!(gravedigger.now, [gain(0, 0, 0)]);
    assert_eq!(gravedigger.spots[0].gold, 15 - 4);
}

// ---------------------------------------------------------------- against real moves

/// Each payable card on each spot, each card face down, each option and each use of a padlock: made
/// for real, by the player who is to move. A card out of reach is taken with the Messenger put beside it, and one
/// that costs too much with just enough gold.
#[test]
fn an_offer_is_what_really_happens() {
    let (mut asked, mut unlocked) = (0, 0);
    let mut paid = BTreeSet::new();
    for number in 0..GAMES {
        let mut dice = Dice(20_000 + number);
        let habits = [Habits::ANY, Habits::EXTRA][usize::from(number % 3 > 0)];
        let game = Game::new(seats(number), habits.extra, &mut dice);
        let (mut game, deal) = game.expect("a game");
        let mut steps = vec![deal];
        while game.phase() != Phase::Over {
            let copy = Game::replay(&steps).expect("a record");
            let seat = copy.active();
            let mine = view(&copy, seat).mine;
            check_points(&mine, &standing(&copy, seat));
            if copy.phase() == Phase::Choice {
                asked += 1;
                check_options(&copy, seat, &mine);
            } else if copy.phase() == Phase::Turn {
                check_offers(&copy, seat, &mine);
                let payable = mine.offers.iter().filter(|offer| offer.payable);
                paid.extend(payable.map(|offer| offer.card));
            }
            unlocked += check_padlocks(&copy, seat, &mine);
            let intent = any_move(&game, habits, &mut dice);
            let applied = game.apply(seat, intent, &mut dice).expect("allowed");
            steps.extend(applied.steps);
        }
    }
    assert!(asked > 50, "only {asked} choices came up");
    assert!(unlocked > 100, "only {unlocked} uses of a padlock came up");
    assert_eq!(
        paid.len(),
        90,
        "every card was offered at a price that could be paid"
    );
}

fn check_points(mine: &Mine, points: &Points) {
    assert_eq!((mine.points, mine.keys), (points.total, points.keys));
    let cards: Vec<(usize, i32)> = mine
        .cards
        .iter()
        .map(|card| (usize::from(card.at), card.points))
        .collect();
    let expected: Vec<(usize, i32)> = points.cards.iter().copied().enumerate().collect();
    assert_eq!(cards, expected);
}

/// Every card that can ask, put in reach of the player to move before every turn of random games,
/// and paid for. Whoever is asked can read off the whole reason for each option's points. Three
/// purses with room are rare there, so the Steward is also placed in castles made for him.
#[test]
fn every_option_gives_the_whole_reason_for_its_points() {
    let asking = |effect: &Effect| matches!(effect, Effect::FillTwo | Effect::Discard { .. });
    let (mut gains, mut purses, mut discards) = (0, 0, 0);
    let mut spots = Dice(0);
    let mut ask = |mut game: Game, info: &CardInfo| {
        let seat = game.active();
        game.players[usize::from(seat)].gold += info.cost;
        let open = you(&game, seat).castle.open_spots();
        let take = Intent::Take {
            card: info.id,
            spot: open[index_below(&mut spots, open.len())],
            up: true,
        };
        game.apply(seat, take, &mut Dice(1)).expect("allowed");
        if game.phase() != Phase::Choice {
            return;
        }
        check_options(&game, seat, &view(&game, seat).mine);
        if info.either {
            gains += 1;
        } else if info.effects.contains(&Effect::FillTwo) {
            purses += 1;
        } else {
            discards += 1;
        }
    };
    for number in 0..GAMES / 2 {
        let mut dice = Dice(30_000 + number);
        play_out(seats(number), Habits::ANY, &mut dice, |before, _, _| {
            if before.phase() != Phase::Turn {
                return;
            }
            for info in cards() {
                if !info.either && !info.effects.iter().any(asking) {
                    continue;
                }
                if let Some(game) = put_in_reach(before, info.id) {
                    ask(game, info);
                }
            }
        });
    }
    for number in 0..1_200 {
        let players = vec![with_purses(&mut Dice(40_000 + number)), holding("", 15, 2)];
        ask(with_card_in_reach(players, 0, "steward"), info("steward"));
    }
    assert!(
        gains > 1000 && purses > 1000 && discards > 1000,
        "{gains} times one of two gains, {purses} times two purses, {discards} times a discard"
    );
}

/// Somebody with two to five purses, filled at random, among other cards in any order and shape.
fn with_purses(dice: &mut Dice) -> Player {
    // The Steward, and what `with_card_in_reach` lays into the rows beside him.
    let taken = ids("steward astronomer lookout potter armorer spy");
    let free = cards().iter().filter(|card| !taken.contains(&card.id));
    let (mut purses, mut others): (Vec<&CardInfo>, Vec<&CardInfo>) =
        free.partition(|card| card.purse.is_some());
    shuffle(dice, &mut purses);
    shuffle(dice, &mut others);
    let many = 2 + index_below(dice, 4);
    purses.truncate(many);
    others.truncate(index_below(dice, 9 - many));
    purses.append(&mut others);
    shuffle(dice, &mut purses);
    let mut player = holding("", 0, 0);
    let mut placed = Vec::new();
    for card in purses {
        let open = stage::castle(placed.clone()).open_spots();
        let limit = usize::from(card.purse.unwrap_or(0));
        placed.push(Placed {
            purse: u8::try_from(index_below(dice, limit + 1)).expect("small"),
            ..Placed::new(card.id, open[index_below(dice, open.len())], true)
        });
    }
    player.castle = stage::castle(placed);
    player.gold = u8::try_from(index_below(dice, 16)).expect("small");
    player.keys = u8::try_from(index_below(dice, 6)).expect("small");
    player
}

/// The same game with `wanted` open in its row and the Messenger beside it. `None` when a castle
/// has the card, or its row has closed.
fn put_in_reach(game: &Game, wanted: CardId) -> Option<Game> {
    let mut game = game.clone();
    let deck = card(wanted).expect("a card").deck;
    game.messenger = deck;
    let row = match deck {
        Deck::Castle => &mut game.castle,
        Deck::Village => &mut game.village,
    };
    if !row.cards.contains(&wanted) {
        // It changes places with the first open card.
        let mut unseen = row.deck.iter_mut().chain(&mut row.discard);
        let there = unseen.find(|card| **card == wanted)?;
        std::mem::swap(there, row.cards.first_mut()?);
    }
    (!row.closed).then_some(game)
}

fn check_options(game: &Game, seat: u8, mine: &Mine) {
    let options = options(game);
    let results = decided(game, seat);
    assert_eq!(options.len(), results.len());
    for (option, result) in options.iter().zip(&results) {
        assert_eq!(option.points, points_so_far(result).total);
        assert_eq!(option.adds, option.points - mine.points);
        let given = gain(option.gold, option.keys, option.purses);
        assert_eq!(given, between(you(game, seat), result));
        check_reasons(option, mine, result);
    }
}

/// Each use of each padlock is made for real too. Returns how many there are.
fn check_padlocks(game: &Game, seat: u8, mine: &Mine) -> usize {
    // With turns to come, so that the keys that are left stay on their cards.
    let mut game = game.clone();
    game.turn = 0;
    let padlocks = view(&game, seat).padlocks;
    for padlock in &padlocks {
        assert_ne!(padlock.options, []);
        let use_it = |option: usize| {
            let mut game = game.clone();
            let intent = crate::testing::unlock(usize::from(padlock.at), option);
            let applied = game.apply(seat, intent, &mut Dice(1));
            applied.map(|applied| (you(&game, seat).clone(), applied.happened))
        };
        for (nth, option) in padlock.options.iter().enumerate() {
            let (result, happened) = use_it(nth).expect("allowed");
            assert_eq!(option.points, points_so_far(&result).total);
            assert_eq!(option.adds, option.points - mine.points);
            let given = gain(option.gold, option.keys, option.purses);
            assert_eq!(given, between(you(&game, seat), &result));
            check_reasons(option, mine, &result);
            let told = Happening::Unlock {
                seat,
                at: padlock.at,
                beside: option.beside,
            };
            assert_eq!(happened[0], told);
            let swept = happened.iter().filter_map(|told| match told {
                Happening::Discard { deck, .. } => Some(*deck),
                _ => None,
            });
            let swept: Vec<Deck> = swept.collect();
            let expected = match (option.row, option.discard) {
                (Some(row), None) => vec![row; 3],
                (None, Some(thrown)) => vec![card(thrown).expect("a card").deck],
                (None, None) => vec![],
                (Some(_), Some(_)) => panic!("one use throws cards away in two ways"),
            };
            assert_eq!(swept, expected);
        }
        let beyond = use_it(padlock.options.len()).expect_err("no such option");
        assert_eq!(beyond, crate::Rejection::BadOption.into());
    }
    padlocks.iter().map(|padlock| padlock.options.len()).sum()
}

/// What an option says you would hold, and that the cards and the keys explain all of its points.
fn check_reasons(option: &ChoiceOption, mine: &Mine, result: &Player) {
    let have = Held {
        gold: result.gold,
        keys: result.keys,
    };
    assert_eq!(option.have, have);
    let then = points_so_far(result);
    let mut left: Vec<i32> = mine.cards.iter().map(|card| card.points).collect();
    let mut last = (i32::MAX, 0);
    for change in &option.changes {
        let at = usize::from(change.at);
        assert_eq!((change.before, change.after), (left[at], then.cards[at]));
        assert_ne!(change.before, change.after, "a card that keeps its points");
        left[at] = change.after;
        let size = (change.after - change.before).abs();
        assert!(
            size < last.0 || size == last.0 && change.at > last.1,
            "the order of {:?}",
            option.changes
        );
        last = (size, change.at);
    }
    assert_eq!(left, then.cards, "a change that isn't listed");
    let cards: i32 = option
        .changes
        .iter()
        .map(|change| change.after - change.before)
        .sum();
    let keys = then.keys - mine.keys;
    assert_eq!(option.points - mine.points, cards + keys);
}

fn check_offers(game: &Game, seat: u8, mine: &Mine) {
    let player = you(game, seat);
    let open = player.castle.open_spots();
    let offered = mine.offers.iter().map(|offer| offer.card);
    assert!(
        offered.eq([Deck::Castle, Deck::Village].into_iter().flat_map(|deck| {
            let row = game.row(deck).cards.iter();
            row.copied()
        }))
    );
    let before = points_so_far(player);
    for offer in &mine.offers {
        let info = card(offer.card).expect("a card");
        let name = info.slug;
        assert_eq!(offer.price, price(player, info));
        assert_eq!(offer.reach, info.deck == game.messenger);
        assert_eq!(offer.payable, offer.price <= player.gold);
        assert_eq!(
            offer.spots.len(),
            if offer.payable { open.len() } else { 0 }
        );

        let mut game = game.clone();
        game.messenger = info.deck;
        let gold = &mut game.players[usize::from(seat)].gold;
        *gold = offer.price.max(*gold);
        let mut paid = you(&game, seat).clone();
        paid.gold -= offer.price;
        let mut scores = Vec::new();
        // Every way at every spot, not only the best one.
        let mut any = Vec::new();
        for (nth, spot) in open.iter().enumerate() {
            let results = taken(&game, seat, offer.card, *spot, true);
            let best = best(&results);
            scores.push(points_so_far(best).cards);
            any.extend(results.iter().map(|one| points_so_far(one).cards));
            if let Some(outcome) = offer.spots.get(nth) {
                check_outcome(outcome, *spot, player, best);
            }
            let gains: Vec<Gain> = results.iter().map(|one| between(&paid, one)).collect();
            if info.either {
                assert_eq!(offer.now, gains, "{name}");
                assert_eq!(offer.up_to, None, "{name}");
            } else {
                assert_eq!(offer.now, [between(&paid, best)], "{name}");
                let most = |of: fn(&Gain) -> u8| gains.iter().map(of).max().expect("a way");
                let up_to = gain(
                    most(|gain| gain.gold),
                    most(|gain| gain.keys),
                    most(|gain| gain.purses),
                );
                assert_eq!(offer.up_to, (gains.len() > 1).then_some(up_to), "{name}");
            }
        }
        let own = || scores.iter().map(|cards| cards[before.cards.len()]);
        assert_eq!(Some(offer.least), own().min(), "{name}");
        assert_eq!(Some(offer.most), own().max(), "{name}");
        let certain: Vec<Change> = (0u8..)
            .zip(&before.cards)
            .map(|(at, before)| Change {
                at,
                before: *before,
                after: any
                    .iter()
                    .map(|cards| cards[usize::from(at)])
                    .max()
                    .expect("an open spot"),
            })
            .filter(|loss| loss.after < loss.before)
            .collect();
        assert_eq!(offer.loses, certain, "{name}");
    }
    assert_eq!(mine.down.len(), open.len());
    for (outcome, spot) in mine.down.iter().zip(&open) {
        // It is the same for every card in reach.
        for card in &game.row(game.messenger).cards {
            let results = taken(game, seat, *card, *spot, false);
            assert_eq!(results.len(), 1, "a card face down asks nothing");
            check_outcome(outcome, *spot, player, &results[0]);
        }
    }
}

/// The counters and points afterwards, and a sum that leads there from what `before` had.
fn check_outcome(outcome: &Outcome, spot: Spot, before: &Player, after: &Player) {
    assert_eq!((outcome.row, outcome.col), (spot.row, spot.col));
    assert_eq!((outcome.gold, outcome.keys), (after.gold, after.keys));
    let (old, new) = (points_so_far(before), points_so_far(after));
    assert_eq!(outcome.points, new.total);
    assert_eq!(outcome.adds, new.total - old.total);
    let sum: i32 = outcome.parts.iter().map(|part| part.points).sum();
    assert_eq!(outcome.adds, sum, "{:?}", outcome.parts);

    // The card, the keys, then every other card whose points change, in the order placed.
    let at = old.cards.len();
    let placed = after.castle.cards()[at];
    let first = if placed.up {
        placed_up(slug(placed.card), new.cards[at])
    } else {
        face_down()
    };
    let changes = (0..at).filter(|at| new.cards[*at] != old.cards[*at]);
    let mut expected = vec![first];
    expected.extend((new.keys != old.keys).then(|| keys(new.keys - old.keys)));
    expected.extend(changes.map(|at| {
        let card = before.castle.cards()[at];
        assert!(card.up, "a face-down card has no points to change");
        Part {
            kind: PartKind::Other,
            card: Some(card.card),
            points: new.cards[at] - old.cards[at],
            spent: gold_alone(before, after, at)
                .then(|| i32::from(before.gold) - i32::from(after.gold)),
        }
    }));
    assert_eq!(outcome.parts, expected);
}

/// Whether the change of the card at `at` can only come from the counter. Only a purse is filled
/// from it. For a card that scores its own, no purse up to there may have been given gold; for the
/// Banker's sum of all purses, none at all, and no new purse may take in what is left.
fn gold_alone(before: &Player, after: &Player, at: usize) -> bool {
    let old = before.castle.cards();
    let given = |many: usize| {
        let mut both = old.iter().take(many).zip(after.castle.cards());
        both.any(|(old, new)| old.purse != new.purse)
    };
    let new = after.castle.cards().last().expect("the new card");
    let room = old.iter().map(|card| card.room()).sum::<u8>();
    match card(old[at].card).expect("a card").score {
        Score::Purse => !given(at + 1),
        Score::AllPurses => {
            !given(old.len()) && new.purse == 0 && (new.room() == 0 || after.gold <= room)
        }
        _ => false,
    }
}

/// While others play, the numbers are the ones you would have if it were your turn.
#[test]
fn you_can_plan_on_anyones_turn() {
    for number in 0..GAMES / 2 {
        let mut dice = Dice(30_000 + number);
        let habits = [Habits::ANY, Habits::EXTRA][usize::from(number % 3 == 0)];
        play_out(seats(number), habits, &mut dice, |_, _, game| {
            for seat in everyone(game) {
                let planned = view(game, seat).mine;
                let mut turn = game.clone();
                turn.active = seat;
                if game.phase() == Phase::Turn {
                    assert_eq!(planned, view(&turn, seat).mine);
                }
                if planned.down.is_empty() {
                    assert_eq!(planned.offers, []);
                    let full = you(game, seat).castle.cards().len() == 9;
                    assert!(full || game.turn() == game.turns());
                }
            }
        });
    }
}

// ---------------------------------------------------------------- the table

#[test]
fn the_table_is_sent_as_it_lies() {
    let mut game = before_turn_four();
    let sent = view(&game, 0);
    assert_eq!((sent.you, sent.active), (0, 0));
    assert_eq!((sent.turn, sent.turns), (6, 18));
    assert_eq!((sent.phase, sent.messenger), (Phase::Turn, Deck::Village));
    let row = |cards: [&str; 3], deck: u8, discard: u8| Row {
        cards: cards.map(id).into(),
        deck,
        discard,
        closed: false,
    };
    // Of the 39 Castle cards 4 lie in the castles, of the Village cards 2.
    assert_eq!(sent.rows.castle, row(["knight", "jester", "banker"], 32, 0));
    assert_eq!(
        sent.rows.village,
        row(["philosopher", "woodcutter", "monk"], 34, 0)
    );
    assert_eq!(
        (sent.happened, sent.count, sent.choice),
        (vec![], None, None)
    );
    let lies = |row, col, card: Option<&str>, purse| PlacedView {
        row,
        col,
        card: card.map(id),
        purse,
        key: false,
    };
    assert_eq!(
        sent.seats,
        [
            Seat {
                gold: 9,
                keys: 3,
                castle_off: 1,
                village_off: 0,
                castle: vec![
                    lies(0, 0, Some("farmer"), None),
                    lies(-1, 0, Some("princess"), None),
                    lies(-2, 0, Some("vicar"), Some(0)),
                ],
            },
            // The Pilgrim takes 1 off Village cards, but not face down.
            Seat {
                gold: 7,
                keys: 5,
                castle_off: 0,
                village_off: 0,
                castle: vec![
                    lies(0, 0, Some("steward"), Some(1)),
                    lies(0, 1, Some("lookout"), None),
                    lies(0, 2, None, None),
                ],
            },
        ]
    );

    // A key for new cards, and what it did.
    let happened = play(&mut game, 0, key(KeyUse::Cards));
    let sent = game.view(1, &happened).expect("a view");
    assert_eq!((sent.you, sent.happened), (1, happened));
    assert_eq!((sent.rows.village.deck, sent.rows.village.discard), (31, 3));

    // Nobody else gets a view.
    for seat in [2, 5, u8::MAX] {
        assert_eq!(game.view(seat, &[]), None);
    }
    let squires = vec![holding("squire captain", 15, 2), holding("", 15, 2)];
    let seats = view(&with_card_in_reach(squires, 0, "judge"), 1).seats;
    assert_eq!((seats[0].castle_off, seats[0].village_off), (1, 2));
}

#[test]
fn a_row_that_has_closed_is_sent_empty() {
    let mut last = setup(
        newcomers(2),
        "knight jester banker",
        "philosopher woodcutter monk",
        Deck::Village,
    );
    last.village.deck.clear();
    let mut game = staged(last);
    let happened = play(&mut game, 0, down("woodcutter", 0, 0));
    let sent = game.view(1, &happened).expect("a view");
    assert_eq!(
        sent.rows.village,
        Row {
            cards: vec![],
            deck: 0,
            discard: 0,
            closed: true
        }
    );
    assert_eq!(sent.messenger, Deck::Castle);
    assert_eq!(sent.mine.offers.len(), 3);
    assert!(sent.mine.offers.iter().all(|offer| offer.reach));
    assert_eq!(sent.key_uses, [KeyUse::Cards]);
}

#[test]
fn a_key_is_offered_only_when_it_can_be_spent() {
    let uses = |game: &Game, seat: u8| view(game, seat).key_uses;
    let mut game = before_turn_four();
    assert_eq!(uses(&game, 0), [KeyUse::Move, KeyUse::Cards]);
    assert_eq!(uses(&game, 1), [], "it is not their turn");
    play(&mut game, 0, key(KeyUse::Move));
    assert_eq!(uses(&game, 0), [], "one a turn");
    play(&mut game, 0, up("banker", 0, 1));
    assert_eq!(uses(&game, 0), [], "a choice is open");
    play(&mut game, 0, choose(0));
    assert_eq!(uses(&game, 1), [KeyUse::Move, KeyUse::Cards]);
    game.players[1].keys = 0;
    assert_eq!(uses(&game, 1), [], "no key left");
}

#[test]
fn a_view_survives_the_wire() {
    for_every_view(GAMES / 10, |_, _, _, view| {
        let sent = serde_json::to_string(view).expect("json");
        let read: View = serde_json::from_str(&sent).expect("a view");
        assert_eq!(read, *view);
    });
}

// ---------------------------------------------------------------- what is never sent

/// Only cards that lie open now are named, in the rows or face up in a castle. That holds for
/// `happened` too: what a move turned up or placed face up still lies there after it.
#[test]
fn no_view_names_a_hidden_card() {
    let mut face_down = 0;
    for_every_view(GAMES, |game, _, seat, view| {
        let mut open: BTreeSet<u64> = BTreeSet::new();
        for deck in [Deck::Castle, Deck::Village] {
            open.extend(game.row(deck).cards.iter().map(|card| u64::from(card.0)));
        }
        for placed in game.players.iter().flat_map(|one| one.castle.cards()) {
            if placed.up {
                open.insert(u64::from(placed.card.0));
            } else {
                face_down += 1;
            }
        }
        let mut named = BTreeSet::new();
        card_numbers("", &json!(view), &mut named);
        assert!(named.len() >= 3, "the cards in the rows are named");
        let hidden: Vec<&u64> = named.difference(&open).collect();
        assert!(hidden.is_empty(), "seat {seat} is told about {hidden:?}");
    });
    assert!(face_down > 1000, "only {face_down} cards lay face down");
}

/// Every number in `value` that can be a card. What else a number can be is listed here by its
/// name, so a new field counts as a card until somebody says what it is.
fn card_numbers(name: &str, value: &Value, found: &mut BTreeSet<u64>) {
    const OTHERS: [&str; 36] = [
        "you",
        "turn",
        "turns",
        "active",
        "seat",
        "whose",
        "at",
        "from",
        "fill",
        "slot",
        "row",
        "col",
        "deck",
        "gold",
        "keys",
        "purses",
        "purse",
        "castleOff",
        "villageOff",
        "paid",
        "price",
        "points",
        "adds",
        "least",
        "most",
        "before",
        "after",
        "spent",
        "order",
        "place",
        "total",
        "value",
        "seats",
        "room",
        "left",
        "beside",
    ];
    match value {
        Value::Number(number) if !OTHERS.contains(&name) => {
            found.insert(number.as_u64().expect("a card's number"));
        }
        Value::Array(items) => {
            for item in items {
                card_numbers(name, item, found);
            }
        }
        Value::Object(fields) => {
            // In a row `discard` is how many cards lie there, in an option it is a card.
            let row = fields.contains_key("closed");
            for (name, value) in fields {
                if !(row && name == "discard") {
                    card_numbers(name, value, found);
                }
            }
        }
        _ => {}
    }
}

/// Nothing hidden has any influence on what is sent, so nothing can be worked out from it either.
#[test]
fn no_view_changes_with_what_is_hidden() {
    let (mut reordered, mut swapped) = (0, 0);
    let mut dice = Dice(99);
    for_every_view(GAMES, |game, happened, seat, view| {
        let mut other_order = game.clone();
        for row in [&mut other_order.castle, &mut other_order.village] {
            let mut deck: Vec<CardId> = row.deck.drain(..).collect();
            shuffle(&mut dice, &mut deck);
            row.deck = deck.into();
        }
        if other_order != *game {
            reordered += 1;
            let same = other_order.view(seat, happened);
            assert_eq!(same.as_ref(), Some(view), "the order of a deck shows");
        }

        // Every face-down card changes places with one that is still in a deck.
        let mut other_fronts = game.clone();
        let Game {
            players,
            castle,
            village,
            ..
        } = &mut other_fronts;
        let mut unseen: Vec<&mut CardId> =
            castle.deck.iter_mut().chain(&mut village.deck).collect();
        let cards = players.iter_mut().flat_map(|one| &mut one.castle.0);
        for placed in cards.filter(|placed| !placed.up) {
            if !unseen.is_empty() {
                let nth = index_below(&mut dice, unseen.len());
                std::mem::swap(&mut placed.card, unseen.swap_remove(nth));
                swapped += 1;
            }
        }
        if other_fronts != *game {
            let same = other_fronts.view(seat, happened);
            assert_eq!(same.as_ref(), Some(view), "a face-down card shows");
        }
    });
    assert!(reordered > 1000 && swapped > 1000, "{reordered}, {swapped}");
}

#[test]
fn only_the_seat_that_chooses_gets_the_options() {
    let (mut own, mut others) = (0, 0);
    for_every_view(GAMES, |game, _, seat, view| {
        let choice = &json!(view)["choice"];
        if game.phase() != Phase::Choice {
            assert_eq!(*choice, Value::Null);
        } else if seat == game.active() {
            assert!(choice["options"].as_array().expect("options").len() > 1);
            own += 1;
        } else {
            let card = game.players[usize::from(game.active())].castle.0.last();
            let card = card.expect("the card that asks").card;
            let expected = json!({ "seat": game.active(), "card": card, "options": null });
            assert_eq!(*choice, expected);
            others += 1;
        }
    });
    assert!(own > 50 && others > 50, "{own}, {others}");
}

/// Every name in this value, however deep.
fn names(value: &Value, found: &mut BTreeSet<String>) {
    match value {
        Value::Array(items) => items.iter().for_each(|item| names(item, found)),
        Value::Object(fields) => {
            for (name, value) in fields {
                found.insert(name.clone());
                names(value, found);
            }
        }
        _ => {}
    }
}

/// Before the count nothing outside `mine` and one's own options has a name that isn't known to be
/// public, everybody is sent the same table, and `mine` is about one's own castle.
#[test]
fn a_rivals_points_are_not_sent_before_the_count() {
    const PUBLIC: [&str; 45] = [
        "you",
        "turn",
        "turns",
        "phase",
        "active",
        "messenger",
        "rows",
        "castle",
        "village",
        "seats",
        "keyUses",
        "choice",
        "leftover",
        "happened",
        "count",
        "extra",
        "padlocks", // the view
        "cards",
        "deck",
        "discard",
        "closed", // a row
        "gold",
        "keys",
        "castleOff",
        "villageOff", // a seat
        "row",
        "col",
        "card",
        "purse",
        "key", // a card in a castle
        "seat",
        "options", // a choice
        "purses",  // the leftover gold
        "t",
        "use",
        "slot",
        "up",
        "paid",
        "whose",
        "from",
        "at",
        "to",
        "left",
        "beside", // what happened
        "mine",
    ];
    for_every_view(GAMES, |game, happened, seat, view| {
        if game.phase() == Phase::Over {
            assert!(view.count.is_some());
            return;
        }
        assert_eq!(view.count, None);
        let own = standing(game, seat);
        assert_eq!((view.mine.points, view.mine.keys), (own.total, own.keys));

        let mut public = view.clone();
        public.mine = Mine {
            points: 0,
            keys: 0,
            cards: vec![],
            offers: vec![],
            down: vec![],
        };
        public.padlocks = vec![];
        if let Some(choice) = &mut public.choice {
            choice.options = None;
        }
        if let Some(leftover) = &mut public.leftover {
            leftover.purses = None;
        }
        let mut sent = json!(public);
        sent["mine"] = Value::Null;
        let mut found = BTreeSet::new();
        names(&sent, &mut found);
        let private: Vec<&String> = found
            .iter()
            .filter(|name| !PUBLIC.contains(&name.as_str()))
            .collect();
        assert!(private.is_empty(), "seat {seat} is sent {private:?}");

        // The same for everybody but for whose view it is, and what it says of a seat is what
        // that seat holds.
        if seat != 0 {
            let mut first = json!(game.view(0, happened));
            for own in ["you", "keyUses", "padlocks", "mine"] {
                first[own] = sent[own].clone();
            }
            if first["choice"] != Value::Null {
                first["choice"]["options"] = Value::Null;
            }
            if first["leftover"] != Value::Null {
                first["leftover"]["purses"] = Value::Null;
            }
            assert_eq!(first, sent);
        }
        let held = game.players.iter().map(|one| (one.gold, one.keys));
        assert!(held.eq(public.seats.iter().map(|one| (one.gold, one.keys))));
    });
}

// ---------------------------------------------------------------- the contract

/// Every type of this task, field by field, against its block in `docs/castle-protocol.md`.
#[test]
fn the_types_read_as_the_contract_says() {
    let cfg = ts_rs::Config::new();
    let contract = include_str!("../../../../docs/castle-protocol.md");
    let contract = plain(contract);
    // The contract writes these three out where they are used.
    let written_out = [
        ("Phase", Phase::inline(&cfg)),
        ("Choice", Choice::inline(&cfg)),
        ("Award", Award::inline(&cfg)),
        ("CardId", "number".into()),
    ];
    for declared in [
        View::decl(&cfg),
        Row::decl(&cfg),
        Seat::decl(&cfg),
        PlacedView::decl(&cfg),
        Mine::decl(&cfg),
        Offer::decl(&cfg),
        Gain::decl(&cfg),
        Outcome::decl(&cfg),
        Part::decl(&cfg),
        ChoiceOption::decl(&cfg),
        crate::Padlock::decl(&cfg),
        Leftover::decl(&cfg),
        Count::decl(&cfg),
        CastleCount::decl(&cfg),
        AwardGiven::decl(&cfg),
    ] {
        let mut generated = plain(&declared);
        for (name, inline) in &written_out {
            for end in [';', '|', '[', '}'] {
                generated = generated.replace(
                    &format!(":{name}{end}"),
                    &format!(":{}{end}", plain(inline)),
                );
            }
        }
        // `type View = {…};` is `interface View {…}` there.
        let (name, fields) = generated
            .strip_prefix("type")
            .and_then(|rest| rest.split_once('='))
            .expect("a declaration");
        let fields = fields.trim_end_matches(';');
        assert!(
            contract.contains(&format!("interface{name}{fields}")),
            "not in the contract: {name} {fields}"
        );
    }
}

/// TypeScript without comments and spaces, with one way to write a list, a text and a separator.
fn plain(source: &str) -> String {
    let mut text = String::new();
    let mut rest = source;
    while let Some((before, comment)) = rest.split_once("/**") {
        text.push_str(before);
        rest = comment.split_once("*/").expect("the comment ends").1;
    }
    text.push_str(rest);
    let mut text: String = text.chars().filter(|sign| !sign.is_whitespace()).collect();
    while let Some(start) = text.rfind("Array<") {
        let end = start + text[start..].find('>').expect("the list ends");
        text = format!(
            "{}{}[]{}",
            &text[..start],
            &text[start + "Array<".len()..end],
            &text[end + 1..]
        );
    }
    text.replace('\'', "\"")
        .replace(',', ";")
        .replace(";}", "}")
}

/// The names and shapes in JSON, on the sample game.
#[test]
fn the_view_reads_as_the_contract_says() {
    let mut game = before_turn_four();
    let sent = json!(view(&game, 0));
    assert_eq!(sent["keyUses"], json!(["move", "cards"]));
    assert_eq!(sent["phase"], json!("turn"));
    assert_eq!(sent["choice"], Value::Null);
    assert_eq!(sent["count"], Value::Null);
    let village = [id("philosopher"), id("woodcutter"), id("monk")];
    assert_eq!(
        sent["rows"]["village"],
        json!({ "cards": village, "deck": 34, "discard": 0, "closed": false })
    );
    assert_eq!(
        sent["seats"][1],
        json!({
            "gold": 7, "keys": 5, "castleOff": 0, "villageOff": 0,
            "castle": [
                { "row": 0, "col": 0, "card": 0, "purse": 1, "key": false },
                { "row": 0, "col": 1, "card": id("lookout"), "purse": null, "key": false },
                { "row": 0, "col": 2, "card": null, "purse": null, "key": false },
            ]
        })
    );
    assert_eq!(sent["mine"]["cards"][2], json!({ "at": 2, "points": 10 }));
    let mut monk = sent["mine"]["offers"][5].clone();
    monk["spots"] = monk["spots"][4].clone();
    assert_eq!(
        monk,
        json!({
            "card": id("monk"), "price": 4, "reach": true, "payable": true,
            "now": [{ "gold": 0, "keys": 2, "purses": 0 }], "upTo": null,
            "least": 2, "most": 6, "loses": [],
            "spots": {
                "row": 0, "col": -1, "gold": 5, "keys": 5, "points": 31, "adds": 8,
                "parts": [
                    { "kind": "card", "card": id("monk"), "points": 6, "spent": null },
                    { "kind": "keys", "card": null, "points": 2, "spent": null },
                ]
            }
        })
    );
    assert_eq!(
        sent["mine"]["down"][0]["parts"][0],
        json!({ "kind": "down", "card": null, "points": 0, "spent": null })
    );

    play(&mut game, 0, up("monk", 0, -1));
    let sent = json!(view(&game, 0));
    let philosopher = &sent["mine"]["offers"][3];
    assert_eq!(
        philosopher["loses"],
        json!([{ "at": 2, "before": 10, "after": 6 }])
    );
    assert_eq!(
        philosopher["spots"][0]["parts"][1],
        json!({ "kind": "other", "card": id("vicar"), "points": -4, "spent": 2 })
    );

    let mut game = with_card_in_reach(newcomers(2), 0, "guildmaster");
    play(&mut game, 0, up("guildmaster", 0, 0));
    // The Armorer in the middle of the other row costs 3.
    assert_eq!(
        json!(view(&game, 0))["choice"]["options"][1],
        json!({
            "gold": 0, "keys": 3, "purses": 0, "points": 5, "adds": 3,
            "have": { "gold": 10, "keys": 5 }, "changes": [],
            "discard": id("armorer"), "fill": [], "beside": null, "row": null
        })
    );

    let mut game = with_card_in_reach(
        vec![holding("vicar", 9, 0), holding("", 15, 2)],
        0,
        "banker",
    );
    play(&mut game, 0, up("banker", 0, 1));
    assert_eq!(
        json!(view(&game, 0))["choice"]["options"][0]["changes"],
        json!([{ "at": 0, "before": 4, "after": 8 }, { "at": 1, "before": 2, "after": 4 }])
    );
}

// ---------------------------------------------------------------- speed

/// The time for all five views of a five-player game after each move. `cargo test --release
/// view_speed -- --nocapture` prints it.
#[test]
fn view_speed() {
    let (mut slowest, mut all, mut moves) = (Duration::ZERO, Duration::ZERO, 0);
    let games = if cfg!(debug_assertions) { 1 } else { 100 };
    for number in 0..games {
        play_out(5, Habits::ANY, &mut Dice(number), |_, applied, game| {
            let start = Instant::now();
            for seat in everyone(game) {
                assert!(game.view(seat, &applied.happened).is_some());
            }
            let time = start.elapsed();
            slowest = slowest.max(time);
            all += time;
            moves += 1;
        });
    }
    let usual = all / moves;
    println!("five views after one move: {usual:?} on average, {slowest:?} at most");
    if !cfg!(debug_assertions) {
        assert!(usual < Duration::from_millis(5), "{usual:?}");
    }
}

// ---------------------------------------------------------------- looking at a view

fn view(game: &Game, seat: u8) -> View {
    game.view(seat, &[]).expect("a seat of the game")
}

/// The options of the seat that chooses.
fn options(game: &Game) -> Vec<ChoiceOption> {
    let choice = view(game, game.active()).choice.expect("a choice");
    choice.options.expect("options")
}

fn offer<'a>(view: &'a View, slug: &str) -> &'a Offer {
    let mut offers = view.mine.offers.iter();
    offers
        .find(|offer| offer.card == id(slug))
        .unwrap_or_else(|| panic!("{slug} is not offered"))
}

fn adds(offer: &Offer) -> Vec<((i8, i8), i32)> {
    let spots = offer.spots.iter();
    spots.map(|at| ((at.row, at.col), at.adds)).collect()
}

fn slug(id: CardId) -> &'static str {
    card(id).expect("a card").slug
}

const fn gain(gold: u8, keys: u8, purses: u8) -> Gain {
    Gain { gold, keys, purses }
}

const fn change(at: u8, before: i32, after: i32) -> Change {
    Change { at, before, after }
}

fn placed_up(slug: &str, points: i32) -> Part {
    Part {
        kind: PartKind::Card,
        card: Some(id(slug)),
        points,
        spent: None,
    }
}

const fn face_down() -> Part {
    Part {
        kind: PartKind::Down,
        card: None,
        points: 0,
        spent: None,
    }
}

const fn keys(points: i32) -> Part {
    Part {
        kind: PartKind::Keys,
        card: None,
        points,
        spent: None,
    }
}

fn changed(slug: &str, points: i32, spent: Option<i32>) -> Part {
    Part {
        kind: PartKind::Other,
        card: Some(id(slug)),
        points,
        spent,
    }
}

// ---------------------------------------------------------------- random games

/// 2 to 5, one after the other.
fn seats(number: u64) -> u8 {
    2 + u8::try_from(number % 4).expect("small")
}

fn everyone(game: &Game) -> std::ops::Range<u8> {
    0..u8::try_from(game.players.len()).expect("small")
}

fn you(game: &Game, seat: u8) -> &Player {
    &game.players[usize::from(seat)]
}

/// What the castle of `seat` is worth now: with the gold they hold where it could go, until they
/// have to say where it goes.
fn standing(game: &Game, seat: u8) -> Points {
    match game.phase() {
        Phase::Turn | Phase::Choice | Phase::Padlock => points_so_far(you(game, seat)),
        Phase::Purses | Phase::Over => final_points(you(game, seat)),
    }
}

/// The view of every seat after the deal and after every move of random games, up to the count. In
/// every third game half of the cards go face down, every fifth runs a deck dry, and every second
/// has the extra cards.
fn for_every_view(games: u64, mut look: impl FnMut(&Game, &[Happening], u8, &View)) {
    for number in 0..games {
        let habits = Habits {
            face_up: match number {
                _ if number % 5 == 0 => 0,
                _ if number % 3 == 0 => 50,
                _ => 85,
            },
            key: (number % 5 == 0).then_some(KeyUse::Cards),
            extra: number % 2 == 1,
        };
        // The same dice deal the same game, so this is the one that is played out.
        let mut same = Dice(10_000 + number);
        let (dealt, _) = Game::new(seats(number), habits.extra, &mut same).expect("a game");
        for seat in everyone(&dealt) {
            look(&dealt, &[], seat, &view(&dealt, seat));
        }
        let mut dice = Dice(10_000 + number);
        play_out(seats(number), habits, &mut dice, |_, applied, game| {
            for seat in everyone(game) {
                let view = game.view(seat, &applied.happened).expect("a view");
                look(game, &applied.happened, seat, &view);
            }
        });
    }
}

/// The player at `seat` after taking the card for real. One for each way to decide, if it asks.
fn taken(game: &Game, seat: u8, card: CardId, spot: Spot, up: bool) -> Vec<Player> {
    let mut game = game.clone();
    // With turns to come, so that the keys on cards stay there.
    game.turn = 0;
    let take = Intent::Take { card, spot, up };
    game.apply(seat, take, &mut Dice(1)).expect("allowed");
    if game.phase() == Phase::Choice {
        decided(&game, seat)
    } else {
        vec![you(&game, seat).clone()]
    }
}

/// The player at `seat` after each way to decide the open choice, until there is no such option.
fn decided(game: &Game, seat: u8) -> Vec<Player> {
    (0..)
        .map_while(|option| {
            let mut game = game.clone();
            game.turn = 0;
            let applied = game.apply(seat, choose(option), &mut Dice(1));
            applied.ok().map(|_| you(&game, seat).clone())
        })
        .collect()
}

/// The one with the most points; of equals the first.
fn best(results: &[Player]) -> &Player {
    let most = results.iter().map(|one| points_so_far(one).total).max();
    let mut best = results
        .iter()
        .filter(|one| Some(points_so_far(one).total) == most);
    best.next().expect("a result")
}

/// What `after` has more than `before`: gold, keys, and gold on purses.
fn between(before: &Player, after: &Player) -> Gain {
    let on_purses = |player: &Player| {
        let cards = player.castle.cards().iter();
        cards.map(|placed| placed.purse).sum::<u8>()
    };
    gain(
        after.gold - before.gold,
        after.keys - before.keys,
        on_purses(after) - on_purses(before),
    )
}
