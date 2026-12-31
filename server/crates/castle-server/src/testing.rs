//! What the tests of the tables and of the sockets share: tables set up by hand, players who need
//! no luck, and a visitor without a socket.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use castle_engine::stage::{self, Row, Setup};
use castle_engine::{
    CardId, CardInfo, Castle, Deck, Game, Intent, Outcome, Phase, Player, Rng, Spot, Step, View,
    cards, extra_cards,
};
use tokio::time::sleep;

use crate::hall::{Hall, House, User};
use crate::line::{Line, Out, Outbox};
use crate::socket::{Visitor, answer};
use crate::table::Ending;
use crate::wire::{ClientFrame, Home, Lobby, MessageId, PROTOCOL, ServerFrame, TableInfo, UserId};

// ---------------------------------------------------------------- time

/// Enough for everything that needs no time to happen.
pub(crate) const MOMENT: Duration = Duration::from_millis(5);

pub(crate) fn secs(seconds: u64) -> Duration {
    Duration::from_secs(seconds)
}

/// Not quite this long.
pub(crate) const fn just_before(wait: Duration) -> Duration {
    wait.saturating_sub(MOMENT)
}

// ---------------------------------------------------------------- games

/// Village cards that ask whoever places them for a decision.
pub(crate) const ASKING: &str = "executioner barbarian bombardier militiaman blacksmith";

/// The card with this slug.
pub(crate) fn id(slug: &str) -> CardId {
    let found = all().find(|card| card.slug == slug);
    found.unwrap_or_else(|| panic!("no card {slug}")).id
}

fn all() -> impl Iterator<Item = &'static CardInfo> {
    cards().iter().chain(extra_cards())
}

/// The cards that lie below the named ones in this deck. The extra cards are in the game when one of
/// them is named in either row.
fn rest(rows: [&str; 2], deck: Deck) -> Vec<CardId> {
    let named = rows.into_iter().flat_map(str::split_whitespace).map(id);
    let named: Vec<CardId> = named.collect();
    let is_extra = |id: &CardId| extra_cards().iter().any(|card| card.id == *id);
    let extra = named.iter().any(is_extra);
    let rest = all().filter(|card| card.deck == deck && (extra || !is_extra(&card.id)));
    let rest = rest.map(|card| card.id);
    rest.filter(|id| !named.contains(id)).collect()
}

/// The first turn of a game in which nobody has anything yet and seat 0 begins. The first three of
/// these cards lie in each row, any more come next from its deck, and then the others.
pub(crate) fn staged(seats: u8, castle: &str, village: &str, messenger: Deck) -> Game {
    let row = |named: &str, deck: Deck| {
        let mut open: Vec<CardId> = named.split_whitespace().map(id).collect();
        let rest = rest([castle, village], deck);
        let mut deck = open.split_off(3);
        deck.extend(rest);
        Row {
            deck,
            cards: open,
            discard: Vec::new(),
        }
    };
    let player = Player {
        gold: 15,
        keys: 2,
        castle: Castle::default(),
        paid: 0,
    };
    stage::game(Setup {
        players: vec![player; usize::from(seats)],
        castle: row(castle, Deck::Castle),
        village: row(village, Deck::Village),
        messenger,
        active: 0,
        turn: 0,
    })
    .expect("a game that can be")
}

/// The same game with the first step of its record. With the Messenger at the Village row, where every
/// real game begins, the step leads to this game.
pub(crate) fn laid_out(seats: u8, castle: &str, village: &str, messenger: Deck) -> (Game, Step) {
    let whole = |named: &str, deck: Deck| {
        let mut ids: Vec<CardId> = named.split_whitespace().map(id).collect();
        ids.extend(rest([castle, village], deck));
        ids
    };
    let step = Step::Deal {
        seats,
        first: 0,
        castle: whole(castle, Deck::Castle),
        village: whole(village, Deck::Village),
    };
    (staged(seats, castle, village, messenger), step)
}

/// For choices that must not depend on luck.
pub(crate) struct NoDice;

impl Rng for NoDice {
    fn next_u32(&mut self) -> u32 {
        panic!("only an easy bot is careless");
    }
}

