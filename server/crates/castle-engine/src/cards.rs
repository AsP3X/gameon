//! The 78 cards as data, the twelve extra ones, and the types that describe them.
//!
//! The rules are Appendix A and the cards Appendix B of
//! `docs/superpowers/specs/2026-12-26-castle-combo-design.md`. The extra cards, which a table has
//! only when it was set up with them, are in `2026-12-31-castle-combo-extra-cards-design.md`. The
//! JSON shape is "Card data" in `docs/castle-protocol.md`. Card names are not here: the page keeps
//! them in one file of its own.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A card: 0–38 are Castle cards, 39–77 Village cards, in the order of the design. 78–89 are the
/// extra cards, six Castle and then six Village ones. JSON number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[ts(type = "number", export_to = "CardId.ts")]
pub struct CardId(pub u8);

/// Which of the two decks a card belongs to, and which row it lies in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Deck.ts")]
pub enum Deck {
    /// The purple deck.
    Castle,
    /// The teal deck.
    Village,
}

/// The six shield types. A card has one or two shields, and both can be of the same type. Two of
/// the extra cards have three.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Shield.ts")]
pub enum Shield {
    /// Nobility.
    Nobility,
    /// Faith.
    Faith,
    /// Scholarship.
    Scholarship,
    /// Military.
    Military,
    /// Crafts.
    Crafts,
    /// Peasantry.
    Peasantry,
}

impl Shield {
    pub(crate) const ALL: [Self; 6] = [
        Self::Nobility,
        Self::Faith,
        Self::Scholarship,
        Self::Military,
        Self::Crafts,
        Self::Peasantry,
    ];
}

/// One card: what is printed on it, and what it does.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "CardInfo.ts")]
pub struct CardInfo {
    /// The card's number. Of the 78 it is also the place in [`cards`].
    pub id: CardId,
    /// The card in file names: lower case with hyphens.
    pub slug: &'static str,
    /// The deck it comes from.
    pub deck: Deck,
    /// The printed price, before any discount.
    pub cost: u8,
    /// The shields printed on it, in order.
    pub shields: &'static [Shield],
    /// Whether it sends the Messenger to the other row when placed face up.
    pub messenger: bool,
    /// What happens when it is placed face up. Nothing for a card with a padlock.
    pub effects: &'static [Effect],
    /// True for an "or" card: its owner gets one of the effects. False: all of them.
    pub either: bool,
    /// How it scores.
    pub score: Score,
    /// The most gold its purse holds. `None` for a card without a purse.
    pub purse: Option<u8>,
    /// What its owner can do once with the key that lies on it. Only the extra cards have a padlock.
    pub padlock: Option<Effect>,
}

/// What an effect pays in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Unit.ts")]
pub enum Unit {
    /// Gold.
    Gold,
    /// Keys.
    Keys,
}

/// What happens when a card is placed face up, or when its padlock is used.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(tag = "kind", rename_all = "camelCase", export_to = "Effect.ts")]
pub enum Effect {
    /// You gain `amount`, once for each thing `per` counts.
    Gain {
        /// Gold or keys.
        unit: Unit,
        /// How much each time.
        amount: u8,
        /// What is counted. `None`: you gain `amount` once.
        per: Option<Tally>,
        /// Counted in the castle of the neighbour that gives more, not in yours.
        neighbour: bool,
    },
    /// Every player gains `amount`, you included.
    Everyone {
        /// Gold or keys.
        unit: Unit,
        /// How much each player gains.
        amount: u8,
    },
    /// Every other player gains `amount`.
    Opponents {
        /// Gold or keys.
        unit: Unit,
        /// How much each of them gains.
        amount: u8,
    },
    /// Gold goes onto each of your purses, up to its limit.
    Purses {
        /// Gold for each purse.
        gold: u8,
    },
    /// Two of your purses are filled to their limit.
    FillTwo,
    /// Throw away one card of a row and gain its printed cost.
    Discard {
        /// The row.
        from: Deck,
        /// Gold or keys.
        unit: Unit,
    },
    /// Every later card of a named deck costs 1 gold less.
    Discount {
        /// Castle cards cost less.
        castle: bool,
        /// Village cards cost less.
        village: bool,
    },
    /// Throw away the three cards of a row and turn up three new ones. You pick the row. Only a
    /// padlock does this.
    NewRow {
        /// Keys for each thing `per` counts on the cards thrown away.
        keys: u8,
        /// What is counted there. `None`: no keys.
        per: Option<Tally>,
    },
    /// Do what a card above, below, left or right of this one does, except for a discount. Only a
    /// padlock does this.
    Beside,
}

