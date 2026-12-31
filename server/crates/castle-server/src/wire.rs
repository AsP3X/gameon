//! The messages of `docs/castle-protocol.md`. The page's TypeScript is generated from these types,
//! so a change here is a change of the contract.
//!
//! What a player is sent about a game is the engine's [`View`], made for one seat. Nothing in this
//! module adds to it what a seat may not know.

use castle_engine::{CardId, KeyUse, View, card};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;
use ts_rs::TS;

/// The protocol this server speaks.
pub const PROTOCOL: u32 = 3;

/// The number a client gives a frame, and that the reply names.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct MessageId(pub u64);

/// The id of a table.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct TableId(pub String);

/// The id of an account.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct UserId(pub String);

/// How well the bots play.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Level.ts")]
pub enum Level {
    /// May miss things.
    Easy,
    /// Takes the most points for now.
    Normal,
    /// Also looks at what the next player gets.
    Hard,
}

// ---------------------------------------------------------------- client

/// A frame from the page.
///
/// No frame carries a seat or a user id: the acting seat is the session's. Read one with
/// [`ClientFrame::parse`], which also checks the ranges.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all_fields = "camelCase")]
#[ts(
    tag = "t",
    rename_all_fields = "camelCase",
    export_to = "ClientFrame.ts"
)]
pub enum ClientFrame {
    /// The first frame.
    #[serde(rename = "hello")]
    Hello {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// The protocol the page speaks.
        protocol: u32,
    },
    /// Start a game against bots at once.
    #[serde(rename = "castle.solo")]
    Solo {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// 1 to 4.
        bots: u8,
        /// How well they play.
        level: Level,
        /// With the twelve extra cards. Off unless the page says so.
        #[serde(default)]
        extra: bool,
    },
    /// Open a table.
    #[serde(rename = "castle.open")]
    Open {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// 2 to 5.
        seats: u8,
        /// Listed for anyone, or by code only.
        open: bool,
        /// With the twelve extra cards. Off unless the page says so.
        #[serde(default)]
        extra: bool,
    },
    /// Sit down at the table with this code.
    #[serde(rename = "castle.join")]
    Join {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// The table's join code.
        code: String,
    },
    /// Ask for the open tables.
    #[serde(rename = "castle.tables")]
    Tables {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// Sit down at an open table.
    #[serde(rename = "castle.joinOpen")]
    JoinOpen {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// The open table's id.
        #[ts(type = "string")]
        table: TableId,
    },
    /// Leave the table.
    #[serde(rename = "castle.leave")]
    Leave {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// Say whether you are ready.
    #[serde(rename = "castle.ready")]
    Ready {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// Ready or not.
        ready: bool,
    },
    /// The host starts the game.
    #[serde(rename = "castle.start")]
    Start {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// The host seats a bot.
    #[serde(rename = "castle.addBot")]
    AddBot {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// The host removes a bot.
    #[serde(rename = "castle.removeBot")]
    RemoveBot {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// The bot's place in `lobby.members`.
        index: u8,
    },
    /// The host sets the level of every bot.
    #[serde(rename = "castle.bots")]
    Bots {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// The level.
        level: Level,
    },
    /// The host puts the twelve extra cards in or takes them out.
    #[serde(rename = "castle.extra")]
    Extra {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// In or out.
        extra: bool,
    },
    /// Play again, when the game is over.
    #[serde(rename = "castle.again")]
    Again {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// "I'm back."
    #[serde(rename = "castle.back")]
    Back {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
    },
    /// Spend a key.
    #[serde(rename = "castle.key")]
    Key {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
        /// What the key is spent on.
        #[serde(rename = "use")]
        #[ts(rename = "use")]
        key_use: KeyUse,
    },
    /// Take a card of the Messenger's row.
    #[serde(rename = "castle.take")]
    Take {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
        /// The card's id.
        card: CardId,
        /// The row of the spot, −2 to 2.
        row: i8,
        /// The column of the spot, −2 to 2.
        col: i8,
        /// Pay for it and place it face up, or place it face down.
        up: bool,
    },
    /// Decide the open choice.
    #[serde(rename = "castle.choose")]
    Choose {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
        /// The place of the option in `choice.options`, from 0.
        option: u8,
    },
    /// Use the padlock of a card with the key that lies on it.
    #[serde(rename = "castle.unlock")]
    Unlock {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
        /// The place of the card in your castle.
        at: u8,
        /// The place of the option in that padlock's `options`, from 0.
        option: u8,
    },
    /// End the turn without using a padlock.
    #[serde(rename = "castle.endTurn")]
    EndTurn {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
    },
    /// After the last turn: put gold you hold on your purses.
    #[serde(rename = "castle.stow")]
    Stow {
        /// The frame's number.
        #[ts(type = "number")]
        id: MessageId,
        /// `view.turn` as the player saw it.
        turn: u16,
        /// How much goes on each of your nine cards, by its place in your castle.
        #[ts(type = "number[]")]
        gold: [u8; 9],
    },
}

/// Why a text is not a frame the server takes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("{}", code.message())]
pub struct BadFrame {
    /// The frame's number, when it could be read.
    pub id: Option<MessageId>,
    /// [`ErrorCode::Validation`] or [`ErrorCode::ProtocolUnsupported`].
    pub code: ErrorCode,
}

impl ClientFrame {
    // Human: The one way a frame gets in. The version of a `hello` is looked at before its shape, so a newer page is told to reload and not that it sent nonsense.
    // Agent: READS untrusted text, its size already limited by the caller; unknown fields are ignored; RETURNS BadFrame with VALIDATION or PROTOCOL_UNSUPPORTED and the id when it is a whole number ≥ 0; never panics. Whether the move is allowed is not asked here.
    /// Reads a frame and checks its values.
    ///
    /// # Errors
    ///
    /// [`BadFrame`] when the text is not a JSON object, `t` is unknown, a field is missing, has the
    /// wrong type or is out of range, or a `hello` names a protocol other than [`PROTOCOL`].
    pub fn parse(text: &str) -> Result<Self, BadFrame> {
        let unread = BadFrame {
            id: None,
            code: ErrorCode::Validation,
        };
        let value: Value = serde_json::from_str(text).map_err(|_| unread)?;
        if !value.is_object() {
            return Err(unread);
        }
        let id = value.get("id").and_then(Value::as_u64).map(MessageId);
        let hello = value.get("t").and_then(Value::as_str) == Some("hello");
        let version = value.get("protocol").and_then(Value::as_u64);
        if hello && version.is_some_and(|version| version != u64::from(PROTOCOL)) {
            let code = ErrorCode::ProtocolUnsupported;
            return Err(BadFrame { id, code });
        }
        let bad = BadFrame { id, ..unread };
        let frame = Self::deserialize(&value).map_err(|_| bad)?;
        if frame.words_are_strings(&value) && frame.in_range() {
            Ok(frame)
        } else {
            Err(bad)
        }
    }

    /// serde also reads `{"easy": null}` as the word `easy`; on the wire a word is a string.
    fn words_are_strings(&self, value: &Value) -> bool {
        let field = match self {
            Self::Solo { .. } | Self::Bots { .. } => "level",
            Self::Key { .. } => "use",
            _ => return true,
        };
        value.get(field).is_some_and(Value::is_string)
    }

    /// The number the reply names.
    #[must_use]
    pub const fn id(&self) -> MessageId {
        match self {
            Self::Hello { id, .. }
            | Self::Solo { id, .. }
            | Self::Open { id, .. }
            | Self::Join { id, .. }
            | Self::Tables { id }
            | Self::JoinOpen { id, .. }
            | Self::Leave { id }
            | Self::Ready { id, .. }
            | Self::Start { id }
            | Self::AddBot { id }
            | Self::RemoveBot { id, .. }
            | Self::Bots { id, .. }
            | Self::Extra { id, .. }
            | Self::Again { id }
            | Self::Back { id }
            | Self::Key { id, .. }
            | Self::Take { id, .. }
            | Self::Choose { id, .. }
            | Self::Unlock { id, .. }
            | Self::EndTurn { id, .. }
            | Self::Stow { id, .. } => *id,
        }
    }

    /// The values a type alone does not bound. `option` is checked against the choice or the padlock by
    /// the rules, and so is `gold` against the purses.
    fn in_range(&self) -> bool {
        const SPOT: std::ops::RangeInclusive<i8> = -2..=2;
        match self {
            Self::Solo { bots, .. } => (1..=4).contains(bots),
            Self::Open { seats, .. } => (2..=5).contains(seats),
            Self::RemoveBot { index, .. } => *index <= 4,
            Self::Unlock { at, .. } => *at <= 8,
            Self::Take {
                card: id, row, col, ..
            } => card(*id).is_some() && SPOT.contains(row) && SPOT.contains(col),
            Self::Hello { .. }
            | Self::Join { .. }
            | Self::Tables { .. }
            | Self::JoinOpen { .. }
            | Self::Leave { .. }
            | Self::Ready { .. }
            | Self::Start { .. }
            | Self::AddBot { .. }
            | Self::Bots { .. }
            | Self::Extra { .. }
            | Self::Again { .. }
            | Self::Back { .. }
            | Self::Key { .. }
            | Self::Choose { .. }
            | Self::EndTurn { .. }
            | Self::Stow { .. } => true,
        }
    }
}

// ---------------------------------------------------------------- server

/// A frame to the page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "t", rename_all_fields = "camelCase")]
#[ts(
    tag = "t",
    rename_all_fields = "camelCase",
    export_to = "ServerFrame.ts"
)]
pub enum ServerFrame {
    /// A frame was accepted.
    #[serde(rename = "ok")]
    Ok {
        /// The frame it answers.
        #[ts(type = "number")]
        re: MessageId,
    },
    /// A frame was refused. Nothing changed.
    #[serde(rename = "err")]
    Err {
        /// The frame it answers.
        #[ts(type = "number")]
        re: MessageId,
        /// What the page branches on.
        code: ErrorCode,
        /// Safe to show.
        message: String,
    },
    /// Your record, and the game to jump back into.
    #[serde(rename = "castle.home")]
    Home {
        /// What the home page shows.
        home: Home,
    },
    /// The waiting room. `None`: you have no seat any more.
    #[serde(rename = "castle.lobby")]
    Lobby {
        /// The table, or `null`.
        lobby: Option<Lobby>,
    },
    /// The open tables, only to the player who asked.
    #[serde(rename = "castle.tables")]
    Tables {
        /// Those still waiting, oldest first.
        tables: Vec<OpenTable>,
    },
    /// The game as this seat sees it.
    #[serde(rename = "castle.view")]
    View {
        /// The engine's view for the seat the frame goes to.
        view: Box<View>,
        /// Who sits there, and the clock.
        table: TableInfo,
    },
    /// Another connection of this account now holds the seat.
    #[serde(rename = "castle.superseded")]
    Superseded,
}

/// Why a frame was refused. The page branches on this, never on the message.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
#[ts(rename_all = "SCREAMING_SNAKE_CASE", export_to = "ErrorCode.ts")]
pub enum ErrorCode {
    /// The page is too old or too new for this server.
    ProtocolUnsupported,
    /// There is no valid session.
    Unauthenticated,
    /// This connection is not allowed to do that.
    Forbidden,
    /// Too many frames in a short time.
    RateLimited,
    /// An unknown `t`, or a field of the wrong shape or out of range.
    Validation,
    /// You already have a seat.
    AlreadySeated,
    /// No such table.
    NotFound,
    /// The table is full or already dealt.
    LobbyFull,
    /// You are not at a table.
    NotSeated,
    /// The game has started, and this is only possible before that. Also `castle.again` before the
    /// end.
    GameRunning,
    /// Only the host may do that.
    NotHost,
    /// A seat is empty or not ready.
    NotReady,
    /// A move before the game has started.
    NotStarted,
    /// Another seat is to move.
    NotYourTurn,
    /// The move names a turn that is not the current one.
    Stale,
    /// The rules don't allow it now.
    IllegalMove,
    /// The server failed.
    Internal,
}

impl ErrorCode {
    /// Every code, in the order of the contract's table.
    pub const ALL: [Self; 17] = [
        Self::ProtocolUnsupported,
        Self::Unauthenticated,
        Self::Forbidden,
        Self::RateLimited,
        Self::Validation,
        Self::AlreadySeated,
        Self::NotFound,
        Self::LobbyFull,
        Self::NotSeated,
        Self::GameRunning,
        Self::NotHost,
        Self::NotReady,
        Self::NotStarted,
        Self::NotYourTurn,
        Self::Stale,
        Self::IllegalMove,
        Self::Internal,
    ];

    /// The sentence for the player. It says nothing hidden. A refused move may say more, with the
    /// engine's own [`castle_engine::Rejection::message`].
    #[must_use]
    pub const fn message(self) -> &'static str {
        match self {
            Self::ProtocolUnsupported => "Reload to update.",
            Self::Unauthenticated => "Sign in to play.",
            Self::Forbidden => "That isn't allowed from here.",
            Self::RateLimited => "Too many messages. Wait a moment.",
            Self::Validation => "That message wasn't understood.",
            Self::AlreadySeated => "You already have a seat.",
            Self::NotFound => "That table is gone.",
            Self::LobbyFull => "That table is full.",
            Self::NotSeated => "You are not at a table.",
            Self::GameRunning => "The game is running.",
            Self::NotHost => "Only the host can do that.",
            Self::NotReady => "Not everyone is ready.",
            Self::NotStarted => "The game hasn't started.",
            Self::NotYourTurn => "It isn't your turn.",
            Self::Stale => "That turn has passed.",
            Self::IllegalMove => "That isn't possible right now.",
            Self::Internal => "Something went wrong.",
        }
    }
}

// ---------------------------------------------------------------- home, lobby and tables

/// What the home page shows of you.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Home.ts")]
pub struct Home {
    /// Your finished games. `None` until there is one.
    #[ts(inline)]
    pub record: Option<Record>,
    /// The game to jump back into.
    #[ts(inline)]
    pub running: Option<Running>,
}

/// Your finished games.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Record {
    /// Games finished.
    pub games: u32,
    /// Games won, a shared first place included.
    pub wins: u32,
    /// Your highest castle in points.
    pub best: i32,
}

/// A game you can jump back into.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Running {
    /// A game against bots that only you sit at.
    pub solo: bool,
    /// Your turn in that game, 1 to 9. Not the count of `view.turn`.
    pub turn: u8,
    /// How many seats are bots.
    pub bots: u8,
    /// How many are people, you included.
    pub people: u8,
}

