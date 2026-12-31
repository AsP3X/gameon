//! Padlocks, against "The rules" in
//! `docs/superpowers/specs/2026-12-31-castle-combo-extra-cards-design.md`.
//!
//! Castles are written as in `card_tests`. The gains are worked out by hand from the cards, and the
//! sums stand beside them. That every use does what its option says, in games of any kind, is in
//! `view_tests`.

use crate::stage::{self, Setup};
use crate::testing::{
    Dice, NoDice, choose, down, holding, id, ids, key, play, setup, staged, stow, unlock, up,
};
use crate::{
    CardId, ChoiceOption, Deck, Game, Happening, Intent, KeyUse, Phase, Player, Rejection, Step,
    StepError,
};

const CASTLE_ROW: &str = "knight jester banker | princess nun judge";
const VILLAGE_ROW: &str = "philosopher woodcutter monk | vicar farmer baker";

/// You, to move, and somebody who has as many turns to go. The Messenger stands at the Village row.
fn you_with(castle: &str) -> Game {
    let players = vec![holding(castle, 15, 2), holding("", 15, 2)];
    staged(setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village))
}

/// The padlocks of the seat to move, by the place of the card.
fn padlocks(game: &Game) -> Vec<(u8, Vec<ChoiceOption>)> {
    let view = game.view(game.active(), &[]).expect("a view");
    let all = view.padlocks.into_iter();
    all.map(|padlock| (padlock.at, padlock.options)).collect()
}

/// The places of the cards whose padlock the seat to move can use.
fn usable(game: &Game) -> Vec<u8> {
    padlocks(game).into_iter().map(|(at, _)| at).collect()
}

/// The options of the only padlock there is.
fn options(game: &Game) -> Vec<ChoiceOption> {
    let mut all = padlocks(game);
    assert_eq!(all.len(), 1, "one padlock");
    all.remove(0).1
}

fn refused(game: &Game, seat: u8, intent: Intent) -> Rejection {
    let mut copy = game.clone();
    match copy.apply(seat, intent, &mut Dice(1)) {
        Err(StepError::Rejected(why)) => why,
        other => panic!("{intent:?} should be refused, but {other:?}"),
    }
}

const fn used(seat: u8, at: u8, beside: Option<u8>) -> Happening {
    Happening::Unlock { seat, at, beside }
}

fn counters(game: &Game) -> Vec<(u8, u8)> {
    let players = game.players.iter();
    players.map(|one| (one.gold, one.keys)).collect()
}

// ---------------------------------------------------------------- the key on the card

#[test]
fn a_key_lies_on_the_card_when_it_is_placed_face_up() {
    let start = || {
        let players = vec![holding("", 15, 2), holding("", 15, 2)];
        let castle = "relic-guard jester banker";
        staged(setup(players, castle, VILLAGE_ROW, Deck::Castle))
    };
    let key_on = |game: &Game| game.view(1, &[]).expect("a view").seats[0].castle[0].key;
    let mut game = start();
    // It is a point more already, because it joins the others at the end.
    let offers = game.view(0, &[]).expect("a view").mine.offers;
    assert_eq!((offers[0].spots[0].adds, offers[0].spots[0].keys), (1, 2));
    play(&mut game, 0, up("relic-guard", 0, 0));
    assert!(key_on(&game));
    assert_eq!(counters(&game)[0], (15, 2), "it comes from the supply");
    let mine = game.view(0, &[]).expect("a view").mine;
    assert_eq!((mine.points, mine.keys), (3, 3));

    let mut game = start();
    play(&mut game, 0, down("relic-guard", 0, 0));
    assert!(!key_on(&game));
    assert_eq!(counters(&game)[0], (21, 4));
}