fn first_spot(spots: &[Outcome]) -> Spot {
    let Outcome { row, col, .. } = *spots.first().expect("an open spot");
    Spot { row, col }
}

/// The first card in reach, face down: always allowed, asks nothing, and the turn passes, at the
/// latest with the next of these. After the last turn all gold is kept.
pub(crate) fn face_down(view: &View) -> Intent {
    if view.phase == Phase::Padlock {
        return Intent::EndTurn;
    }
    if view.leftover.is_some() {
        return Intent::Stow { gold: [0; 9] };
    }
    let row = match view.messenger {
        Deck::Castle => &view.rows.castle,
        Deck::Village => &view.rows.village,
    };
    let spot = first_spot(&view.mine.down);
    let card = *row.cards.first().expect("a card in reach");
    Intent::Take {
        card,
        spot,
        up: false,
    }
}

/// What a player could do who uses the first padlock they can, takes the first card they can pay, and
/// the first option.
pub(crate) fn first_thing(view: &View) -> Intent {
    if let Some(padlock) = view.padlocks.first() {
        return Intent::Unlock {
            at: padlock.at,
            option: 0,
        };
    }
    if view.choice.is_some() {
        return Intent::Choose { option: 0 };
    }
    let mut offers = view.mine.offers.iter();
    let Some(offer) = offers.find(|offer| offer.reach && offer.payable) else {
        return face_down(view);
    };
    Intent::Take {
        card: offer.card,
        spot: first_spot(&offer.spots),
        up: true,
    }
}

/// The frame a page sends for this move.
pub(crate) fn frame(id: MessageId, turn: u16, intent: Intent) -> ClientFrame {
    match intent {
        Intent::Key { kind } => ClientFrame::Key {
            id,
            turn,
            key_use: kind,
        },
        Intent::Take { card, spot, up } => ClientFrame::Take {
            id,
            turn,
            card,
            row: spot.row,
            col: spot.col,
            up,
        },
        Intent::Choose { option } => ClientFrame::Choose { id, turn, option },
        Intent::Stow { gold } => ClientFrame::Stow { id, turn, gold },
        Intent::Unlock { at, option } => ClientFrame::Unlock {
            id,
            turn,
            at,
            option,
        },
        Intent::EndTurn => ClientFrame::EndTurn { id, turn },
    }
}

// ---------------------------------------------------------------- the log

/// Everything that is logged on this thread, as text.
#[derive(Clone, Default)]
pub(crate) struct Logged(Arc<Mutex<Vec<u8>>>);

impl Logged {
    pub(crate) fn text(&self) -> String {
        String::from_utf8(self.0.lock().expect("lock").clone()).expect("text")
    }
}

impl std::io::Write for Logged {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().expect("lock").write(bytes)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Reads the log of this thread until the second value is dropped.
pub(crate) fn listen_in() -> (
    Logged,
    (tracing::subscriber::DefaultGuard, tracing::Dispatch),
) {
    let logged = Logged::default();
    let writer = logged.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_max_level(tracing::Level::TRACE)
        .with_ansi(false)
        .with_writer(move || writer.clone())
        .finish();
    // As long as there is only one subscriber, the first thread that comes to a log statement decides
    // for good whether anybody listens to it, and the other tests have none. With two, both are asked.
    let second = tracing::Dispatch::new(tracing_subscriber::fmt().finish());
    let guard = tracing::subscriber::set_default(subscriber);
    (logged, (guard, second))
}

// ---------------------------------------------------------------- a house for tests

/// The games that ended, in order.
pub(crate) type Endings = Arc<Mutex<Vec<Ending>>>;

/// Keeps every ending of this house.
pub(crate) fn keep_endings(house: &mut House) -> Endings {
    let endings = Endings::default();
    let kept = Arc::clone(&endings);
    house.on_ending = Box::new(move |_, ending| kept.lock().expect("lock").push(ending.clone()));
    endings
}

/// Somebody at the door, with a line that ends here instead of at a socket.
pub(crate) struct Guest {
    pub(crate) visitor: Visitor,
    pub(crate) hall: Arc<Hall>,
    /// The code this connection was closed with.
    pub(crate) closed: Option<u16>,
    outbox: Outbox,
    next: u64,
}

impl Guest {
    /// Connects and says nothing yet.
    pub(crate) fn new(hall: &Arc<Hall>, name: &str) -> Self {
        let (line, outbox) = Line::new();
        let user = User {
            id: UserId(name.to_lowercase()),
            name: name.to_owned(),
        };
        Self {
            visitor: Visitor::new(user, line),
            hall: Arc::clone(hall),
            closed: None,
            outbox,
            next: 0,
        }
    }