/// What an effect or a score counts. Only face-up cards count, except for `Placed` and `Empty`,
/// which count spots.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(tag = "kind", rename_all = "camelCase", export_to = "Tally.ts")]
pub enum Tally {
    /// Shields of the types in `of`.
    Shields {
        /// The types.
        of: &'static [Shield],
    },
    /// Different shield types present.
    Types,
    /// Shield types absent.
    MissingTypes,
    /// Cards of one deck.
    Cards {
        /// The deck.
        deck: Deck,
    },
    /// Filled spots, face-down cards included.
    Placed,
    /// Empty spots of the nine.
    Empty,
    /// Cards with one shield.
    OneShield,
    /// Cards with two shields, of two types or twice the same.
    TwoShields,
    /// Cards with this printed cost.
    Cost {
        /// The cost.
        is: u8,
    },
    /// Cards with this printed cost or more.
    CostFrom {
        /// The lowest cost that counts.
        least: u8,
    },
    /// Cards with a purse.
    PurseCards,
    /// Cards with a discount.
    DiscountCards,
    /// The printed costs together.
    Prices,
    /// Different printed costs.
    DifferentPrices,
    /// Cards with a padlock, used or not.
    Padlocks,
}

/// Where a score counts, seen from its card.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Area.ts")]
pub enum Area {
    /// The whole castle.
    Castle,
    /// The card's row.
    Row,
    /// The card's column.
    Column,
    /// The card's row and column, the card itself once.
    Cross,
}

/// A position that scores.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Place.ts")]
pub enum Place {
    /// The top row.
    TopRow,
    /// The middle row.
    MiddleRow,
    /// The bottom row.
    BottomRow,
    /// The left column.
    LeftColumn,
    /// The middle column.
    MiddleColumn,
    /// The right column.
    RightColumn,
    /// One of the four corners.
    Corner,
    /// The middle of one of the four edges.
    EdgeMiddle,
}

/// How a card scores at the end, looking only at its owner's castle.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(tag = "kind", rename_all = "camelCase", export_to = "Score.ts")]
pub enum Score {
    /// Points for each thing counted.
    Per {
        /// Points each.
        points: u8,
        /// What is counted.
        tally: Tally,
        /// Where it is counted.
        area: Area,
    },
    /// Points for each complete set of shields.
    Set {
        /// Points a set.
        points: u8,
        /// The types that make a set.
        of: &'static [Shield],
    },
    /// Points for each pair of one Castle and one Village card.
    Pair {
        /// Points a pair.
        points: u8,
    },
    /// Points for each three of a kind.
    Three {
        /// Points for three.
        points: u8,
        /// True: three Village cards. False: three identical shields.
        village: bool,
    },
    /// Points if the card lies there.
    At {
        /// The points.
        points: u8,
        /// The position.
        place: Place,
    },
    /// Points if the castle has none of a shield.
    Without {
        /// The points.
        points: u8,
        /// The shield that must be missing.
        shield: Shield,
    },
    /// Points if the castle has a face-down card.
    FaceDown {
        /// The points.
        points: u8,
    },
    /// Points for each key.
    Keys {
        /// Points a key.
        points: u8,
    },
    /// 2 points for each gold on this card's purse.
    Purse,
    /// 1 point for each gold on all your purses.
    AllPurses,
    /// Points once, if there is at least one of the thing counted.
    Any {
        /// The points.
        points: u8,
        /// What there has to be.
        tally: Tally,
        /// Where.
        area: Area,
    },
    /// Points if the castle has none of the thing counted.
    NoneOf {
        /// The points.
        points: u8,
        /// What must be missing.
        tally: Tally,
    },
    /// Points if no card of the castle lies face down.
    AllUp {
        /// The points.
        points: u8,
    },
}

