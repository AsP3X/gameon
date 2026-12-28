//! Seats that are gone for good, and turns their player missed. These set up hands the deal would
//! rarely give, so they are here, where the fields of a [`Game`] can be written.

use super::{Game, Intent, Must, Phase, Shown, Stack};
use crate::card::{CardId, Color, Kind, Symbol, lookup};
use crate::{BotLevel, Rng, choose};

/// A small generator with a seed, so that a hand that fails can be dealt again.
struct Seeded(u32);

impl Rng for Seeded {
    fn next_u32(&mut self) -> u32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        self.0 ^ (self.0 >> 16)
    }
}

/// A free-for-all in the middle of its first hand: seat 1 is on turn, a red 5 is on the discard.
fn midway(players: u8) -> Game {
    let mut game = Game::create(players, false, true, &mut Seeded(7)).expect("table");
    game.turn = 1;
    game.phase = Phase::Turn;
    let five = find(&game, Color::Red, Kind::Number(5));
    pull(&mut game, five);
    game.discard = vec![five];
    game.color = Color::Red;
    game.symbol = Symbol::Number(5);
    game
}

fn find(game: &Game, color: Color, kind: Kind) -> CardId {
    game.deck
        .iter()
        .find(|card| card.color == Some(color) && card.kind == kind)
        .map(|card| card.id)
        .expect("card")
}

/// Takes a card from wherever it is.
fn pull(game: &mut Game, id: CardId) {
    game.draw.retain(|card| *card != id);
    game.discard.retain(|card| *card != id);
    for hand in &mut game.hands {
        hand.retain(|card| *card != id);
    }
}

/// Gives `seat` exactly these cards. What it had goes to the bottom of the draw pile.
fn hold(game: &mut Game, seat: u8, ids: &[CardId]) {
    for id in ids {
        pull(game, *id);
    }
    let had = std::mem::replace(&mut game.hands[usize::from(seat)], ids.to_vec());
    game.draw.splice(0..0, had);
}

fn cards(game: &Game) -> usize {
    game.draw.len() + game.discard.len() + game.hands.iter().map(Vec::len).sum::<usize>()
}

#[test]
fn a_seat_that_is_gone_is_passed_over_in_both_directions() {
    let mut game = midway(4);
    game.drop_seat(2).expect("leave");
    assert!(!game.is_in(2));
    assert!(game.is_in(1));
    assert_eq!(game.turn, 1);
    game.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(game.turn, 3);
    game.direction = -1;
    game.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(game.turn, 1);
}

#[test]
fn its_cards_go_under_the_discard() {
    let mut game = midway(3);
    let before = cards(&game);
    let draw = game.draw.len();
    let top = game.discard.last().copied();
    game.drop_seat(2).expect("leave");
    assert_eq!(game.view(0).expect("view").counts[2], 0);
    assert_eq!(game.draw.len(), draw);
    assert_eq!(game.discard.last().copied(), top);
    assert_eq!(cards(&game), before);
}

#[test]
fn leaving_on_your_own_turn_passes_it_on() {
    let mut game = midway(3);
    game.drop_seat(1).expect("leave");
    assert_eq!(game.turn, 2);
    assert_eq!(game.view(2).expect("view").must, Must::PlayOrDraw);

    let mut drawn = midway(3);
    drawn.phase = Phase::Drawn;
    drawn.drawn = drawn.hands[1].first().copied();
    drawn.drop_seat(1).expect("leave");
    assert_eq!(drawn.turn, 2);
    assert_eq!(drawn.phase, Phase::Turn);
    assert_eq!(drawn.drawn, None);

    let mut opening = midway(3);
    opening.phase = Phase::ChooseColor;
    opening.drop_seat(1).expect("leave");
    assert_eq!(opening.view(2).expect("view").must, Must::ChooseColor);
}