#[test]
fn a_padlock_costs_its_own_key_and_no_other() {
    // 1 gold for each Castle card: the Cartographer and the Lookout.
    let mut game = you_with("cartographer lookout farmhand / #pilgrim");
    let option = &options(&game)[0];
    assert_eq!((option.gold, option.keys, option.purses), (2, 0, 0));
    assert_eq!((option.have.gold, option.have.keys), (17, 2));
    // 15 gold fill the Farmhand already, so all it changes is the point for the key.
    assert_eq!((option.adds, option.beside, option.row), (-1, None, None));
    let happened = play(&mut game, 0, unlock(0, 0));
    let gain = Happening::Gain {
        seat: 0,
        gold: 2,
        keys: 0,
        whose: 0,
        from: vec![0, 1],
    };
    assert_eq!(happened, [used(0, 0, None), gain]);
    assert_eq!(counters(&game)[0], (17, 2));
    assert!(!game.players[0].castle.cards()[0].key);
    // Your turn goes on.
    assert_eq!(
        (game.turn(), game.active(), game.phase()),
        (8, 0, Phase::Turn)
    );
    assert_eq!(padlocks(&game), []);
}

#[test]
fn it_goes_with_the_key_of_the_turn_in_any_order() {
    let mut game = you_with("cartographer lookout");
    play(&mut game, 0, unlock(0, 0));
    play(&mut game, 0, key(KeyUse::Move));
    assert_eq!(counters(&game)[0], (17, 1));

    let mut game = you_with("cartographer lookout");
    play(&mut game, 0, key(KeyUse::Move));
    assert_eq!(usable(&game), [0]);
    play(&mut game, 0, unlock(0, 0));
    assert_eq!(counters(&game)[0], (17, 1));

    // Without a key of your own too.
    let mut game = you_with("cartographer lookout");
    game.players[0].keys = 0;
    play(&mut game, 0, unlock(0, 0));
    assert_eq!(counters(&game)[0], (17, 0));
}

#[test]
fn one_padlock_a_turn_and_each_only_once() {
    // The Bell-Ringer gives 2 gold for the Lookout's Mil.
    let mut game = you_with("cartographer bell-ringer lookout");
    assert_eq!(usable(&game), [0, 1]);
    play(&mut game, 0, unlock(0, 0));
    assert_eq!(usable(&game), [0_u8; 0]);
    assert_eq!(refused(&game, 0, unlock(1, 0)), Rejection::PadlockUsed);
    assert_eq!(refused(&game, 0, unlock(0, 0)), Rejection::PadlockUsed);
    // So nobody is asked at the end of this turn.
    play(&mut game, 0, up("woodcutter", 1, 0));
    assert_eq!((game.active(), game.phase()), (1, Phase::Turn));
    play(&mut game, 1, down("philosopher", 0, 0));
    // On the next one the other can be used, and the first never again.
    assert_eq!((game.active(), usable(&game)), (0, vec![1]));
    assert_eq!(refused(&game, 0, unlock(0, 0)), Rejection::NoPadlock);
    play(&mut game, 0, unlock(1, 0));
}

#[test]
fn only_the_player_whose_turn_it_is_can_use_one() {
    let players = vec![
        holding("cartographer lookout", 15, 2),
        holding("bell-ringer captain", 15, 2),
    ];
    let game = staged(setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village));
    assert_eq!(refused(&game, 1, unlock(0, 0)), Rejection::NotYourTurn);
    assert_eq!(game.view(1, &[]).expect("a view").padlocks, []);
    assert_eq!(usable(&game), [0]);
}

#[test]
fn what_is_no_padlock_or_no_option_is_refused() {
    let game = you_with("cartographer lookout -bell-ringer / #relic-guard");
    // A card without one, one that was used, one face down, and no card at all.
    for at in [1, 2, 3, 4, 9, 200] {
        assert_eq!(refused(&game, 0, unlock(at, 0)), Rejection::NoPadlock);
    }
    assert_eq!(refused(&game, 0, unlock(0, 1)), Rejection::BadOption);
    assert_eq!(refused(&game, 0, Intent::EndTurn), Rejection::NotNow);
    // It would give nothing: there is no Fai.
    let game = you_with("relic-guard lookout");
    assert_eq!(padlocks(&game), []);
    assert_eq!(refused(&game, 0, unlock(0, 0)), Rejection::NoPadlock);
}