/// The 78 cards every game has, each at the place its id names.
#[must_use]
pub fn cards() -> &'static [CardInfo; 78] {
    &CARDS
}

/// The twelve extra cards, which are in a game only when its table was set up with them.
#[must_use]
pub fn extra_cards() -> &'static [CardInfo; 12] {
    &EXTRA
}

/// The card with this id, an extra one too. `None` when there is no such card.
#[must_use]
pub fn card(id: CardId) -> Option<&'static CardInfo> {
    let at = usize::from(id.0);
    CARDS
        .get(at)
        .or_else(|| EXTRA.get(at.checked_sub(CARDS.len())?))
}

// ------------------------------------------------------------------ writing a card in one line

use Deck::{Castle, Village};
use Shield::{Crafts, Faith, Military, Nobility, Peasantry, Scholarship};
use Unit::{Gold, Keys};

const NOBILITY: Tally = Tally::Shields { of: &[Nobility] };
const FAITH: Tally = Tally::Shields { of: &[Faith] };
const SCHOLARSHIP: Tally = Tally::Shields { of: &[Scholarship] };
const MILITARY: Tally = Tally::Shields { of: &[Military] };
const CRAFTS: Tally = Tally::Shields { of: &[Crafts] };
const PEASANTRY: Tally = Tally::Shields { of: &[Peasantry] };
const CASTLE_CARDS: Tally = Tally::Cards { deck: Castle };
const VILLAGE_CARDS: Tally = Tally::Cards { deck: Village };

const CASTLE_OFF: Effect = Effect::Discount {
    castle: true,
    village: false,
};
const VILLAGE_OFF: Effect = Effect::Discount {
    castle: false,
    village: true,
};
const ALL_OFF: Effect = Effect::Discount {
    castle: true,
    village: true,
};
const TWO_ON_EACH_PURSE: Effect = Effect::Purses { gold: 2 };
const NEW_ROW: Effect = Effect::NewRow { keys: 0, per: None };

/// A plain gain: `amount` once.
const fn flat(amount: u8, unit: Unit) -> Effect {
    Effect::Gain {
        unit,
        amount,
        per: None,
        neighbour: false,
    }
}

/// `amount` for each thing counted in your own castle.
const fn each(amount: u8, unit: Unit, per: Tally) -> Effect {
    Effect::Gain {
        unit,
        amount,
        per: Some(per),
        neighbour: false,
    }
}

/// 1 for each thing counted in a neighbour's castle.
const fn next_door(unit: Unit, per: Tally) -> Effect {
    Effect::Gain {
        unit,
        amount: 1,
        per: Some(per),
        neighbour: true,
    }
}

const fn opponents(amount: u8, unit: Unit) -> Effect {
    Effect::Opponents { unit, amount }
}

const fn discard(from: Deck, unit: Unit) -> Effect {
    Effect::Discard { from, unit }
}

const fn per(points: u8, tally: Tally, area: Area) -> Score {
    Score::Per {
        points,
        tally,
        area,
    }
}

const fn set(points: u8, of: &'static [Shield]) -> Score {
    Score::Set { points, of }
}

const fn at(points: u8, place: Place) -> Score {
    Score::At { points, place }
}

const fn without(points: u8, shield: Shield) -> Score {
    Score::Without { points, shield }
}

