//! The bots, against "Bots" in the tasks of the design: they move by the rules, they see only their
//! own view, and each level plays as it says.
//!
//! The points in a set-up are worked out by hand from Appendix B of the design.

use std::time::{Duration, Instant};

use crate::testing::{
    Dice, NoDice, before_turn_four, choose, down, holding, id, key, newcomers, play, setup, staged,
    unlock, up,
};
use crate::{BotLevel, Deck, Game, Intent, KeyUse, Phase, Player, Rejection, StepError, stage};

const LEVELS: [BotLevel; 3] = [BotLevel::Easy, BotLevel::Normal, BotLevel::Hard];
/// Who sits at the table that compares the levels.
const TABLE: [BotLevel; 4] = [
    BotLevel::Easy,
    BotLevel::Normal,
    BotLevel::Hard,
    BotLevel::Normal,
];

/// The move of the bot that is to act. These set-ups need no chance.
fn moves(game: &Game, level: BotLevel) -> Intent {
    let view = game.view(game.active(), &[]).expect("a view");
    crate::choose(&view, level, &mut NoDice).expect("a move")
}

// ---------------------------------------------------------------- by the rules

/// Legality games. A debug build is much slower and plays a tenth of them.
const GAMES: u64 = if cfg!(debug_assertions) { 100 } else { 1000 };
/// Games that compare the levels. The margins are measured over the 400 of a release build; the 40
/// of a debug build are too few to prove them, and only catch a level that has broken.
const LEVEL_GAMES: u64 = if cfg!(debug_assertions) { 40 } else { 400 };

/// The games are shared out over four tests, which run side by side.
#[test]
fn a_bot_never_makes_an_illegal_move() {
    legal_games(0);
}

#[test]
fn a_bot_never_makes_an_illegal_move_in_the_second_quarter() {
    legal_games(1);
}

#[test]
fn a_bot_never_makes_an_illegal_move_in_the_third_quarter() {
    legal_games(2);
}

#[test]
fn a_bot_never_makes_an_illegal_move_in_the_last_quarter() {
    legal_games(3);
}

fn legal_games(quarter: u64) {
    let (mut closed, mut choices, mut keys, mut padlocks) = (0, 0, [0, 0], [0, 0]);
    let each = GAMES / 4;
    for number in quarter * each..(quarter + 1) * each {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let mut dice = Dice(40_000 + number);
        // Every third game begins with small decks, so that a row runs out.
        let mut game = if number % 3 == 0 {
            short_of_cards(seats, &mut dice)
        } else {
            // Half of the others have the extra cards.
            let extra = number % 2 == 0;
            Game::new(seats, extra, &mut dice).expect("a game").0
        };
        while game.phase() != Phase::Over {
            let seat = game.active();
            let level = LEVELS[usize::try_from((number + u64::from(seat)) % 3).expect("small")];
            let view = game.view(seat, &[]).expect("a view");
            let mut again = Dice(dice.0);
            let intent = crate::choose(&view, level, &mut dice).expect("a move");
            assert_eq!(
                crate::choose(&view, level, &mut again),
                Ok(intent),
                "the same view and numbers give the same move"
            );
            match intent {
                Intent::Key { kind } => keys[usize::from(kind == KeyUse::Cards)] += 1,
                Intent::Choose { .. } => choices += 1,
                Intent::Unlock { .. } => padlocks[0] += 1,
                Intent::EndTurn => padlocks[1] += 1,
                Intent::Take { .. } | Intent::Stow { .. } => {}
            }
            game.apply(seat, intent, &mut dice)
                .unwrap_or_else(|error| panic!("{level:?}, game {number}: {intent:?}: {error}"));
        }
        closed += u64::from(game.castle.closed || game.village.closed);
    }
    assert!(closed > each / 5, "only {closed} games closed a row");
    assert!(choices > each / 2, "only {choices} choices came up");
    assert!(keys[0] > each && keys[1] > 0, "keys spent: {keys:?}");
    assert!(
        padlocks.iter().all(|many| *many > each / 2),
        "padlocks used and left: {padlocks:?}"
    );
}

