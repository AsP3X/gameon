//! The turn: what a player may do, what it does, and the steps that replay it.
//!
//! The rules are Appendix A of `docs/superpowers/specs/2026-12-26-castle-combo-design.md`.
//! [`Game`] is not `Serialize`. It holds the order of both decks and the fronts of face-down
//! cards, and neither may reach a player.

use std::collections::VecDeque;
use std::fmt;
use std::ops::RangeInclusive;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::cards::{CardId, Deck, Effect, Tally, Unit, card, cards, extra_cards};
use crate::castle::{Castle, Placed, Player, SPOTS, Spot, small};
use crate::effects::{Gain, counted_at, gain, price};
use crate::error::{CreateError, Rejection, ReplayError, StepError};
use crate::rng::{self, Rng};

/// How many can play.
pub(crate) const SEATS: RangeInclusive<u8> = 2..=5;
/// Turns, and so cards, of each player.
pub(crate) const TURNS_EACH: u16 = 9;
/// Open cards in a row.
pub(crate) const ROW: usize = 3;
/// What everybody begins with.
const START: Gain = Gain {
    gold: 15,
    keys: 2,
    purses: 0,
};
/// What a card placed face down brings.
pub(crate) const FACE_DOWN: Gain = Gain {
    gold: 6,
    keys: 2,
    purses: 0,
};

/// What a key is spent on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "KeyUse.ts")]
pub enum KeyUse {
    /// The Messenger walks to the other row.
    Move,
    /// The three cards of the Messenger's row are thrown away and three new ones turned up.
    Cards,
}

/// What a player wants to do. The seat comes from the connection, never from the message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Intent {
    /// Spend a key. Before a card is taken, once a turn.
    Key {
        /// What for.
        kind: KeyUse,
    },
    /// Take a card of the Messenger's row and place it.
    Take {
        /// The card.
        card: CardId,
        /// Where it goes.
        spot: Spot,
        /// True: pay for it and place it face up. False: face down.
        up: bool,
    },
    /// Decide the open choice.
    Choose {
        /// The place of the option in the list, from 0.
        option: u8,
    },
    /// Use the padlock of a card in your castle, with the key that lies on it. Once a turn, before a
    /// card is taken or at the end of the turn, which it then ends.
    Unlock {
        /// The place of the card in the castle.
        at: u8,
        /// The place of the option in the list of that card, from 0.
        option: u8,
    },
    /// Use no padlock at the end of the turn.
    EndTurn,
    /// After the last turn: put gold you hold on your purses. What you don't put there you keep.
    Stow {
        /// How much goes on each card, by its place in the castle. 0 for a card without a purse.
        gold: [u8; SPOTS],
    },
}

/// One entry of a game's record. [`Game::replay`] makes the game out of them again.
///
/// **It holds hidden information:** the order of the decks, and which card was placed face down.
/// It is the server's own record. Store it, but never send it to a player and never log it.
/// Its JSON is what is stored, so its shape stays as it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
pub enum Step {
    /// The start. Always the first step, and only there.
    Deal {
        /// How many play.
        seats: u8,
        /// Who begins.
        first: u8,
        /// The whole Castle deck, next card first. The first three are turned up.
        castle: Vec<CardId>,
        /// The whole Village deck in the same way.
        village: Vec<CardId>,
    },
    /// A deck was empty and its discards were shuffled. It follows the move that needed it.
    Shuffled {
        /// The deck.
        deck: Deck,
        /// The new draw pile, next card first.
        cards: Vec<CardId>,
    },
    /// A move that was accepted.
    Move {
        /// Who made it.
        seat: u8,
        /// The move.
        intent: Intent,
    },
}

/// Where the game is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Phase.ts")]
pub enum Phase {
    /// The active seat may spend a key, and takes a card.
    Turn,
    /// The active seat has placed a card whose effect waits for a decision.
    Choice,
    /// The active seat has placed its card and the rows are full again. It can still use a padlock,
    /// or end the turn. The turn waits here only for somebody who has a padlock to use.
    Padlock,
    /// Everybody has had nine turns. Those who hold gold and have room on a purse say, all at the
    /// same time, how much of it goes there.
    Purses,
    /// Nothing is left to decide.
    Over,
}

