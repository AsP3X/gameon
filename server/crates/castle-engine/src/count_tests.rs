//! The finish, against "The count" in `docs/castle-protocol.md` and "The finish" in the design.
//!
//! The expected numbers are worked out by hand from Appendix B; the sums stand beside them.

use serde_json::json;

use crate::testing::{Dice, Habits, holding, id, placed, play_out, setup, staged, stow_everything};
use crate::{
    Award, AwardGiven, CardPoints, Count, Deck, Game, Phase, Placed, Player, Shield, Winner, card,
    final_points, stage,
};

// ---------------------------------------------------------------- counting a castle

/// "Done when" in the design, counted in reading order.
#[test]
fn the_sample_game_counts_to_81() {
    let count = counted(vec![sample(), holding("judge", 0, 0)]);
    let castle = &count.castles[0];
    let points: Vec<i32> = castle.cards.iter().map(|card| card.points).collect();
    assert_eq!(points, [6, 10, 10, 4, 12, 8, 8, 7, 12]);
    assert_eq!((castle.keys, castle.total), (4, 81));
    // The places in the order placed: Farmer 0, Princess, Vicar, Monk, Philosopher, Jester,
    // Professor, Shepherd, Queen Mother 8.
    let places: Vec<u8> = castle.cards.iter().map(|card| card.at).collect();
    assert_eq!(places, [6, 2, 4, 8, 1, 5, 3, 0, 7]);
    // The Vicar has room for all 3 gold, so none is left.
    assert_eq!((castle.gold, castle.place, castle.seat), (0, 1, 0));
    // The Jester's 2 per Nob in his row and column: two of the Queen Mother, the Princess, he.
    assert_eq!(shares(&castle.cards[5].counted), [(8, 4), (1, 2), (5, 2)]);
}

/// Castle and gold, the card, then the cards it counted in reading order with their shares.
type Counted = (
    &'static str,
    u8,
    &'static str,
    &'static [(&'static str, i32)],
);

#[test]
fn a_card_shows_what_it_counted_and_what_each_gave() {
    let rows: [Counted; 16] = [
        // 2 per type: Sch, then Fai and Pea. The Farmer's Pea are no new type.
        (
            "architect monk / #nun farmer",
            0,
            "architect",
            &[("architect", 2), ("monk", 4)],
        ),
        // 3 per Nob in his row, one of them with two.
        (
            "princess duchess / prince",
            0,
            "princess",
            &[("princess", 3), ("duchess", 6)],
        ),
        // 2 per cost-0 card.
        (
            "traveler monk squire",
            0,
            "traveler",
            &[("traveler", 2), ("squire", 2)],
        ),
        // 4 per Sch and Pea. The Farmer's first Pea completes a set with the Doctor, the
        // Inventor's two Sch complete two more with the Farmer's second and the Monk's.
        (
            "doctor farmer / monk inventor",
            0,
            "doctor",
            &[("doctor", 0), ("farmer", 4), ("monk", 0), ("inventor", 8)],
        ),
        // One set, and a Pea too many.
        (
            "doctor vicar farmer / baker",
            0,
            "doctor",
            &[("doctor", 0), ("farmer", 4)],
        ),
        // Two Village cards, one Castle card: one pair.
        ("judge monk vicar", 0, "judge", &[("judge", 0), ("monk", 3)]),
        // 6 for the third Mil, wherever the first two lie.
        (
            "general knight / monk lookout",
            0,
            "general",
            &[("general", 0), ("knight", 0), ("lookout", 6)],
        ),
        // 7 for three Village cards. The fourth counts for nothing.
        (
            "brigand judge monk / vicar farmer",
            0,
            "brigand",
            &[("brigand", 0), ("monk", 0), ("vicar", 7)],
        ),
        // One face-down card is enough.
        ("carpenter #nun #monk", 0, "carpenter", &[("nun", 8)]),
        // 1 per gold on every purse, the 3 leftover ones included.
        (
            "banker vicar:4 steward",
            3,
            "banker",
            &[("vicar", 5), ("steward", 2)],
        ),
        // A place, a shield that isn't there, keys, a purse and a missing type are no cards.
        ("duchess / judge / nun", 0, "duchess", &[]),
        ("philosopher judge", 0, "philosopher", &[]),
        ("locksmith judge", 0, "locksmith", &[]),
        ("vicar:5 judge", 0, "vicar", &[]),
        ("his-holiness judge", 0, "his-holiness", &[]),
        // Nothing scored, nothing counted.
        ("philosopher knight", 0, "philosopher", &[]),
    ];
    all_counted(&rows);
}