/// A dealt game, but with a few cards of one deck only. With five players the Village deck has to
/// stay large, or the game could not be finished.
fn short_of_cards(seats: u8, dice: &mut Dice) -> Game {
    let whole = |deck, dice: &mut Dice| {
        let mut ids: Vec<_> = crate::cards()
            .iter()
            .filter(|card| card.deck == deck)
            .map(|card| card.id)
            .collect();
        crate::rng::shuffle(dice, &mut ids);
        ids
    };
    let mut castle = whole(Deck::Castle, dice);
    let village = whole(Deck::Village, dice);
    let more = if seats == 5 { 8 } else { 0 };
    castle.truncate(3 + more);
    let row = |cards: &[crate::CardId]| stage::Row {
        cards: cards.iter().take(3).copied().collect(),
        deck: cards.iter().skip(3).copied().collect(),
        discard: Vec::new(),
    };
    staged(stage::Setup {
        players: newcomers(usize::from(seats)),
        castle: row(&castle),
        village: row(&village),
        messenger: Deck::Village,
        active: 0,
        turn: 0,
    })
}

#[test]
fn a_bot_moves_only_when_it_is_its_turn() {
    let mut game = before_turn_four();
    let ask = |game: &Game, seat| {
        let view = game.view(seat, &[]).expect("a view");
        crate::choose(&view, BotLevel::Normal, &mut NoDice)
    };
    assert_eq!(
        ask(&game, 1),
        Err(StepError::Rejected(Rejection::NotYourTurn))
    );
    game.turn = game.turns();
    game.phase = Phase::Over;
    assert_eq!(ask(&game, 0), Err(StepError::Rejected(Rejection::NotNow)));
}

// ---------------------------------------------------------------- Normal

#[test]
fn normal_takes_the_most_points() {
    // The Philosopher adds 10 on every spot, the Monk 8 at most and the Jester, out of reach, 7.
    // Of equal spots the first as they are read.
    let game = before_turn_four();
    assert_eq!(moves(&game, BotLevel::Normal), up("philosopher", -2, -1));
}

#[test]
fn normal_pays_a_key_when_the_other_row_is_worth_more_than_the_key() {
    // Castle row: the Jester adds 7. Village row: the Philosopher adds 10.
    let mut game = before_turn_four();
    game.messenger = Deck::Castle;
    assert_eq!(moves(&game, BotLevel::Normal), key(KeyUse::Move));
    play(&mut game, 0, key(KeyUse::Move));
    assert_eq!(moves(&game, BotLevel::Normal), up("philosopher", -2, -1));

    // 5 gold and nothing placed. Face down adds 2, for the keys, and no Village card adds more.
    // Mother Superior adds her 4 keys: 2 more. The Nun adds 3, for herself: 1 more.
    let with = |castle: &str| {
        let players = vec![holding("", 5, 2), holding("", 15, 2)];
        let village = "baker squire woodcutter";
        staged(setup(players, castle, village, Deck::Village))
    };
    let two = with("mother-superior knight judge");
    assert_eq!(moves(&two, BotLevel::Normal), key(KeyUse::Move));
    let one = with("nun knight judge");
    assert_ne!(moves(&one, BotLevel::Normal), key(KeyUse::Move));
}

/// Two keys are needed for new cards: one is spent on them, and one is kept.
#[test]
fn normal_asks_for_new_cards_when_no_card_is_worth_taking() {
    // 0 gold: the three cards that can be paid add nothing, and the Castle row costs too much.
    let with = |keys| {
        let players = vec![holding("", 0, keys), holding("", 15, 2)];
        let village = "squire woodcutter executioner";
        staged(setup(players, "nun knight judge", village, Deck::Village))
    };
    assert_eq!(moves(&with(2), BotLevel::Normal), key(KeyUse::Cards));
    assert_eq!(moves(&with(2), BotLevel::Hard), key(KeyUse::Cards));
    assert_eq!(moves(&with(1), BotLevel::Normal), down("squire", 0, 0));
}

/// The Nun adds 3: enough for Normal, not for Hard, which would rather see new cards. And Hard
/// walks too, when the card across is worth far more: His Holiness adds 33 to an empty castle, his
/// 3 keys and 6 for each of the 5 types that are missing.
#[test]
fn hard_spends_keys_more_readily_for_new_cards_and_for_a_far_better_card() {
    let with = |castle: &str, messenger| {
        let players = vec![holding("", 15, 2), holding("", 15, 2)];
        staged(setup(players, castle, "baker squire woodcutter", messenger))
    };
    let poor = with("nun knight judge", Deck::Castle);
    assert!(matches!(
        moves(&poor, BotLevel::Normal),
        Intent::Take { card, .. } if card == id("nun")
    ));
    assert_eq!(moves(&poor, BotLevel::Hard), key(KeyUse::Cards));
    let across = with("his-holiness knight judge", Deck::Village);
    assert_eq!(moves(&across, BotLevel::Hard), key(KeyUse::Move));
}

