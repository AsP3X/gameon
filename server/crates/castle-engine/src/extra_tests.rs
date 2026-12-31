//! The twelve extra cards against their table in
//! `docs/superpowers/specs/2026-12-31-castle-combo-extra-cards-design.md`, and what they score.
//!
//! Castles are written as in `card_tests`, and `-slug` is a card whose padlock was used. What the
//! padlocks do is in `padlock_tests`.

use std::fs;
use std::path::PathBuf;

use serde_json::json;

use crate::card_tests::{design_rows, design_shield, points_of};
use crate::testing::{holding, info};
use crate::{CardId, Deck, Effect, Gain, Shield, card, extra_cards, gains, points_so_far};

#[test]
fn the_extra_cards_match_their_design() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../docs/superpowers/specs/2026-12-31-castle-combo-extra-cards-design.md");
    let design = fs::read_to_string(&path).expect("the design");
    let (_, table) = design.split_once("### The cards").expect("the cards");
    let (table, _) = table.split_once("### ").expect("what follows them");
    let rows = design_rows(table);
    // The head of the table, the line under it, and the cards.
    assert_eq!(rows.len(), 2 + 12);
    for (row, info) in rows[2..].iter().zip(extra_cards()) {
        let [id, slug, deck, price, shields, messenger, _, _] = row.as_slice() else {
            panic!("a row of eight columns: {row:?}");
        };
        assert_eq!(info.id.0.to_string(), *id, "{slug}: id");
        assert_eq!(card(info.id), Some(info), "{slug}: found by its id");
        assert_eq!(format!("`{}`", info.slug), *slug);
        let of = match info.deck {
            Deck::Castle => "Castle",
            Deck::Village => "Village",
        };
        assert_eq!(of, deck, "{slug}: deck");
        assert_eq!(info.cost.to_string(), *price, "{slug}: price");
        let shields: Vec<Shield> = shields.split(' ').map(design_shield).collect();
        assert_eq!(info.shields, shields, "{slug}: shields");
        assert!(shields.is_sorted_by_key(|one| Shield::ALL.iter().position(|other| other == one)));
        assert_eq!(info.messenger, messenger == "yes", "{slug}: Messenger");
        assert!(info.padlock.is_some() && info.effects.is_empty());
        assert_eq!(info.purse, None);
    }
    assert_eq!(card(CardId(90)), None);
}

/// Castle, card, points. Every card has a castle in which it scores and one in which it doesn't, or
/// scores for itself alone. What lies face down or outside its row or column is there to be counted
/// by mistake.
#[test]
fn each_extra_card_scores_what_its_design_says() {
    let rows = [
        // 2 for each of Cartographer, Judge and Squire. The Duchess has two shields, the Grand
        // Archivist three.
        (
            "cartographer judge duchess / grand-archivist #nun squire",
            "cartographer",
            6,
        ),
        // 7 + 4 in the row.
        ("ambassador judge #knight / patron", "ambassador", 11),
        ("ambassador / patron", "ambassador", 7),
        ("relic-guard nun mother-superior", "relic-guard", 5),
        ("relic-guard judge #monk / nun", "relic-guard", 0),
        ("bell-ringer judge #baron", "bell-ringer", 8),
        ("bell-ringer judge squire", "bell-ringer", 0),
        // The prices 8, 4, 3 and 0. The Princess costs as much as the Nun.
        (
            "grand-archivist judge nun / squire princess #knight",
            "grand-archivist",
            12,
        ),
        ("seal-cutter nun / judge", "seal-cutter", 5),
        ("seal-cutter judge / nun", "seal-cutter", 0),
        // 7 + 5 in the column.
        ("auctioneer judge / knight nun / #patron", "auctioneer", 12),
        ("puppeteer knight captain", "puppeteer", 7),
        ("puppeteer judge / knight", "puppeteer", 0),
        // 4 for each of itself, the Relic Guard and the Puppeteer.
        (
            "night-watchman -relic-guard #bell-ringer / judge puppeteer",
            "night-watchman",
            12,
        ),
        ("tax-collector judge #steward", "tax-collector", 10),
        ("tax-collector judge vicar", "tax-collector", 0),
        ("matchmaker / prince", "matchmaker", 3),
        ("matchmaker prince", "matchmaker", 0),
        ("village-elder judge", "village-elder", 12),
        ("village-elder #judge", "village-elder", 0),
    ];
    for (castle, slug, expected) in rows {
        let points = points_of(&holding(castle, 0, 0), slug);
        assert_eq!(points, expected, "{slug} in {castle}");
    }
    for info in extra_cards() {
        let castles = rows.iter().filter(|(_, slug, _)| *slug == info.slug);
        assert!(castles.count() > 0, "{} is in no castle", info.slug);
    }
}