/// One thing a move did. A list of them tells it in order. Everybody gets the same public facts:
/// a face-down card has no name here.
///
/// A `slot` is a place in a row at that moment, going through the list in order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all = "camelCase")]
#[ts(tag = "t", rename_all = "camelCase", export_to = "Happening.ts")]
pub enum Happening {
    /// A key was spent.
    Key {
        /// By whom.
        seat: u8,
        /// On what.
        #[serde(rename = "use")]
        #[ts(rename = "use")]
        kind: KeyUse,
    },
    /// A card left its row and was placed.
    Take {
        /// By whom.
        seat: u8,
        /// The row it lay in.
        deck: Deck,
        /// Its place there.
        slot: u8,
        /// Face up, or face down.
        up: bool,
        /// The card. `None` when it was placed face down.
        card: Option<CardId>,
        /// The row of its spot.
        row: i8,
        /// The column of its spot.
        col: i8,
        /// The gold paid.
        paid: u8,
    },
    /// A player used the padlock of a card with the key that lay on it. What it did follows.
    Unlock {
        /// Who.
        seat: u8,
        /// The place of the card in their castle.
        at: u8,
        /// The place of the card beside it whose ability was used. `None`: its own.
        beside: Option<u8>,
    },
    /// A player used no padlock at the end of their turn, though they could have.
    EndTurn {
        /// Who.
        seat: u8,
    },
    /// All turns are played, and the keys that still lay on a player's cards joined their own.
    Keys {
        /// Whose.
        seat: u8,
        /// The places of those cards. One key from each.
        from: Vec<u8>,
    },
    /// Gold or keys reached a player's counters.
    Gain {
        /// Whose counters.
        seat: u8,
        /// The gold.
        gold: u8,
        /// The keys.
        keys: u8,
        /// In whose castle the cards of `from` lie. `seat` itself when there are none.
        whose: u8,
        /// The places of the cards that earned it. Empty when no counted card did.
        from: Vec<u8>,
    },
    /// After the last turn a player decided about the gold they hold. A `purse` follows for each
    /// purse that got some.
    Stow {
        /// Who.
        seat: u8,
        /// How much left their counter for their purses.
        gold: u8,
        /// How much they keep.
        left: u8,
    },
    /// Gold went onto a purse.
    Purse {
        /// In whose castle.
        seat: u8,
        /// The place of the card.
        at: u8,
        /// How much.
        gold: u8,
    },
    /// A card of a row was thrown away.
    Discard {
        /// Whose card did it. `None` when a key of the counter did.
        seat: Option<u8>,
        /// The row.
        deck: Deck,
        /// Its place there.
        slot: u8,
    },
    /// The Messenger walked.
    Messenger {
        /// To this row.
        to: Deck,
    },
    /// A new card was turned up.
    Fill {
        /// In this row.
        deck: Deck,
        /// At this place, always the right end.
        slot: u8,
        /// The card.
        card: CardId,
    },
    /// A row left the game.
    Closed {
        /// This one.
        deck: Deck,
    },
}

/// What a move did.
///
/// `happened` is for everybody at the table. `steps` is for the record alone, see [`Step`].
/// `Debug` tells only how many steps there are.
#[derive(Clone, PartialEq, Eq)]
pub struct Applied {
    /// What everybody sees, in order.
    pub happened: Vec<Happening>,
    /// What to add to the record: the move, then each shuffle it needed.
    pub steps: Vec<Step>,
}

impl fmt::Debug for Applied {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Applied")
            .field("happened", &self.happened)
            .field("steps", &self.steps.len())
            .finish()
    }
}

/// One of the two rows with its piles. A closed row has no card left in any of them.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub(crate) struct Row {
    /// The open cards from left to right.
    pub(crate) cards: Vec<CardId>,
    /// The draw pile, next card first. Its order is hidden from everybody.
    pub(crate) deck: VecDeque<CardId>,
    /// The cards thrown away.
    pub(crate) discard: Vec<CardId>,
    /// The row has left the game.
    pub(crate) closed: bool,
}

/// One way to carry out what a card says. When there are several, they are the options of the
/// open choice.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Way {
    /// The effect as it is printed.
    Printed(Effect),
    /// These purses are filled to their limit. They are places in the castle.
    Fill(Vec<usize>),
    /// The card at `slot` of the row `from` is thrown away, and its printed cost gained in `unit`.
    Discard { from: Deck, slot: usize, unit: Unit },
    /// All cards of this row are thrown away, for `keys` keys for each thing `per` counts on them.
    NewRow {
        deck: Deck,
        keys: u8,
        per: Option<Tally>,
    },
}

/// Puts the discards of a deck in a new order. `None` when a record has no order for them.
type Shuffle<'a> = dyn FnMut(Deck, Vec<CardId>) -> Option<Vec<CardId>> + 'a;