// ---------------------------------------------------------------- the end of a turn

#[test]
fn the_turn_waits_at_its_end_for_a_padlock_that_can_be_used() {
    let ready = || {
        let mut game = you_with("cartographer lookout");
        play(&mut game, 0, up("woodcutter", 1, 0));
        game
    };
    let mut game = ready();
    // The card has done what it does, and both rows are full.
    assert_eq!((game.active(), game.phase()), (0, Phase::Padlock));
    let village = &game.view(0, &[]).expect("a view").rows.village;
    assert_eq!(village.cards, ids("philosopher monk vicar"));
    // Nothing but a padlock or the end of the turn is left.
    for intent in [key(KeyUse::Move), up("monk", 0, -1), choose(0), stow(&[])] {
        assert_eq!(refused(&game, 0, intent), Rejection::NotNow);
    }
    for intent in [Intent::EndTurn, unlock(0, 0)] {
        assert_eq!(refused(&game, 1, intent), Rejection::NotYourTurn);
    }
    let theirs = game.view(1, &[]).expect("a view");
    assert_eq!((theirs.phase, theirs.active), (Phase::Padlock, 0));
    assert_eq!(theirs.padlocks, []);

    let gold = counters(&game)[0].0;
    assert_eq!(
        play(&mut game, 0, Intent::EndTurn),
        [Happening::EndTurn { seat: 0 }]
    );
    assert_eq!(
        (game.turn(), game.active(), game.phase()),
        (5, 1, Phase::Turn)
    );
    assert_eq!(counters(&game)[0].0, gold);

    // Using it ends the turn as well.
    let mut game = ready();
    play(&mut game, 0, unlock(0, 0));
    assert_eq!(
        (game.turn(), game.active(), game.phase()),
        (5, 1, Phase::Turn)
    );
    assert_eq!(counters(&game)[0].0, gold + 2);
}

#[test]
fn a_card_can_be_used_in_the_turn_it_is_placed() {
    let players = vec![holding("lookout", 15, 2), holding("", 15, 2)];
    let castle = "cartographer jester banker";
    let mut game = staged(setup(players, castle, VILLAGE_ROW, Deck::Castle));
    play(&mut game, 0, up("cartographer", 0, 1));
    assert_eq!((game.phase(), usable(&game)), (Phase::Padlock, vec![1]));
    play(&mut game, 0, unlock(1, 0));
    assert_eq!(counters(&game)[0], (15 - 3 + 2, 2));
}

#[test]
fn nobody_is_asked_about_a_key_that_could_only_be_wasted() {
    // No Fai in the castle, so the Relic Guard gives nothing.
    let mut game = you_with("relic-guard lookout");
    play(&mut game, 0, up("woodcutter", 1, 0));
    assert_eq!((game.active(), game.phase()), (1, Phase::Turn));
    assert!(game.players[0].castle.cards()[0].key, "it waits");
    // The Monk is the first.
    play(&mut game, 1, down("philosopher", 0, 0));
    play(&mut game, 0, up("monk", 1, 1));
    assert_eq!((game.phase(), options(&game)[0].gold), (Phase::Padlock, 2));
}

#[test]
fn the_question_of_a_card_comes_before_the_one_about_the_padlock() {
    let players = vec![holding("cartographer lookout", 15, 2), holding("", 15, 2)];
    let castle = "guildmaster jester banker";
    let mut game = staged(setup(players, castle, VILLAGE_ROW, Deck::Castle));
    play(&mut game, 0, up("guildmaster", 1, 0));
    assert_eq!((game.phase(), padlocks(&game)), (Phase::Choice, vec![]));
    assert_eq!(refused(&game, 0, unlock(0, 0)), Rejection::NotNow);
    assert_eq!(refused(&game, 0, Intent::EndTurn), Rejection::NotNow);
    play(&mut game, 0, choose(0));
    assert_eq!((game.active(), game.phase()), (0, Phase::Padlock));
    // The third Castle card counts now.
    assert_eq!(options(&game)[0].gold, 3);
}