#[test]
fn an_extra_card_shows_it_too() {
    let rows: [Counted; 7] = [
        // The printed prices of the row.
        (
            "ambassador judge farmhand / patron",
            0,
            "ambassador",
            &[("ambassador", 7), ("judge", 4)],
        ),
        // The Judge costs 4 as well, so his price is no new one.
        (
            "grand-archivist monk / judge steward",
            0,
            "grand-archivist",
            &[("grand-archivist", 3), ("monk", 3), ("steward", 3)],
        ),
        // One Fai is enough, and the first has the points.
        (
            "relic-guard monk mother-superior",
            0,
            "relic-guard",
            &[("monk", 5)],
        ),
        // Used or not.
        (
            "night-watchman -relic-guard #puppeteer",
            0,
            "night-watchman",
            &[("night-watchman", 4), ("relic-guard", 4)],
        ),
        // What isn't there is no card, whether it scores or not.
        ("bell-ringer judge", 0, "bell-ringer", &[]),
        ("tax-collector steward", 0, "tax-collector", &[]),
        ("village-elder #judge", 0, "village-elder", &[]),
    ];
    all_counted(&rows);
}

fn all_counted(rows: &[Counted]) {
    for (castle, gold, slug, expected) in rows.iter().copied() {
        let count = counted(vec![holding(castle, gold, 3), holding("", 0, 0)]);
        let player = holding(castle, gold, 3);
        let name = |at: u8| {
            card(player.castle.cards()[usize::from(at)].card)
                .expect("a card")
                .slug
        };
        let cards = &count.castles[0].cards;
        let scoring = cards.iter().find(|card| name(card.at) == slug);
        let told: Vec<(&str, i32)> = scoring
            .expect("the card")
            .counted
            .iter()
            .map(|share| (name(share.at), share.points))
            .collect();
        assert_eq!(told, expected, "{slug} in {castle}");
    }
}

#[test]
fn gold_counts_on_a_purse_and_nowhere_else() {
    // Castle and gold, what stays outside when all that fits is put there, all points without keys.
    let rows = [
        // 5 on the Vicar, the sixth on the Steward. Judge 3 for a pair.
        ("judge vicar steward", 6, 0, 3 + 10 + 2),
        // Both full: 12 stay.
        ("judge vicar steward", 20, 12, 3 + 10 + 6),
        // One place on the Vicar, none on the Steward.
        ("vicar:4 judge steward:3", 9, 8, 10 + 3 + 6),
        // A face-down card has no purse.
        ("#vicar judge", 4, 4, 0),
        ("vicar judge", 0, 0, 3),
    ];
    for (castle, gold, left, total) in rows {
        let count = counted(vec![holding(castle, gold, 0), holding("", 0, 0)]);
        let castle_count = &count.castles[0];
        assert_eq!(castle_count.gold, left, "{castle}");
        assert_eq!(castle_count.total, total, "{castle}");
    }
}

#[test]
fn the_last_view_shows_gold_and_purses_as_they_are_counted() {
    let game = over(vec![sample(), holding("judge farmhand:1", 7, 1)]);
    for seat in [0, 1] {
        let view = game.view(seat, &[]).expect("a view");
        assert_eq!(view.phase, Phase::Over);
        assert_eq!((view.turn, view.turns), (18, 18));
        // All 3 are on the Vicar, and 4 of the 7 have filled the Farmhand.
        assert_eq!((view.seats[0].gold, view.seats[1].gold), (0, 3));
        assert_eq!(view.seats[0].castle[2].purse, Some(5));
        assert_eq!(view.seats[1].castle[1].purse, Some(5));
        assert_eq!(
            (&view.mine.offers[..], &view.mine.down[..]),
            (&[][..], &[][..])
        );
        assert_eq!((view.key_uses, view.choice), (vec![], None));
        assert_eq!(view.leftover, None);
        let count = view.count.expect("the count");
        assert_eq!(view.mine.points, count.castles[usize::from(seat)].total);
        assert_eq!(count.castles[1].gold, 3);
    }
}