/// One game.
///
/// Not `Serialize`, see the module. `Debug` shows the turn, the active seat and the phase only.
#[derive(Clone)]
#[cfg_attr(test, derive(PartialEq))]
pub struct Game {
    /// By seat.
    pub(crate) players: Vec<Player>,
    pub(crate) castle: Row,
    pub(crate) village: Row,
    /// The row the Messenger stands at. Never a closed one.
    pub(crate) messenger: Deck,
    pub(crate) active: u8,
    pub(crate) turn: u16,
    pub(crate) phase: Phase,
    /// The active seat has spent a key this turn.
    pub(crate) key_used: bool,
    /// The active seat has used a padlock this turn.
    pub(crate) padlock_used: bool,
    /// The extra cards are in the game.
    pub(crate) extra: bool,
    /// In [`Phase::Purses`] the seats that still have to decide, in ascending order. Else empty.
    pub(crate) deciding: Vec<u8>,
}

impl fmt::Debug for Game {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Game")
            .field("turn", &self.turn)
            .field("active", &self.active)
            .field("phase", &self.phase)
            .finish_non_exhaustive()
    }
}

impl Row {
    fn dealt(deck: &[CardId]) -> Self {
        Self {
            cards: deck.iter().take(ROW).copied().collect(),
            deck: deck.iter().skip(ROW).copied().collect(),
            discard: Vec::new(),
            closed: false,
        }
    }

    /// Takes the card at `slot`. The cards to its right move up.
    fn remove(&mut self, slot: usize) -> Option<CardId> {
        (slot < self.cards.len()).then(|| self.cards.remove(slot))
    }

    /// Everything the row can still be filled from, its open cards included.
    fn left(&self) -> usize {
        self.cards.len() + self.deck.len() + self.discard.len()
    }
}

impl Game {
    /// Shuffle both decks and deal a game for `seats` players, with the extra cards or without them.
    /// Who begins is random.
    ///
    /// The [`Step`] is the first of the game's record.
    ///
    /// # Errors
    ///
    /// [`CreateError::Seats`] unless there are 2 to 5 seats.
    pub fn new(seats: u8, extra: bool, rng: &mut impl Rng) -> Result<(Self, Step), CreateError> {
        let mut castle = whole(Deck::Castle, extra);
        let mut village = whole(Deck::Village, extra);
        rng::shuffle(rng, &mut castle);
        rng::shuffle(rng, &mut village);
        let first = small(rng::index_below(rng, usize::from(seats)));
        let game = Self::deal(seats, first, &castle, &village)?;
        let step = Step::Deal {
            seats,
            first,
            castle,
            village,
        };
        Ok((game, step))
    }

    // Human: The deal says which game it is. A record from before the extra cards has 78 and is dealt like any other.
    // Agent: READS both decks; RETURNS CreateError::Cards unless they are exactly the 78 cards or exactly the 90; WRITES extra from them.
    fn deal(
        seats: u8,
        first: u8,
        castle: &[CardId],
        village: &[CardId],
    ) -> Result<Self, CreateError> {
        if !SEATS.contains(&seats) {
            return Err(CreateError::Seats);
        }
        if first >= seats {
            return Err(CreateError::Turn);
        }
        let extra = has_extra(castle.iter().chain(village));
        if !same_cards(castle, &whole(Deck::Castle, extra))
            || !same_cards(village, &whole(Deck::Village, extra))
        {
            return Err(CreateError::Cards);
        }
        let player = Player {
            gold: START.gold,
            keys: START.keys,
            castle: Castle::default(),
            paid: 0,
        };
        Ok(Self {
            players: vec![player; usize::from(seats)],
            castle: Row::dealt(castle),
            village: Row::dealt(village),
            messenger: Deck::Village,
            active: first,
            turn: 0,
            phase: Phase::Turn,
            key_used: false,
            padlock_used: false,
            extra,
            deciding: Vec::new(),
        })
    }

    // Human: The move is made on a copy, which becomes the game only when all of it has worked. A refused move leaves no trace, not even a used random number.
    // Agent: CALLS play; WRITES self only on success; RETURNS public `happened` and private `steps`; `rng` is read only when a deck has to be refilled.
    /// Make a move for `seat`, the seat the server knows the player by.
    ///
    /// # Errors
    ///
    /// [`StepError::Rejected`] when the rules don't allow it, [`StepError::Broken`] when an
    /// invariant fails. Either way the game is unchanged.
    pub fn apply(
        &mut self,
        seat: u8,
        intent: Intent,
        rng: &mut impl Rng,
    ) -> Result<Applied, StepError> {
        let mut next = self.clone();
        let mut steps = vec![Step::Move { seat, intent }];
        let happened = next.play(seat, intent, &mut |deck, mut cards| {
            rng::shuffle(rng, &mut cards);
            steps.push(Step::Shuffled {
                deck,
                cards: cards.clone(),
            });
            Some(cards)
        })?;
        *self = next;
        Ok(Applied { happened, steps })
    }