// ---------------------------------------------------------------- what they do

/// One castle for each that gives gold: what it gives, and whose cards it counted.
#[test]
fn a_padlock_that_gives_gold() {
    let rivals = ["lookout captain", "scribe #pilgrim farmhand"];
    for (castle, gold, whose, from) in [
        // Three Castle cards with himself. The Squire is from the Village.
        ("cartographer general squire / prince", 3, 0, vec![0, 1, 3]),
        // 2 for each Fai: two of the Mother Superior and one of the Chaplain.
        ("relic-guard mother-superior / chaplain", 6, 0, vec![1, 2]),
        // 2 for each Mil: the Officer's and two of the Master-at-Arms.
        ("bell-ringer officer master-at-arms", 6, 0, vec![1, 2]),
        // The next player has two Castle cards, the one before you one that lies face up.
        ("night-watchman chaplain", 2, 1, vec![0, 1]),
    ] {
        let mut players = vec![holding(castle, 0, 0)];
        players.extend(rivals.map(|castle| holding(castle, 0, 0)));
        let mut game = staged(setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village));
        let option = &options(&game)[0];
        assert_eq!((option.gold, option.keys), (gold, 0), "{castle}");
        let happened = play(&mut game, 0, unlock(0, 0));
        let gain = Happening::Gain {
            seat: 0,
            gold,
            keys: 0,
            whose,
            from,
        };
        assert_eq!(happened, [used(0, 0, None), gain], "{castle}");
    }
}

/// One table for each that turns up a new row: the keys for what lies in either row.
#[test]
fn a_padlock_that_turns_up_a_new_row() {
    for (slug, castle, village, keys) in [
        ("ambassador", CASTLE_ROW, VILLAGE_ROW, [0, 0]),
        ("auctioneer", CASTLE_ROW, VILLAGE_ROW, [0, 0]),
        // 2 for each Cra: two of the Guildmaster, one of the others. None across.
        (
            "grand-archivist",
            "guildmaster glassblower banker",
            VILLAGE_ROW,
            [8, 0],
        ),
        // 3 for each card with a discount: Princess and Baron; Squire and Philosopher.
        (
            "seal-cutter",
            "princess baron banker",
            "squire philosopher monk",
            [6, 6],
        ),
        // 3 for each card with a purse.
        (
            "tax-collector",
            "steward gravedigger queen-mother",
            "vicar woodcutter monk",
            [9, 3],
        ),
        // 2 for each Sch: two of the Astronomer, the Judge; two of the Inventor and two more.
        (
            "village-elder",
            "astronomer judge banker",
            "inventor philosopher spy",
            [6, 8],
        ),
    ] {
        let players = vec![holding(slug, 15, 2), holding("", 15, 2)];
        let game = staged(setup(players, castle, village, Deck::Village));
        let told: Vec<_> = options(&game)
            .iter()
            .map(|option| (option.row, option.keys, option.adds, option.have.keys))
            .collect();
        let expected = [(Deck::Castle, keys[0]), (Deck::Village, keys[1])]
            .map(|(deck, keys)| (Some(deck), keys, i32::from(keys) - 1, 2 + keys));
        assert_eq!(told, expected, "{slug}");
    }
}

#[test]
fn a_new_row_is_thrown_away_from_the_right_and_filled_again() {
    let players = vec![holding("village-elder", 15, 2), holding("", 15, 2)];
    let castle = "astronomer judge banker | princess nun knight";
    let mut game = staged(setup(players, castle, VILLAGE_ROW, Deck::Village));
    let happened = play(&mut game, 0, unlock(0, 0));
    let deck = Deck::Castle;
    let gone = |slot| Happening::Discard {
        seat: Some(0),
        deck,
        slot,
    };
    let new = |slot, slug| Happening::Fill {
        deck,
        slot,
        card: id(slug),
    };
    let gain = Happening::Gain {
        seat: 0,
        gold: 0,
        keys: 6,
        whose: 0,
        from: vec![],
    };
    let filled = [new(0, "princess"), new(1, "nun"), new(2, "knight")];
    let thrown = [used(0, 0, None), gone(2), gone(1), gone(0), gain];
    assert_eq!(happened, [&thrown[..], &filled].concat());
    // The Messenger has not moved, and the other row lies as it lay.
    let view = game.view(0, &[]).expect("a view");
    assert_eq!(view.messenger, Deck::Village);
    assert_eq!(
        (view.rows.castle.discard, view.rows.village.discard),
        (3, 0)
    );
    assert_eq!(view.rows.village.cards, ids("philosopher woodcutter monk"));
}

