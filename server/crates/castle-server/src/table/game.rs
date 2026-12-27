//! What a table does with its game: has every change written down, and only then plays on and tells
//! everybody.

use castle_engine::Happening;
use tokio::time::Instant;

use super::{End, Ending, Table};
use crate::hall::FAILED;
use crate::line::Refusal;
use crate::play::{Change, Play};
use crate::record::{Entry, Outcome, StoreError};
use crate::wire::{ErrorCode, MessageId, ServerFrame, UserId};

impl Table {
    // Human: A new game begins once its deal is stored.
    // Agent: CALLS Play::new; DB write of the first step, and when that fails a look whether it is there after all; WRITES play when it is. Behind means that the record has a running game of this table already, which nobody could see at the time: the table ends as Broken and comes back with that game. Seated means the same of another table, and CALLS lead_to_their_games.
    /// Deals for everybody in the room, because `by` has asked for it.
    pub(super) async fn deal(&mut self, by: &UserId) -> Result<(), Refusal> {
        let house = self.hall.house();
        let dealt = Play::new(&self.room, house.waits, &house.deal);
        let (mut play, first) = dealt.map_err(|error| {
            tracing::error!(%error, "a game could not be dealt");
            ErrorCode::Internal
        })?;
        let entry = play.entry(&self.room, &first);
        if let Err(error) = self.hall.store().write(&entry).await {
            tracing::error!(table = %self.room.id().0, %error, "a deal was not stored");
            match error {
                StoreError::Seated => return Err(self.lead_to_their_games(by).await),
                StoreError::Behind => self.end = Some(End::Broken),
                _ => {}
            }
            if !matches!(self.hall.store().load(play.id()).await, Ok(Some(_))) {
                return Err(error.into());
            }
        }
        play.accept(first);
        self.play = Some(play);
        Ok(())
    }

    // Human: When the answer to a deal got lost, the record can have a game that no table here knows of. Whoever sits at it can't play another one, and only `hello` leads there. So they lose this seat and their connection, and their page says hello again by itself. The others stay, with a seat to fill.
    // Agent: DB place() of everybody in the room; WRITES room, lines, the seats in the hall; SENDS the new lobby to those who stay; CLOSES the others with 1011, `by` only behind the refusal (socket::answer); RETURNS that refusal: ALREADY_SEATED for `by`, else NOT_READY, and INTERNAL when nobody is found.
    /// Somebody in this room sits at another game.
    async fn lead_to_their_games(&mut self, by: &UserId) -> Refusal {
        let mut elsewhere = Vec::new();
        for user in self.room.people() {
            let place = self.hall.store().place(user).await;
            if matches!(place, Ok(Some(place)) if place.table != *self.room.id()) {
                elsewhere.push(user.clone());
            }
        }
        for user in &elsewhere {
            let line = self.lines.remove(user);
            self.free_seat(user);
            if let Some(line) = line.filter(|_| user != by) {
                line.close(FAILED);
            }
        }
        self.show(&[]);
        if elsewhere.contains(by) {
            StoreError::Seated.into()
        } else if elsewhere.is_empty() {
            ErrorCode::Internal.into()
        } else {
            ErrorCode::NotReady.into()
        }
    }

    // Human: A missed deadline is played for you at once and to the end of your turn, so that nobody gets a second clock out of it. A bot and somebody who is away make one move at a time, with a pause before each. A move that can't be stored has not been made: nobody hears of it, and the clock rings again a little later.
    // Agent: CALLS Play::server_moves; at most a key, a card and a decision in one go; an engine failure ends the table as Broken; a failed write puts the move off by Waits::retry.
    pub(super) async fn server_moves(&mut self, mut missed: bool) {
        while let Some(play) = &mut self.play {
            let change = match play.server_moves(missed) {
                Ok(change) => change,
                Err(error) => {
                    tracing::error!(table = %self.room.id().0, %error, "a game can't go on");
                    self.end = Some(End::Broken);
                    return;
                }
            };
            missed = false;
            let stored = self.moved(change, None).await;
            let Some(play) = &mut self.play else { return };
            if stored.is_err() {
                play.put_off(Instant::now());
                return;
            }
            if !play.covered() {
                return;
            }
        }
    }