/// A card that leaves the Messenger where he is, gives all its effects and has no purse.
const fn new(
    id: u8,
    slug: &'static str,
    cost: u8,
    shields: &'static [Shield],
    effects: &'static [Effect],
    score: Score,
) -> CardInfo {
    CardInfo {
        id: CardId(id),
        slug,
        deck: if id < 39 { Castle } else { Village },
        cost,
        shields,
        messenger: false,
        effects,
        either: false,
        score,
        purse: None,
        padlock: None,
    }
}

/// A card that scores its own purse.
const fn purse(
    id: u8,
    slug: &'static str,
    cost: u8,
    shields: &'static [Shield],
    effects: &'static [Effect],
    limit: u8,
) -> CardInfo {
    let mut card = new(id, slug, cost, shields, effects, Score::Purse);
    card.purse = Some(limit);
    card
}

/// An extra card: a key lies on it, and pays for `padlock` once.
const fn locked(
    id: u8,
    slug: &'static str,
    deck: Deck,
    cost: u8,
    shields: &'static [Shield],
    padlock: Effect,
    score: Score,
) -> CardInfo {
    let mut card = new(id, slug, cost, shields, &[], score);
    card.deck = deck;
    card.padlock = Some(padlock);
    card
}

/// A new row, and `keys` for each thing counted on the cards that go.
const fn new_row(keys: u8, per: Tally) -> Effect {
    Effect::NewRow {
        keys,
        per: Some(per),
    }
}

const fn any(points: u8, tally: Tally, area: Area) -> Score {
    Score::Any {
        points,
        tally,
        area,
    }
}

const fn none_of(points: u8, tally: Tally) -> Score {
    Score::NoneOf { points, tally }
}

impl CardInfo {
    /// The card has the Messenger's sign (⇄).
    const fn walks(mut self) -> Self {
        self.messenger = true;
        self
    }

    /// Its owner gets one of the effects ("or").
    const fn one_of(mut self) -> Self {
        self.either = true;
        self
    }
}