    /// Connects and says hello.
    pub(crate) async fn arrive(hall: &Arc<Hall>, name: &str) -> (Self, Vec<ServerFrame>) {
        let mut guest = Self::new(hall, name);
        let heard = guest.hello().await;
        (guest, heard)
    }

    pub(crate) async fn hello(&mut self) -> Vec<ServerFrame> {
        self.say(|id| ClientFrame::Hello {
            id,
            protocol: PROTOCOL,
        })
        .await
    }

    /// Sends a frame. What has been heard since the last time comes back, its answer included.
    pub(crate) async fn say(
        &mut self,
        frame: impl FnOnce(MessageId) -> ClientFrame,
    ) -> Vec<ServerFrame> {
        self.send(frame).await;
        self.heard()
    }

    /// Sends a frame and leaves its answer on the line.
    async fn send(&mut self, frame: impl FnOnce(MessageId) -> ClientFrame) {
        self.next += 1;
        answer(&self.hall, &mut self.visitor, frame(MessageId(self.next))).await;
    }

    /// Makes a move and hears what comes of it.
    pub(crate) async fn play(&mut self, turn: u16, intent: Intent) -> Vec<ServerFrame> {
        self.say(|id| frame(id, turn, intent)).await
    }

    /// Makes a move and leaves the answer on the line, where everybody else's views are too.
    pub(crate) async fn just_play(&mut self, turn: u16, intent: Intent) {
        self.send(|id| frame(id, turn, intent)).await;
    }

    /// Everything that has arrived since the last time.
    pub(crate) fn heard(&mut self) -> Vec<ServerFrame> {
        let mut frames = Vec::new();
        while let Some(out) = self.outbox.try_next() {
            match out {
                Out::Text(text) => {
                    frames.push(serde_json::from_str(&text).expect("a server frame"));
                }
                Out::Close(code) => self.closed = Some(code),
            }
        }
        frames
    }

    /// The table has given this connection up.
    pub(crate) fn is_cut(&self) -> bool {
        self.outbox.is_cut()
    }