#[test]
fn a_stack_aimed_at_the_seat_is_gone_with_it() {
    let mut game = midway(3);
    game.stack = Some(Stack {
        total: 6,
        return_to: 0,
    });
    let next = game.hands[2].len();
    game.drop_seat(1).expect("leave");
    assert_eq!(game.turn, 2);
    assert_eq!(game.view(2).expect("view").stack, None);
    assert_eq!(game.view(2).expect("view").must, Must::PlayOrDraw);
    assert_eq!(game.hands[2].len(), next);
}

#[test]
fn a_shield_never_sends_a_stack_to_a_seat_that_is_gone() {
    let mut game = midway(4);
    let shield = game
        .deck
        .iter()
        .find(|card| card.kind == Kind::Shield)
        .map(|card| card.id)
        .expect("shield");
    let spare = find(&game, Color::Green, Kind::Number(1));
    hold(&mut game, 1, &[shield, spare]);
    game.stack = Some(Stack {
        total: 2,
        return_to: 0,
    });
    game.drop_seat(0).expect("leave");
    assert_eq!(game.view(1).expect("view").stack, Some(2));
    game.act(
        1,
        Intent::Play {
            card: shield,
            color: Some(Color::Blue),
        },
        &mut Seeded(2),
    )
    .expect("shield");
    assert_eq!(game.turn, 3);
    assert_eq!(game.view(3).expect("view").stack, Some(2));
}

#[test]
fn a_hand_won_with_a_draw_card_is_won_when_its_victim_leaves() {
    let mut game = midway(3);
    game.hands[0].clear();
    game.stack = Some(Stack {
        total: 2,
        return_to: 0,
    });
    game.drop_seat(1).expect("leave");
    assert_eq!(game.phase, Phase::Between);
    assert_eq!(game.hand_winner, Some(0));
}

#[test]
fn an_empty_seat_that_is_gone_has_not_won_and_is_dealt_no_cards() {
    let mut game = midway(3);
    game.scores = vec![40, 90, 10];
    game.drop_seat(1).expect("leave");
    assert_eq!(game.hand_winner, None);
    game.miss(&mut Seeded(3)).expect("miss");
    assert_eq!(game.hand_winner, None);
    let last = find(&game, Color::Red, Kind::Number(9));
    hold(&mut game, 0, &[last]);
    game.act(
        0,
        Intent::Play {
            card: last,
            color: None,
        },
        &mut Seeded(3),
    )
    .expect("last card");
    assert_eq!(game.hand_winner, Some(0));
    assert_eq!(game.scores[1], 90);
    // Seat 0 dealt the first hand. Seat 1 would be next, and is not there.
    game.act(0, Intent::Next, &mut Seeded(3)).expect("next");
    assert_eq!(game.dealer, 2);
    assert_eq!(game.turn, 0);
    let counts = game.view(0).expect("view").counts;
    assert_eq!(counts, vec![8, 0, 8]);
    assert_eq!(cards(&game), game.deck.len());
}

#[test]
fn the_next_seat_deals_when_the_winner_has_left() {
    let mut game = midway(3);
    let last = find(&game, Color::Red, Kind::Number(9));
    hold(&mut game, 1, &[last]);
    game.act(
        1,
        Intent::Play {
            card: last,
            color: None,
        },
        &mut Seeded(3),
    )
    .expect("last card");
    game.drop_seat(1).expect("leave");
    assert_eq!(game.phase, Phase::Between);
    assert_eq!(game.hand_winner, Some(1));
    assert_eq!(game.view(2).expect("view").must, Must::NextHand);
}