/// The Banker's purses add 6 to the sample game, his 3 keys only 3.
#[test]
fn a_bot_decides_for_the_option_that_adds_most() {
    let mut game = before_turn_four();
    play(&mut game, 0, key(KeyUse::Move));
    play(&mut game, 0, up("banker", 0, 1));
    for level in [BotLevel::Normal, BotLevel::Hard] {
        assert_eq!(moves(&game, level), choose(0), "{level:?}");
    }
    // Easy takes any option one time in three: of two, the worse one time in six.
    let view = game.view(0, &[]).expect("a view");
    let worse = (0..600)
        .filter(|number| crate::choose(&view, BotLevel::Easy, &mut Dice(*number)) == Ok(choose(1)))
        .count();
    assert!((70..=130).contains(&worse), "{worse}");
    // Two Castle cards that cost the same give the same: the first.
    let players = vec![holding("vicar", 0, 0), holding("", 15, 2)];
    let village = "executioner woodcutter monk";
    let mut game = staged(setup(
        players,
        "steward knight patron",
        village,
        Deck::Village,
    ));
    play(&mut game, 0, up("executioner", 0, 1));
    assert_eq!(moves(&game, BotLevel::Normal), choose(1));
}

// ---------------------------------------------------------------- Hard

/// A game with one turn left after this one for each player: 7 cards of yours and 7 of the next
/// player's lie on the table.
fn near_the_end(you: Player, next: Player, castle: &str, village: &str, messenger: Deck) -> Game {
    let mut late = setup(vec![you, next], castle, village, messenger);
    // Two of the 18 turns for each of the two still to come.
    late.turn = 14;
    staged(late)
}

/// The Philosopher adds 10 now and Normal takes him. He leaves 5 of 7 gold, and nothing that
/// scores well can be paid with that. Face down adds only the 2 keys, but makes 13 gold, enough for
/// His Holiness next turn: 3 keys, and 6 for each of the 5 types your castle still misses, 33.
#[test]
fn hard_gives_up_points_now_to_pay_for_a_better_card() {
    let you = holding(
        "#knight #jester #banker / #nun #judge #steward / #baron",
        7,
        0,
    );
    let next = holding(
        "#devout #duchess #patron / #monk #squire #potter / #spy",
        0,
        0,
    );
    let game = near_the_end(
        you,
        next,
        "his-holiness astronomer captain",
        "philosopher armorer inventor",
        Deck::Village,
    );
    assert!(matches!(
        moves(&game, BotLevel::Normal),
        Intent::Take { card, up: true, .. } if card == id("philosopher")
    ));
    assert!(matches!(
        moves(&game, BotLevel::Hard),
        Intent::Take { up: false, .. }
    ));
}

/// The Baron and Devout both add 10. To Hard the Baron's discounts make him a little better on his
/// own, but the next player has a Pea: to them the Baron is worth nothing and Devout 10. So Hard
/// takes Devout.
#[test]
fn hard_denies() {
    let you = holding(
        "#knight #jester #banker / #nun #steward #captain / #duchess",
        15,
        0,
    );
    let next = holding(
        "baker #monk #squire / #potter #spy #armorer / #inventor",
        15,
        0,
    );
    let game = near_the_end(
        you,
        next,
        "baron devout judge",
        "beggar woodcutter fisherman",
        Deck::Castle,
    );
    assert!(matches!(
        moves(&game, BotLevel::Hard),
        Intent::Take { card, up: true, .. } if card == id("devout")
    ));
}

/// Nothing can be paid. Face down, any card brings the same, and Hard throws in the one the next
/// player wanted: Devout.
#[test]
fn face_down_hard_takes_the_card_the_next_player_wants() {
    let players = vec![holding("", 0, 1), holding("", 15, 2)];
    let village = "monk potter spy";
    let game = staged(setup(players, "judge devout knight", village, Deck::Castle));
    assert_eq!(moves(&game, BotLevel::Normal), down("judge", 0, 0));
    assert_eq!(moves(&game, BotLevel::Hard), down("devout", 0, 0));
}

