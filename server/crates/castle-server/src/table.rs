//! One table, from the moment somebody opens it until nobody is left.
//!
//! One task owns a table and all it knows. It is reached by [`Message`]s and answers over the
//! [`Line`]s of those who are connected, which never make it wait. Its task ends, and the table is
//! gone from the hall, when the last person has given up their seat, when nobody has been connected
//! for [`Waits::empty`](crate::Waits::empty), or when it crashes.

use std::collections::BTreeMap;
use std::sync::Arc;

use castle_engine::{Happening, Intent};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep_until};

use crate::hall::{Hall, User, home};
use crate::line::{Line, Refusal};
use crate::play::Play;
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
        reply: oneshot::Sender<bool>,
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

/// Every game that ends comes by here, exactly once and before anybody is told. Nothing is stored
/// yet; the record of games takes this place.
pub(crate) fn record_ending(table: &TableId, ending: &Ending) {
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

/// Clears the table from the hall when its task ends, also when it panics.
struct Vacate {
    hall: Arc<Hall>,
    table: TableId,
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

// Human: The task of one table. It sleeps until a message comes or its next clock rings.
// Agent: READS inbox; ENDS when the table is finished with, broken, or panics. `vacate` is dropped before `inbox`, so whoever still waits for an answer learns that the table is gone only after the hall has freed the seats.
/// Runs a table until it is finished with.
pub(crate) async fn run(hall: Arc<Hall>, room: Room, mut inbox: mpsc::UnboundedReceiver<Message>) {
    let mut vacate = Vacate {
        hall: Arc::clone(&hall),
        table: room.id().clone(),
        crashed: true,
    };
    let mut table = Table {
        hall,
        room,
        play: None,
        lines: BTreeMap::new(),
        gone: BTreeMap::new(),
        empty_at: None,
        end: None,
    };
    while table.end.is_none() {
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
                Some(message) => table.hear(message),
                None => break,
            },
            () = rings => table.ring(Instant::now()),
        }
        table.look_round(Instant::now());
    }
    vacate.crashed = table.end == Some(End::Broken);
}