#[test]
fn a_new_row_from_an_empty_deck_shuffles_the_cards_just_thrown_away() {
    let players = vec![holding("ambassador", 15, 2), holding("", 15, 2)];
    let mut dry = setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    dry.castle.deck = ids("nun");
    let mut game = staged(dry);
    let applied = game.apply(0, unlock(0, 0), &mut Dice(4)).expect("allowed");
    let [_, Step::Shuffled { deck, cards }] = applied.steps.as_slice() else {
        panic!("one shuffle: {:?}", applied.steps);
    };
    let mut shuffled = cards.clone();
    shuffled.sort_unstable();
    let mut thrown: Vec<CardId> = ids("knight jester banker");
    thrown.sort_unstable();
    assert_eq!((*deck, shuffled), (Deck::Castle, thrown));
    let castle = &game.view(0, &[]).expect("a view").rows.castle;
    assert_eq!((castle.cards[0], castle.cards.len()), (id("nun"), 3));
    assert_eq!((castle.deck, castle.discard, castle.closed), (1, 0, false));
}

#[test]
fn a_row_that_has_left_the_game_gets_no_new_cards() {
    let players = vec![holding("ambassador", 15, 2), holding("", 15, 2)];
    let mut closed = setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Castle);
    closed.village = stage::Row::default();
    let game = staged(closed);
    let rows: Vec<_> = options(&game).iter().map(|option| option.row).collect();
    assert_eq!(rows, [Some(Deck::Castle)]);
}

// ---------------------------------------------------------------- the card beside it

#[test]
fn it_uses_a_card_above_below_left_or_right() {
    // Places: Captain 0, Duchess 1, Relic Guard 2, Puppeteer 3, Alchemist 4, Chaplain 5.
    let castle = "captain duchess . / -relic-guard puppeteer alchemist / . chaplain .";
    let mut game = you_with(castle);
    let told: Vec<_> = options(&game)
        .iter()
        .map(|option| (option.beside, option.gold, option.keys))
        .collect();
    let expected = [
        // Above: 2 keys.
        (Some(1), 0, 2),
        // Left: 2 gold for the Chaplain's Fai. That its own key was used doesn't matter.
        (Some(2), 2, 0),
        // Below: 1 gold for each card with one shield, all but the Captain and the Duchess.
        (Some(5), 4, 0),
        // Not the Alchemist's discount, and not the Captain, who only touches a corner.
    ];
    assert_eq!(told, expected);

    let messenger = game.messenger;
    let happened = play(&mut game, 0, unlock(3, 2));
    assert_eq!(happened[0], used(0, 3, Some(5)));
    assert_eq!(counters(&game)[0], (19, 2));
    assert_eq!(game.messenger, messenger, "the Chaplain's sign counts once");
}

#[test]
fn it_uses_another_padlock_and_leaves_the_key_there() {
    let mut game = you_with("puppeteer relic-guard chaplain");
    let option = padlocks(&game)[0].1[0].clone();
    assert_eq!((option.beside, option.gold), (Some(1), 2));
    play(&mut game, 0, unlock(0, 0));
    let keys: Vec<bool> = game.players[0]
        .castle
        .cards()
        .iter()
        .map(|one| one.key)
        .collect();
    assert_eq!(keys, [false, true, false]);

    // A new row in this way too: its keys are for what the Seal Cutter counts.
    let game = you_with("matchmaker -seal-cutter");
    let told: Vec<_> = options(&game)
        .iter()
        .map(|option| (option.beside, option.row, option.keys))
        .collect();
    // No discount among Knight, Jester and Banker. The Philosopher has one.
    let expected = [
        (Some(1), Some(Deck::Castle), 0),
        (Some(1), Some(Deck::Village), 3),
    ];
    assert_eq!(told, expected);
}