/// What Hard works out from the public part of a view is what that player is then sent: every card of the two
/// rows, choices, neighbours and discounts included.
#[test]
fn the_next_player_is_worked_out_as_the_engine_does() {
    let games = if cfg!(debug_assertions) { 20 } else { 200 };
    let mut compared = 0;
    for number in 0..games {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let mut dice = Dice(50_000 + number);
        crate::testing::play_out(
            seats,
            [crate::testing::Habits::ANY, crate::testing::Habits::EXTRA]
                [usize::from(number % 3 == 0)],
            &mut dice,
            |_, _, game| {
                if matches!(game.phase(), Phase::Purses | Phase::Over) {
                    return;
                }
                let you = game.active();
                let next = (you + 1) % seats;
                let view = game.view(you, &[]).expect("a view");
                let theirs = game.view(next, &[]).expect("a view");
                for offer in &theirs.mine.offers {
                    let adds = offer.spots.iter().map(|spot| spot.adds).max();
                    let card = crate::card(offer.card).expect("a card");
                    let players: Vec<_> = view.seats.iter().map(crate::bots::public).collect();
                    let worked_out = crate::bots::worth_to(&view, &players, next, card, None);
                    assert_eq!(worked_out, adds, "game {number}: {}", card.slug);
                    compared += 1;
                }
            },
        );
    }
    assert!(compared > 2000, "only {compared} cards compared");
}

#[test]
fn the_row_the_next_player_takes_from() {
    let full = setup(
        newcomers(2),
        "judge duchess knight",
        "monk squire woodcutter",
        Deck::Castle,
    );
    let row_after = |setup: &stage::Setup, card: &str, up| {
        let view = staged(setup.clone()).view(0, &[]).expect("a view");
        let card = crate::card(id(card)).expect("a card");
        crate::bots::row_after(&view, view.messenger, card, up)
    };
    assert_eq!(row_after(&full, "duchess", true), Deck::Castle);
    assert_eq!(row_after(&full, "judge", true), Deck::Village);
    assert_eq!(row_after(&full, "judge", false), Deck::Castle);
    // The take that leaves two cards and no more closes the row.
    let mut last = full.clone();
    last.castle.deck.clear();
    assert_eq!(row_after(&last, "duchess", true), Deck::Village);
    // He can't walk to a row that has left the game.
    let mut alone = full;
    alone.village = stage::Row::default();
    assert_eq!(row_after(&alone, "judge", true), Deck::Castle);
}

// ---------------------------------------------------------------- padlocks

/// The Chaplain and the Cartographer are two Castle cards, so her padlock gives 2 gold.
fn cartographer(gold: u8, village: &str) -> Game {
    let players = vec![
        holding("cartographer chaplain", gold, 0),
        holding("", 15, 2),
    ];
    staged(setup(players, "nun knight judge", village, Deck::Village))
}

#[test]
fn a_bot_uses_a_padlock_when_its_gold_pays_for_a_better_card() {
    // The Philosopher costs 2 and adds 10. Nothing else adds much.
    for level in [BotLevel::Normal, BotLevel::Hard] {
        let mut game = cartographer(0, "philosopher squire woodcutter");
        assert_eq!(moves(&game, level), unlock(0, 0), "{level:?}");
        play(&mut game, 0, unlock(0, 0));
        let philosopher = id("philosopher");
        assert!(matches!(
            moves(&game, level),
            Intent::Take { card, up: true, .. } if card == philosopher
        ));
        // With the gold for him there is no need.
        let rich = cartographer(9, "philosopher squire woodcutter");
        assert!(matches!(moves(&rich, level), Intent::Take { .. }));
        // And without a card that costs anything the gold is no use now.
        let free = cartographer(0, "beggar squire woodcutter");
        assert!(!matches!(moves(&free, level), Intent::Unlock { .. }));
    }
}

/// The set-up in which Normal pays a key for new cards. A new row by a padlock costs no more, and
/// leaves the key where it is.
#[test]
fn a_bot_turns_up_a_new_row_when_no_card_is_worth_taking() {
    let players = vec![holding("ambassador", 0, 2), holding("", 15, 2)];
    let village = "squire woodcutter executioner";
    let game = staged(setup(players, "nun knight judge", village, Deck::Village));
    for level in [BotLevel::Normal, BotLevel::Hard] {
        // The Castle row first, then the Village row, which is the one in reach.
        assert_eq!(moves(&game, level), unlock(0, 1), "{level:?}");
    }
}