static CARDS: [CardInfo; 78] = [
    // ---- Castle
    purse(0, "steward", 0, &[Nobility], &[Effect::FillTwo], 3),
    new(
        1,
        "chatelaine",
        2,
        &[Nobility, Crafts],
        &[CASTLE_OFF],
        per(2, Tally::Types, Area::Row),
    ),
    new(
        2,
        "apothecary",
        3,
        &[Scholarship],
        &[CASTLE_OFF],
        per(3, SCHOLARSHIP, Area::Column),
    )
    .walks(),
    new(
        3,
        "baron",
        3,
        &[Nobility],
        &[ALL_OFF],
        without(10, Peasantry),
    ),
    new(
        4,
        "jester",
        3,
        &[Nobility],
        &[each(2, Gold, NOBILITY)],
        per(2, NOBILITY, Area::Cross),
    )
    .walks(),
    new(
        5,
        "nun",
        3,
        &[Faith],
        &[each(1, Gold, CASTLE_CARDS)],
        per(3, FAITH, Area::Column),
    )
    .walks(),
    new(
        6,
        "princess",
        3,
        &[Nobility],
        &[CASTLE_OFF],
        per(3, NOBILITY, Area::Row),
    )
    .walks(),
    purse(
        7,
        "queen-mother",
        3,
        &[Nobility, Nobility],
        &[TWO_ON_EACH_PURSE],
        5,
    ),
    new(
        8,
        "architect",
        4,
        &[Scholarship],
        &[VILLAGE_OFF],
        per(2, Tally::Types, Area::Castle),
    )
    .walks(),
    new(
        9,
        "cardinal",
        4,
        &[Faith],
        &[each(1, Keys, CASTLE_CARDS)],
        per(3, FAITH, Area::Row),
    ),
    new(
        10,
        "devout",
        4,
        &[Faith],
        &[each(1, Gold, Tally::Empty)],
        without(10, Crafts),
    ),
    new(
        11,
        "goldsmith",
        4,
        &[Scholarship, Crafts],
        &[each(1, Keys, Tally::TwoShields)],
        at(6, Place::LeftColumn),
    )
    .walks(),
    purse(
        12,
        "gravedigger",
        4,
        &[Faith, Scholarship],
        &[discard(Village, Gold)],
        8,
    ),
    new(
        13,
        "judge",
        4,
        &[Scholarship],
        &[flat(2, Keys)],
        Score::Pair { points: 3 },
    )
    .walks(),
    new(
        14,
        "pawnbroker",
        4,
        &[Crafts],
        &[each(1, Gold, Tally::Cost { is: 4 })],
        per(3, Tally::Cost { is: 4 }, Area::Castle),
    )
    .walks(),
    new(
        15,
        "professor",
        4,
        &[Scholarship],
        &[each(1, Gold, Tally::Types)],
        per(3, SCHOLARSHIP, Area::Row),
    )
    .walks(),
    new(
        16,
        "royal-guard",
        4,
        &[Nobility, Military],
        &[Effect::Everyone {
            unit: Keys,
            amount: 1,
        }],
        per(3, NOBILITY, Area::Column),
    )
    .walks(),
    new(
        17,
        "scribe",
        4,
        &[Faith],
        &[each(1, Gold, FAITH)],
        per(3, SCHOLARSHIP, Area::Cross),
    )
    .walks(),
    new(
        18,
        "astronomer",
        5,
        &[Scholarship, Scholarship],
        &[CASTLE_OFF],
        at(8, Place::LeftColumn),
    ),
    new(
        19,
        "captain",
        5,
        &[Military, Military],
        &[VILLAGE_OFF],
        at(8, Place::RightColumn),
    )
    .walks(),
    new(
        20,
        "chaplain",
        5,
        &[Faith],
        &[each(1, Gold, Tally::OneShield)],
        per(2, VILLAGE_CARDS, Area::Castle),
    )
    .walks(),
    new(
        21,
        "duchess",
        5,
        &[Nobility, Nobility],
        &[flat(2, Keys)],
        at(8, Place::TopRow),
    ),
    new(
        22,
        "glassblower",
        5,
        &[Crafts],
        &[each(
            1,
            Gold,
            Tally::Shields {
                of: &[Faith, Crafts],
            },
        )],
        set(4, &[Faith, Crafts]),
    )
    .walks(),
    new(
        23,
        "guildmaster",
        5,
        &[Crafts, Crafts],
        &[discard(Village, Keys)],
        at(5, Place::BottomRow),
    )
    .walks(),
    new(
        24,
        "knight",
        5,
        &[Military],
        &[each(1, Gold, CASTLE_CARDS)],
        per(3, NOBILITY, Area::Cross),
    ),
    new(
        25,
        "mother-superior",
        5,
        &[Faith, Faith],
        &[flat(4, Keys)],
        at(5, Place::TopRow),
    ),
    new(
        26,
        "officer",
        5,
        &[Military],
        &[each(
            1,
            Gold,
            Tally::Shields {
                of: &[Nobility, Military],
            },
        )],
        set(4, &[Nobility, Military]),
    ),
    new(
        27,
        "templar",
        5,
        &[Faith, Military],
        &[next_door(Gold, FAITH), each(1, Keys, MILITARY)],
        Score::Keys { points: 1 },
    )
    .walks(),
    new(
        28,
        "alchemist",
        6,
        &[Scholarship],
        &[ALL_OFF],
        per(4, Tally::DiscountCards, Area::Castle),
    ),
    new(
        29,
        "chancellor",
        6,
        &[Nobility, Scholarship],
        &[each(1, Keys, SCHOLARSHIP)],
        per(2, CASTLE_CARDS, Area::Castle),
    ),
    new(
        30,
        "his-majesty",
        6,
        &[Nobility, Faith],
        &[opponents(1, Gold)],
        per(4, NOBILITY, Area::Column),
    )
    .walks(),
    new(
        31,
        "lookout",
        6,
        &[Military],
        &[each(1, Keys, MILITARY)],
        per(4, Tally::Types, Area::Column),
    ),
    new(
        32,
        "pilgrim",
        6,
        &[Faith],
        &[VILLAGE_OFF],
        per(4, Tally::Types, Area::Row),
    )
    .walks(),
    new(
        33,
        "prince",
        6,
        &[Nobility],
        &[each(1, Gold, NOBILITY)],
        per(4, NOBILITY, Area::Row),
    ),
    new(
        34,
        "banker",
        7,
        &[Crafts],
        &[TWO_ON_EACH_PURSE, flat(3, Keys)],
        Score::AllPurses,
    )
    .one_of()
    .walks(),
    new(
        35,
        "general",
        7,
        &[Military],
        &[each(1, Keys, Tally::Types)],
        Score::Three {
            points: 6,
            village: false,
        },
    ),
    new(
        36,
        "her-majesty-the-queen",
        7,
        &[Nobility],
        &[each(1, Keys, NOBILITY)],
        set(10, &[Nobility, Scholarship, Crafts]),
    ),
    new(
        37,
        "his-holiness",
        7,
        &[Faith],
        &[flat(3, Keys), opponents(1, Keys)],
        per(6, Tally::MissingTypes, Area::Castle),
    ),
    new(
        38,
        "patron",
        7,
        &[Scholarship],
        &[opponents(2, Gold)],
        per(5, Tally::CostFrom { least: 5 }, Area::Castle),
    ),
    // ---- Village
    new(
        39,
        "baker",
        0,
        &[Peasantry],
        &[each(1, Gold, PEASANTRY), each(1, Keys, VILLAGE_CARDS)],
        at(3, Place::EdgeMiddle),
    ),
    new(
        40,
        "beggar",
        0,
        &[Peasantry],
        &[each(1, Gold, Tally::Placed)],
        per(2, FAITH, Area::Cross),
    ),
    new(
        41,
        "carpenter",
        0,
        &[Crafts],
        &[each(1, Keys, Tally::MissingTypes)],
        Score::FaceDown { points: 8 },
    )
    .walks(),
    new(
        42,
        "executioner",
        0,
        &[Military],
        &[discard(Castle, Gold)],
        per(1, CASTLE_CARDS, Area::Castle),
    )
    .walks(),
    purse(43, "farmhand", 0, &[Peasantry], &[VILLAGE_OFF], 5).walks(),
    purse(
        44,
        "innkeeper",
        0,
        &[Crafts],
        &[TWO_ON_EACH_PURSE, opponents(2, Gold)],
        6,
    ),
    new(
        45,
        "spice-merchant",
        0,
        &[Crafts],
        &[each(2, Gold, CRAFTS)],
        at(5, Place::MiddleRow),
    ),
    new(
        46,
        "squire",
        0,
        &[Military],
        &[ALL_OFF],
        per(2, CRAFTS, Area::Cross),
    ),
    new(
        47,
        "traveler",
        0,
        &[Peasantry],
        &[each(3, Gold, Tally::Cost { is: 0 })],
        per(2, Tally::Cost { is: 0 }, Area::Castle),
    ),
    purse(48, "vicar", 0, &[Faith], &[each(1, Gold, VILLAGE_CARDS)], 5).walks(),
    new(
        49,
        "woodcutter",
        0,
        &[Peasantry],
        &[each(1, Gold, Tally::Placed)],
        at(5, Place::RightColumn),
    ),
    new(
        50,
        "barbarian",
        2,
        &[Military],
        &[next_door(Gold, SCHOLARSHIP), flat(2, Keys)],
        without(10, Scholarship),
    )
    .one_of()
    .walks(),
    purse(51, "beekeeper", 2, &[Peasantry], &[TWO_ON_EACH_PURSE], 9),
    new(
        52,
        "bombardier",
        2,
        &[Military],
        &[next_door(Gold, CRAFTS), flat(2, Keys)],
        per(3, MILITARY, Area::Column),
    )
    .one_of(),
    new(
        53,
        "fisherman",
        2,
        &[Peasantry, Peasantry],
        &[CASTLE_OFF],
        at(4, Place::Corner),
    ),
    new(
        54,
        "inventor",
        2,
        &[Scholarship, Scholarship],
        &[each(1, Gold, SCHOLARSHIP)],
        per(1, VILLAGE_CARDS, Area::Castle),
    ),
    purse(
        55,
        "master-at-arms",
        2,
        &[Military, Military],
        &[each(1, Gold, MILITARY)],
        4,
    ),
    new(
        56,
        "militiaman",
        2,
        &[Military],
        &[next_door(Gold, PEASANTRY), flat(2, Keys)],
        per(3, MILITARY, Area::Row),
    )
    .one_of()
    .walks(),
    purse(
        57,
        "miraculously-cured",
        2,
        &[Faith, Faith],
        &[each(1, Keys, Tally::PurseCards)],
        4,
    )
    .walks(),
    new(
        58,
        "philosopher",
        2,
        &[Scholarship],
        &[CASTLE_OFF],
        without(10, Military),
    ),
    purse(59, "potter", 2, &[Crafts, Crafts], &[TWO_ON_EACH_PURSE], 4).walks(),
    new(
        60,
        "winemaker",
        2,
        &[Scholarship, Peasantry],
        &[each(1, Gold, VILLAGE_CARDS)],
        per(2, Tally::Types, Area::Column),
    ),
    new(
        61,
        "armorer",
        3,
        &[Crafts],
        &[ALL_OFF],
        per(3, MILITARY, Area::Cross),
    ),
    new(
        62,
        "clockmaker",
        3,
        &[Crafts],
        &[each(1, Gold, CRAFTS)],
        per(3, CRAFTS, Area::Row),
    )
    .walks(),
    purse(
        63,
        "sculptor",
        3,
        &[Faith, Crafts],
        &[each(1, Keys, FAITH)],
        7,
    )
    .walks(),
    new(
        64,
        "stonemason",
        3,
        &[Crafts],
        &[VILLAGE_OFF],
        per(3, CRAFTS, Area::Column),
    )
    .walks(),
    new(
        65,
        "locksmith",
        4,
        &[Crafts, Peasantry],
        &[each(1, Keys, CRAFTS)],
        Score::Keys { points: 1 },
    )
    .walks(),
    new(
        66,
        "monk",
        4,
        &[Faith, Peasantry],
        &[each(1, Keys, FAITH)],
        per(2, PEASANTRY, Area::Cross),
    )
    .walks(),
    new(
        67,
        "revolutionary",
        4,
        &[Peasantry],
        &[each(1, Keys, VILLAGE_CARDS)],
        without(9, Nobility),
    )
    .walks(),
    new(
        68,
        "spy",
        4,
        &[Scholarship, Military],
        &[each(1, Gold, SCHOLARSHIP), next_door(Keys, MILITARY)],
        at(6, Place::MiddleColumn),
    ),
    new(
        69,
        "stable-boy",
        4,
        &[Nobility, Peasantry],
        &[each(1, Keys, NOBILITY)],
        per(3, PEASANTRY, Area::Column),
    ),
    new(
        70,
        "witch",
        4,
        &[Peasantry],
        &[each(1, Gold, PEASANTRY), next_door(Keys, FAITH)],
        without(9, Faith),
    )
    .walks(),
    new(
        71,
        "blacksmith",
        5,
        &[Military, Crafts],
        &[next_door(Gold, NOBILITY), flat(2, Keys)],
        per(2, Tally::TwoShields, Area::Castle),
    )
    .one_of(),
    new(
        72,
        "doctor",
        5,
        &[Scholarship],
        &[each(
            1,
            Gold,
            Tally::Shields {
                of: &[Scholarship, Peasantry],
            },
        )],
        set(4, &[Scholarship, Peasantry]),
    )
    .walks(),
    new(
        73,
        "farmer",
        5,
        &[Peasantry, Peasantry],
        &[each(1, Keys, PEASANTRY)],
        at(7, Place::BottomRow),
    )
    .walks(),
    new(
        74,
        "shepherd",
        5,
        &[Peasantry],
        &[each(1, Gold, Tally::Empty)],
        per(3, PEASANTRY, Area::Row),
    )
    .walks(),
    new(
        75,
        "usurper",
        5,
        &[Peasantry],
        &[each(1, Keys, Tally::OneShield)],
        per(2, CASTLE_CARDS, Area::Castle),
    )
    .walks(),
    new(
        76,
        "mercenary",
        6,
        &[Military, Peasantry],
        &[each(1, Gold, Tally::Types)],
        set(7, &[Faith, Military, Peasantry]),
    ),
    new(
        77,
        "brigand",
        7,
        &[Peasantry],
        &[next_door(Keys, CASTLE_CARDS)],
        Score::Three {
            points: 7,
            village: true,
        },
    ),
];