#[test]
fn two_that_use_the_card_beside_them_do_not_use_each_other() {
    assert_eq!(padlocks(&you_with("puppeteer matchmaker")), []);
    assert_eq!(padlocks(&you_with("puppeteer #professor")), []);
    assert_eq!(padlocks(&you_with("puppeteer")), []);
    let game = you_with("puppeteer matchmaker lookout");
    assert_eq!(usable(&game), [1], "only the Matchmaker is beside him");
}

#[test]
fn it_asks_what_the_card_beside_it_asks() {
    // The Blacksmith: gold for the neighbour's two Nob, or 2 keys. The Gravedigger: the price of a
    // Village card. The Woodcutter costs nothing, but he is thrown away.
    let players = vec![
        holding("blacksmith puppeteer gravedigger", 0, 0),
        holding("duchess", 0, 0),
    ];
    let mut game = staged(setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village));
    let told: Vec<_> = options(&game)
        .iter()
        .map(|option| (option.beside, option.gold, option.keys, option.discard))
        .collect();
    let expected = [
        (Some(0), 2, 0, None),
        (Some(0), 0, 2, None),
        (Some(2), 2, 0, Some(id("philosopher"))),
        (Some(2), 0, 0, Some(id("woodcutter"))),
        (Some(2), 4, 0, Some(id("monk"))),
    ];
    assert_eq!(told, expected);
    play(&mut game, 0, unlock(1, 4));
    assert_eq!(counters(&game)[0], (4, 0));
    // The row is full again, and it is still your turn.
    let village = &game.view(0, &[]).expect("a view").rows.village;
    assert_eq!(village.cards, ids("philosopher woodcutter vicar"));
    assert_eq!((game.active(), game.phase()), (0, Phase::Turn));

    // The Steward fills two purses. Places: Vicar 0, Steward 1, Matchmaker 2, Farmhand 3.
    let mut game = you_with("beekeeper steward matchmaker / . farmhand .");
    let told: Vec<_> = options(&game)
        .iter()
        .map(|option| (option.beside, option.purses, option.fill.clone()))
        .collect();
    let expected = [
        (Some(1), 12, vec![0, 1]),
        (Some(1), 14, vec![0, 3]),
        (Some(1), 8, vec![1, 3]),
    ];
    assert_eq!(told, expected);
    play(&mut game, 0, unlock(2, 1));
    let purses = game.players[0].castle.cards().iter().map(|one| one.purse);
    assert!(purses.eq([9, 0, 0, 5]));
}

#[test]
fn what_the_card_beside_it_gives_others_they_get_again() {
    let players = vec![
        holding("royal-guard puppeteer", 0, 0),
        holding("", 0, 0),
        holding("", 0, 0),
    ];
    let mut game = staged(setup(players, CASTLE_ROW, VILLAGE_ROW, Deck::Village));
    play(&mut game, 0, unlock(1, 0));
    assert_eq!(counters(&game), [(0, 1), (0, 1), (0, 1)]);
    // The Patron gives only to the others, so there is nothing in it for you.
    assert_eq!(padlocks(&you_with("patron puppeteer")), []);
}

// ---------------------------------------------------------------- the end of the game

/// Your ninth card is the last of the game. The other has a key left on a card.
fn before_the_last_card() -> Game {
    let you = holding(
        "cartographer lookout captain / officer steward general / patron chaplain .",
        0,
        1,
    );
    let other = holding(
        "bell-ringer fisherman beggar / squire farmhand traveler / spy witch armorer",
        0,
        0,
    );
    let setup = setup(vec![you, other], CASTLE_ROW, VILLAGE_ROW, Deck::Village);
    staged(Setup { turn: 17, ..setup })
}