/// A table that is waiting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "Lobby.ts")]
pub struct Lobby {
    /// The table.
    #[ts(type = "string")]
    pub id: TableId,
    /// What others type to join.
    pub code: String,
    /// The host's user id.
    #[ts(type = "string")]
    pub host: UserId,
    /// Seats the table will deal, 2 to 5.
    pub seats: u8,
    /// Listed for anyone.
    pub open: bool,
    /// The level of every bot here.
    pub level: Level,
    /// The game will be dealt with the twelve extra cards.
    pub extra: bool,
    /// Who has sat down.
    #[ts(inline)]
    pub members: Vec<Member>,
}

/// Somebody at a waiting table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Member {
    /// Their user id.
    #[ts(type = "string")]
    pub user: UserId,
    /// Their name. Another player typed it: hostile input.
    pub name: String,
    /// Ready to start.
    pub ready: bool,
    /// Played by the server.
    pub bot: bool,
}

/// A table on the list of open ones. It has no join code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "OpenTable.ts")]
pub struct OpenTable {
    /// What `castle.joinOpen` takes.
    #[ts(type = "string")]
    pub id: TableId,
    /// The host's name.
    pub host_name: String,
    /// The seats it has.
    pub seats: u8,
    /// How many are taken.
    pub seated: u8,
    /// The game will be dealt with the twelve extra cards.
    pub extra: bool,
}

// ---------------------------------------------------------------- the table of a game

/// What goes with a view: who sits at the table, and the clock.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "TableInfo.ts")]
pub struct TableInfo {
    /// The table.
    #[ts(type = "string")]
    pub id: TableId,
    /// The join code. `None` for a solo game.
    pub code: Option<String>,
    /// A game against bots that only you sit at.
    pub solo: bool,
    /// One for each seat.
    #[ts(inline)]
    pub players: Vec<Player>,
    /// The clock that is running, if one is.
    #[ts(inline)]
    pub deadline: Option<Deadline>,
}

/// Who holds a seat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Player {
    /// Their name. Another player typed it: hostile input.
    pub name: String,
    /// Played by the server.
    pub bot: bool,
    /// Away: the server moves for them.
    pub away: bool,
}

/// A running clock. The server keeps it; the page only shows it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase")]
pub struct Deadline {
    /// When it runs out, server time in milliseconds.
    pub at: u64,
    /// Server time when the frame was sent.
    pub now: u64,
    /// The full length, for the ring.
    pub length_ms: u32,
}
