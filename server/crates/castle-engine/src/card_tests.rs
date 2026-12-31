//! The 78 cards against Appendix B of the design, and the rules they share.
//!
//! Castles are written as a grid: `/` starts a row, `.` is an empty spot, `#slug` lies face down,
//! `slug:3` has 3 gold on its purse, and the padlock of `-slug` was used. Every expected number is worked out from Appendix B, and the
//! comment above a row holds the sum. A face-down card in a row is there to be counted by mistake.

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use serde_json::json;

use crate::{
    Area, CardId, CardInfo, Castle, Deck, Effect, Gain, Placed, Player, Points, Shield, Spot,
    Tally, Unit, card, cards, extra_cards, gains, points_so_far, price,
};

// ---------------------------------------------------------------- the design's table

#[test]
fn cards_match_the_design() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../docs/superpowers/specs/2026-12-26-castle-combo-design.md");
    let design = fs::read_to_string(&path).expect("the design");
    let appendix = design
        .split("## Appendix B")
        .nth(1)
        .expect("Appendix B is in the design");
    let (castle, village) = appendix
        .split_once("### Village (39)")
        .expect("both decks are in Appendix B");
    let castle = design_rows(castle);
    let village = design_rows(village);
    assert_eq!((castle.len(), village.len()), (39, 39));

    let printed = castle
        .iter()
        .map(|row| (Deck::Castle, row))
        .chain(village.iter().map(|row| (Deck::Village, row)));
    for ((at, (deck, row)), info) in printed.enumerate().zip(cards()) {
        let [name, cost, shields, messenger, _, scoring] = row.as_slice() else {
            panic!("a row of six columns: {row:?}");
        };
        assert_eq!(usize::from(info.id.0), at, "{name}: id");
        assert_eq!(card(info.id), Some(info), "{name}: found by its id");
        assert_eq!(
            info.slug,
            name.to_lowercase().replace(' ', "-"),
            "{name}: slug"
        );
        assert_eq!(info.deck, deck, "{name}: deck");
        assert_eq!(info.cost.to_string(), *cost, "{name}: cost");
        let shields: Vec<Shield> = shields.split(", ").map(design_shield).collect();
        assert_eq!(info.shields, shields, "{name}: shields");
        assert_eq!(info.messenger, messenger == "⇄", "{name}: Messenger");
        let purse = scoring
            .strip_prefix("Purse ")
            .map(|limit| limit.parse::<u8>().expect("a limit"));
        assert_eq!(info.purse, purse, "{name}: purse");
    }
    assert_eq!(card(CardId(90)), None);
}

pub(crate) fn design_rows(text: &str) -> Vec<Vec<String>> {
    text.lines()
        .filter(|line| line.starts_with("| ") && !line.starts_with("| Card "))
        .map(|line| {
            line.trim_matches('|')
                .split('|')
                .map(|cell| cell.trim().to_owned())
                .collect()
        })
        .collect()
}

pub(crate) fn design_shield(short: &str) -> Shield {
    match short {
        "Nob" => Shield::Nobility,
        "Fai" => Shield::Faith,
        "Sch" => Shield::Scholarship,
        "Mil" => Shield::Military,
        "Cra" => Shield::Crafts,
        "Pea" => Shield::Peasantry,
        other => panic!("no shield is called {other}"),
    }
}

/// `gains` reports the acting player only, so what these cards do to others and to the other row
/// is read from their data.
#[test]
fn cards_that_reach_past_your_castle_match_the_design() {
    let one_key = Effect::Everyone {
        unit: Unit::Keys,
        amount: 1,
    };
    assert_eq!(info("royal-guard").effects, [one_key]);
    for (slug, unit, amount) in [
        ("his-majesty", Unit::Gold, 1),
        ("his-holiness", Unit::Keys, 1),
        ("patron", Unit::Gold, 2),
        ("innkeeper", Unit::Gold, 2),
    ] {
        let theirs = Effect::Opponents { unit, amount };
        assert_eq!(info(slug).effects.last(), Some(&theirs), "{slug}");
    }
    for (slug, from, unit) in [
        ("gravedigger", Deck::Village, Unit::Gold),
        ("guildmaster", Deck::Village, Unit::Keys),
        ("executioner", Deck::Castle, Unit::Gold),
    ] {
        assert_eq!(
            info(slug).effects,
            [Effect::Discard { from, unit }],
            "{slug}"
        );
    }
}

/// The shapes under "Card data" in `docs/castle-protocol.md`.
#[test]
fn card_data_reads_as_the_contract_says() {
    let as_json = |slug: &str| serde_json::to_value(info(slug)).expect("json");
    assert_eq!(
        as_json("goldsmith"),
        json!({
            "id": 11, "slug": "goldsmith", "deck": "castle", "cost": 4,
            "shields": ["scholarship", "crafts"], "messenger": true,
            "effects": [{
                "kind": "gain", "unit": "keys", "amount": 1,
                "per": { "kind": "twoShields" }, "neighbour": false
            }],
            "either": false,
            "score": { "kind": "at", "points": 6, "place": "leftColumn" },
            "purse": null, "padlock": null
        })
    );
    assert_eq!(
        as_json("steward"),
        json!({
            "id": 0, "slug": "steward", "deck": "castle", "cost": 0,
            "shields": ["nobility"], "messenger": false,
            "effects": [{ "kind": "fillTwo" }], "either": false,
            "score": { "kind": "purse" }, "purse": 3, "padlock": null
        })
    );
    assert_eq!(
        as_json("barbarian")["effects"],
        json!([
            {
                "kind": "gain", "unit": "gold", "amount": 1,
                "per": { "kind": "shields", "of": ["scholarship"] }, "neighbour": true
            },
            { "kind": "gain", "unit": "keys", "amount": 2, "per": null, "neighbour": false }
        ])
    );
    assert_eq!(as_json("barbarian")["either"], json!(true));
    assert_eq!(
        as_json("alchemist")["effects"],
        json!([{ "kind": "discount", "castle": true, "village": true }])
    );
    assert_eq!(
        as_json("alchemist")["score"],
        json!({
            "kind": "per", "points": 4, "tally": { "kind": "discountCards" }, "area": "castle"
        })
    );
    assert_eq!(
        as_json("general")["score"],
        json!({ "kind": "three", "points": 6, "village": false })
    );
}

/// The upper shield of a printed card is always the one that comes first in this order.
#[test]
fn two_shields_stand_in_the_printed_order() {
    for info in cards() {
        if let [first, second] = info.shields {
            let at = |shield| Shield::ALL.iter().position(|other| other == shield);
            assert!(at(first) <= at(second), "{}", info.slug);
        }
    }
}

// ---------------------------------------------------------------- the shape of a castle

#[test]
fn the_first_card_has_one_spot() {
    assert_eq!(Castle::default().open_spots(), [spot(0, 0)]);
}