static EXTRA: [CardInfo; 12] = [
    // ---- Castle
    locked(
        78,
        "cartographer",
        Castle,
        3,
        &[Scholarship],
        each(1, Gold, CASTLE_CARDS),
        per(2, Tally::OneShield, Area::Castle),
    ),
    locked(
        79,
        "ambassador",
        Castle,
        7,
        &[Nobility],
        NEW_ROW,
        per(1, Tally::Prices, Area::Row),
    )
    .walks(),
    locked(
        80,
        "relic-guard",
        Castle,
        0,
        &[Military],
        each(2, Gold, FAITH),
        any(5, FAITH, Area::Row),
    ),
    locked(
        81,
        "bell-ringer",
        Castle,
        1,
        &[Faith],
        each(2, Gold, MILITARY),
        none_of(8, Tally::DiscountCards),
    )
    .walks(),
    locked(
        82,
        "grand-archivist",
        Castle,
        8,
        &[Nobility, Faith, Scholarship],
        new_row(2, CRAFTS),
        per(3, Tally::DifferentPrices, Area::Castle),
    )
    .walks(),
    locked(
        83,
        "seal-cutter",
        Castle,
        0,
        &[Crafts],
        new_row(3, Tally::DiscountCards),
        any(5, SCHOLARSHIP, Area::Column),
    ),
    // ---- Village
    locked(
        84,
        "auctioneer",
        Village,
        7,
        &[Crafts],
        NEW_ROW,
        per(1, Tally::Prices, Area::Column),
    )
    .walks(),
    locked(
        85,
        "puppeteer",
        Village,
        4,
        &[Scholarship],
        Effect::Beside,
        any(7, MILITARY, Area::Row),
    ),
    locked(
        86,
        "night-watchman",
        Village,
        4,
        &[Peasantry],
        next_door(Gold, CASTLE_CARDS),
        per(4, Tally::Padlocks, Area::Castle),
    ),
    locked(
        87,
        "tax-collector",
        Village,
        3,
        &[Military],
        new_row(3, Tally::PurseCards),
        none_of(10, Tally::PurseCards),
    ),
    locked(
        88,
        "matchmaker",
        Village,
        1,
        &[Peasantry, Peasantry],
        Effect::Beside,
        any(3, NOBILITY, Area::Column),
    )
    .walks(),
    locked(
        89,
        "village-elder",
        Village,
        5,
        &[Military, Crafts, Peasantry],
        new_row(2, SCHOLARSHIP),
        Score::AllUp { points: 12 },
    )
    .walks(),
];