    // Human: The same moves through the same rules, with each shuffle read from the record instead of made. So a replay needs no random numbers, and a record that was changed is noticed.
    // Agent: READS steps in order; CALLS deal and play; RETURNS ReplayError with the index of the first step that doesn't fit, which names no card.
    /// The game this record leads to.
    ///
    /// # Errors
    ///
    /// [`ReplayError`] when the record doesn't begin with a deal, or a step doesn't follow from the
    /// ones before it.
    pub fn replay(steps: &[Step]) -> Result<Self, ReplayError> {
        let Some((
            Step::Deal {
                seats,
                first,
                castle,
                village,
            },
            mut rest,
        )) = steps.split_first()
        else {
            return Err(ReplayError::Deal);
        };
        let mut game =
            Self::deal(*seats, *first, castle, village).map_err(|_| ReplayError::Deal)?;
        while let Some((step, after)) = rest.split_first() {
            let misfit = ReplayError::Step(steps.len() - rest.len());
            let Step::Move { seat, intent } = step else {
                return Err(misfit);
            };
            rest = after;
            game.play(*seat, *intent, &mut |deck, discards| {
                let (step, after) = rest.split_first()?;
                match step {
                    Step::Shuffled { deck: of, cards }
                        if *of == deck && same_cards(cards, &discards) =>
                    {
                        rest = after;
                        Some(cards.clone())
                    }
                    _ => None,
                }
            })
            .map_err(|_| misfit)?;
        }
        Ok(game)
    }

    /// The turn being played, from 0 over the whole game. 9 × the number of seats once it is over.
    #[must_use]
    pub const fn turn(&self) -> u16 {
        self.turn
    }

    /// The seat whose turn it is. In [`Phase::Purses`] the first of [`Game::deciding`], and once the
    /// game is over the seat that moved last.
    #[must_use]
    pub const fn active(&self) -> u8 {
        self.active
    }

    /// The seats that still have to decide about their gold, in ascending order. They need not wait
    /// for each other. Empty in every phase but [`Phase::Purses`].
    #[must_use]
    pub fn deciding(&self) -> &[u8] {
        &self.deciding
    }

    /// Whether the extra cards are in the game.
    #[must_use]
    pub const fn extra(&self) -> bool {
        self.extra
    }

    /// Where the game is.
    #[must_use]
    pub const fn phase(&self) -> Phase {
        self.phase
    }

    /// How many turns the game has.
    pub(crate) fn turns(&self) -> u16 {
        TURNS_EACH * u16::from(small(self.players.len()))
    }

    pub(crate) const fn row(&self, deck: Deck) -> &Row {
        match deck {
            Deck::Castle => &self.castle,
            Deck::Village => &self.village,
        }
    }

    const fn row_mut(&mut self, deck: Deck) -> &mut Row {
        match deck {
            Deck::Castle => &mut self.castle,
            Deck::Village => &mut self.village,
        }
    }

    pub(crate) fn player(&self, seat: usize) -> Result<&Player, StepError> {
        self.players.get(seat).ok_or(StepError::Broken)
    }

    fn player_mut(&mut self, seat: usize) -> Result<&mut Player, StepError> {
        self.players.get_mut(seat).ok_or(StepError::Broken)
    }

    // Human: One move from beginning to end. While a choice waits nothing else moves: the Messenger, the new cards and the next player come after the decision. With the rows full again the turn passes, unless there is a padlock left to use. After the last turn only gold moves.
    // Agent: WRITES self, possibly only in part when it fails, so callers work on a copy or drop the game; CALLS shuffle when a deck is empty; RETURNS the public happenings in order.
    fn play(
        &mut self,
        seat: u8,
        intent: Intent,
        shuffle: &mut Shuffle<'_>,
    ) -> Result<Vec<Happening>, StepError> {
        let mut happened = Vec::new();
        match (self.phase, intent) {
            (Phase::Purses, Intent::Stow { gold }) => {
                self.stow(seat, gold, &mut happened)?;
                return Ok(happened);
            }
            (Phase::Purses | Phase::Over, _) => return Err(Rejection::NotNow.into()),
            (Phase::Turn | Phase::Choice | Phase::Padlock, _) if seat != self.active => {
                return Err(Rejection::NotYourTurn.into());
            }
            (Phase::Turn | Phase::Choice | Phase::Padlock, _) => {}
        }
        let at_the_end = self.phase == Phase::Padlock;
        match intent {
            Intent::Key { kind } => self.spend_key(kind, &mut happened)?,
            Intent::Take { card, spot, up } => self.take(card, spot, up, &mut happened)?,
            Intent::Choose { option } => self.choose(option, &mut happened)?,
            Intent::Unlock { at, option } => self.unlock(at, option, &mut happened)?,
            Intent::EndTurn if at_the_end => happened.push(Happening::EndTurn { seat }),
            Intent::EndTurn | Intent::Stow { .. } => return Err(Rejection::NotNow.into()),
        }
        if self.phase == Phase::Choice {
            return Ok(happened);
        }
        self.fill(Deck::Castle, shuffle, &mut happened)?;
        self.fill(Deck::Village, shuffle, &mut happened)?;
        let placed = matches!(intent, Intent::Take { .. } | Intent::Choose { .. });
        if at_the_end || (placed && self.usable().is_empty()) {
            self.pass_the_turn(&mut happened);
        } else if placed {
            self.phase = Phase::Padlock;
        }
        Ok(happened)
    }