#[test]
fn one_card_offers_four_spots() {
    assert_eq!(
        shape(&[(0, 0)]).open_spots(),
        [spot(-1, 0), spot(0, -1), spot(0, 1), spot(1, 0)]
    );
}

#[test]
fn two_beside_each_other_offer_six_spots() {
    assert_eq!(
        shape(&[(0, 0), (0, 1)]).open_spots(),
        [
            spot(-1, 0),
            spot(-1, 1),
            spot(0, -1),
            spot(0, 2),
            spot(1, 0),
            spot(1, 1)
        ]
    );
}

#[test]
fn a_row_of_three_grows_no_wider() {
    assert_eq!(
        shape(&[(0, 0), (0, -1), (0, 1)]).open_spots(),
        [
            spot(-1, -1),
            spot(-1, 0),
            spot(-1, 1),
            spot(1, -1),
            spot(1, 0),
            spot(1, 1)
        ]
    );
}

#[test]
fn no_castle_has_more_than_eight_open_spots() {
    let mut most = 0;
    let mut reached: BTreeSet<BTreeSet<Spot>> = BTreeSet::from([BTreeSet::new()]);
    for size in 0..=9 {
        let mut grown = BTreeSet::new();
        for spots in &reached {
            let at: Vec<(i8, i8)> = spots.iter().map(|at| (at.row, at.col)).collect();
            let open = shape(&at).open_spots();
            assert_eq!(open.is_empty(), size == 9, "{spots:?}");
            most = most.max(open.len());
            // In reading order, none twice.
            assert!(open.is_sorted_by(|one, next| one < next), "{open:?}");
            for next in open {
                assert!((-2..=2).contains(&next.row) && (-2..=2).contains(&next.col));
                assert!(!spots.contains(&next));
                let mut spots = spots.clone();
                spots.insert(next);
                grown.insert(spots);
            }
        }
        reached = grown;
    }
    assert_eq!(most, 8);
}

// ---------------------------------------------------------------- what each card gives

struct EffectRow {
    card: &'static str,
    castle: &'static str,
    left: &'static str,
    right: &'static str,
    /// Gold, keys, gold on purses: one entry, or one for each side of an "or".
    gives: &'static [(u8, u8, u8)],
    /// What the castle then takes off a Castle card and off a Village card.
    off: (u8, u8),
}

const fn effect(
    card: &'static str,
    castle: &'static str,
    gives: &'static [(u8, u8, u8)],
    off: (u8, u8),
) -> EffectRow {
    EffectRow {
        card,
        castle,
        left: "",
        right: "",
        gives,
        off,
    }
}

impl EffectRow {
    const fn between(mut self, left: &'static str, right: &'static str) -> Self {
        self.left = left;
        self.right = right;
        self
    }
}