/// In whole games: nine cards in reading order, the sums, and shares that make up a card's points.
#[test]
fn every_finished_game_adds_up() {
    let mut with_shares = 0;
    for number in 0..200u64 {
        let seats = 2 + u8::try_from(number % 4).expect("small");
        let game = play_out(seats, Habits::ANY, &mut Dice(number), |_, _, _| {});
        let count = game.view(0, &[]).expect("a view").count.expect("the count");
        for (seat, (castle, player)) in (0u8..).zip(count.castles.iter().zip(&game.players)) {
            assert_eq!(castle.seat, seat);
            let points = final_points(player);
            assert_eq!((castle.total, castle.keys), (points.total, points.keys));
            assert_eq!(castle.gold, player.gold);

            assert_eq!(castle.cards.len(), 9);
            let spot = |at: u8| player.castle.cards()[usize::from(at)].spot;
            assert!(
                castle
                    .cards
                    .is_sorted_by(|one, next| spot(one.at) < spot(next.at))
            );
            for card in &castle.cards {
                let at = usize::from(card.at);
                assert_eq!(card.points, points.cards[at]);
                let shares = card.counted.iter().map(|share| share.points);
                if card.counted.is_empty() {
                    continue;
                }
                with_shares += 1;
                assert_eq!(shares.sum::<i32>(), card.points);
                assert!(
                    player.castle.cards()[at].up,
                    "a face-down card counts nothing"
                );
                assert!(card.counted.iter().all(|share| share.points >= 0));
                assert!(
                    card.counted
                        .is_sorted_by(|one, next| spot(one.at) < spot(next.at))
                );
            }
        }
        let mut order = count.order.clone();
        let place = |seat: u8| count.castles[usize::from(seat)].place;
        assert!(order.is_sorted_by(|one, next| place(*one) >= place(*next)));
        order.sort_unstable();
        assert!(order.into_iter().eq(0..seats));
    }
    assert!(with_shares > 1000, "{with_shares}");
}

// ---------------------------------------------------------------- places

#[test]
fn ties_go_to_more_gold_outside_purses_and_then_share_the_place() {
    // Philosopher 10. Baron 10. 10 keys. The Revolutionary 9 and 3 keys.
    let count = counted(vec![
        holding("philosopher", 3, 0),
        holding("baron", 5, 0),
        holding("", 3, 10),
        holding("revolutionary", 0, 3),
    ]);
    let totals: Vec<i32> = count.castles.iter().map(|castle| castle.total).collect();
    assert_eq!(totals, [10, 10, 10, 12]);
    let places: Vec<u8> = count.castles.iter().map(|castle| castle.place).collect();
    assert_eq!(places, [3, 2, 3, 1]);
    // The last place first; those who share one by their seat.
    assert_eq!(count.order, [0, 2, 1, 3]);

    // Gold on a purse breaks no tie: 5 of 8 are the Vicar's 10 points, 3 stay.
    let count = counted(vec![
        holding("vicar", 8, 0),
        holding("philosopher", 4, 0),
        holding("baron", 4, 0),
    ]);
    let places: Vec<(i32, u8, u8)> = count
        .castles
        .iter()
        .map(|castle| (castle.total, castle.gold, castle.place))
        .collect();
    assert_eq!(places, [(10, 3, 3), (10, 4, 1), (10, 4, 1)]);
    assert_eq!(count.order, [0, 1, 2]);
}

// ---------------------------------------------------------------- awards

#[test]
fn awards_come_in_the_designs_order() {
    let count = counted(vec![
        // The Prince's 4 per Nob in his row: 5 × 4. He is the best card too.
        paying(holding("prince queen-mother duchess", 0, 1), 50),
        // 4 + 3 gold on two purses, and one more that is put there at the end.
        paying(holding("vicar:4 / farmhand:3", 1, 2), 60),
        paying(holding("judge", 0, 9), 70),
        paying(holding("nun", 0, 3), 3),
        // 6 Pea: 2, 2, 1, 1.
        paying(holding("farmer fisherman / shepherd baker", 0, 4), 80),
    ]);
    assert_eq!(
        count.awards,
        [
            award(Award::StrongestRow, 20, &[by(0)]),
            award(Award::BestCard, 20, &[with_card(0, "prince")]),
            award(Award::FullestPurses, 8, &[by(1)]),
            award(Award::MostKeys, 9, &[by(2)]),
            award(Award::Cheapest, 3, &[by(3)]),
            award(
                Award::MostOfOneShield,
                6,
                &[with_shield(4, Shield::Peasantry)]
            ),
        ]
    );
}