    /// Whether the active seat may spend a key on `kind` now.
    pub(crate) fn may_spend_key(&self, kind: KeyUse) -> Result<(), Rejection> {
        let nowhere_to_go = kind == KeyUse::Move && self.row(other(self.messenger)).closed;
        let keys = self
            .players
            .get(usize::from(self.active))
            .map_or(0, |player| player.keys);
        if self.phase != Phase::Turn || nowhere_to_go {
            Err(Rejection::NotNow)
        } else if self.key_used {
            Err(Rejection::KeyUsed)
        } else if keys == 0 {
            Err(Rejection::NoKey)
        } else {
            Ok(())
        }
    }

    fn spend_key(&mut self, kind: KeyUse, happened: &mut Vec<Happening>) -> Result<(), StepError> {
        self.may_spend_key(kind)?;
        let seat = self.active;
        let player = self.player_mut(usize::from(seat))?;
        player.keys = player.keys.saturating_sub(1);
        self.key_used = true;
        happened.push(Happening::Key { seat, kind });
        match kind {
            KeyUse::Move => self.walk(happened),
            KeyUse::Cards => self.sweep(None, self.messenger, happened)?,
        }
        Ok(())
    }

    fn take(
        &mut self,
        id: CardId,
        spot: Spot,
        up: bool,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        if self.phase != Phase::Turn {
            return Err(Rejection::NotNow.into());
        }
        let nth = self
            .row(self.messenger)
            .cards
            .iter()
            .position(|card| *card == id)
            .ok_or(Rejection::NotInReach)?;
        let seat = usize::from(self.active);
        let player = self.player(seat)?;
        if up && price(player, card(id).ok_or(StepError::Broken)?) > player.gold {
            return Err(Rejection::CannotPay.into());
        }
        if !player.castle.open_spots().contains(&spot) {
            return Err(Rejection::BadSpot.into());
        }
        self.place(seat, self.messenger, nth, spot, up, happened)?;
        if self.options(seat).is_empty() {
            self.follow_the_sign(seat, happened)?;
        } else {
            self.phase = Phase::Choice;
        }
        Ok(())
    }

    fn choose(&mut self, option: u8, happened: &mut Vec<Happening>) -> Result<(), StepError> {
        if self.phase != Phase::Choice {
            return Err(Rejection::NotNow.into());
        }
        let seat = usize::from(self.active);
        let options = self.options(seat);
        let way = options
            .get(usize::from(option))
            .ok_or(Rejection::BadOption)?;
        self.carry_out(seat, way, happened)?;
        self.phase = Phase::Turn;
        self.follow_the_sign(seat, happened)
    }

    // Human: Takes the `nth` open card of a row, pays, puts it down and lets it do what needs no decision. What is left to decide is in `options`. It asks neither whose turn it is nor whether the player can pay, so it also answers "what if" on a copy.
    // Agent: WRITES the row, the player's gold, paid and castle, and what the effects reach; the caller has checked reach, price and spot; `happened` names no face-down card.
    pub(crate) fn place(
        &mut self,
        seat: usize,
        deck: Deck,
        nth: usize,
        spot: Spot,
        up: bool,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let id = self.row_mut(deck).remove(nth).ok_or(StepError::Broken)?;
        let info = card(id).ok_or(StepError::Broken)?;
        let player = self.player_mut(seat)?;
        let paid = if up { price(player, info) } else { 0 };
        player.gold = player.gold.saturating_sub(paid);
        player.paid = player.paid.saturating_add(u16::from(paid));
        player.castle.0.push(Placed::new(id, spot, up));
        happened.push(Happening::Take {
            seat: small(seat),
            deck,
            slot: small(nth),
            up,
            card: up.then_some(id),
            row: spot.row,
            col: spot.col,
            paid,
        });
        if !up {
            return self.receive(seat, FACE_DOWN, seat, &[], happened);
        }
        if info.either {
            return Ok(());
        }
        for effect in info.effects {
            if let [way] = self.ways(seat, *effect).as_slice() {
                self.carry_out(seat, way, happened)?;
            }
        }
        Ok(())
    }