/// Why a table's task ends.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum End {
    /// Nobody needs it any more.
    Deserted,
    /// The engine failed.
    Broken,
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
    fn hear(&mut self, message: Message) {
        // Whoever asked may be gone by the time there is an answer. That is nothing to worry about.
        match message {
            Message::Join {
                user,
                line,
                id,
                reply,
            } => {
                let answer = self.join(&user, line, id);
                if answer.is_err() {
                    self.give_up_seat(&user.id);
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
                let _ = reply.send(self.attach(&user, line, id));
            }
            Message::Detach { user, line } => {
                if self.lines.get(&user).is_some_and(|held| held.is(&line)) {
                    self.lines.remove(&user);
                    self.gone.insert(user, Instant::now());
                }
            }
            Message::Do {
                user,
                id,
                order,
                reply,
            } => {
                let _ = reply.send(self.obey(&user, id, order));
            }
        }
    }

    // ------------------------------------------------------------ people come and go

    fn join(&mut self, user: &User, line: Line, id: MessageId) -> Answer {
        if self.play.is_some() {
            return Err(ErrorCode::LobbyFull.into());
        }
        self.room.sit(user)?;
        self.lines.insert(user.id.clone(), line);
        if self.room.solo() {
            self.room.fill_with_bots();
            self.deal()?;
        }
        self.accept(&user.id, id);
        self.show(&[]);
        Ok(())
    }

    /// Answers `hello`: `ok`, the home page, then where the table is.
    fn attach(&mut self, user: &UserId, line: Line, id: MessageId) -> bool {
        if !self.room.has(user) {
            return false;
        }
        self.lines.insert(user.clone(), line);
        self.gone.remove(user);
        self.accept(user, id);
        let running = self.play.as_ref().and_then(|play| play.running(user));
        self.send(user, &home(running));
        self.show_to(user, &[], Instant::now());
        true
    }

    /// `castle.leave`. The seat is free before the answer goes out, so the account can sit down
    /// again at once.
    fn leave(&mut self, user: &UserId, id: MessageId) {
        self.give_up_seat(user);
        self.accept(user, id);
        self.send(user, &ServerFrame::Lobby { lobby: None });
        self.send(user, &home(None));
        self.lines.remove(user);
        self.show(&[]);
    }

    // Human: A seat that is given up during a game is played by a bot to the end, because an empty one would change its neighbours' cards. A solo game, or one that loses its last person, ends here.
    // Agent: WRITES room, play, gone; CALLS hall.unseat; SENDS nothing, the caller tells the others.
    fn give_up_seat(&mut self, user: &UserId) {
        let lines = &self.lines;
        self.room.leave(user, |person| lines.contains_key(person));
        self.gone.remove(user);
        if self.is_playing() && self.room.people().next().is_none() {
            self.end_game(&Ending::NoResult);
        } else if let Some(play) = &mut self.play {
            play.leave(user);
        }
        self.hall.unseat(user, self.room.id());
    }

    // Human: A waiting room starts only when everybody is ready, so a guest who has lost their connection would hold up all the others. The host is not sent away: they may be sending the code from another app.
    // Agent: READS gone, play, room.is_host; RETURNS nobody once a game has begun, there the clock of the game takes care of who is away.
    /// The guests without a connection, and when each of them loses the seat.
    fn losing(&self) -> impl Iterator<Item = (&UserId, Instant)> {
        let wait = self.hall.house().waits.guest;
        let waiting = self.play.is_none();
        let guests = self.gone.iter();
        guests
            .filter(move |(user, _)| waiting && !self.room.is_host(user))
            .map(move |(user, since)| (user, *since + wait))
    }

    /// Whoever has been without a connection for too long leaves the waiting room.
    fn let_go(&mut self, now: Instant) {
        let lost = self.losing().filter(|(_, at)| *at <= now);
        let lost: Vec<UserId> = lost.map(|(user, _)| user.clone()).collect();
        for user in &lost {
            self.give_up_seat(user);
        }
        if !lost.is_empty() {
            self.show(&[]);
        }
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

    fn obey(&mut self, user: &UserId, id: MessageId, order: Order) -> Answer {
        if !self.room.has(user) {
            return Err(ErrorCode::NotSeated.into());
        }
        match order {
            Order::Leave => {
                self.leave(user, id);
                return Ok(());
            }
            Order::Back => {
                let changed = self.play.as_mut().is_some_and(|play| play.back(user));
                self.accept(user, id);
                if changed {
                    self.show(&[]);
                }
                return Ok(());
            }
            Order::Move { turn, intent } => {
                let play = self.play.as_mut().ok_or(ErrorCode::NotStarted)?;
                let happened = play.person_moves(user, turn, intent)?;
                self.moved(&happened, Some((user, id)));
                return Ok(());
            }
            Order::Again => self.again()?,
            Order::Ready(ready) => self.waiting_room()?.set_ready(user, ready),
            Order::AddBot => self.waiting_room()?.add_bot(user)?,
            Order::RemoveBot(index) => self.waiting_room()?.remove_bot(user, index)?,
            Order::Bots(level) => self.waiting_room()?.set_level(user, level)?,
            Order::Start => {
                self.waiting_room()?.may_start(user)?;
                self.deal()?;
            }
        }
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

    fn deal(&mut self) -> Result<(), ErrorCode> {
        let house = self.hall.house();
        let play = Play::new(&self.room, house.waits, &house.deal).map_err(|error| {
            tracing::error!(%error, "a game could not be dealt");
            ErrorCode::Internal
        })?;
        self.play = Some(play);
        Ok(())
    }

    // Human: "Everyone still there" are those who are connected. Somebody who closed the page after the result would otherwise hold a seat that is never ready, and nobody could remove them.
    // Agent: WRITES play=None (online) or a new game (solo); CALLS hall.unseat for people without a line; RETURNS GAME_RUNNING unless the game is over.
    fn again(&mut self) -> Result<(), ErrorCode> {
        if !self.play.as_ref().is_some_and(Play::is_over) {
            return Err(ErrorCode::GameRunning);
        }
        if self.room.solo() {
            return self.deal();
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

    fn is_playing(&self) -> bool {
        self.play.as_ref().is_some_and(|play| !play.is_over())
    }

    fn rings_at(&self) -> Option<Instant> {
        let game = self.play.as_ref().and_then(Play::rings_at);
        let guest = self.losing().map(|(_, at)| at).min();
        [self.empty_at, game, guest].into_iter().flatten().min()
    }

    // Human: A missed deadline is played for you at once and to the end of your turn, so that nobody gets a second clock out of it. A bot and somebody who is away make one move at a time, with a pause before each.
    // Agent: CALLS Play::ring, Play::server_moves; at most a key, a card and a decision in one go; an engine failure ends the table as Broken.
    fn ring(&mut self, now: Instant) {
        if self.empty_at.is_some_and(|at| at <= now) {
            if self.is_playing() {
                let solo = self.room.solo();
                self.end_game(if solo {
                    &Ending::PutAway
                } else {
                    &Ending::NoResult
                });
            }
            self.end = Some(End::Deserted);
            return;
        }
        self.let_go(now);
        if !self.play.as_mut().is_some_and(|play| play.ring(now)) {
            return;
        }
        while let Some(play) = &mut self.play {
            match play.server_moves() {
                Ok(happened) => {
                    let goes_on = play.covered();
                    self.moved(&happened, None);
                    if !goes_on {
                        return;
                    }
                }
                Err(error) => {
                    self.break_off(&error);
                    return;
                }
            }
        }
    }

    /// Tells everybody what a move did, the one who made it with `ok` first. After the last move
    /// the home page follows, because the game to jump back into is gone from it.
    fn moved(&mut self, happened: &[Happening], by: Option<(&UserId, MessageId)>) {
        let over = self.play.as_ref().filter(|play| play.is_over());
        let ending = over.map(|play| Ending::Finished {
            counted: play.counted(),
        });
        if let Some(ending) = &ending {
            (self.hall.house().on_ending)(self.room.id(), ending);
        }
        if let Some((user, id)) = by {
            self.accept(user, id);
        }
        self.show(happened);
        if ending.is_some() {
            for line in self.lines.values() {
                line.send(&home(None));
            }
        }
    }

    /// The game stops before its end.
    fn end_game(&mut self, ending: &Ending) {
        (self.hall.house().on_ending)(self.room.id(), ending);
        self.play = None;
    }

    /// The engine has failed, so nobody can play on. Those who are connected are cut off, and find
    /// their way home when they connect again.
    fn break_off(&mut self, error: &dyn std::error::Error) {
        tracing::error!(table = %self.room.id().0, %error, "a game can't go on");
        if self.is_playing() {
            self.end_game(&Ending::NoResult);
        }
        self.end = Some(End::Broken);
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