#[test]
fn a_padlock_can_be_used_after_the_last_card() {
    let mut game = before_the_last_card();
    // The Woodcutter is free and gives 9 gold for nine cards.
    play(&mut game, 0, up("woodcutter", 2, 2));
    assert_eq!((game.turn(), game.phase()), (17, Phase::Padlock));
    // All but the Woodcutter are Castle cards.
    let option = &options(&game)[0];
    assert_eq!(option.gold, 8);
    let happened = play(&mut game, 0, unlock(0, 0));
    // The key of the other player joins theirs, and then the gold waits for you.
    let joined = Happening::Keys {
        seat: 1,
        from: vec![0],
    };
    assert_eq!(happened.last(), Some(&joined));
    assert_eq!((game.phase(), game.deciding()), (Phase::Purses, &[0][..]));
    assert_eq!(counters(&game)[0], (17, 1));
}

#[test]
fn the_keys_left_on_cards_join_the_others_before_the_count() {
    let mut game = before_the_last_card();
    let before = game.view(1, &[]).expect("a view").mine.points;
    play(&mut game, 0, down("woodcutter", 2, 2));
    let happened = play(&mut game, 0, Intent::EndTurn);
    let joined = |seat| Happening::Keys {
        seat,
        from: vec![0],
    };
    let ended = Happening::EndTurn { seat: 0 };
    assert_eq!(happened, [ended, joined(0), joined(1)]);
    // 1 and the 2 of a card face down, and the Cartographer's.
    assert_eq!((counters(&game)[0].1, counters(&game)[1].1), (4, 1));
    let left = |one: &Player| one.castle.cards().iter().any(|placed| placed.key);
    assert!(!game.players.iter().any(left));
    // Nobody has gained or lost a point by it.
    crate::testing::stow_everything(&mut game);
    let count = game.view(1, &[]).expect("a view").count.expect("the count");
    assert_eq!((count.castles[1].keys, count.castles[1].total), (1, before));
}

// ---------------------------------------------------------------- the game

#[test]
fn the_extra_cards_are_in_a_game_only_when_it_is_asked_for() {
    for (extra, each) in [(false, 39), (true, 45)] {
        let (game, deal) = Game::new(3, extra, &mut Dice(5)).expect("a game");
        assert_eq!(game.extra(), extra);
        assert_eq!(game.view(0, &[]).expect("a view").extra, extra);
        let Step::Deal {
            castle, village, ..
        } = &deal
        else {
            panic!("a deal");
        };
        assert_eq!((castle.len(), village.len()), (each, each));
        let padlocks = castle.iter().chain(village).filter(|id| id.0 >= 78);
        assert_eq!(padlocks.count(), if extra { 12 } else { 0 });
        // A server that starts again reads it from the deal.
        let again = Game::replay(&[deal]).expect("a record");
        assert_eq!(again.extra(), extra);
    }
}

/// A whole game as the server stored it before there were extra cards.
#[test]
fn a_game_stored_before_the_extra_cards_replays() {
    let stored = include_str!("records/before-extra-cards.json");
    let steps: Vec<Step> = serde_json::from_str(stored).expect("steps");
    let game = Game::replay(&steps).expect("the game");
    assert_eq!((game.phase(), game.extra()), (Phase::Over, false));
    let count = game.view(0, &[]).expect("a view").count.expect("the count");
    let totals: Vec<i32> = count.castles.iter().map(|one| one.total).collect();
    assert_eq!(totals, RECORDED);
}

/// What the engine of that time counted.
const RECORDED: [i32; 3] = [71, 38, 18];

#[test]
fn a_padlock_needs_no_chance_unless_a_deck_runs_dry() {
    // `NoDice` panics when it is asked.
    let mut game = you_with("ambassador");
    assert!(game.apply(0, unlock(0, 1), &mut NoDice).is_ok());
}