    // Human: The order of the options is fixed, because the page shows them in it and a move names one by its number: "or" as printed, purses in pairs by the first and then the second, discards from left to right.
    // Agent: READS the last card of `seat`, whose other effects are done; RETURNS an empty list when it asks nothing, else two or more ways; a card asks at most once.
    /// The ways to decide what the card just placed by `seat` asks. Empty when it asks nothing.
    ///
    /// Ask only while nothing is decided yet: right after [`Game::place`], or in [`Phase::Choice`].
    /// Later the answer means nothing. An "or" card, for example, gives both ways again.
    pub(crate) fn options(&self, seat: usize) -> Vec<Way> {
        let placed = self
            .players
            .get(seat)
            .and_then(|player| player.castle.0.last());
        let Some(card) = placed.and_then(|placed| placed.front()) else {
            return Vec::new();
        };
        if card.either {
            return card.effects.iter().copied().map(Way::Printed).collect();
        }
        card.effects
            .iter()
            .map(|effect| self.ways(seat, *effect))
            .find(|ways| ways.len() > 1)
            .unwrap_or_default()
    }

    /// The ways to carry out `effect`. One: it just happens. Several: the player decides. None: the
    /// row it discards from has no card.
    pub(crate) fn ways(&self, seat: usize, effect: Effect) -> Vec<Way> {
        match effect {
            Effect::FillTwo => {
                let open: Vec<usize> = self.players.get(seat).map_or_else(Vec::new, |player| {
                    let cards = player.castle.cards().iter().enumerate();
                    cards
                        .filter(|(_, placed)| placed.room() > 0)
                        .map(|(at, _)| at)
                        .collect()
                });
                if open.len() <= 2 {
                    return vec![Way::Fill(open)];
                }
                let pairs = open.iter().enumerate().flat_map(|(nth, first)| {
                    let later = open.iter().skip(nth + 1);
                    later.map(|second| Way::Fill(vec![*first, *second]))
                });
                pairs.collect()
            }
            Effect::Discard { from, unit } => (0..self.row(from).cards.len())
                .map(|slot| Way::Discard { from, slot, unit })
                .collect(),
            Effect::NewRow { keys, per } => self
                .open_rows()
                .map(|deck| Way::NewRow { deck, keys, per })
                .collect(),
            // What that card does is for `uses` to say.
            Effect::Beside => Vec::new(),
            Effect::Gain { .. }
            | Effect::Everyone { .. }
            | Effect::Opponents { .. }
            | Effect::Purses { .. }
            | Effect::Discount { .. } => vec![Way::Printed(effect)],
        }
    }

    // Human: What an effect gives, for real. Nothing that gives 0 is told.
    // Agent: WRITES counters of `seat` and of the others an effect names, purses of `seat`, and the row of a discard; `whose` and `from` point at the cards that were counted.
    pub(crate) fn carry_out(
        &mut self,
        seat: usize,
        way: &Way,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        match way {
            Way::Printed(effect) => match *effect {
                Effect::Gain { per, neighbour, .. } => {
                    let gained = gain(*effect, self.player(seat)?, &self.players, seat);
                    let counted = per.and_then(|tally| {
                        let whose = counted_at(tally, neighbour, &self.players, seat)?;
                        Some((whose, self.players.get(whose)?.castle.earners(tally)))
                    });
                    let (whose, from) = counted.unwrap_or((seat, Vec::new()));
                    self.receive(seat, gained, whose, &from, happened)
                }
                Effect::Everyone { unit, amount } => {
                    self.hand_round(seat, 0, Gain::of(unit, amount), happened)
                }
                Effect::Opponents { unit, amount } => {
                    self.hand_round(seat, 1, Gain::of(unit, amount), happened)
                }
                Effect::Purses { gold } => {
                    for at in 0..self.player(seat)?.castle.0.len() {
                        self.fill_purse(seat, at, gold, happened)?;
                    }
                    Ok(())
                }
                // It lies in the castle, and `price` finds it there.
                Effect::Discount { .. } => Ok(()),
                // `ways` never leaves these as printed, and no "or" card has one.
                Effect::FillTwo
                | Effect::Discard { .. }
                | Effect::NewRow { .. }
                | Effect::Beside => Err(StepError::Broken),
            },
            Way::Fill(purses) => {
                for at in purses {
                    self.fill_purse(seat, *at, u8::MAX, happened)?;
                }
                Ok(())
            }
            Way::Discard { from, slot, unit } => {
                let gone = self.throw_away(Some(small(seat)), *from, *slot, happened)?;
                let cost = card(gone).ok_or(StepError::Broken)?.cost;
                self.receive(seat, Gain::of(*unit, cost), seat, &[], happened)
            }
            Way::NewRow { deck, keys, per } => {
                // They are counted as a castle is, and where they would lie in it doesn't matter.
                let nowhere = Spot { row: 0, col: 0 };
                let cards = self.row(*deck).cards.iter();
                let thrown = Castle(cards.map(|id| Placed::new(*id, nowhere, true)).collect());
                self.sweep(Some(small(seat)), *deck, happened)?;
                let times = per.map_or(0, |tally| thrown.count(tally));
                let gain = Gain::of(Unit::Keys, keys.saturating_mul(times));
                self.receive(seat, gain, seat, &[], happened)
            }
        }
    }