    // Human: This order is what makes a restart harmless: whatever anybody has seen is in the record. The last move closes the game there. What changes on the finish screen, somebody who was away and is back, is only for those who still look at it.
    // Agent: DB write while the game is played, none once it is over; WRITES play only when it went well; on Behind the table takes over what the record says; the error is for the caller, who tells nobody but the one who asked.
    /// Has a change of the game written down, and only then makes it the game.
    pub(super) async fn store(
        &mut self,
        entry: Entry,
        change: Change,
    ) -> Result<Vec<Happening>, StoreError> {
        if self.being_played().is_some()
            && let Err(error) = self.hall.store().write(&entry).await
        {
            tracing::error!(table = %self.room.id().0, %error, "a change of a game was not stored");
            if error == StoreError::Behind {
                self.catch_up().await;
            }
            return Err(error);
        }
        let play = self.play.as_mut();
        Ok(play.map_or_else(Vec::new, |play| play.accept(change)))
    }

    // Human: A write can go through and its answer get lost. Then the record is a move ahead of the table, and would refuse everything from here on. What it says is what counts.
    // Agent: DB load of the running game; WRITES play; SENDS views without `happened`; a game that is over in the record ends the table as Broken, so that everybody connects again and is told the new state of things.
    async fn catch_up(&mut self) {
        let Some(game) = self.play.as_ref().map(|play| play.id().clone()) else {
            return;
        };
        let waits = self.hall.house().waits;
        match self.hall.store().load(&game).await {
            Ok(Some(saved)) => match Play::restore(&saved, waits) {
                Ok((_, play)) => {
                    self.play = Some(play);
                    self.show(&[]);
                }
                Err(_) => self.end = Some(End::Broken),
            },
            Ok(None) | Err(StoreError::Unreadable) => self.end = Some(End::Broken),
            // The next change finds the record ahead once more.
            Err(_) => {}
        }
    }

    // Human: Everybody is told what a move did, the one who made it with `ok` first. After the last move the home page follows, because the record has changed and the game to jump back into is gone from it.
    // Agent: DB write, then home() for those connected; SENDS nothing when the write fails; a home page that can't be read is left out, the next `hello` brings it.
    pub(super) async fn moved(
        &mut self,
        change: Change,
        by: Option<(&UserId, MessageId)>,
    ) -> Result<(), StoreError> {
        let Some(play) = &self.play else {
            return Ok(());
        };
        let entry = play.entry(&self.room, &change);
        let results = match change.outcome() {
            Outcome::Finished(results) => Some(results.iter().map(|one| one.counted).collect()),
            Outcome::Running | Outcome::Ended => None,
        };
        let happened = self.store(entry, change).await?;
        if let Some((user, id)) = by {
            self.accept(user, id);
        }
        let Some(counted) = results else {
            self.show(&happened);
            return Ok(());
        };
        (self.hall.house().on_ending)(self.room.id(), &Ending::Finished { counted });
        self.show(&happened);
        for (user, line) in &self.lines {
            if let Ok(home) = self.hall.store().home(user).await {
                line.send(&ServerFrame::Home { home });
            }
        }
        Ok(())
    }

    /// The game stops before its end. The record knows.
    pub(super) fn end_game(&mut self, ending: &Ending) {
        (self.hall.house().on_ending)(self.room.id(), ending);
        self.play = None;
    }

    /// Nobody has been here for ten minutes. A solo game needs nothing written: the record has all
    /// of it, and it stays a running one.
    pub(super) async fn close_down(&mut self, now: Instant) {
        if let Some(play) = self.being_played() {
            if self.room.solo() {
                self.end_game(&Ending::PutAway);
            } else {
                let change = play.abandon();
                let entry = play.entry(&self.room, &change);
                if self.store(entry, change).await.is_err() {
                    self.empty_at = Some(now + self.hall.house().waits.retry);
                    return;
                }
                self.end_game(&Ending::NoResult);
            }
        }
        self.end = Some(End::Deserted);
    }
}
