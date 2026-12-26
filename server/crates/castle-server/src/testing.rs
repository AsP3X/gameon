//! What the tests of the tables and of the sockets share: tables set up by hand, players who need
//! no luck, and a visitor without a socket.

use std::sync::{Arc, Mutex};

use castle_engine::stage::{self, Row, Setup};
use castle_engine::{CardId, Castle, Deck, Game, Intent, Outcome, Player, Rng, Spot, View, cards};

use crate::hall::{Hall, House, User};
use crate::line::{Line, Out, Outbox};
use crate::socket::{Visitor, answer};
use crate::table::Ending;
use crate::wire::{ClientFrame, Home, Lobby, MessageId, ServerFrame, TableInfo, UserId};

// ---------------------------------------------------------------- games

/// The card with this slug.
pub(crate) fn id(slug: &str) -> CardId {
    let found = cards().iter().find(|card| card.slug == slug);
    found.unwrap_or_else(|| panic!("no card {slug}")).id
}

/// The first turn of a game in which nobody has anything yet and seat 0 begins. The first three of
/// these cards lie in each row, any more come next from its deck, and then the others.
pub(crate) fn staged(seats: u8, castle: &str, village: &str, messenger: Deck) -> Game {
    let row = |named: &str, deck: Deck| {
        let mut open: Vec<CardId> = named.split_whitespace().map(id).collect();
        let rest = cards().iter().filter(|card| card.deck == deck);
        let rest: Vec<CardId> = rest
            .map(|card| card.id)
            .filter(|id| !open.contains(id))
            .collect();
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

/// The first card in reach, face down: always allowed, asks nothing, and the turn passes.
pub(crate) fn face_down(view: &View) -> Intent {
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

/// What a player could do who takes the first card they can pay, and the first option.
pub(crate) fn first_thing(view: &View) -> Intent {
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
    }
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
        self.say(|id| ClientFrame::Hello { id, protocol: 1 }).await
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