    /// The same gain for each player round the table from `seat` on, passing over the first `skip`.
    fn hand_round(
        &mut self,
        seat: usize,
        skip: usize,
        gain: Gain,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let seats = self.players.len();
        for other in (seat..seats).chain(0..seat).skip(skip) {
            self.receive(other, gain, other, &[], happened)?;
        }
        Ok(())
    }

    /// Gold and keys reach the counters of `seat`. The cards at `from` in the castle of `whose`
    /// earned them.
    fn receive(
        &mut self,
        seat: usize,
        gain: Gain,
        whose: usize,
        from: &[usize],
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let Gain { gold, keys, .. } = gain;
        if gold == 0 && keys == 0 {
            return Ok(());
        }
        let player = self.player_mut(seat)?;
        player.gold = player.gold.saturating_add(gold);
        player.keys = player.keys.saturating_add(keys);
        happened.push(Happening::Gain {
            seat: small(seat),
            gold,
            keys,
            whose: small(whose),
            from: from.iter().copied().map(small).collect(),
        });
        Ok(())
    }

    /// Up to `most` gold goes onto the purse of the card at `at`, as much as it has room for.
    fn fill_purse(
        &mut self,
        seat: usize,
        at: usize,
        most: u8,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let castle = &mut self.player_mut(seat)?.castle;
        let gold = castle.fill_purse(at, most).ok_or(StepError::Broken)?;
        if gold > 0 {
            happened.push(Happening::Purse {
                seat: small(seat),
                at: small(at),
                gold,
            });
        }
        Ok(())
    }

    /// All open cards of a row are thrown away: from the right, so that no card has to move up
    /// before it goes itself.
    fn sweep(
        &mut self,
        seat: Option<u8>,
        deck: Deck,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        for slot in (0..self.row(deck).cards.len()).rev() {
            self.throw_away(seat, deck, slot, happened)?;
        }
        Ok(())
    }

    fn throw_away(
        &mut self,
        seat: Option<u8>,
        deck: Deck,
        slot: usize,
        happened: &mut Vec<Happening>,
    ) -> Result<CardId, StepError> {
        let row = self.row_mut(deck);
        let gone = row.remove(slot).ok_or(StepError::Broken)?;
        row.discard.push(gone);
        happened.push(Happening::Discard {
            seat,
            deck,
            slot: small(slot),
        });
        Ok(gone)
    }

    /// The Messenger goes to the other row if the card just placed has his sign and lies face up.
    fn follow_the_sign(
        &mut self,
        seat: usize,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let placed = self.player(seat)?.castle.0.last();
        if placed
            .and_then(|placed| placed.front())
            .is_some_and(|card| card.messenger)
        {
            self.walk(happened);
        }
        Ok(())
    }

    /// The Messenger goes to the other row, unless that one has left the game.
    fn walk(&mut self, happened: &mut Vec<Happening>) {
        let to = other(self.messenger);
        if !self.row(to).closed {
            self.messenger = to;
            happened.push(Happening::Messenger { to });
        }
    }

    // Human: A row is brought back to three cards. An empty deck is refilled from its discards. When even that is not enough the row leaves the game with what is left of it, and the Messenger goes to the other one.
    // Agent: WRITES one row, and messenger when the row closes; CALLS shuffle at most once; Broken if the other row is closed too, which 78 cards and 45 turns rule out.
    fn fill(
        &mut self,
        deck: Deck,
        shuffle: &mut Shuffle<'_>,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let row = self.row_mut(deck);
        if row.closed {
            return Ok(());
        }
        if row.left() < ROW {
            *row = Row {
                closed: true,
                ..Row::dealt(&[])
            };
            happened.push(Happening::Closed { deck });
            if self.row(other(deck)).closed {
                return Err(StepError::Broken);
            }
            if self.messenger == deck {
                self.walk(happened);
            }
            return Ok(());
        }
        while row.cards.len() < ROW {
            if row.deck.is_empty() {
                let discards = std::mem::take(&mut row.discard);
                row.deck = shuffle(deck, discards).ok_or(StepError::Broken)?.into();
            }
            let card = row.deck.pop_front().ok_or(StepError::Broken)?;
            happened.push(Happening::Fill {
                deck,
                slot: small(row.cards.len()),
                card,
            });
            row.cards.push(card);
        }
        Ok(())
    }