static EFFECTS: &[EffectRow] = &[
    // Room: Steward 3, Farmhand 5−1=4, Vicar 5−3=2, Potter 0. The two largest: 4+3.
    effect(
        "steward",
        "steward farmhand:1 vicar:3 / potter:4 judge #beekeeper",
        &[(0, 0, 7)],
        (0, 1),
    ),
    // Only one purse, its own: 3.
    effect("steward", "steward judge", &[(0, 0, 3)], (0, 0)),
    effect("chatelaine", "chatelaine knight", &[(0, 0, 0)], (1, 0)),
    effect("apothecary", "apothecary monk", &[(0, 0, 0)], (1, 0)),
    effect("baron", "baron / judge #squire", &[(0, 0, 0)], (1, 1)),
    // Nob: Jester 1, Duchess 2 = 3, at 2 gold.
    effect(
        "jester",
        "jester duchess / #his-majesty nun",
        &[(6, 0, 0)],
        (0, 0),
    ),
    // Castle cards: Nun, Judge, Captain.
    effect(
        "nun",
        "nun judge monk / #baron captain",
        &[(3, 0, 0)],
        (0, 1),
    ),
    effect("princess", "princess farmer", &[(0, 0, 0)], (1, 0)),
    // Queen Mother 2, Vicar 1 (one place left), Steward 0 (full), Beekeeper 2.
    effect(
        "queen-mother",
        "queen-mother vicar:4 steward:3 / beekeeper:5 #farmhand",
        &[(0, 0, 5)],
        (0, 0),
    ),
    effect("architect", "architect general", &[(0, 0, 0)], (0, 1)),
    // Castle cards: Cardinal, Prince, Duchess.
    effect(
        "cardinal",
        "cardinal prince #patron / baker duchess",
        &[(0, 3, 0)],
        (0, 0),
    ),
    // 9 − 3 filled; the face-down card fills its spot.
    effect("devout", "devout judge / #nun", &[(6, 0, 0)], (0, 0)),
    // Two shields: Goldsmith, Duchess, Monk.
    effect(
        "goldsmith",
        "goldsmith duchess / #farmer nun / monk",
        &[(0, 3, 0)],
        (0, 0),
    ),
    // What a discard gives depends on the other row, so it isn't here.
    effect("gravedigger", "gravedigger vicar", &[(0, 0, 0)], (0, 0)),
    effect("judge", "judge nun", &[(0, 2, 0)], (0, 0)),
    // Cost 4: Pawnbroker, Judge, Monk. Knight costs 5, Baron 3.
    effect(
        "pawnbroker",
        "pawnbroker judge monk / #witch knight baron",
        &[(3, 0, 0)],
        (1, 1),
    ),
    // Types: Sch, Cra, Pea, Fai.
    effect(
        "professor",
        "professor goldsmith farmer / #royal-guard nun",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // All players gain a key, so you do too.
    effect("royal-guard", "royal-guard nun", &[(0, 1, 0)], (0, 0)),
    // Fai: Scribe 1, Mother Superior 2.
    effect(
        "scribe",
        "scribe mother-superior / #vicar judge",
        &[(3, 0, 0)],
        (0, 0),
    ),
    effect("astronomer", "astronomer vicar", &[(0, 0, 0)], (1, 0)),
    effect("captain", "captain nun", &[(0, 0, 0)], (0, 1)),
    // One shield: Chaplain, Judge, Baker. Duchess and Farmer have the same shield twice.
    effect(
        "chaplain",
        "chaplain judge duchess / #nun farmer baker",
        &[(3, 0, 0)],
        (0, 0),
    ),
    effect("duchess", "duchess judge", &[(0, 2, 0)], (0, 0)),
    // Cra: Glassblower 1, Guildmaster 2; Fai: Nun 1.
    effect(
        "glassblower",
        "glassblower guildmaster nun / #scribe judge",
        &[(4, 0, 0)],
        (0, 0),
    ),
    effect("guildmaster", "guildmaster nun", &[(0, 0, 0)], (0, 0)),
    // Castle cards: Knight, Judge.
    effect(
        "knight",
        "knight monk judge / #duchess",
        &[(2, 0, 0)],
        (0, 0),
    ),
    effect(
        "mother-superior",
        "mother-superior nun",
        &[(0, 4, 0)],
        (0, 0),
    ),
    // Mil: Officer 1, Captain 2; Nob: Queen Mother 2.
    effect(
        "officer",
        "officer captain / queen-mother:5 #prince",
        &[(5, 0, 0)],
        (0, 1),
    ),
    // Left has 3 Fai, right 1. Own Mil: Templar 1, Captain 2.
    effect(
        "templar",
        "templar captain / #knight nun",
        &[(3, 3, 0)],
        (0, 1),
    )
    .between("mother-superior monk / #vicar", "scribe judge"),
    // Left has 1 Fai, right 2. Own Mil 1.
    effect("templar", "templar", &[(2, 1, 0)], (0, 0)).between("vicar", "miraculously-cured judge"),
    // Itself both kinds, Philosopher Castle cards.
    effect("alchemist", "alchemist philosopher", &[(0, 0, 0)], (2, 1)),
    // Sch: Chancellor 1, Astronomer 2.
    effect(
        "chancellor",
        "chancellor astronomer / #judge monk",
        &[(0, 3, 0)],
        (1, 0),
    ),
    // Opponents gain; you don't.
    effect("his-majesty", "his-majesty nun", &[(0, 0, 0)], (0, 0)),
    // Mil: Lookout 1, Captain 2, Royal Guard 1.
    effect(
        "lookout",
        "lookout captain royal-guard / #knight",
        &[(0, 4, 0)],
        (0, 1),
    ),
    effect("pilgrim", "pilgrim duchess", &[(0, 0, 0)], (0, 1)),
    // Nob: Prince 1, Queen Mother 2, Stable Boy 1.
    effect(
        "prince",
        "prince queen-mother:5 / stable-boy #baron",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // Potter 1 (one place left), Vicar 2; or 3 keys.
    effect(
        "banker",
        "banker potter:3 / vicar #innkeeper",
        &[(0, 0, 3), (0, 3, 0)],
        (0, 0),
    ),
    // No purse at all: still two sides.
    effect("banker", "banker", &[(0, 0, 0), (0, 3, 0)], (0, 0)),
    // Types: Mil, Sch, Fai, Pea.
    effect("general", "general spy / #baron monk", &[(0, 4, 0)], (0, 0)),
    // Nob: the Queen 1, Duchess 2.
    effect(
        "her-majesty-the-queen",
        "her-majesty-the-queen duchess / #prince knight",
        &[(0, 3, 0)],
        (0, 0),
    ),
    effect("his-holiness", "his-holiness duchess", &[(0, 3, 0)], (0, 0)),
    effect("patron", "patron vicar", &[(0, 0, 0)], (0, 0)),
    // Pea: Baker 1, Farmer 2. Village cards: Baker, Farmer.
    effect(
        "baker",
        "baker farmer / #shepherd judge",
        &[(3, 2, 0)],
        (0, 0),
    ),
    // Four spots filled, one of them face down.
    effect("beggar", "beggar judge / #nun monk", &[(4, 0, 0)], (0, 0)),
    // Types: Cra, Pea. Missing: Nob, Fai, Sch, Mil.
    effect(
        "carpenter",
        "carpenter farmer / #knight baker",
        &[(0, 4, 0)],
        (0, 0),
    ),
    effect("executioner", "executioner nun", &[(0, 0, 0)], (0, 0)),
    effect("farmhand", "farmhand judge", &[(0, 0, 0)], (0, 1)),
    // Innkeeper 2, Sculptor 1 (one place left), Vicar 2.
    effect(
        "innkeeper",
        "innkeeper sculptor:6 / vicar:1 #beekeeper",
        &[(0, 0, 5)],
        (0, 0),
    ),
    // Cra: Spice Merchant 1, Potter 2 = 3, at 2 gold.
    effect(
        "spice-merchant",
        "spice-merchant potter:4 / #innkeeper judge",
        &[(6, 0, 0)],
        (0, 0),
    ),
    effect("squire", "squire nun", &[(0, 0, 0)], (1, 1)),
    // Cost 0: Traveler, Steward, Vicar, at 3 gold.
    effect(
        "traveler",
        "traveler steward vicar / #baker monk",
        &[(9, 0, 0)],
        (0, 0),
    ),
    // Village cards: Vicar, Monk.
    effect("vicar", "vicar monk / judge #baker", &[(2, 0, 0)], (0, 0)),
    // Four spots filled, one of them face down.
    effect(
        "woodcutter",
        "woodcutter nun judge / #monk",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // Left has 3 Sch (Astronomer 2, Spy 1), right 1.
    effect(
        "barbarian",
        "barbarian judge",
        &[(3, 0, 0), (0, 2, 0)],
        (0, 0),
    )
    .between("astronomer spy / #doctor", "goldsmith nun"),
    // Left has 1 Sch, right 2. Your own 3 don't count.
    effect(
        "barbarian",
        "barbarian astronomer spy",
        &[(2, 0, 0), (0, 2, 0)],
        (1, 0),
    )
    .between("goldsmith", "inventor"),
    // Beekeeper 2, Steward 1 (one place left), Master-at-Arms 2.
    effect(
        "beekeeper",
        "beekeeper steward:2 / master-at-arms #potter",
        &[(0, 0, 5)],
        (0, 0),
    ),
    // Left has 3 Cra (Potter 2, Carpenter 1), right 1.
    effect(
        "bombardier",
        "bombardier nun",
        &[(3, 0, 0), (0, 2, 0)],
        (0, 0),
    )
    .between("potter carpenter / #banker", "glassblower"),
    // Left has no Cra, right 1. Your own 2 don't count.
    effect(
        "bombardier",
        "bombardier guildmaster",
        &[(1, 0, 0), (0, 2, 0)],
        (0, 0),
    )
    .between("judge", "clockmaker"),
    effect("fisherman", "fisherman judge", &[(0, 0, 0)], (1, 0)),
    // Sch: Inventor 2, Judge 1, Winemaker 1.
    effect(
        "inventor",
        "inventor judge / #professor winemaker",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // Mil: Master-at-Arms 2, Knight 1, Spy 1.
    effect(
        "master-at-arms",
        "master-at-arms knight / #captain spy",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // Left has 3 Pea (Fisherman 2, Baker 1), right 1.
    effect(
        "militiaman",
        "militiaman farmer",
        &[(3, 0, 0), (0, 2, 0)],
        (0, 0),
    )
    .between("fisherman baker / #brigand", "monk"),
    // Left has 1 Pea, right 2 (Locksmith, Shepherd).
    effect("militiaman", "militiaman", &[(2, 0, 0), (0, 2, 0)], (0, 0))
        .between("witch", "locksmith shepherd"),
    // Purse cards, a full one too: Miraculously Cured, Steward, Potter.
    effect(
        "miraculously-cured",
        "miraculously-cured steward:3 / #vicar judge potter",
        &[(0, 3, 0)],
        (0, 0),
    ),
    effect("philosopher", "philosopher monk", &[(0, 0, 0)], (1, 0)),
    // Potter 2, Miraculously Cured 1 (one place left), Gravedigger 2.
    effect(
        "potter",
        "potter miraculously-cured:3 / gravedigger #steward",
        &[(0, 0, 5)],
        (0, 0),
    ),
    // Village cards: Winemaker, Monk, Farmer.
    effect(
        "winemaker",
        "winemaker monk judge / #baker farmer",
        &[(3, 0, 0)],
        (0, 0),
    ),
    // Itself both kinds, Captain Village cards.
    effect("armorer", "armorer captain", &[(0, 0, 0)], (1, 2)),
    // Cra: Clockmaker 1, Guildmaster 2.
    effect(
        "clockmaker",
        "clockmaker guildmaster / #potter judge",
        &[(3, 0, 0)],
        (0, 0),
    ),
    // Fai: Sculptor 1, Mother Superior 2.
    effect(
        "sculptor",
        "sculptor mother-superior / #nun judge",
        &[(0, 3, 0)],
        (0, 0),
    ),
    effect("stonemason", "stonemason nun", &[(0, 0, 0)], (0, 1)),
    // Cra: Locksmith 1, Potter 2.
    effect(
        "locksmith",
        "locksmith potter:4 / #carpenter judge",
        &[(0, 3, 0)],
        (0, 0),
    ),
    // Fai: Monk 1, Miraculously Cured 2.
    effect(
        "monk",
        "monk miraculously-cured / #scribe judge",
        &[(0, 3, 0)],
        (0, 0),
    ),
    // Village cards: Revolutionary, Baker.
    effect(
        "revolutionary",
        "revolutionary baker judge / #farmer",
        &[(0, 2, 0)],
        (0, 0),
    ),
    // Own Sch: Spy 1, Astronomer 2. Left has 3 Mil (Captain 2, Lookout 1), right 1.
    effect("spy", "spy astronomer / #judge", &[(3, 3, 0)], (1, 0))
        .between("captain / lookout", "knight"),
    // Own Sch 1. Left has 1 Mil, right 2 (Royal Guard, General).
    effect("spy", "spy", &[(1, 2, 0)], (0, 0)).between("officer", "royal-guard general"),
    // Nob: Stable Boy 1, Duchess 2.
    effect(
        "stable-boy",
        "stable-boy duchess / #steward judge",
        &[(0, 3, 0)],
        (0, 0),
    ),
    // Own Pea: Witch 1, Farmer 2. Left has 3 Fai (Mother Superior 2, Cardinal 1), right 1.
    effect("witch", "witch farmer / #baker", &[(3, 3, 0)], (0, 0))
        .between("mother-superior cardinal / #nun", "vicar"),
    // Own Pea 1. Left has 1 Fai, right 2 (Templar, Monk).
    effect("witch", "witch", &[(1, 2, 0)], (0, 0)).between("vicar", "templar monk"),
    // Left has 3 Nob (Queen Mother 2, Prince 1), right 1.
    effect(
        "blacksmith",
        "blacksmith duchess",
        &[(3, 0, 0), (0, 2, 0)],
        (0, 0),
    )
    .between("queen-mother prince / #steward", "jester"),
    // Left has 1 Nob, right 2 (Royal Guard, Chancellor).
    effect("blacksmith", "blacksmith", &[(2, 0, 0), (0, 2, 0)], (0, 0))
        .between("jester", "royal-guard chancellor"),
    // Sch: Doctor, Winemaker; Pea: Farmer 2, Winemaker 1.
    effect(
        "doctor",
        "doctor farmer / #judge winemaker",
        &[(5, 0, 0)],
        (0, 0),
    ),
    // Pea: Farmer 2, Monk 1.
    effect("farmer", "farmer monk / #baker judge", &[(0, 3, 0)], (0, 0)),
    // 9 − 5 filled.
    effect(
        "shepherd",
        "shepherd nun judge / #monk farmer",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // One shield: Usurper, Nun.
    effect(
        "usurper",
        "usurper nun farmer / #judge",
        &[(0, 2, 0)],
        (0, 0),
    ),
    // Types: Mil, Pea, Fai, Nob.
    effect(
        "mercenary",
        "mercenary nun / #judge stable-boy",
        &[(4, 0, 0)],
        (0, 0),
    ),
    // Left has 2 Castle cards (Judge, Prince), right 1. Your own 3 don't count.
    effect(
        "brigand",
        "brigand general patron / banker",
        &[(0, 2, 0)],
        (0, 0),
    )
    .between("judge monk / #nun prince", "duchess"),
    // Left has none, right 3.
    effect("brigand", "brigand", &[(0, 3, 0)], (0, 0)).between("vicar", "knight officer lookout"),
];

#[test]
fn every_effect_gives_what_the_design_says() {
    for row in EFFECTS {
        let players = [
            holding(row.right, 0, 0),
            holding(row.castle, 0, 0),
            holding(row.left, 0, 0),
        ];
        let everything = [row.right, row.castle, row.left].join(" / ");
        assert_one_of_each(&everything);
        assert!(at(&players[1].castle, row.card).up, "{}", row.card);
        let expected: Vec<Gain> = row
            .gives
            .iter()
            .map(|&(gold, keys, purses)| Gain { gold, keys, purses })
            .collect();
        assert_eq!(
            gains(info(row.card), &players, 1),
            expected,
            "{} in {}",
            row.card,
            row.castle
        );
        // Patron and Brigand cost 7, more than any castle here takes off.
        assert_eq!(
            (
                7 - price(&players[1], info("patron")),
                7 - price(&players[1], info("brigand"))
            ),
            row.off,
            "discounts of {}",
            row.castle
        );
    }
}

#[test]
fn only_the_two_beside_you_are_neighbours() {
    let table = |castles: &[&str]| -> Vec<Player> {
        castles.iter().map(|text| holding(text, 0, 0)).collect()
    };
    let gold = |players: &[Player], seat: usize| gains(info("barbarian"), players, seat)[0].gold;
    // Seat 0 sits between seats 4 and 1. Seats 2 and 3 have the most Sch.
    let five = table(&[
        "barbarian",
        "judge",
        "astronomer inventor",
        "spy doctor chancellor",
        "professor winemaker",
    ]);
    assert_eq!(gold(&five, 0), 2);
    // The last seat sits between the one before it (1) and seat 0 (3).
    let last = table(&[
        "inventor professor",
        "astronomer doctor / chancellor spy",
        "judge",
        "barbarian",
    ]);
    assert_eq!(gold(&last, 3), 3);
    // With two players, left and right are the same player, who counts once.
    let two = table(&["barbarian judge", "astronomer spy"]);
    assert_eq!(gold(&two, 0), 3);
    // Nobody is their own neighbour, and an empty seat gains nothing.
    assert_eq!(gold(&table(&["barbarian judge"]), 0), 0);
    assert_eq!(gains(info("barbarian"), &two, 2), []);
}

// ---------------------------------------------------------------- what each card scores

struct ScoreRow {
    card: &'static str,
    castle: &'static str,
    gold: u8,
    keys: u8,
    points: i32,
}

const fn score(card: &'static str, castle: &'static str, points: i32) -> ScoreRow {
    ScoreRow {
        card,
        castle,
        gold: 0,
        keys: 0,
        points,
    }
}

impl ScoreRow {
    const fn with_gold(mut self, gold: u8) -> Self {
        self.gold = gold;
        self
    }

    const fn with_keys(mut self, keys: u8) -> Self {
        self.keys = keys;
        self
    }
}

static SCORES: &[ScoreRow] = &[
    // 1 + 1 loose = 2 gold.
    score("steward", "steward:1 judge", 4).with_gold(1),
    // One place left takes 1 of 2 gold: 3.
    score("steward", "steward:2 judge", 6).with_gold(2),
    // Row: Nob, Cra, Sch, Mil. The Nun lies face down, the Baker in another row.
    score("chatelaine", "chatelaine spy #nun / baker", 8),
    // Column, Sch: Apothecary 1, Astronomer 2.
    score(
        "apothecary",
        "apothecary judge / astronomer nun / #inventor",
        9,
    ),
    score("baron", "baron nun / #farmer", 10),
    score("baron", "baron monk", 0),
    // Cross, Nob: Duchess 2, Jester 1, Baron 1 across, Princess 1 below. Itself once: 5.
    score(
        "jester",
        "duchess jester baron / prince princess her-majesty-the-queen",
        10,
    ),
    // Column, Fai: Nun 1, Mother Superior 2.
    score("nun", "nun scribe / mother-superior . / #vicar", 9),
    // Row, Nob: Princess 1, Duchess 2.
    score("princess", "princess duchess #prince / baron", 9),
    score("queen-mother", "queen-mother:2 nun", 4),
    // One place left takes 1 of 2 gold: 5.
    score("queen-mother", "queen-mother:4 nun", 10).with_gold(2),
    // Types: Sch, Cra, Fai, Pea, Nob.
    score(
        "architect",
        "architect goldsmith nun / #knight farmer duchess",
        10,
    ),
    // Row, Fai: Cardinal 1, Mother Superior 2.
    score("cardinal", "cardinal mother-superior #vicar / nun", 9),
    score("devout", "devout nun / #potter", 10),
    score("devout", "devout goldsmith", 0),
    score("goldsmith", "goldsmith nun judge", 6),
    score("goldsmith", "goldsmith nun / judge", 0),
    // 3 + 2 = 5 gold.
    score("gravedigger", "gravedigger:3 judge", 10).with_gold(2),
    // One place left takes 1 of 2 gold: 8.
    score("gravedigger", "gravedigger:7 judge", 16).with_gold(2),
    // 3 Castle (Judge, Nun, Prince) and 2 Village (Monk, Vicar): 2 pairs.
    score("judge", "judge nun monk / #baker prince vicar", 6),
    // One pair and half of another.
    score("judge", "judge nun monk", 3),
    // Half a pair.
    score("judge", "judge nun #monk", 0),
    // Cost 4: Pawnbroker, Judge, Monk.
    score("pawnbroker", "pawnbroker judge / monk #witch / knight", 9),
    // Row, Sch: Professor 1, Astronomer 2.
    score("professor", "professor astronomer #judge / doctor", 9),
    // Column, Nob: Royal Guard 1, Duchess 2.
    score(
        "royal-guard",
        "royal-guard prince / duchess . / #baron .",
        9,
    ),
    // Cross, Sch: Judge 1 across, Astronomer 2 below.
    score("scribe", "judge scribe #doctor / professor astronomer", 9),
    score("astronomer", "astronomer nun judge", 8),
    score("astronomer", "astronomer nun / judge", 0),
    score("captain", "nun judge captain", 8),
    score("captain", "nun captain", 0),
    // Village cards: Monk, Vicar, Farmer.
    score("chaplain", "chaplain monk vicar / #baker judge farmer", 6),
    score("duchess", "duchess / nun / judge", 8),
    score("duchess", "duchess / nun", 0),
    // Cra: Glassblower 1, Potter 2; Fai: Mother Superior 2. Two sets and a spare Cra.
    score(
        "glassblower",
        "glassblower mother-superior / potter #nun",
        8,
    ),
    // Cra 2, Fai 1: one set and a half.
    score("glassblower", "glassblower carpenter / nun", 4),
    // Half a set.
    score("glassblower", "glassblower potter #nun", 0),
    score("guildmaster", "nun / judge / guildmaster", 5),
    score("guildmaster", "nun / guildmaster", 0),
    // Cross, Nob: Duchess 2 across, Prince 1 below.
    score("knight", "duchess knight #baron / his-majesty prince", 9),
    score(
        "mother-superior",
        "mother-superior nun / judge . / monk .",
        5,
    ),
    score("mother-superior", "mother-superior nun judge", 0),
    // Mil: Officer 1, Captain 2; Nob: Duchess 2. Two sets and a spare Mil.
    score("officer", "officer captain / duchess #prince", 8),
    // Mil 3, Nob 1: one set and more halves.
    score("officer", "officer captain / prince", 4),
    // Half a set.
    score("officer", "officer captain #duchess", 0),
    score("templar", "templar nun", 5).with_keys(5),
    // Discounts: Alchemist, Chatelaine, Squire.
    score("alchemist", "alchemist chatelaine squire / #baron nun", 12),
    // Castle cards: Chancellor, Judge, Prince.
    score("chancellor", "chancellor judge monk / #nun prince", 6),
    // Column, Nob: His Majesty 1, Duchess 2.
    score(
        "his-majesty",
        "his-majesty baron / duchess . / #steward .",
        12,
    ),
    // Column: Mil, Nob.
    score(
        "lookout",
        "lookout nun judge / royal-guard . . / #farmer . .",
        8,
    ),
    // Row: Fai, Pea.
    score("pilgrim", "pilgrim monk #judge / spy", 8),
    // Row, Nob: Prince 1, Duchess 2.
    score("prince", "prince duchess #baron / steward", 12),
    // Purses: Potter 3, Vicar 1.
    score("banker", "banker potter:3 / vicar:1", 4),
    // 12 loose gold fills Potter to 4 and Vicar to 5. The face-down Beekeeper holds nothing.
    score("banker", "banker potter:3 / vicar:1 #beekeeper", 9).with_gold(12),
    // Mil: General 1, Captain 2, Knight 1, Officer 1. Five of a kind count once.
    score("general", "general captain / knight officer", 6),
    // 3 Mil and 3 Fai.
    score("general", "general captain nun / mother-superior", 12),
    // Three shields of two kinds.
    score("general", "general knight nun / #captain", 0),
    // Nob 1, Sch 2, Cra 1: one set and part of another.
    score(
        "her-majesty-the-queen",
        "her-majesty-the-queen judge / goldsmith",
        10,
    ),
    // No Cra.
    score(
        "her-majesty-the-queen",
        "her-majesty-the-queen judge #potter",
        0,
    ),
    // Types: Fai, Nob, Sch, Mil. Missing: Cra, Pea.
    score("his-holiness", "his-holiness duchess / #baker spy", 12),
    // Cost 5 or more: Patron 7, Knight 5, Farmer 5. Judge costs 4.
    score("patron", "patron knight farmer / #prince judge", 15),
    score("baker", ". baker . / nun judge monk / . vicar .", 3),
    score("baker", "nun baker judge / . monk .", 0),
    // Cross, Fai: Nun 1 across, Mother Superior 2 below.
    score("beggar", "nun beggar #vicar / scribe mother-superior", 6),
    score("carpenter", "carpenter #nun", 8),
    score("carpenter", "carpenter nun", 0),
    // Castle cards: Judge, Nun, Prince.
    score(
        "executioner",
        "executioner judge nun / #baron monk prince",
        3,
    ),
    // 2 + 1 = 3 gold.
    score("farmhand", "farmhand:2 judge", 6).with_gold(1),
    // One place left takes 1 of 2 gold: 5.
    score("farmhand", "farmhand:4 judge", 10).with_gold(2),
    score("innkeeper", "innkeeper:2 judge", 4),
    // One place left takes 1 of 2 gold: 6.
    score("innkeeper", "innkeeper:5 judge", 12).with_gold(2),
    score("spice-merchant", "nun / spice-merchant / judge", 5),
    score("spice-merchant", "nun / spice-merchant", 0),
    // Cross, Cra: Carpenter 1 across, Potter 2 below.
    score("squire", "carpenter squire #banker / glassblower potter", 6),
    // Cost 0: Traveler, Steward, Baker.
    score("traveler", "traveler steward baker / #vicar monk", 6),
    score("vicar", "vicar judge", 4).with_gold(2),
    // One place left takes 1 of 2 gold: 5.
    score("vicar", "vicar:4 judge", 10).with_gold(2),
    score("woodcutter", "nun judge woodcutter", 5),
    score("woodcutter", "nun woodcutter", 0),
    score("barbarian", "barbarian nun #judge", 10),
    score("barbarian", "barbarian spy", 0),
    // 5 + 1 = 6 gold.
    score("beekeeper", "beekeeper:5 judge", 12).with_gold(1),
    // One place left takes 1 of 2 gold: 9.
    score("beekeeper", "beekeeper:8 judge", 18).with_gold(2),
    // Column, Mil: Bombardier 1, Captain 2.
    score(
        "bombardier",
        "bombardier knight / captain . / #officer .",
        9,
    ),
    score("fisherman", "fisherman nun judge / monk . . / vicar . .", 4),
    score("fisherman", "fisherman nun judge / monk . .", 0),
    // Village cards: Inventor, Monk, Farmer.
    score("inventor", "inventor monk judge / #baker farmer", 3),
    // 1 + 1 = 2 gold.
    score("master-at-arms", "master-at-arms:1 judge", 4).with_gold(1),
    // One place left takes 1 of 2 gold: 4.
    score("master-at-arms", "master-at-arms:3 judge", 8).with_gold(2),
    // Row, Mil: Militiaman 1, Captain 2.
    score("militiaman", "militiaman captain #knight / officer", 9),
    score("miraculously-cured", "miraculously-cured:2 judge", 4),
    // One place left takes 1 of 2 gold: 4.
    score("miraculously-cured", "miraculously-cured:3 judge", 8).with_gold(2),
    score("philosopher", "philosopher nun #knight", 10),
    score("philosopher", "philosopher mercenary", 0),
    score("potter", "potter judge", 2).with_gold(1),
    // One place left takes 1 of 2 gold: 4.
    score("potter", "potter:3 judge", 8).with_gold(2),
    // Column: Sch, Pea, Nob, Mil.
    score(
        "winemaker",
        "winemaker nun / royal-guard . / #carpenter .",
        8,
    ),
    // Cross, Mil: Captain 2 across, Royal Guard 1 below.
    score(
        "armorer",
        "captain armorer #knight / officer royal-guard",
        9,
    ),
    // Row, Cra: Clockmaker 1, Potter 2.
    score("clockmaker", "clockmaker potter #banker / carpenter", 9),
    // 4 + 1 = 5 gold.
    score("sculptor", "sculptor:4 judge", 10).with_gold(1),
    // One place left takes 1 of 2 gold: 7.
    score("sculptor", "sculptor:6 judge", 14).with_gold(2),
    // Column, Cra: Stonemason 1, Guildmaster 2.
    score(
        "stonemason",
        "stonemason banker / guildmaster . / #potter .",
        9,
    ),
    score("locksmith", "locksmith nun", 4).with_keys(4),
    // Cross, Pea: Farmer 2, Monk 1 across, Fisherman 2 below. Itself once: 5.
    score("monk", "farmer monk #baker / shepherd fisherman", 10),
    score("revolutionary", "revolutionary nun #duchess", 9),
    score("revolutionary", "revolutionary stable-boy", 0),
    score("spy", "nun spy judge", 6),
    score("spy", "nun spy / judge", 0),
    // Column, Pea: Stable Boy 1, Farmer 2.
    score("stable-boy", "stable-boy baker / farmer . / #beggar .", 9),
    score("witch", "witch judge #nun", 9),
    score("witch", "witch monk", 0),
    // Two shields: Blacksmith, Duchess, Monk.
    score("blacksmith", "blacksmith duchess nun / #farmer monk", 6),
    // Sch: Doctor, Winemaker; Pea: Farmer 2, Winemaker 1. Two sets and a spare Pea.
    score("doctor", "doctor farmer / #judge winemaker", 8),
    // Sch 1, Pea 2: one set and a half.
    score("doctor", "doctor farmer", 4),
    // Half a set.
    score("doctor", "doctor inventor #baker", 0),
    score("farmer", "nun / judge / farmer", 7),
    score("farmer", "nun / farmer", 0),
    // Row, Pea: Farmer 2, Shepherd 1.
    score("shepherd", "farmer shepherd #baker / monk", 9),
    // Castle cards: Judge, Prince, Duchess.
    score("usurper", "usurper judge prince / #nun monk duchess", 6),
    // Fai 2, Mil 2, Pea 1: one set and part of another.
    score("mercenary", "mercenary miraculously-cured / knight", 7),
    // No Fai.
    score("mercenary", "mercenary baker #nun", 0),
    // Village cards: Brigand, Baker, Monk, Vicar, Farmer. Five count once.
    score("brigand", "brigand baker monk / vicar farmer judge", 7),
    // Six.
    score("brigand", "brigand baker monk / vicar farmer potter", 14),
    // Two.
    score("brigand", "brigand baker #monk", 0),
];

#[test]
fn every_card_scores_what_the_design_says() {
    for row in SCORES {
        assert_one_of_each(row.castle);
        let player = holding(row.castle, row.gold, row.keys);
        assert!(at(&player.castle, row.card).up, "{}", row.card);
        assert_eq!(
            points_of(&player, row.card),
            row.points,
            "{} in {}",
            row.card,
            row.castle
        );
    }
}

#[test]
fn both_tables_name_every_card() {
    let every: BTreeSet<&str> = cards().iter().map(|card| card.slug).collect();
    assert_eq!(every.len(), 78);
    let effects: BTreeSet<&str> = EFFECTS.iter().map(|row| row.card).collect();
    assert_eq!(effects, every);
    let scores: BTreeSet<&str> = SCORES.iter().map(|row| row.card).collect();
    assert_eq!(scores, every);
}

/// Each position card on each spot of a full castle. `x` marks where it scores.
#[test]
fn a_position_scores_there_and_nowhere_else() {
    for (slug, places) in [
        ("duchess", "xxx ... ..."),
        ("mother-superior", "xxx ... ..."),
        ("spice-merchant", "... xxx ..."),
        ("guildmaster", "... ... xxx"),
        ("farmer", "... ... xxx"),
        ("goldsmith", "x.. x.. x.."),
        ("astronomer", "x.. x.. x.."),
        ("spy", ".x. .x. .x."),
        ("captain", "..x ..x ..x"),
        ("woodcutter", "..x ..x ..x"),
        ("fisherman", "x.x ... x.x"),
        ("baker", ".x. x.x .x."),
    ] {
        for (index, place) in places.replace(' ', "").chars().enumerate() {
            let mut grid = [
                "judge", "nun", "monk", "vicar", "prince", "knight", "baron", "witch", "doctor",
            ];
            grid[index] = slug;
            let text = grid.chunks(3).map(|row| row.join(" ")).collect::<Vec<_>>();
            let scored = points_of(&holding(&text.join(" / "), 0, 0), slug) > 0;
            assert_eq!(scored, place == 'x', "{slug} on spot {index}");
        }
    }
}

/// Rows settle by height alone and columns by width alone; corners and edge middles need both.
#[test]
fn a_position_waits_until_its_direction_is_settled() {
    // Three high, one wide.
    let high = |slug: &str| holding(&format!("{slug} / judge / nun"), 0, 0);
    assert_eq!(points_of(&high("duchess"), "duchess"), 8);
    assert_eq!(points_of(&high("goldsmith"), "goldsmith"), 0);
    assert_eq!(points_of(&high("fisherman"), "fisherman"), 0);
    // Three wide, one high.
    let wide = |slug: &str| holding(&format!("{slug} judge nun"), 0, 0);
    assert_eq!(points_of(&wide("goldsmith"), "goldsmith"), 6);
    assert_eq!(points_of(&wide("duchess"), "duchess"), 0);
    assert_eq!(points_of(&wide("fisherman"), "fisherman"), 0);
    // The middle of an edge, with only one direction settled.
    assert_eq!(points_of(&holding("judge / baker / nun", 0, 0), "baker"), 0);
    assert_eq!(points_of(&holding("judge baker nun", 0, 0), "baker"), 0);
    // A face-down card settles a direction like any other.
    let down = holding("duchess / #judge / #nun", 0, 0);
    assert_eq!(points_of(&down, "duchess"), 8);
}

// ---------------------------------------------------------------- the rules cards share

/// Every card beside every other one lying face down, against the same card alone.
#[test]
fn face_down_cards_count_for_nothing_but_the_carpenter() {
    let pair = |up: &CardInfo, down: &CardInfo| Player {
        gold: 3,
        keys: 2,
        castle: Castle(vec![
            placed(up.id, 0, 0, true),
            placed(down.id, 0, 1, false),
        ]),
        paid: 0,
    };
    for up in cards() {
        let fills_a_spot = up.effects.iter().any(|effect| {
            matches!(
                effect,
                Effect::Gain {
                    per: Some(Tally::Placed | Tally::Empty),
                    ..
                }
            )
        });
        for down in cards().iter().filter(|down| down.id != up.id) {
            let mut alone = pair(up, down);
            let both = alone.clone();
            alone.castle.0.pop();

            let (one, two) = (points_so_far(&alone), points_so_far(&both));
            let carpenter = if up.slug == "carpenter" { 8 } else { 0 };
            assert_eq!(two.cards, [one.cards[0] + carpenter, 0], "{}", up.slug);
            assert_eq!(two.total, one.total + carpenter, "{}", up.slug);
            if !fills_a_spot {
                assert_eq!(
                    gains(up, &[both.clone(), both.clone()], 0),
                    gains(up, &[alone.clone(), alone.clone()], 0),
                    "{} beside a face-down {}",
                    up.slug,
                    down.slug
                );
            }
            assert_eq!(price(&both, info("patron")), price(&alone, info("patron")));
            assert_eq!(
                price(&both, info("brigand")),
                price(&alone, info("brigand"))
            );
        }
    }
}

#[test]
fn a_card_does_not_discount_itself() {
    let nothing = holding("", 15, 2);
    for (slug, cost) in [("chatelaine", 2), ("alchemist", 6), ("stonemason", 3)] {
        assert_eq!(price(&nothing, info(slug)), cost, "{slug}");
    }
    // Once it lies there, it discounts the next one.
    assert_eq!(price(&holding("chatelaine", 15, 2), info("alchemist")), 5);
}

#[test]
fn a_discount_is_for_the_deck_it_names() {
    let castle_only = holding("princess", 15, 2);
    assert_eq!(price(&castle_only, info("knight")), 4);
    assert_eq!(price(&castle_only, info("farmer")), 5);
    let village_only = holding("captain", 15, 2);
    assert_eq!(price(&village_only, info("knight")), 5);
    assert_eq!(price(&village_only, info("farmer")), 4);
}

#[test]
fn a_price_never_goes_below_zero() {
    let three_off = holding("baron squire armorer", 15, 2);
    assert_eq!(price(&three_off, info("steward")), 0);
    assert_eq!(price(&three_off, info("chatelaine")), 0);
    assert_eq!(price(&three_off, info("vicar")), 0);
}

#[test]
fn discounts_add_up() {
    let three_off = holding("baron princess philosopher", 15, 2);
    assert_eq!(price(&three_off, info("judge")), 1);
}

#[test]
fn loose_gold_counts_into_purses_up_to_the_limit() {
    // The Vicar was placed before the Steward: 5 there, the sixth on the Steward.
    let player = holding("judge vicar steward", 6, 0);
    let before = player.clone();
    assert_eq!(
        points_so_far(&player),
        Points {
            cards: vec![3, 10, 2],
            keys: 0,
            total: 15
        }
    );
    assert_eq!(player, before);
    // The other way round the Steward takes his 3 first.
    let player = holding("judge steward vicar", 6, 0);
    assert_eq!(points_so_far(&player).cards, [3, 6, 6]);
    // 8 places in all; the other 12 gold are worth nothing.
    let player = holding("judge vicar steward", 20, 0);
    assert_eq!(points_so_far(&player).cards, [3, 10, 6]);
}

#[test]
fn conditions_read_the_printed_price() {
    // Three discounts make the Chatelaine free and the Knight cost 2. Neither changes what counts.
    let mut player = holding("baron squire armorer / traveler pawnbroker patron", 15, 2);
    assert_eq!(price(&player, info("chatelaine")), 0);
    assert_eq!(price(&player, info("knight")), 2);
    // Cost 0: Squire, Traveler. Cost 4: Pawnbroker. Cost 5 or more: Patron.
    let scores =
        |player: &Player| ["traveler", "pawnbroker", "patron"].map(|slug| points_of(player, slug));
    assert_eq!(scores(&player), [4, 3, 5]);
    player.castle.0.push(placed(id("chatelaine"), 2, 0, true));
    player.castle.0.push(placed(id("knight"), 2, 1, true));
    assert_eq!(scores(&player), [4, 3, 10]);
}

/// "Done when" in the design: the castle on the screens.
#[test]
fn the_castle_on_the_screens_scores_81() {
    let player = holding(
        "professor vicar:2 philosopher / queen-mother:2 princess jester / monk farmer shepherd",
        3,
        4,
    );
    assert_eq!(
        points_so_far(&player),
        Points {
            cards: vec![6, 10, 10, 4, 12, 8, 8, 7, 12],
            keys: 4,
            total: 81
        }
    );
}

#[test]
fn a_castle_without_cards_scores_its_keys() {
    assert_eq!(
        points_so_far(&holding("", 15, 2)),
        Points {
            cards: vec![],
            keys: 2,
            total: 2
        }
    );
}

/// The supply has no limit, so the counters must not wrap at the top.
#[test]
fn the_largest_counters_are_safe() {
    let player = holding("templar locksmith vicar:5 / banker", u8::MAX, u8::MAX);
    assert_eq!(
        points_so_far(&player),
        Points {
            cards: vec![255, 255, 10, 5],
            keys: 255,
            total: 780
        }
    );
    // A purse that somehow holds more than its limit has no room, and takes none away.
    let over = holding("queen-mother:9 steward:255", 3, 0);
    assert_eq!(
        gains(info("steward"), std::slice::from_ref(&over), 0),
        [Gain::default()]
    );
    assert_eq!(points_so_far(&over).cards, [18, 510]);
}

/// The card's own row, its own column, or both. The card is in each once.
#[test]
fn an_area_is_measured_from_the_card() {
    let spots_in = |area: Area| {
        (-1..=1)
            .flat_map(|row| (-1..=1).map(move |col| spot(row, col)))
            .filter(|other| area.holds(spot(0, 1), *other))
            .count()
    };
    assert_eq!(spots_in(Area::Castle), 9);
    assert_eq!(spots_in(Area::Row), 3);
    assert_eq!(spots_in(Area::Column), 3);
    assert_eq!(spots_in(Area::Cross), 5);
}

// ---------------------------------------------------------------- castles written by hand

pub(crate) fn info(slug: &str) -> &'static CardInfo {
    cards()
        .iter()
        .chain(extra_cards())
        .find(|card| card.slug == slug)
        .unwrap_or_else(|| panic!("no card is called {slug}"))
}

pub(crate) fn id(slug: &str) -> CardId {
    info(slug).id
}

pub(crate) const fn spot(row: i8, col: i8) -> Spot {
    Spot { row, col }
}

/// A card as it lies once it was placed: an extra card has its key.
pub(crate) fn placed(card: CardId, row: i8, col: i8, up: bool) -> Placed {
    Placed::new(card, spot(row, col), up)
}

/// A castle of face-up cards on `spots`; which cards doesn't matter.
fn shape(spots: &[(i8, i8)]) -> Castle {
    Castle(
        spots
            .iter()
            .zip(0..)
            .map(|(&(row, col), number)| placed(CardId(number), row, col, true))
            .collect(),
    )
}

pub(crate) fn holding(castle: &str, gold: u8, keys: u8) -> Player {
    Player {
        gold,
        keys,
        castle: castle_of(castle),
        paid: 0,
    }
}

/// Read the grid and place its cards one after the other, always on an open spot. A castle that
/// nobody could build fails the test. Cards go down in reading order where that is possible.
fn castle_of(text: &str) -> Castle {
    let mut waiting = Vec::new();
    for (row, line) in (0i8..).zip(text.split('/')) {
        for (col, token) in (0i8..).zip(line.split_whitespace()) {
            if token == "." {
                continue;
            }
            let (name, purse) = token.split_once(':').unwrap_or((token, "0"));
            let face_down = name.strip_prefix('#');
            let used = name.strip_prefix('-');
            let card = id(face_down.or(used).unwrap_or(name));
            let mut placed = placed(card, row, col, face_down.is_none());
            placed.purse = purse.parse().expect("gold on a purse");
            placed.key &= used.is_none();
            waiting.push(placed);
        }
    }
    let origin = waiting.first().map_or(spot(0, 0), |first| first.spot);
    for card in &mut waiting {
        card.spot.row -= origin.row;
        card.spot.col -= origin.col;
    }
    let mut castle = Castle::default();
    while !waiting.is_empty() {
        let open = castle.open_spots();
        let next = waiting
            .iter()
            .position(|card| open.contains(&card.spot))
            .unwrap_or_else(|| panic!("nobody could build {text}"));
        castle.0.push(waiting.remove(next));
    }
    castle
}

fn at<'a>(castle: &'a Castle, slug: &str) -> &'a Placed {
    castle
        .cards()
        .iter()
        .find(|placed| placed.card == id(slug))
        .unwrap_or_else(|| panic!("{slug} is not in the castle"))
}

pub(crate) fn points_of(player: &Player, slug: &str) -> i32 {
    let place = player
        .castle
        .cards()
        .iter()
        .position(|placed| placed.card == id(slug))
        .unwrap_or_else(|| panic!("{slug} is not in the castle"));
    points_so_far(player).cards[place]
}

/// There is one of each card in the game, so no row may use one twice.
fn assert_one_of_each(castles: &str) {
    let mut seen = BTreeSet::new();
    for token in castles.split_whitespace() {
        let name = token.trim_start_matches('#').split(':').next();
        if !matches!(name, Some("." | "/")) {
            assert!(seen.insert(name), "{token} twice in {castles}");
        }
    }
}