    /// The connection is gone.
    pub(crate) fn drop_line(&self) {
        self.hall.hang_up(&self.visitor.user.id, &self.visitor.line);
    }
}

// ---------------------------------------------------------------- people at a table

/// These people sit at one online table, the first one is the host, and the game has begun.
/// Everything they have heard so far is taken off their lines.
pub(crate) async fn playing(hall: &Arc<Hall>, names: &[&str]) -> Vec<Guest> {
    let mut guests = waiting(hall, names).await;
    start(&mut guests).await;
    guests
}

/// All of them are ready, and the first one, the host, starts the game.
pub(crate) async fn start(guests: &mut [Guest]) {
    for guest in &mut *guests {
        guest.say(|id| ClientFrame::Ready { id, ready: true }).await;
    }
    let started = guests[0].say(|id| ClientFrame::Start { id }).await;
    assert!(kinds(&started).ends_with(&["ok", "view"]), "{started:?}");
    clear(guests);
}

/// These people sit in one waiting room with a seat for each, the first one is the host.
pub(crate) async fn waiting(hall: &Arc<Hall>, names: &[&str]) -> Vec<Guest> {
    waiting_with(hall, names, 0).await
}

/// The same with this many bots behind them.
pub(crate) async fn waiting_with(hall: &Arc<Hall>, names: &[&str], bots: usize) -> Vec<Guest> {
    let seats = u8::try_from((names.len() + bots).max(2)).expect("small");
    let (mut host, _) = Guest::arrive(hall, names[0]).await;
    let opened = host
        .say(|id| ClientFrame::Open {
            id,
            seats,
            open: true,
            extra: false,
        })
        .await;
    let code = last_lobby(&opened).code;
    let mut guests = vec![host];
    for name in &names[1..] {
        let (mut guest, _) = Guest::arrive(hall, name).await;
        let code = code.clone();
        let joined = guest.say(|id| ClientFrame::Join { id, code }).await;
        assert_eq!(kinds(&joined), ["ok", "lobby"]);
        guests.push(guest);
    }
    for _ in 0..bots {
        guests[0].say(|id| ClientFrame::AddBot { id }).await;
    }
    guests
}

pub(crate) fn clear(guests: &mut [Guest]) {
    for guest in guests {
        guest.heard();
    }
}

/// What this guest sees now, without changing anything: the answer to another `hello`.
pub(crate) async fn look(guest: &mut Guest) -> (View, TableInfo) {
    last_view(&guest.hello().await)
}

pub(crate) fn away(table: &TableInfo) -> Vec<bool> {
    table.players.iter().map(|player| player.away).collect()
}

/// How long the running clock still has, and its full length, in milliseconds.
pub(crate) fn clock(table: &TableInfo) -> Option<(u64, u32)> {
    let deadline = table.deadline?;
    Some((deadline.at - deadline.now, deadline.length_ms))
}

/// Anna misses her first two turns, Ben plays his. It is Anna's third turn, and she is away.
pub(crate) async fn anna_goes_away(guests: &mut [Guest]) {
    for turn in [0, 2] {
        sleep(secs(60) + MOMENT).await;
        let (view, table) = last_view(&guests[1].heard());
        assert_eq!(view.turn, turn + 1);
        assert_eq!(away(&table), [turn == 2, false], "after turn {turn}");
        let intent = face_down(&view);
        let heard = guests[1].play(turn + 1, intent).await;
        assert_eq!(refusals(&heard), []);
    }
    clear(guests);
}

// ---------------------------------------------------------------- what was heard

/// The views among these frames.
pub(crate) fn views(frames: &[ServerFrame]) -> Vec<(&View, &TableInfo)> {
    let views = frames.iter().filter_map(|frame| match frame {
        ServerFrame::View { view, table } => Some((&**view, table)),
        _ => None,
    });
    views.collect()
}

/// The last view among these frames.
pub(crate) fn last_view(frames: &[ServerFrame]) -> (View, TableInfo) {
    let views = views(frames);
    let (view, table) = views
        .last()
        .unwrap_or_else(|| panic!("no view: {frames:?}"));
    ((*view).clone(), (*table).clone())
}

/// The last waiting room among these frames.
pub(crate) fn last_lobby(frames: &[ServerFrame]) -> Lobby {
    let mut lobbies = frames.iter().rev().filter_map(|frame| match frame {
        ServerFrame::Lobby { lobby } => lobby.clone(),
        _ => None,
    });
    lobbies
        .next()
        .unwrap_or_else(|| panic!("no lobby: {frames:?}"))
}

/// The codes of the refusals among these frames.
pub(crate) fn refusals(frames: &[ServerFrame]) -> Vec<crate::wire::ErrorCode> {
    let codes = frames.iter().filter_map(|frame| match frame {
        ServerFrame::Err { code, .. } => Some(*code),
        _ => None,
    });
    codes.collect()
}

/// The kinds of frames in order, to compare the order of replies.
pub(crate) fn kinds(frames: &[ServerFrame]) -> Vec<&'static str> {
    let kinds = frames.iter().map(|frame| match frame {
        ServerFrame::Ok { .. } => "ok",
        ServerFrame::Err { .. } => "err",
        ServerFrame::Home { .. } => "home",
        ServerFrame::Lobby { lobby: Some(_) } => "lobby",
        ServerFrame::Lobby { lobby: None } => "no lobby",
        ServerFrame::Tables { .. } => "tables",
        ServerFrame::View { .. } => "view",
        ServerFrame::Superseded => "superseded",
    });
    kinds.collect()
}

/// The last home among these frames.
pub(crate) fn last_home(frames: &[ServerFrame]) -> Home {
    let mut homes = frames.iter().rev().filter_map(|frame| match frame {
        ServerFrame::Home { home } => Some(home.clone()),
        _ => None,
    });
    homes
        .next()
        .unwrap_or_else(|| panic!("no home: {frames:?}"))
}
