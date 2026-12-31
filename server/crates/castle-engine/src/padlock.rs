//! Padlocks: what the key on a card can be used for, and using it.
//!
//! The rules are in `docs/superpowers/specs/2026-12-31-castle-combo-extra-cards-design.md`. Only the
//! extra cards have a padlock, so nothing here ever happens in a game without them.

use crate::cards::{Deck, Effect};
use crate::castle::small;
use crate::error::{Rejection, StepError};
use crate::game::{Game, Happening, Phase, Way};

/// One way to use the key on a card.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Use {
    /// The card beside it whose ability this is, by its place in the castle. `None`: its own.
    pub(crate) beside: Option<usize>,
    /// What is done, in this order.
    pub(crate) ways: Vec<Way>,
}

impl Game {
    // Human: One padlock a turn, on your own turn: before you take a card, or at the end of the turn when the rows are full again. While a card asks for a decision nothing else can be done.
    // Agent: READS phase, padlock_used and the key on the card at `at` of the active seat; it doesn't ask what the ability would bring, see `uses`.
    fn may_unlock(&self, at: usize) -> Result<(), Rejection> {
        let player = self.players.get(usize::from(self.active));
        let card = player.and_then(|player| player.castle.0.get(at));
        if !matches!(self.phase, Phase::Turn | Phase::Padlock) {
            Err(Rejection::NotNow)
        } else if self.padlock_used {
            Err(Rejection::PadlockUsed)
        } else if card.is_none_or(|card| !card.key) {
            Err(Rejection::NoPadlock)
        } else {
            Ok(())
        }
    }

    /// The cards whose padlock the active seat can use now, by their place, each with its uses.
    /// A card without any use is not among them.
    pub(crate) fn usable(&self) -> Vec<(usize, Vec<Use>)> {
        let seat = usize::from(self.active);
        let Some(player) = self.players.get(seat) else {
            return Vec::new();
        };
        let keys = player.castle.keys().into_iter();
        keys.filter(|at| self.may_unlock(*at).is_ok())
            .map(|at| (at, self.uses(seat, at)))
            .filter(|(_, uses)| !uses.is_empty())
            .collect()
    }

    // Human: The order is fixed, because the page shows the uses in it and a move names one by its number: cards beside it by their place in the castle, and the ways of each as a card that is placed asks them.
    // Agent: READS the castle of `seat`; RETURNS an empty list without a key at `at`, or when no use gives the seat anything or changes a row; so a player is never asked about a key that could only be wasted.
    /// The uses of the key that lies on the card at `at`.
    pub(crate) fn uses(&self, seat: usize, at: usize) -> Vec<Use> {
        let Some(player) = self.players.get(seat) else {
            return Vec::new();
        };
        let placed = player.castle.0.get(at).filter(|placed| placed.key);
        let Some(padlock) = placed.and_then(|placed| placed.front()?.padlock) else {
            return Vec::new();
        };
        let mut uses = Vec::new();
        if padlock == Effect::Beside {
            for beside in player.castle.beside(at) {
                let ways = self.abilities(seat, beside).into_iter();
                uses.extend(ways.map(|ways| Use {
                    beside: Some(beside),
                    ways,
                }));
            }
        } else {
            let ways = self.ways(seat, padlock).into_iter();
            uses.extend(ways.map(|way| Use {
                beside: None,
                ways: vec![way],
            }));
        }
        uses.retain(|way| self.does_something(seat, at, way));
        uses
    }

    // Human: What a card does for the one beside it. A discount already works, so there is nothing to use. A card that itself uses the one beside it would lead in circles. Its own key stays where it is.
    // Agent: READS the card at `at` of `seat`; RETURNS one list of ways for each decision it leaves open: one for each side of an "or", one for each option of a card that asks; empty face down.
    fn abilities(&self, seat: usize, at: usize) -> Vec<Vec<Way>> {
        let placed = self
            .players
            .get(seat)
            .and_then(|player| player.castle.0.get(at));
        let Some(card) = placed.and_then(|placed| placed.front()) else {
            return Vec::new();
        };
        if let Some(padlock) = card.padlock {
            if padlock == Effect::Beside {
                return Vec::new();
            }
            let ways = self.ways(seat, padlock).into_iter();
            return ways.map(|way| vec![way]).collect();
        }
        if card.either {
            let sides = card.effects.iter();
            return sides.map(|effect| vec![Way::Printed(*effect)]).collect();
        }
        let mut lists = vec![Vec::new()];
        for effect in card.effects {
            let ways = self.ways(seat, *effect);
            // Nothing to do for this effect: the row it throws a card out of has left the game.
            if ways.is_empty() {
                continue;
            }
            let longer = lists.iter().flat_map(|list: &Vec<Way>| {
                ways.iter().map(|way| {
                    let mut list = list.clone();
                    list.push(way.clone());
                    list
                })
            });
            lists = longer.collect();
        }
        lists
    }

    /// Whether this use gives `seat` anything or throws a card out of a row.
    fn does_something(&self, seat: usize, at: usize, way: &Use) -> bool {
        let mut game = self.clone();
        let mut happened = Vec::new();
        let mine = small(seat);
        game.turn_key(seat, at, way, &mut happened).is_ok()
            && happened.iter().any(|told| match told {
                Happening::Gain { seat, .. } | Happening::Purse { seat, .. } => *seat == mine,
                Happening::Discard { .. } => true,
                _ => false,
            })
    }

    /// The active seat uses the padlock of the card at `at`.
    pub(crate) fn unlock(
        &mut self,
        at: u8,
        option: u8,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let at = usize::from(at);
        self.may_unlock(at)?;
        let seat = usize::from(self.active);
        let uses = self.uses(seat, at);
        if uses.is_empty() {
            return Err(Rejection::NoPadlock.into());
        }
        let way = uses.get(usize::from(option)).ok_or(Rejection::BadOption)?;
        self.turn_key(seat, at, way, happened)?;
        self.padlock_used = true;
        Ok(())
    }

    // Human: The key goes back to the supply and the ability happens. It asks neither whose turn it is nor whether a padlock was used already, so it also answers "what if" on a copy.
    // Agent: WRITES the key on the card at `at`, and what the ways reach; a new row is thrown away here and turned up only by `fill`, so a copy never learns which cards come.
    pub(crate) fn turn_key(
        &mut self,
        seat: usize,
        at: usize,
        way: &Use,
        happened: &mut Vec<Happening>,
    ) -> Result<(), StepError> {
        let player = self.players.get_mut(seat).ok_or(StepError::Broken)?;
        let placed = player.castle.0.get_mut(at).ok_or(StepError::Broken)?;
        placed.key = false;
        happened.push(Happening::Unlock {
            seat: small(seat),
            at: small(at),
            beside: way.beside.map(small),
        });
        for way in &way.ways {
            self.carry_out(seat, way, happened)?;
        }
        Ok(())
    }

    /// The rows a new row can be turned up in: those that have not left the game.
    pub(crate) fn open_rows(&self) -> impl Iterator<Item = Deck> {
        let decks = [Deck::Castle, Deck::Village].into_iter();
        decks.filter(|deck| !self.row(*deck).closed)
    }
}
