//! One table, from the moment somebody opens it until nobody is left.
//!
//! One task owns a table and all it knows. It is reached by [`Message`]s and answers over the
//! [`Line`]s of those who are connected, which never make it wait. Its task ends, and the table is
//! gone from the hall, when the last person has given up their seat, when nobody has been connected
//! for [`Waits::empty`](crate::Waits::empty), or when it crashes.
//!
//! Whatever changes a game is written down first and seen second. While it is being written the
//! table waits, and only this table: the hall and every other one go on.

mod game;

use std::collections::BTreeMap;
use std::panic::AssertUnwindSafe;
use std::sync::Arc;

use castle_engine::{Happening, Intent};
use futures_util::FutureExt as _;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep, sleep_until};

use crate::clock::Mover;
use crate::hall::{Hall, User};
use crate::line::{Line, Refusal};
use crate::play::Play;
use crate::record::{GameId, Outcome, StoreError};
use crate::room::Room;
use crate::wire::{ErrorCode, Level, MessageId, ServerFrame, TableId, UserId};

/// `Ok` once the `ok` and everything after it are queued. A refusal is left to the caller to send.
pub(crate) type Answer = Result<(), Refusal>;

/// What reaches a table. The hall sends every message while it holds its lock, so a table hears of
/// the connections and seats of one account in the order in which they changed.
pub(crate) enum Message {
    /// Somebody wants to sit down. The hall already counts the seat as theirs.
    Join {
        user: User,
        line: Line,
        id: MessageId,
        reply: oneshot::Sender<Answer>,
    },
    /// `hello` from an account that sits here. False: it no longer does.
    Attach {
        user: UserId,
        line: Line,
        id: MessageId,
        reply: oneshot::Sender<Result<bool, Refusal>>,
    },
    /// A connection is gone. The seat stays.
    Detach { user: UserId, line: Line },
    /// Somebody at the table wants something.
    Do {
        user: UserId,
        id: MessageId,
        order: Order,
        reply: oneshot::Sender<Answer>,
    },
}

/// What a member can ask of the table.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Order {
    Leave,
    Ready(bool),
    Start,
    AddBot,
    RemoveBot(u8),
    Bots(Level),
    Extra(bool),
    Again,
    Back,
    Move { turn: u16, intent: Intent },
}

/// How a game ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Ending {
    /// It was played to the end.
    Finished {
        /// By seat: whether its player gets a result.
        counted: Vec<bool>,
    },
    /// It was given up, or nobody was there any more. Nobody gets a result.
    NoResult,
    /// A solo game nobody came back to in time. It is not over.
    PutAway,
}

/// Every game that ends comes by here, once the record has it and before anybody is told.
pub(crate) fn log_ending(table: &TableId, ending: &Ending) {
    let table = &table.0;
    match ending {
        Ending::Finished { counted } => {
            let results = counted.iter().filter(|counts| **counts).count();
            tracing::info!(%table, seats = counted.len(), results, "a game was finished");
        }
        Ending::NoResult => tracing::info!(%table, "a game ended without a result"),
        Ending::PutAway => tracing::info!(%table, "a solo game was put away"),
    }
}

/// Clears the table from the hall when its task ends, however it does.
struct Vacate {
    hall: Arc<Hall>,
    table: TableId,
    /// Not when the server stops: then the task is dropped with everything else.
    crashed: bool,
}

impl Drop for Vacate {
    fn drop(&mut self) {
        if self.crashed {
            tracing::error!(table = %self.table.0, "a table has crashed");
        }
        self.hall.vacate(&self.table, self.crashed);
    }
}

/// How a table begins.
pub(crate) enum Start {
    /// With an empty waiting room.
    Room(Room),
    /// With a game that was written down.
    Saved(GameId),
}

// Human: The task of one table. A crash, also one of the engine, is caught here. The game is still in the record, up to the last move anybody saw, so it is tried once more: at once when it is an online game, whose ten minutes have to run, and with the player's next `hello` when it is a solo game. The record counts the failures of a game, and only this place adds to them, so a restart of the server is none. After the second one the game is over, and nothing can go round in circles.
// Agent: READS inbox; CALLS serve; DB failed() before the hall frees the seats, so whoever connects again finds the count; `vacate` is dropped before `inbox`, so whoever still waits for an answer learns that the table is gone only after that; when the database can't take the failure, nothing is brought back from here.
/// Runs a table until it is finished with.
pub(crate) async fn run(
    hall: Arc<Hall>,
    table: TableId,
    start: Start,
    mut inbox: mpsc::UnboundedReceiver<Message>,
) {
    let mut vacate = Vacate {
        hall: Arc::clone(&hall),
        table: table.clone(),
        crashed: false,
    };
    let served = AssertUnwindSafe(serve(&hall, start, &mut inbox)).catch_unwind();
    if served.await.unwrap_or(End::Broken) == End::Deserted {
        return;
    }
    vacate.crashed = true;
    let again = hall.store().failed(&table).await;
    drop(vacate);
    if let Ok(Some(place)) = again
        && place.code.is_some()
    {
        hall.bring_back(place);
    }
}