#[test]
fn three_shields_are_neither_one_nor_two() {
    // The Goldsmith and the Blacksmith have two.
    let player = holding("blacksmith grand-archivist goldsmith", 0, 0);
    assert_eq!(points_of(&player, "blacksmith"), 4);
    // The Chaplain gives 1 gold for each card with one shield: only himself.
    let player = holding("chaplain grand-archivist village-elder", 0, 0);
    let gold = Gain {
        gold: 1,
        ..Gain::default()
    };
    assert_eq!(gains(info("chaplain"), &[player], 0), [gold]);
    // But each of the three counts: Nob, Fai and Sch.
    let player = holding("princess grand-archivist / nun . / professor .", 0, 0);
    assert_eq!(points_of(&player, "princess"), 6);
    let player = holding("cardinal grand-archivist", 0, 0);
    assert_eq!(points_of(&player, "cardinal"), 6);
}

#[test]
fn a_key_on_a_card_counts_like_any_other() {
    // 2 on the counter and 1 on the Matchmaker. The Puppeteer's was used, the Relic Guard has none.
    let player = holding("templar matchmaker -puppeteer / #relic-guard", 0, 2);
    let points = points_so_far(&player);
    assert_eq!(points.keys, 3);
    assert_eq!(points_of(&player, "templar"), 3);
}

/// The shapes under "Card data" in `docs/castle-protocol.md`.
#[test]
fn a_padlock_reads_as_the_contract_says() {
    let as_json = |slug: &str| serde_json::to_value(info(slug)).expect("json");
    assert_eq!(
        as_json("seal-cutter"),
        json!({
            "id": 83, "slug": "seal-cutter", "deck": "castle", "cost": 0,
            "shields": ["crafts"], "messenger": false,
            "effects": [], "either": false,
            "score": {
                "kind": "any", "points": 5,
                "tally": { "kind": "shields", "of": ["scholarship"] }, "area": "column"
            },
            "purse": null,
            "padlock": { "kind": "newRow", "keys": 3, "per": { "kind": "discountCards" } }
        })
    );
    assert_eq!(
        as_json("ambassador")["padlock"],
        json!({ "kind": "newRow", "keys": 0, "per": null })
    );
    assert_eq!(
        as_json("ambassador")["score"],
        json!({ "kind": "per", "points": 1, "tally": { "kind": "prices" }, "area": "row" })
    );
    assert_eq!(info("matchmaker").padlock, Some(Effect::Beside));
    assert_eq!(
        as_json("matchmaker")["padlock"],
        json!({ "kind": "beside" })
    );
    assert_eq!(
        as_json("tax-collector")["score"],
        json!({ "kind": "noneOf", "points": 10, "tally": { "kind": "purseCards" } })
    );
    assert_eq!(
        as_json("village-elder")["score"],
        json!({ "kind": "allUp", "points": 12 })
    );
    let tally = |slug: &str| as_json(slug)["score"]["tally"]["kind"].clone();
    assert_eq!(tally("grand-archivist"), json!("differentPrices"));
    assert_eq!(tally("night-watchman"), json!("padlocks"));
}