#[test]
fn the_best_card_is_named() {
    // Row 19 of Philosopher 10 and Revolutionary 9, against the Prince's 4 × 3 Nob.
    let count = counted(vec![
        holding("philosopher revolutionary", 0, 2),
        holding("prince duchess", 0, 2),
    ]);
    assert_eq!(
        count.awards,
        [
            award(Award::StrongestRow, 19, &[by(0)]),
            award(Award::BestCard, 12, &[with_card(1, "prince")]),
            award(Award::MostKeys, 2, &[by(0), by(1)]),
            award(
                Award::MostOfOneShield,
                3,
                &[with_shield(1, Shield::Nobility)]
            ),
        ]
    );
    // Two cards of one castle are worth the same: the first in reading order. That castle has only
    // rows of 10; the other one's row is 9 + 9.
    let count = counted(vec![
        holding("baron / philosopher", 0, 0),
        holding("witch revolutionary", 0, 0),
    ]);
    assert_eq!(
        count.awards[1],
        award(Award::BestCard, 10, &[with_card(0, "baron")])
    );
}

#[test]
fn two_can_share_an_award_and_three_cannot() {
    let castles = |keys: [u8; 3]| {
        counted(vec![
            holding("philosopher", 0, keys[0]),
            holding("baron", 0, keys[1]),
            holding("witch revolutionary", 0, keys[2]),
        ])
    };
    // Philosopher and Baron 10 each. Witch and Revolutionary are two of a shield. All have 2 keys,
    // nobody paid anything, there is no purse.
    let best = award(
        Award::BestCard,
        10,
        &[with_card(0, "philosopher"), with_card(1, "baron")],
    );
    let row = award(Award::StrongestRow, 18, &[by(2)]);
    let shields = award(
        Award::MostOfOneShield,
        2,
        &[with_shield(2, Shield::Peasantry)],
    );
    assert_eq!(castles([2, 2, 2]).awards, [row, best.clone(), shields]);
    // The strongest rows are 10 and 10, and so are the best cards. The Witch and the Traveler are the
    // only two of a shield. Three have the most keys and paid the least.
    let count = counted(vec![
        paying(holding("philosopher", 0, 5), 4),
        paying(holding("baron", 0, 5), 4),
        paying(holding("revolutionary", 0, 5), 4),
        paying(holding("witch / traveler", 0, 1), 9),
    ]);
    assert_eq!(
        count.awards,
        [
            award(Award::StrongestRow, 10, &[by(0), by(1)]),
            best,
            award(
                Award::MostOfOneShield,
                2,
                &[with_shield(3, Shield::Peasantry)]
            ),
        ]
    );
    // The same three, and all four have one of a shield.
    let count = counted(vec![
        paying(holding("philosopher revolutionary", 0, 0), 9),
        paying(holding("judge", 0, 5), 4),
        paying(holding("goldsmith", 0, 5), 4),
        paying(holding("royal-guard", 0, 5), 4),
    ]);
    assert_eq!(
        count.awards,
        [
            award(Award::StrongestRow, 19, &[by(0)]),
            award(Award::BestCard, 10, &[with_card(0, "philosopher")]),
        ]
    );
}

#[test]
fn who_has_an_award_can_win_another() {
    let keys_of = |keys: [u8; 3]| {
        let count = counted(vec![
            holding("philosopher revolutionary", 0, keys[0]),
            holding("spice-merchant", 0, keys[1]),
            holding("potter", 0, keys[2]),
        ]);
        let mut awards = count.awards.into_iter();
        awards.find(|given| given.award == Award::MostKeys)
    };
    // Seat 0 has the strongest row and the best card.
    assert_eq!(
        keys_of([5, 5, 1]),
        Some(award(Award::MostKeys, 5, &[by(0), by(1)]))
    );
    assert_eq!(
        keys_of([5, 1, 1]),
        Some(award(Award::MostKeys, 5, &[by(0)]))
    );
}

#[test]
fn nothing_wins_no_award() {
    // Without points, purses, keys, shields, and one who paid nothing.
    let count = counted(vec![
        paying(holding("#judge", 6, 0), 0),
        paying(holding("#nun", 6, 0), 5),
    ]);
    assert_eq!(count.awards, []);
}