#[test]
fn a_bot_leaves_a_padlock_for_later_while_it_brings_little() {
    // 2 gold for a key, with 15 on the counter and seven turns to come.
    let mut game = cartographer(15, "farmer squire woodcutter");
    play(&mut game, 0, up("squire", 1, 0));
    assert_eq!(game.phase(), Phase::Padlock);
    for level in [BotLevel::Normal, BotLevel::Hard] {
        assert_eq!(moves(&game, level), Intent::EndTurn, "{level:?}");
    }
    // 3 keys for each of the three purses in the Castle row are 8 points more.
    let players = vec![holding("tax-collector", 9, 0), holding("", 15, 2)];
    let castle = "steward gravedigger queen-mother";
    let village = "farmer squire woodcutter";
    let mut game = staged(setup(players, castle, village, Deck::Village));
    play(&mut game, 0, up("squire", 1, 0));
    for level in [BotLevel::Normal, BotLevel::Hard] {
        assert_eq!(moves(&game, level), unlock(0, 0), "{level:?}");
    }
}

/// After the last card nothing is worth waiting for. This is also what the server plays for a
/// player who has run out of time.
#[test]
fn after_its_last_card_a_bot_uses_a_padlock_that_adds_points() {
    let castle = "cartographer lookout chaplain / vicar steward general / patron officer .";
    let last = |castle: &str| {
        let other = "#duchess #nun #baker / #potter #farmhand #spy / #witch #armorer #monk";
        let players = vec![holding(castle, 0, 0), holding(other, 0, 0)];
        let setup = setup(
            players,
            "prince knight judge",
            "squire beggar farmer",
            Deck::Village,
        );
        let mut game = staged(stage::Setup { turn: 17, ..setup });
        play(&mut game, 0, up("squire", 2, 2));
        game
    };
    // 7 Castle cards: 5 gold for the Vicar's purse and 2 for the Steward's, 13 points with the key.
    let game = last(castle);
    let view = game.view(0, &[]).expect("a view");
    assert_eq!(view.padlocks[0].options[0].adds, 13);
    for level in [BotLevel::Normal, BotLevel::Hard] {
        assert_eq!(moves(&game, level), unlock(0, 0), "{level:?}");
    }
    // Easy does so too, but for the one time in three that it is careless.
    let careless = (0..600)
        .filter(|number| {
            let intent = crate::choose(&view, BotLevel::Easy, &mut Dice(*number));
            intent.expect("a move") == Intent::EndTurn
        })
        .count();
    assert!((160..=240).contains(&careless), "{careless}");
    // With both purses full it would only cost the point of the key.
    let full = last(
        &castle
            .replace("vicar", "vicar:5")
            .replace("steward", "steward:3"),
    );
    for level in [BotLevel::Normal, BotLevel::Hard] {
        assert_eq!(moves(&full, level), Intent::EndTurn, "{level:?}");
    }
}

#[test]
fn a_bot_reckons_with_the_extra_cards_only_when_they_are_in_the_game() {
    for (extra, all) in [(false, 78), (true, 90)] {
        let (game, _) = Game::new(2, extra, &mut Dice(1)).expect("a game");
        let view = game.view(0, &[]).expect("a view");
        let unseen: Vec<_> = crate::bots::unseen_cards(&view).collect();
        assert_eq!(unseen.len(), all - 6, "all but the six open ones");
        assert_eq!(unseen.iter().any(|card| card.id.0 >= 78), extra);
    }
}

// ---------------------------------------------------------------- the levels

/// One time in three Easy takes any card it can pay, face up or down, and it never spends a key.
#[test]
fn easy_plays_any_move_one_time_in_three_and_spends_no_key() {
    let mut game = before_turn_four();
    game.messenger = Deck::Castle;
    let view = game.view(0, &[]).expect("a view");
    // The Jester beside the Princess adds 7, more than any other card in reach.
    let best = up("jester", -1, -1);
    let (mut same, mut others) = (0, std::collections::BTreeSet::new());
    for number in 0..600 {
        let intent = crate::choose(&view, BotLevel::Easy, &mut Dice(number)).expect("a move");
        let Intent::Take { card, spot, up } = intent else {
            panic!("{intent:?}");
        };
        if intent == best {
            same += 1;
        } else {
            others.insert((card, spot, up));
        }
    }
    // Two in three, and the odd draw that lands on the best move.
    assert!((380..=460).contains(&same), "{same}");
    // Three cards on six spots face up, and one face down on six, less the best one.
    assert_eq!(others.len(), 3 * 6 + 6 - 1);
}