    fn pass_the_turn(&mut self, happened: &mut Vec<Happening>) {
        self.turn = self.turn.saturating_add(1);
        self.key_used = false;
        self.padlock_used = false;
        self.phase = Phase::Turn;
        if self.turn >= self.turns() {
            self.end_the_turns(happened);
        } else {
            let next = self.active.saturating_add(1);
            self.active = if usize::from(next) < self.players.len() {
                next
            } else {
                0
            };
        }
    }
}

impl Game {
    // Human: The rules let a player put the gold they still hold on their purses before the castles are counted. It is theirs to decide, so the game waits for everybody who has gold and room for it, and for nobody else. It can't be asked at the end of a player's own ninth turn: the others' last cards can still give them gold.
    // Agent: READS players once all turns are played; WRITES the keys on cards to their owners' counters, deciding, phase, active; without anybody to ask the game is over at once.
    /// All turns are played. The keys that still lie on cards join those of their owners, and what is
    /// left are the purses.
    pub(crate) fn end_the_turns(&mut self, happened: &mut Vec<Happening>) {
        for (seat, player) in (0u8..).zip(&mut self.players) {
            let from = player.castle.keys();
            if from.is_empty() {
                continue;
            }
            player.keys = player.all_keys();
            for placed in &mut player.castle.0 {
                placed.key = false;
            }
            happened.push(Happening::Keys {
                seat,
                from: from.into_iter().map(small).collect(),
            });
        }
        let players = (0u8..).zip(&self.players);
        let asked = players.filter(|(_, player)| player.has_gold_to_place());
        self.deciding = asked.map(|(seat, _)| seat).collect();
        self.wait_for_the_purses();
    }

    /// The game waits for the first of those who still have to decide, and is over without any.
    fn wait_for_the_purses(&mut self) {
        if let Some(seat) = self.deciding.first() {
            self.phase = Phase::Purses;
            self.active = *seat;
        } else {
            self.phase = Phase::Over;
        }
    }

    // Human: Exactly what the player said, and nothing more: gold they keep stays outside, also when a purse has room for it.
    // Agent: READS deciding, the room of each purse, the gold held; WRITES gold and purses of `seat`, deciding, phase; RETURNS NoRoom or CannotPay before anything has moved.
    /// `seat` puts `gold` on its purses, by the place of the card, and keeps the rest.
    fn stow(
        &mut self,
        seat: u8,
        gold: [u8; SPOTS],
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        if !self.deciding.contains(&seat) {
            return Err(Rejection::NotNow.into());
        }
        let you = usize::from(seat);
        let player = self.player_mut(you)?;
        let cards = player.castle.cards();
        let room = |at: usize| cards.get(at).map_or(0, |placed| placed.room());
        if gold.iter().enumerate().any(|(at, gold)| *gold > room(at)) {
            return Err(Rejection::NoRoom.into());
        }
        let put: u16 = gold.iter().copied().map(u16::from).sum();
        let put = u8::try_from(put).map_err(|_| Rejection::CannotPay)?;
        let left = player.gold.checked_sub(put).ok_or(Rejection::CannotPay)?;
        player.gold = left;
        happened.push(Happening::Stow {
            seat,
            gold: put,
            left,
        });
        for (at, gold) in gold.into_iter().enumerate().filter(|(_, gold)| *gold > 0) {
            self.fill_purse(you, at, gold, happened)?;
        }
        self.deciding.retain(|other| *other != seat);
        self.wait_for_the_purses();
        Ok(())
    }
}

const fn other(deck: Deck) -> Deck {
    match deck {
        Deck::Castle => Deck::Village,
        Deck::Village => Deck::Castle,
    }
}

/// All cards of a deck, by their number, with the extra ones or without them.
fn whole(deck: Deck, extra: bool) -> Vec<CardId> {
    let more = extra_cards().iter().filter(|_| extra);
    let all = cards().iter().chain(more).filter(|card| card.deck == deck);
    all.map(|card| card.id).collect()
}

/// Whether an extra card is among these.
pub(crate) fn has_extra<'a>(mut some: impl Iterator<Item = &'a CardId>) -> bool {
    some.any(|id| extra_cards().iter().any(|card| card.id == *id))
}

/// The same cards in any order.
fn same_cards(some: &[CardId], others: &[CardId]) -> bool {
    let sorted = |cards: &[CardId]| {
        let mut cards = cards.to_vec();
        cards.sort_unstable();
        cards
    };
    sorted(some) == sorted(others)
}