/// Why a table's task ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum End {
    /// Nobody needs it any more.
    Deserted,
    /// The engine or the record has failed.
    Broken,
}

// Human: It sleeps until a message comes or its next clock rings.
// Agent: READS inbox; RETURNS when the table is finished with or its game can't go on; may panic.
async fn serve(
    hall: &Arc<Hall>,
    start: Start,
    inbox: &mut mpsc::UnboundedReceiver<Message>,
) -> End {
    let (room, play) = match start {
        Start::Room(room) => (room, None),
        Start::Saved(game) => match resume(hall, &game).await {
            Ok((room, play)) => (room, Some(play)),
            Err(end) => return end,
        },
    };
    let mut table = Table {
        hall: Arc::clone(hall),
        room,
        play,
        lines: BTreeMap::new(),
        gone: BTreeMap::new(),
        empty_at: None,
        end: None,
    };
    if table.play.is_some() {
        table.show(&[]);
        table.look_round(Instant::now());
    }
    loop {
        if let Some(end) = table.end {
            return end;
        }
        let alarm = table.rings_at();
        let rings = async {
            match alarm {
                Some(at) => sleep_until(at).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            biased;
            message = inbox.recv() => match message {
                Some(message) => table.hear(message).await,
                None => return End::Deserted,
            },
            () = rings => table.ring(Instant::now()).await,
        }
        table.look_round(Instant::now());
    }
}

/// Reads a game from the record. When the database doesn't answer it is asked again, and whoever
/// says hello in the meantime waits.
async fn resume(hall: &Hall, game: &GameId) -> Result<(Room, Play), End> {
    let waits = hall.house().waits;
    loop {
        match hall.store().load(game).await {
            Ok(Some(saved)) => {
                return Play::restore(&saved, waits).map_err(|error| {
                    tracing::error!(table = %saved.sheet.table.0, %error, "a game can't be replayed");
                    End::Broken
                });
            }
            // It ended while somebody was on the way to it.
            Ok(None) => return Err(End::Deserted),
            Err(StoreError::Unreadable) => return Err(End::Broken),
            Err(_) => sleep(waits.retry).await,
        }
    }
}

struct Table {
    hall: Arc<Hall>,
    /// Everybody who holds a seat, connected or not.
    room: Room,
    /// The game, also after its end. `None`: the table is waiting.
    play: Option<Play>,
    /// Those of them who are connected.
    lines: BTreeMap<UserId, Line>,
    /// Those of them who are not, and since when.
    gone: BTreeMap<UserId, Instant>,
    /// When the table is given up, while nobody is connected.
    empty_at: Option<Instant>,
    end: Option<End>,
}

impl Table {
    async fn hear(&mut self, message: Message) {
        // Whoever asked may be gone by the time there is an answer. That is nothing to worry about.
        match message {
            Message::Join {
                user,
                line,
                id,
                reply,
            } => {
                let answer = self.join(&user, line, id).await;
                if answer.is_err() {
                    self.free_seat(&user.id);
                    self.lines.remove(&user.id);
                }
                let _ = reply.send(answer);
            }
            Message::Attach {
                user,
                line,
                id,
                reply,
            } => {
                let _ = reply.send(self.attach(&user, line, id).await);
            }
            Message::Detach { user, line } => {
                if self.lines.get(&user).is_some_and(|held| held.is(&line)) {
                    self.lose_line(user);
                }
            }
            Message::Do {
                user,
                id,
                order,
                reply,
            } => {
                let _ = reply.send(self.obey(&user, id, order).await);
            }
        }
    }

    // ------------------------------------------------------------ people come and go

    async fn join(&mut self, user: &User, line: Line, id: MessageId) -> Answer {
        if self.play.is_some() {
            return Err(ErrorCode::LobbyFull.into());
        }
        self.room.sit(user)?;
        self.lines.insert(user.id.clone(), line);
        if self.room.solo() {
            self.room.fill_with_bots();
            self.deal(&user.id).await?;
        }
        self.let_go(Instant::now());
        self.accept(&user.id, id);
        self.show(&[]);
        Ok(())
    }

    /// Answers `hello`: `ok`, the home page, then where the table is. False: they have no seat here,
    /// and then the hall knows it too.
    async fn attach(&mut self, user: &UserId, line: Line, id: MessageId) -> Result<bool, Refusal> {
        if !self.room.has(user) {
            self.hall.unseat(user, self.room.id());
            return Ok(false);
        }
        let home = match self.hall.store().home(user).await {
            Ok(home) => home,
            Err(error) => {
                // The line from before is closed already, and this one will be.
                self.lose_line(user.clone());
                return Err(error.into());
            }
        };
        self.lines.insert(user.clone(), line);
        self.gone.remove(user);
        let now = Instant::now();
        let changed = self.let_go(now);
        self.accept(user, id);
        self.send(user, &ServerFrame::Home { home });
        if changed {
            self.show(&[]);
        } else {
            self.show_to(user, &[], now);
        }
        Ok(true)
    }

    /// Somebody at this table is no longer connected.
    fn lose_line(&mut self, user: UserId) {
        self.lines.remove(&user);
        self.gone.insert(user, Instant::now());
    }

    // Human: A seat that is given up during a game is played by a bot to the end, because an empty one would change its neighbours' cards. A solo game, or one that loses its last person, ends here. Only a running game is in the record, so nobody needs the database to get out of a waiting room or away from a result.
    // Agent: DB write of the seat and the host of the room it leaves behind, only while the game is played; WRITES room, play; the seat is free in the hall before the answer goes out, so the account can sit down again at once; the home page is read and sent by socket::ask, which holds up nobody at the table.
    /// `castle.leave`.
    async fn leave(&mut self, user: &UserId, id: MessageId) -> Answer {
        if let Some(play) = self.being_played() {
            let mut room = self.room.clone();
            room.leave(user, |person| self.lines.contains_key(person));
            let change = play.give_up(user);
            let ends = *change.outcome() == Outcome::Ended;
            self.store(play.entry(&room, &change), change).await?;
            if ends {
                self.end_game(&Ending::NoResult);
            }
        } else if let Some(play) = &mut self.play {
            play.leave_result(user);
        }
        self.free_seat(user);
        self.accept(user, id);
        self.send(user, &ServerFrame::Lobby { lobby: None });
        self.lines.remove(user);
        self.show(&[]);
        Ok(())
    }

    /// This account has no seat here any more. Of a game, the record knows already.
    fn free_seat(&mut self, user: &UserId) {
        let lines = &self.lines;
        self.room.leave(user, |person| lines.contains_key(person));
        self.gone.remove(user);
        self.hall.unseat(user, self.room.id());
    }

    // Human: A waiting room starts only when everybody is ready and the host says so, so whoever has lost their connection holds up all the others. The host has longer, because they may be sending the code from another app, and is only replaced while somebody is there who can be the host.
    // Agent: READS gone, lines, play, room.is_host; RETURNS nobody once a game has begun, there the clock of the game takes care of who is away; the host's time can be over already when somebody connects, so join and attach call let_go.
    /// Those without a connection who lose their seat, and when.
    fn losing(&self) -> impl Iterator<Item = (&UserId, Instant)> {
        let waits = self.hall.house().waits;
        let waiting = self.play.is_none();
        let gone = self.gone.iter().filter(move |_| waiting);
        gone.filter_map(move |(user, since)| {
            let wait = if !self.room.is_host(user) {
                waits.guest
            } else if self.lines.is_empty() {
                return None;
            } else {
                waits.host
            };
            Some((user, *since + wait))
        })
    }

    /// Whoever has been without a connection for too long leaves the waiting room. True when there
    /// was somebody, and then the others have to be told.
    fn let_go(&mut self, now: Instant) -> bool {
        let lost = self.losing().filter(|(_, at)| *at <= now);
        let lost: Vec<UserId> = lost.map(|(user, _)| user.clone()).collect();
        for user in &lost {
            self.free_seat(user);
        }
        !lost.is_empty()
    }

    /// After every message: is anybody still here?
    fn look_round(&mut self, now: Instant) {
        if self.room.people().next().is_none() {
            self.end.get_or_insert(End::Deserted);
        } else if self.lines.is_empty() {
            let wait = self.hall.house().waits.empty;
            self.empty_at.get_or_insert(now + wait);
        } else {
            self.empty_at = None;
        }
    }

    // ------------------------------------------------------------ what members ask for

    async fn obey(&mut self, user: &UserId, id: MessageId, order: Order) -> Answer {
        if !self.room.has(user) {
            return Err(ErrorCode::NotSeated.into());
        }
        match order {
            Order::Leave => return self.leave(user, id).await,
            Order::Back => return self.back(user, id).await,
            Order::Move { turn, intent } => {
                let play = self.play.as_mut().ok_or(ErrorCode::NotStarted)?;
                let change = play.person_moves(user, turn, intent)?;
                self.moved(change, Some((user, id))).await?;
                return Ok(());
            }
            Order::Again => self.again(user).await?,
            Order::Ready(ready) => self.waiting_room()?.set_ready(user, ready),
            Order::AddBot => self.waiting_room()?.add_bot(user)?,
            Order::RemoveBot(index) => self.waiting_room()?.remove_bot(user, index)?,
            Order::Bots(level) => self.waiting_room()?.set_level(user, level)?,
            Order::Extra(extra) => self.waiting_room()?.set_extra(user, extra)?,
            Order::Start => {
                self.waiting_room()?.may_start(user)?;
                self.deal(user).await?;
            }
        }
        self.accept(user, id);
        self.show(&[]);
        Ok(())
    }

    /// "I'm back."
    async fn back(&mut self, user: &UserId, id: MessageId) -> Answer {
        let play = self.play.as_ref();
        let change = play.and_then(|play| Some((play, play.back(user)?)));
        let Some((play, change)) = change else {
            self.accept(user, id);
            return Ok(());
        };
        self.store(play.entry(&self.room, &change), change).await?;
        self.accept(user, id);
        self.show(&[]);
        Ok(())
    }

    /// The room, as long as no game has started in it.
    fn waiting_room(&mut self) -> Result<&mut Room, ErrorCode> {
        if self.play.is_some() {
            return Err(ErrorCode::GameRunning);
        }
        Ok(&mut self.room)
    }

    // Human: "Everyone still there" are those who are connected. Somebody who closed the page after the result would otherwise hold a seat that is never ready, and nobody could remove them.
    // Agent: WRITES play=None (online) or a new game (solo); CALLS hall.unseat for people without a line; RETURNS GAME_RUNNING unless the game is over.
    async fn again(&mut self, user: &UserId) -> Result<(), Refusal> {
        if !self.play.as_ref().is_some_and(Play::is_over) {
            return Err(ErrorCode::GameRunning.into());
        }
        if self.room.solo() {
            return self.deal(user).await;
        }
        self.play = None;
        let lines = &self.lines;
        for gone in self.room.wait_again(|user| lines.contains_key(user)) {
            self.gone.remove(&gone);
            self.hall.unseat(&gone, self.room.id());
        }
        Ok(())
    }

    // ------------------------------------------------------------ the game

    /// The game, unless there is none or it is over.
    fn being_played(&self) -> Option<&Play> {
        self.play.as_ref().filter(|play| !play.is_over())
    }

    fn rings_at(&self) -> Option<Instant> {
        let game = self.play.as_ref().and_then(Play::rings_at);
        let lost = self.losing().map(|(_, at)| at).min();
        [self.empty_at, game, lost].into_iter().flatten().min()
    }

    async fn ring(&mut self, now: Instant) {
        if self.empty_at.is_some_and(|at| at <= now) {
            self.close_down(now).await;
            return;
        }
        if self.let_go(now) {
            self.show(&[]);
        }
        if let Some(mover) = self.play.as_mut().and_then(|play| play.ring(now)) {
            self.server_moves(mover == Mover::Person).await;
        }
    }

    // ------------------------------------------------------------ what is sent

    /// The table as it is now, to everybody who is connected.
    fn show(&mut self, happened: &[Happening]) {
        let now = Instant::now();
        if let Some(play) = &mut self.play {
            play.run_clock(now);
        }
        let waiting = self.play.is_none();
        let listing = waiting.then(|| self.room.listing()).flatten();
        self.hall.list(self.room.id(), listing);
        for user in self.lines.keys() {
            self.show_to(user, happened, now);
        }
    }

    // Human: Everybody gets a view of their own. Only the engine decides what is in it.
    // Agent: CALLS Play::view for the seat of this user; SENDS castle.view, or castle.lobby while waiting; a user without a seat in the game gets nothing.
    fn show_to(&self, user: &UserId, happened: &[Happening], now: Instant) {
        let Some(play) = &self.play else {
            let lobby = self.room.lobby();
            self.send(user, &ServerFrame::Lobby { lobby });
            return;
        };
        let Some(view) = play.view(user, happened) else {
            tracing::error!(table = %self.room.id().0, "a seat has no view");
            return;
        };
        let frame = ServerFrame::View {
            view: Box::new(view),
            table: play.info(&self.room, now),
        };
        self.send(user, &frame);
    }

    fn accept(&self, user: &UserId, id: MessageId) {
        self.send(user, &ServerFrame::Ok { re: id });
    }

    fn send(&self, user: &UserId, frame: &ServerFrame) {
        if let Some(line) = self.lines.get(user) {
            line.send(frame);
        }
    }
}