#[test]
fn the_specials_do_not_reach_a_seat_that_is_gone() {
    for kind in [Kind::DeadRed, Kind::BooBlue, Kind::XRay] {
        let mut game = midway(4);
        let special = game
            .deck
            .iter()
            .find(|card| card.kind == kind)
            .copied()
            .expect("special");
        let spares = [
            find(&game, Color::Red, Kind::Number(1)),
            find(&game, Color::Red, Kind::Number(2)),
        ];
        hold(&mut game, 1, &[special.id, spares[0], spares[1]]);
        game.drop_seat(2).expect("leave");
        game.color = special.color.unwrap_or(Color::Red);
        game.act(
            1,
            Intent::Play {
                card: special.id,
                color: special.names_color().then_some(Color::Red),
            },
            &mut Seeded(5),
        )
        .expect("special");
        assert_eq!(game.hands[2].len(), 0, "{kind:?}");
        if kind == Kind::BooBlue {
            assert_eq!(
                game.hands[1].len(),
                4,
                "the fewest is seat 1, not the seat that is gone"
            );
        }
    }
}

#[test]
fn a_card_xray_showed_goes_with_its_seat() {
    let mut game = midway(4);
    game.xray = Some(Shown {
        to: 1,
        cards: vec![(0, game.hands[0][0]), (2, game.hands[2][0])],
    });
    game.drop_seat(2).expect("leave");
    let seats: Vec<u8> = game
        .view(1)
        .expect("view")
        .xray
        .iter()
        .map(|shown| shown.seat)
        .collect();
    assert_eq!(seats, vec![0]);
    game.drop_seat(1).expect("leave");
    assert_eq!(game.xray, None);
}

#[test]
fn reverse_skips_once_only_two_are_left() {
    let mut game = midway(3);
    let reverse = find(&game, Color::Red, Kind::Reverse);
    let spare = find(&game, Color::Green, Kind::Number(1));
    hold(&mut game, 1, &[reverse, spare]);
    game.drop_seat(2).expect("leave");
    game.act(
        1,
        Intent::Play {
            card: reverse,
            color: None,
        },
        &mut Seeded(4),
    )
    .expect("reverse");
    assert_eq!(game.turn, 1);
}

#[test]
fn the_match_ends_without_a_winner_when_one_is_left() {
    let mut game = midway(3);
    game.scores = vec![120, 60, 0];
    game.drop_seat(0).expect("leave");
    assert!(!game.is_over());
    game.drop_seat(2).expect("leave");
    assert!(game.is_over());
    let view = game.view(1).expect("view");
    assert_eq!(view.match_winner, None);
    assert_eq!(view.hand_winner, None);
    assert_eq!(view.must, Must::None);
    assert_eq!(view.scores, vec![120, 60, 0]);
}

#[test]
fn a_team_match_ends_as_soon_as_one_is_gone() {
    let mut game = Game::create(4, true, true, &mut Seeded(7)).expect("table");
    game.drop_seat(3).expect("leave");
    assert!(game.is_over());
    assert_eq!(game.view(0).expect("view").match_winner, None);
}

#[test]
fn leaving_twice_or_after_the_end_changes_nothing() {
    let mut game = midway(4);
    game.drop_seat(2).expect("leave");
    let once = game.clone();
    game.drop_seat(2).expect("again");
    assert_eq!(game, once);
    assert!(game.drop_seat(4).is_err());
    assert_eq!(game, once);
    game.phase = Phase::Over;
    game.match_winner = Some(1);
    let over = game.clone();
    game.drop_seat(0).expect("over");
    assert_eq!(game, over);
}

#[test]
fn a_missed_turn_draws_one_card_and_plays_nothing() {
    let mut game = midway(3);
    let match_it = find(&game, Color::Red, Kind::Number(9));
    hold(&mut game, 1, &[match_it]);
    let top = game.discard.last().copied();
    game.xray = Some(Shown {
        to: 1,
        cards: Vec::new(),
    });
    game.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(game.turn, 2);
    assert_eq!(game.phase, Phase::Turn);
    assert_eq!(game.hands[1].len(), 2);
    assert!(game.hands[1].contains(&match_it));
    assert_eq!(game.discard.last().copied(), top);
    assert_eq!(game.xray, None);
}