#[test]
fn the_count_reads_as_the_contract_says() {
    let count = counted(vec![
        holding("jester vicar", 6, 1),
        holding("philosopher", 0, 0),
    ]);
    assert_eq!(
        json!(count),
        json!({
            "order": [1, 0],
            "castles": [
                {
                    "seat": 0,
                    "cards": [
                        { "at": 0, "points": 2, "counted": [{ "at": 0, "points": 2 }] },
                        { "at": 1, "points": 10, "counted": [] },
                    ],
                    "keys": 1, "gold": 1, "total": 13, "place": 1
                },
                {
                    "seat": 1,
                    "cards": [{ "at": 0, "points": 10, "counted": [] }],
                    "keys": 0, "gold": 0, "total": 10, "place": 2
                },
            ],
            "awards": [
                { "award": "strongestRow", "value": 12,
                  "winners": [{ "seat": 0, "card": null, "shield": null }] },
                { "award": "bestCard", "value": 10,
                  "winners": [{ "seat": 0, "card": id("vicar"), "shield": null },
                              { "seat": 1, "card": id("philosopher"), "shield": null }] },
                { "award": "fullestPurses", "value": 5,
                  "winners": [{ "seat": 0, "card": null, "shield": null }] },
                { "award": "mostKeys", "value": 1,
                  "winners": [{ "seat": 0, "card": null, "shield": null }] },
                { "award": "mostOfOneShield", "value": 1,
                  "winners": [{ "seat": 0, "card": null, "shield": "nobility" },
                              { "seat": 1, "card": null, "shield": "scholarship" }] },
            ]
        })
    );
    let read: Count = serde_json::from_value(json!(count)).expect("a count");
    assert_eq!(read, count);
    let winners = [with_card(1, "monk"), with_shield(0, Shield::Faith)];
    assert_eq!(
        json!(winners),
        json!([
            { "seat": 1, "card": id("monk"), "shield": null },
            { "seat": 0, "card": null, "shield": "faith" },
        ])
    );
    let names = [
        Award::StrongestRow,
        Award::BestCard,
        Award::FullestPurses,
        Award::MostKeys,
        Award::Cheapest,
        Award::MostOfOneShield,
    ];
    assert_eq!(
        json!(names),
        json!([
            "strongestRow",
            "bestCard",
            "fullestPurses",
            "mostKeys",
            "cheapest",
            "mostOfOneShield"
        ])
    );
}

// ---------------------------------------------------------------- setting up

/// The finished castle of the sample game, in the order it was placed.
fn sample() -> Player {
    let cards = [
        ("farmer", 0, 0, 0),
        ("princess", -1, 0, 0),
        ("vicar", -2, 0, 2),
        ("monk", 0, -1, 0),
        ("philosopher", -2, 1, 0),
        ("jester", -1, 1, 0),
        ("professor", -2, -1, 0),
        ("shepherd", 0, 1, 0),
        ("queen-mother", -1, -1, 2),
    ];
    let castle = stage::castle(
        cards
            .map(|(slug, row, col, purse)| Placed {
                key: false,
                purse,
                ..placed(id(slug), row, col, true)
            })
            .into(),
    );
    Player {
        castle,
        paid: 23,
        ..holding("", 3, 4)
    }
}

fn paying(player: Player, paid: u16) -> Player {
    Player { paid, ..player }
}

/// A game in which these players have had their last turn and put all the gold they can on their
/// purses.
fn over(players: Vec<Player>) -> Game {
    let turn = 9 * u16::try_from(players.len()).expect("small");
    let castle = "astronomer captain officer";
    let village = "bombardier master-at-arms militiaman";
    let mut game = staged(stage::Setup {
        turn,
        ..setup(players, castle, village, Deck::Village)
    });
    stow_everything(&mut game);
    game
}

fn counted(players: Vec<Player>) -> Count {
    let view = over(players).view(0, &[]).expect("a view");
    view.count.expect("the count")
}

fn shares(counted: &[CardPoints]) -> Vec<(u8, i32)> {
    counted
        .iter()
        .map(|share| (share.at, share.points))
        .collect()
}

fn award(award: Award, value: i32, winners: &[Winner]) -> AwardGiven {
    AwardGiven {
        award,
        value,
        winners: winners.to_vec(),
    }
}

const fn by(seat: u8) -> Winner {
    Winner {
        seat,
        card: None,
        shield: None,
    }
}

fn with_card(seat: u8, slug: &str) -> Winner {
    Winner {
        card: Some(id(slug)),
        ..by(seat)
    }
}

fn with_shield(seat: u8, shield: Shield) -> Winner {
    Winner {
        shield: Some(shield),
        ..by(seat)
    }
}