/// Over eight sets of 400 games that the weights were not tuned on, Normal averaged 15 to 16 points
/// more than Easy, and Hard 3.6 to 5.1 more than Normal. The margins asked here are about half of
/// the smallest, or less.
#[test]
fn levels_are_in_order() {
    let [easy, normal, hard] = averages(false);
    println!("{LEVEL_GAMES} games: Easy {easy:.2}, Normal {normal:.2}, Hard {hard:.2}");
    assert!(normal - easy >= 8.0, "Easy {easy:.2}, Normal {normal:.2}");
    assert!(hard - normal >= 1.8, "Normal {normal:.2}, Hard {hard:.2}");
}

/// The same with the extra cards.
#[test]
fn levels_are_in_order_with_the_extra_cards() {
    let [easy, normal, hard] = averages(true);
    println!("{LEVEL_GAMES} games: Easy {easy:.2}, Normal {normal:.2}, Hard {hard:.2}");
    assert!(normal - easy >= 8.0, "Easy {easy:.2}, Normal {normal:.2}");
    assert!(hard - normal >= 1.8, "Normal {normal:.2}, Hard {hard:.2}");
}

/// The points of each level on average, at tables where all of them sit.
fn averages(extra: bool) -> [f64; 3] {
    let mut points = [0_i32; 3];
    let mut played = [0_i32; 3];
    for number in 0..LEVEL_GAMES {
        let mut dice = Dice(60_000 + number);
        let (mut game, _) = Game::new(4, extra, &mut dice).expect("a game");
        let mut chance = Dice(70_000 + number);
        // The table turns, so that each level sits everywhere.
        let level =
            |seat: u8| TABLE[usize::try_from((number + u64::from(seat)) % 4).expect("small")];
        while game.phase() != Phase::Over {
            let seat = game.active();
            let view = game.view(seat, &[]).expect("a view");
            let intent = crate::choose(&view, level(seat), &mut chance).expect("a move");
            game.apply(seat, intent, &mut dice).expect("allowed");
        }
        for (seat, player) in (0_u8..).zip(&game.players) {
            let of = LEVELS
                .iter()
                .position(|one| *one == level(seat))
                .expect("a level");
            points[of] += crate::final_points(player).total;
            played[of] += 1;
        }
    }
    [0, 1, 2].map(|of| f64::from(points[of]) / f64::from(played[of]))
}

/// The time of a Hard move with five players: the view and the choice. `cargo test --release
/// hard_speed -- --nocapture` prints it. Other tests run beside this one and can hold up any move,
/// so one that looks slow is made again and its fastest time counts: the work is the same each time.
#[test]
fn hard_speed() {
    let games = if cfg!(debug_assertions) { 1 } else { 100 };
    let (mut slowest, mut all, mut count) = (Duration::ZERO, Duration::ZERO, 0);
    for number in 0..games {
        let mut dice = Dice(number);
        // Every second game has the extra cards, whose padlocks are more to look at.
        let (mut game, _) = Game::new(5, number % 2 == 0, &mut dice).expect("a game");
        while game.phase() != Phase::Over {
            let seat = game.active();
            let start = Instant::now();
            let view = game.view(seat, &[]).expect("a view");
            let intent = crate::choose(&view, BotLevel::Hard, &mut dice).expect("a move");
            let mut time = start.elapsed();
            for _ in 0..3 {
                if time < Duration::from_millis(10) {
                    break;
                }
                let start = Instant::now();
                let view = game.view(seat, &[]).expect("a view");
                let again = crate::choose(&view, BotLevel::Hard, &mut NoDice);
                time = time.min(start.elapsed());
                assert_eq!(again, Ok(intent));
            }
            slowest = slowest.max(time);
            all += time;
            count += 1;
            game.apply(seat, intent, &mut dice).expect("allowed");
        }
    }
    println!(
        "a Hard move: {:?} on average, {slowest:?} at most",
        all / count
    );
    if !cfg!(debug_assertions) {
        assert!(slowest < Duration::from_millis(20), "{slowest:?}");
    }
}