#[test]
fn a_missed_turn_takes_the_stack_or_keeps_the_card_just_drawn() {
    let mut game = midway(3);
    let had = game.hands[1].len();
    game.stack = Some(Stack {
        total: 4,
        return_to: 0,
    });
    game.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(game.hands[1].len(), had + 4);
    assert_eq!(game.stack, None);
    assert_eq!(game.turn, 2);

    let mut drawn = midway(3);
    drawn.phase = Phase::Drawn;
    drawn.drawn = drawn.hands[1].first().copied();
    drawn.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(drawn.hands[1].len(), had);
    assert_eq!(drawn.turn, 2);
}

#[test]
fn a_missed_opening_gets_a_colour_and_is_one_missed_turn() {
    let mut game = midway(3);
    game.phase = Phase::ChooseColor;
    let had = game.hands[1].len();
    game.miss(&mut Seeded(1)).expect("miss");
    assert_eq!(game.phase, Phase::Turn);
    assert_eq!(game.symbol, Symbol::Color);
    assert_eq!(game.turn, 2);
    assert_eq!(game.hands[1].len(), had + 1);
}

#[test]
fn nobody_misses_a_turn_between_hands_or_after_the_match() {
    for phase in [Phase::Between, Phase::Over] {
        let mut game = midway(3);
        game.phase = phase;
        let before = game.clone();
        assert!(game.miss(&mut Seeded(1)).is_err());
        assert_eq!(game, before);
    }
}

#[test]
fn a_lap_of_missed_turns_without_a_card_to_draw_ends_the_hand() {
    let mut game = midway(4);
    // Every card is in a hand but the one on the discard.
    game.drop_seat(2).expect("leave");
    let rest: Vec<CardId> = game.draw.drain(..).chain(game.discard.drain(..)).collect();
    let (top, held) = rest.split_last().expect("cards");
    game.discard = vec![*top];
    game.hands[0].extend_from_slice(held);
    for _ in 0..3 {
        assert_eq!(game.phase, Phase::Turn);
        game.miss(&mut Seeded(1)).expect("miss");
    }
    assert!(game.hand_winner.is_some_and(|seat| game.is_in(seat)));
}

/// Bots play, and now and then somebody misses a turn or is gone. Whatever happens, no card is lost,
/// the turn is with somebody who is there, and the match comes to an end.
#[test]
fn a_match_people_drop_out_of_always_ends() {
    for seed in 0..120u32 {
        let mut rng = Seeded(seed);
        let players = 3 + u8::try_from(seed % 6).expect("players");
        let mut game = Game::create(players, false, true, &mut rng).expect("table");
        let mut steps = 0u32;
        while !game.is_over() {
            steps += 1;
            assert!(steps < 60_000, "seed {seed} did not end");
            let turn = game.turn;
            assert!(game.is_in(turn), "seed {seed}: turn of a seat that is gone");
            assert_eq!(cards(&game), game.deck.len(), "seed {seed}: a card is lost");
            if rng.next_u32().is_multiple_of(97) {
                let seat = u8::try_from(rng.next_u32() % u32::from(players)).expect("seat");
                let left = (0..players).filter(|at| game.is_in(*at)).count();
                if left > 2 {
                    game.drop_seat(seat).expect("leave");
                    assert!(!game.is_over(), "seed {seed}: two are left");
                    continue;
                }
            }
            if game.phase != Phase::Between && rng.next_u32().is_multiple_of(11) {
                game.miss(&mut rng).expect("miss");
                continue;
            }
            let view = game.view(turn).expect("view");
            let intent = choose(&view, BotLevel::Normal, &mut rng).expect("bot");
            game.act(turn, intent, &mut rng).expect("move");
            for id in &game.hands[usize::from(turn)] {
                lookup(&game.deck, *id).expect("a card of the deck");
            }
        }
        assert!(game.match_winner.is_some_and(|seat| game.is_in(seat)));
    }
}
