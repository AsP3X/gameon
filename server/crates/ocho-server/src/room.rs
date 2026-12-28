//! Lobbies and the one table each lobby plays.
//!
//! A frame is sent while the room is locked. Sending only queues it for that socket's task, so
//! nobody waits for a slow page, and everybody gets the frames in the order things happened.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use ocho_engine::{BotLevel, Color, Game, Intent, PlayerView, Rng, StepError};
use rand::Rng as _;
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, mpsc};
use tokio::time::Instant;

use crate::table::{Change, Refused, Sitting, Standing, Table};

/// A signed-in player.
#[derive(Debug, Clone)]
pub struct User {
    /// Account id.
    pub id: String,
    /// Display name.
    pub name: String,
}

/// The process-wide Ocho room.
#[derive(Default)]
pub struct Room {
    inner: Mutex<Inner>,
}

struct Socket {
    tx: mpsc::UnboundedSender<String>,
    generation: u64,
}

#[derive(Default)]
struct Inner {
    sockets: HashMap<String, Socket>,
    next_socket: u64,
    /// Next [`Lobby::opened`], so the public list can be oldest first.
    next_opened: u64,
    lobbies: HashMap<String, Lobby>,
    codes: HashMap<String, String>,
    seated: HashMap<String, String>,
    /// Who lost a seat, and when. They are told at their next `hello`.
    lost: HashMap<String, Instant>,
}

struct Lobby {
    id: String,
    code: String,
    host: String,
    players: u8,
    teams: bool,
    first_to_500: bool,
    /// Listed for anyone looking for a game. A friends table is false.
    open: bool,
    /// When the table was opened. The public list sorts by this, oldest first.
    opened: u64,
    /// The level of every bot. `None` is a table without bots: nobody plays for a player who is gone.
    bots: Option<BotLevel>,
    members: Vec<Member>,
    table: Option<Table>,
    /// When the table is woken next. A task is already waiting for that moment.
    woken: Option<Instant>,
}

struct Member {
    user: String,
    name: String,
    ready: bool,
    bot: Option<BotLevel>,
}

/// How long somebody who lost a seat may stay away and is still told.
const REMEMBER_LOST: Duration = Duration::from_hours(24);

struct OsRng;

impl Rng for OsRng {
    fn next_u32(&mut self) -> u32 {
        rand::random()
    }
}

/// A frame from the browser.
#[derive(Debug, Deserialize)]
#[serde(tag = "t", rename_all_fields = "camelCase")]
pub enum ClientMsg {
    /// First frame.
    #[serde(rename = "hello")]
    Hello {
        /// Correlation id.
        id: u64,
    },
    /// Open a table. `open` lists it. Absent means a friends table.
    #[serde(rename = "ocho.create")]
    Create {
        /// Correlation id.
        id: u64,
        /// Seats, 2 to 8. Teams requires 4.
        players: u8,
        /// 2v2. Only legal when `players` is 4.
        teams: bool,
        /// `one` or `to500`.
        #[serde(rename = "match")]
        match_kind: MatchKind,
        /// Fill every seat but the host with a bot of this level. Absent means people fill the seats.
        #[serde(default)]
        bots: Option<BotLevel>,
        /// List the table for anyone looking for a game. Absent means private.
        #[serde(default)]
        open: bool,
    },
    /// Join with a code.
    #[serde(rename = "ocho.join")]
    Join {
        /// Correlation id.
        id: u64,
        /// Six-character code.
        code: String,
    },
    /// The waiting public tables.
    #[serde(rename = "ocho.tables")]
    Tables {
        /// Correlation id.
        id: u64,
    },
    /// Sit at a public table by its lobby id. A private id is not a table.
    #[serde(rename = "ocho.joinOpen")]
    JoinOpen {
        /// Correlation id.
        id: u64,
        /// Lobby id from `ocho.tables`. Not a join code.
        lobby: String,
    },
    /// Leave the lobby or the table.
    #[serde(rename = "ocho.leave")]
    Leave {
        /// Correlation id.
        id: u64,
    },
    /// Ready or unready.
    #[serde(rename = "ocho.ready")]
    Ready {
        /// Correlation id.
        id: u64,
        /// Whether this player is ready.
        ready: bool,
    },
    /// Host deals. Every member is ready and the table is full.
    #[serde(rename = "ocho.start")]
    Start {
        /// Correlation id.
        id: u64,
    },
    /// Host seats one bot in the next open seat. Its level is the table's.
    #[serde(rename = "ocho.addBot")]
    AddBot {
        /// Correlation id.
        id: u64,
    },
    /// Host removes the bot at this index in `members`.
    #[serde(rename = "ocho.removeBot")]
    RemoveBot {
        /// Correlation id.
        id: u64,
        /// Index in the member list.
        index: u32,
    },
    /// Host sets the skill of every bot at the table, or a table without bots.
    #[serde(rename = "ocho.bots")]
    SetBots {
        /// Correlation id.
        id: u64,
        /// `easy`, `normal`, or `hard`. `null` is a table without bots.
        bots: Option<BotLevel>,
    },
    /// Play a card. `color` is required for a wild.
    #[serde(rename = "ocho.play")]
    Play {
        /// Correlation id.
        id: u64,
        /// Card id.
        card: u16,
        /// Colour a wild names.
        color: Option<Color>,
    },
    /// Draw one, or take the open stack.
    #[serde(rename = "ocho.draw")]
    Draw {
        /// Correlation id.
        id: u64,
    },
    /// Decline the card just drawn.
    #[serde(rename = "ocho.keep")]
    Keep {
        /// Correlation id.
        id: u64,
    },
    /// Name the colour of an opening wild.
    #[serde(rename = "ocho.color")]
    Opening {
        /// Correlation id.
        id: u64,
        /// The colour.
        color: Color,
    },
    /// Deal the next hand.
    #[serde(rename = "ocho.next")]
    Next {
        /// Correlation id.
        id: u64,
    },
    /// The page asks whether the server is still there. The answer is `ok`, and nothing changes.
    #[serde(rename = "ping")]
    Ping {
        /// Correlation id.
        id: u64,
    },
    /// Somebody who was away is here again.
    #[serde(rename = "ocho.back")]
    Back {
        /// Correlation id.
        id: u64,
    },
}

/// `one` or `to500`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum MatchKind {
    /// The match is a single hand.
    One,
    /// First to 500.
    To500,
}

/// A frame to the browser.
#[derive(Debug, Serialize)]
#[serde(tag = "t", rename_all_fields = "camelCase")]
pub enum ServerMsg {
    /// The command was accepted.
    #[serde(rename = "ok")]
    Ok {
        /// Correlation id.
        re: u64,
    },
    /// The command was refused.
    #[serde(rename = "err")]
    Err {
        /// Correlation id.
        re: u64,
        /// Stable code.
        code: &'static str,
        /// A short sentence.
        message: &'static str,
    },
    /// Lobby membership.
    #[serde(rename = "ocho.lobby")]
    Lobby {
        /// The lobby.
        lobby: LobbyView,
    },
    /// Who is at the table, and whom it waits for.
    #[serde(rename = "ocho.seats")]
    Seats(Standing),
    /// The player missed two turns in a row without a connection. The seat is not theirs any more.
    #[serde(rename = "ocho.lost")]
    Lost,
    /// This seat's table.
    #[serde(rename = "ocho.view")]
    View {
        /// The per-seat view.
        view: PlayerView,
    },
    /// Waiting public tables, for the player who asked.
    #[serde(rename = "ocho.tables")]
    Tables {
        /// Oldest first. No join code, and no private table.
        tables: Vec<OpenTable>,
    },
}

/// One waiting public table. The join code is not here.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTable {
    /// Lobby id. `ocho.joinOpen` sits here.
    pub id: String,
    /// The host's display name.
    pub host_name: String,
    /// Seats the table will deal.
    pub players: u8,
    /// Who has sat down, people and bots.
    pub seated: u8,
    /// 2v2.
    pub teams: bool,
    /// `one` or `to500`.
    #[serde(rename = "match")]
    pub match_kind: MatchKind,
}

/// What every member of a lobby can see.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LobbyView {
    /// Lobby id.
    pub id: String,
    /// Join code.
    pub code: String,
    /// Host account id.
    pub host: String,
    /// Seats the table will deal.
    pub players: u8,
    /// 2v2.
    pub teams: bool,
    /// First to 500 when true. One hand when false.
    pub first_to_500: bool,
    /// The bots' level. Absent at a table without bots.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bots: Option<BotLevel>,
    /// Who has sat down.
    pub members: Vec<MemberView>,
    /// True once the first hand is dealt.
    pub started: bool,
}

/// One member.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberView {
    /// Account id.
    pub user: String,
    /// Display name.
    pub name: String,
    /// Ready for the deal.
    pub ready: bool,
    /// This seat is a bot. A friends table sends false.
    pub bot: bool,
}

impl ServerMsg {
    /// A refused command.
    #[must_use]
    pub const fn err(re: u64, code: &'static str, message: &'static str) -> Self {
        Self::Err { re, code, message }
    }
}

impl Room {
    /// An empty room.
    #[must_use]
    pub fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    /// Remember where to push frames for `user`. A newer socket replaces an older one.
    pub async fn attach(&self, user: String, tx: mpsc::UnboundedSender<String>) -> u64 {
        let mut inner = self.inner.lock().await;
        inner.next_socket = inner.next_socket.saturating_add(1);
        let generation = inner.next_socket;
        inner.sockets.insert(user, Socket { tx, generation });
        generation
    }

    /// Forget the socket, but only if it is still the current one. The others at the table are told
    /// that the player is offline.
    pub async fn detach(self: &Arc<Self>, user: &str, generation: u64) {
        let mut inner = self.inner.lock().await;
        if !detach_socket(&mut inner, user, generation) {
            return;
        }
        let now = Instant::now();
        let Some(at) = inner.seated.get(user).cloned() else {
            return;
        };
        let change =
            table_of(&mut inner, &at).map_or(Change::Nothing, |table| table.disconnect(user, now));
        publish(&inner, &at, change, None, now);
        self.schedule(&mut inner, &at);
    }

    #[cfg(test)]
    pub async fn is_connected(&self, user: &str) -> bool {
        self.inner.lock().await.sockets.contains_key(user)
    }

    /// Drop lobbies whose members are all disconnected and that have not dealt.
    pub async fn sweep(&self) {
        let mut inner = self.inner.lock().await;
        inner.lost.retain(|_, at| at.elapsed() < REMEMBER_LOST);
        let gone: Vec<String> = inner
            .lobbies
            .iter()
            .filter(|(_, lobby)| lobby.table.is_none())
            .filter(|(_, lobby)| {
                lobby
                    .members
                    .iter()
                    .all(|member| !inner.sockets.contains_key(&member.user))
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in gone {
            if let Some(lobby) = inner.lobbies.remove(&id) {
                inner.codes.remove(&lobby.code);
                for member in lobby.members {
                    inner.seated.remove(&member.user);
                }
            }
        }
    }

    /// Handle one command. The seat is `user`, never a field of the message.
    pub async fn handle(self: &Arc<Self>, user: &User, msg: ClientMsg) {
        let mut inner = self.inner.lock().await;
        let now = Instant::now();
        let step = match dispatch(&mut inner, user, msg, now) {
            Ok(step) => step,
            Err((re, code, message)) => {
                send(&inner, &user.id, &ServerMsg::err(re, code, message));
                return;
            }
        };
        if let Some(tables) = step.tables {
            send(&inner, &user.id, &ServerMsg::Tables { tables });
        }
        send(&inner, &user.id, &ServerMsg::Ok { re: step.re });
        if step.lost {
            send(&inner, &user.id, &ServerMsg::Lost);
        }
        if let Some(lobby) = step.lobby {
            push_lobby(&inner, lobby);
        }
        if let Some(at) = step.at {
            let asker = step.everything.then_some(user.id.as_str());
            publish(&inner, &at, step.change, asker, now);
            self.schedule(&mut inner, &at);
        }
    }

    /// Wakes the table of this lobby when it is due, once for every moment it is due at.
    fn schedule(self: &Arc<Self>, inner: &mut Inner, at: &str) {
        // Human: One small task sleeps until the table has something to do. A move in the meantime gives the table a new moment and a new task, and the old one finds nothing to do.
        // Agent: READS Table::due; WRITES Lobby::woken; SPAWNS a task that ends after one Room::wake. Table::wake checks the time again, so a task that is too early changes nothing.
        let Some(lobby) = inner.lobbies.get_mut(at) else {
            return;
        };
        let due = lobby.table.as_ref().and_then(Table::due);
        if due == lobby.woken {
            return;
        }
        lobby.woken = due;
        let Some(due) = due else { return };
        let room = Arc::clone(self);
        let at = at.to_owned();
        tokio::spawn(async move {
            tokio::time::sleep_until(due).await;
            room.wake(&at).await;
        });
    }

    /// The time of a table is up: a bot moves, a turn was missed, or the next hand is dealt.
    async fn wake(self: &Arc<Self>, at: &str) {
        let mut inner = self.inner.lock().await;
        let now = Instant::now();
        let Some(woke) = table_of(&mut inner, at).and_then(|table| table.wake(now, &mut OsRng))
        else {
            return;
        };
        if let Some(user) = woke.lost {
            inner.seated.remove(&user);
            let lobby = unseat(&mut inner, at, &user);
            inner.lost.insert(user, now);
            if let Some(lobby) = lobby {
                push_lobby(&inner, lobby);
            }
        }
        publish(&inner, at, Change::Game, None, now);
        self.schedule(&mut inner, at);
    }
}

/// What a command did, and who has to hear of it.
struct StepOk {
    re: u64,
    /// The new lobby, for everybody in it.
    lobby: Option<LobbyView>,
    /// Waiting public tables, when this command asked for them.
    tables: Option<Vec<OpenTable>>,
    /// The player who asked has lost a seat since they were last here.
    lost: bool,
    /// The lobby whose match this was about.
    at: Option<String>,
    /// What everybody at that match has to hear.
    change: Change,
    /// The player who asked gets the whole table, whatever has changed.
    everything: bool,
}

fn done(re: u64, lobby: Option<LobbyView>) -> StepOk {
    StepOk {
        re,
        lobby,
        tables: None,
        lost: false,
        at: None,
        change: Change::Nothing,
        everything: false,
    }
}

/// What `ocho.create` asked to open.
#[derive(Clone, Copy)]
struct NewTable {
    players: u8,
    teams: bool,
    match_kind: MatchKind,
    bots: Option<BotLevel>,
    open: bool,
}

type StepErr = (u64, &'static str, &'static str);

/// Forgets the socket if it is still the current one. False when a newer one has taken its place.
fn detach_socket(inner: &mut Inner, user: &str, generation: u64) -> bool {
    let current = inner
        .sockets
        .get(user)
        .is_some_and(|socket| socket.generation == generation);
    if current {
        inner.sockets.remove(user);
    }
    current
}

fn hello(inner: &mut Inner, user: &str, id: u64, now: Instant) -> StepOk {
    let Some(at) = inner.seated.get(user).cloned() else {
        let mut step = done(id, None);
        step.lost = inner.lost.remove(user).is_some();
        return step;
    };
    let Some(lobby) = inner.lobbies.get_mut(&at) else {
        return done(id, None);
    };
    let mut step = done(id, Some(lobby_view(lobby)));
    if let Some(table) = &mut lobby.table {
        step.change = table.connect(user, now);
        step.everything = true;
        step.at = Some(at);
    }
    step
}

fn create(inner: &mut Inner, user: &User, id: u64, table: NewTable) -> Result<StepOk, StepErr> {
    if inner.seated.contains_key(&user.id) {
        return Err((id, "ALREADY_SEATED", "You are already at a table."));
    }
    if !(2..=8).contains(&table.players) || (table.teams && table.players != 4) {
        return Err((
            id,
            "VALIDATION",
            "Ocho seats 2 to 8, and teams is four players.",
        ));
    }
    let lobby_id = fresh_id();
    let code = fresh_code(&inner.codes);
    let mut members = vec![Member {
        user: user.id.clone(),
        name: user.name.clone(),
        ready: false,
        bot: None,
    }];
    // Human: One person, and a bot in every other seat. Those seats are already ready.
    // Agent: WRITES members for seats 1..table.players. Does not insert bot ids into seated.
    if let Some(level) = table.bots {
        let mut names = vec![user.name.clone()];
        for seat in 1..table.players {
            let name = bot_name(&names);
            names.push(name.clone());
            members.push(Member {
                user: format!("bot-{lobby_id}-{seat}"),
                name,
                ready: true,
                bot: Some(level),
            });
        }
    }
    let opened = inner.next_opened;
    inner.next_opened = inner.next_opened.saturating_add(1);
    let lobby = Lobby {
        id: lobby_id.clone(),
        code: code.clone(),
        host: user.id.clone(),
        players: table.players,
        teams: table.teams,
        first_to_500: matches!(table.match_kind, MatchKind::To500),
        open: table.open,
        opened,
        bots: table.bots,
        members,
        table: None,
        woken: None,
    };
    inner.codes.insert(code, lobby_id.clone());
    inner.seated.insert(user.id.clone(), lobby_id.clone());
    let view = lobby_view(&lobby);
    inner.lobbies.insert(lobby_id, lobby);
    Ok(done(id, Some(view)))
}

fn join(inner: &mut Inner, user: &User, id: u64, code: &str) -> Result<StepOk, StepErr> {
    if inner.seated.contains_key(&user.id) {
        return Err((id, "ALREADY_SEATED", "You are already at a table."));
    }
    let Some(lobby_id) = inner.codes.get(&code.to_ascii_uppercase()).cloned() else {
        return Err((id, "NOT_FOUND", "No table has that code."));
    };
    let Some(lobby) = inner.lobbies.get_mut(&lobby_id) else {
        return Err((id, "NOT_FOUND", "No table has that code."));
    };
    if lobby.table.is_some() || lobby.members.len() >= usize::from(lobby.players) {
        return Err((id, "LOBBY_FULL", "That table is full."));
    }
    sit(lobby, user);
    inner.seated.insert(user.id.clone(), lobby_id);
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

// Human: A public table can be sat by its id. A private id answers as if no such table exists, so the id does not confirm a friends table.
// Agent: READS lobbies.open, table, members; WRITES one member and seated; RETURNS NOT_FOUND for a private or missing id, LOBBY_FULL when dealt or full; never returns the code.
fn join_open(inner: &mut Inner, user: &User, id: u64, lobby_id: &str) -> Result<StepOk, StepErr> {
    if inner.seated.contains_key(&user.id) {
        return Err((id, "ALREADY_SEATED", "You are already at a table."));
    }
    let Some(lobby) = inner.lobbies.get_mut(lobby_id) else {
        return Err((id, "NOT_FOUND", "That table is gone."));
    };
    if !lobby.open {
        return Err((id, "NOT_FOUND", "That table is gone."));
    }
    if lobby.table.is_some() || lobby.members.len() >= usize::from(lobby.players) {
        return Err((id, "LOBBY_FULL", "That table is full."));
    }
    sit(lobby, user);
    inner.seated.insert(user.id.clone(), lobby_id.to_owned());
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

fn sit(lobby: &mut Lobby, user: &User) {
    lobby.members.push(Member {
        user: user.id.clone(),
        name: user.name.clone(),
        ready: false,
        bot: None,
    });
}

// Human: Anyone looking for a game sees waiting public tables, oldest first, including full ones. A friends table and every join code stay off this list. A dealt hand leaves it.
// Agent: READS lobbies.open, opened, table, members; RETURNS OpenTable without code; skips a lobby whose host member is gone.
fn listed(inner: &Inner) -> Vec<OpenTable> {
    let mut rows: Vec<&Lobby> = inner
        .lobbies
        .values()
        .filter(|lobby| lobby.open && lobby.table.is_none())
        .collect();
    rows.sort_by_key(|lobby| lobby.opened);
    rows.into_iter().filter_map(open_row).collect()
}

fn open_row(lobby: &Lobby) -> Option<OpenTable> {
    let host = lobby
        .members
        .iter()
        .find(|member| member.user == lobby.host)?;
    let seated = u8::try_from(lobby.members.len()).ok()?;
    Some(OpenTable {
        id: lobby.id.clone(),
        host_name: host.name.clone(),
        players: lobby.players,
        seated,
        teams: lobby.teams,
        match_kind: if lobby.first_to_500 {
            MatchKind::To500
        } else {
            MatchKind::One
        },
    })
}

fn list_open(inner: &Inner, id: u64) -> StepOk {
    let mut step = done(id, None);
    step.tables = Some(listed(inner));
    step
}

fn leave(inner: &mut Inner, user: &User, id: u64, now: Instant) -> Result<StepOk, StepErr> {
    let Some(at) = inner.seated.remove(&user.id) else {
        return Err((id, "NOT_SEATED", "You are not at a table."));
    };
    // Human: You can always leave. During a match the seat is given up for good, and the table goes on or ends without you.
    // Agent: CALLS Table::leave; WRITES seated and members; RETURNS the lobby for those who stay. The leaver gets `ok` and nothing else of this table.
    let change = table_of(inner, &at).map_or(Change::Nothing, |table| table.leave(&user.id, now));
    let mut step = done(id, unseat(inner, &at, &user.id));
    step.change = change;
    step.at = Some(at);
    Ok(step)
}

/// Takes a player out of the lobby's members. A host who goes hands the table on. A lobby without a
/// person is gone, and its match with it. Returns what is left of it.
fn unseat(inner: &mut Inner, at: &str, user: &str) -> Option<LobbyView> {
    let lobby = inner.lobbies.get_mut(at)?;
    lobby.members.retain(|member| member.user != user);
    let Some(next) = lobby.members.iter().find(|member| member.bot.is_none()) else {
        let code = lobby.code.clone();
        inner.lobbies.remove(at);
        inner.codes.remove(&code);
        return None;
    };
    if lobby.host == user {
        lobby.host = next.user.clone();
    }
    Some(lobby_view(lobby))
}

fn table_of<'a>(inner: &'a mut Inner, at: &str) -> Option<&'a mut Table> {
    inner.lobbies.get_mut(at)?.table.as_mut()
}

fn set_ready(inner: &mut Inner, user: &User, id: u64, ready: bool) -> Result<StepOk, StepErr> {
    let lobby = lobby_of(inner, &user.id).ok_or((id, "NOT_SEATED", "You are not at a table."))?;
    if lobby.table.is_some() {
        return Err((id, "GAME_RUNNING", "The hand has already started."));
    }
    let Some(member) = lobby
        .members
        .iter_mut()
        .find(|member| member.user == user.id)
    else {
        return Err((id, "NOT_SEATED", "You are not at a table."));
    };
    member.ready = ready;
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

/// The open lobby this host is in, before the deal.
fn host_open<'a>(inner: &'a mut Inner, user: &User, id: u64) -> Result<&'a mut Lobby, StepErr> {
    let lobby = lobby_of(inner, &user.id).ok_or((id, "NOT_SEATED", "You are not at a table."))?;
    if lobby.host != user.id {
        return Err((id, "NOT_HOST", "Only the host can do that."));
    }
    if lobby.table.is_some() {
        return Err((id, "GAME_RUNNING", "The hand has already started."));
    }
    Ok(lobby)
}

fn add_bot(inner: &mut Inner, user: &User, id: u64) -> Result<StepOk, StepErr> {
    let lobby = host_open(inner, user, id)?;
    if lobby.members.len() >= usize::from(lobby.players) {
        return Err((id, "LOBBY_FULL", "That table is full."));
    }
    // Human: One skill for the whole table. The first bot makes that skill Normal until the host picks.
    // Agent: WRITES one ready Member with bot = lobby.bots. Does not insert the bot into seated.
    let level = lobby.bots.unwrap_or(BotLevel::Normal);
    lobby.bots = Some(level);
    let names: Vec<String> = lobby
        .members
        .iter()
        .map(|member| member.name.clone())
        .collect();
    let name = bot_name(&names);
    let user_id = next_bot_id(lobby);
    lobby.members.push(Member {
        user: user_id,
        name,
        ready: true,
        bot: Some(level),
    });
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

fn remove_bot(inner: &mut Inner, user: &User, id: u64, index: u32) -> Result<StepOk, StepErr> {
    let lobby = host_open(inner, user, id)?;
    let Some(index) = usize::try_from(index).ok() else {
        return Err((id, "VALIDATION", "That seat is not a bot."));
    };
    if lobby
        .members
        .get(index)
        .is_none_or(|member| member.bot.is_none())
    {
        return Err((id, "VALIDATION", "That seat is not a bot."));
    }
    lobby.members.remove(index);
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

fn set_bots(
    inner: &mut Inner,
    user: &User,
    id: u64,
    level: Option<BotLevel>,
) -> Result<StepOk, StepErr> {
    let lobby = host_open(inner, user, id)?;
    // Human: Changing the skill moves every bot already sitting, and the people ready again. A table without bots has none sitting either.
    // Agent: WRITES lobby.bots, every Member.bot, and human ready = false; REMOVES the bots when level is None.
    lobby.bots = level;
    if level.is_none() {
        lobby.members.retain(|member| member.bot.is_none());
    }
    for member in &mut lobby.members {
        if member.bot.is_some() {
            member.bot = level;
        } else {
            member.ready = false;
        }
    }
    let view = lobby_view(lobby);
    Ok(done(id, Some(view)))
}

fn next_bot_id(lobby: &Lobby) -> String {
    let mut n = 1u8;
    loop {
        let id = format!("bot-{}-{n}", lobby.id);
        if lobby.members.iter().all(|member| member.user != id) {
            return id;
        }
        n = n.saturating_add(1);
        if n == 0 {
            return format!("bot-{}-extra", lobby.id);
        }
    }
}

fn start(inner: &mut Inner, user: &User, id: u64, now: Instant) -> Result<StepOk, StepErr> {
    let Inner {
        sockets,
        lobbies,
        seated,
        ..
    } = inner;
    let at = seated
        .get(&user.id)
        .ok_or((id, "NOT_SEATED", "You are not at a table."))?;
    let lobby = lobbies
        .get_mut(at)
        .ok_or((id, "NOT_SEATED", "You are not at a table."))?;
    if lobby.host != user.id {
        return Err((id, "NOT_HOST", "Only the host can deal."));
    }
    if lobby.table.is_some() {
        return Err((id, "GAME_RUNNING", "The hand has already started."));
    }
    if lobby.members.len() != usize::from(lobby.players)
        || lobby.members.iter().any(|member| !member.ready)
    {
        return Err((id, "NOT_READY", "Every seat has to be filled and ready."));
    }
    let game = Game::create(lobby.players, lobby.teams, lobby.first_to_500, &mut OsRng)
        .map_err(|_| (id, "VALIDATION", "Those settings cannot be dealt."))?;
    let sitting = lobby
        .members
        .iter()
        .map(|member| Sitting {
            user: member.user.clone(),
            name: member.name.clone(),
            bot: member.bot,
            connected: sockets.contains_key(&member.user),
        })
        .collect();
    lobby.table = Some(Table::deal(
        game,
        sitting,
        lobby.bots.is_some(),
        now,
        &mut OsRng,
    ));
    let mut step = done(id, Some(lobby_view(lobby)));
    step.change = Change::Game;
    step.at = Some(at.clone());
    Ok(step)
}

fn act(
    inner: &mut Inner,
    user: &User,
    id: u64,
    intent: Intent,
    now: Instant,
) -> Result<StepOk, StepErr> {
    // Human: The card just played is the discard the table shows. Bots move only after that view has gone out.
    // Agent: WRITES the match via Table::act; does not play a bot in this call.
    at_table(inner, user, id, |table| {
        table
            .act(&user.id, intent, now, &mut OsRng)
            .map_err(|err| match err {
                Refused::NotSeated => (id, "NOT_SEATED", "You are not at a table."),
                Refused::Step(StepError::Rejected(rejection)) => {
                    (id, rejection.code(), "That move is not legal.")
                }
                Refused::Step(StepError::Broken) => {
                    (id, "INTERNAL", "The hand could not continue.")
                }
            })?;
        Ok(Change::Game)
    })
}

/// Does something at the match this player is in.
fn at_table(
    inner: &mut Inner,
    user: &User,
    id: u64,
    does: impl FnOnce(&mut Table) -> Result<Change, StepErr>,
) -> Result<StepOk, StepErr> {
    let lobby = lobby_of(inner, &user.id).ok_or((id, "NOT_SEATED", "You are not at a table."))?;
    let table = lobby
        .table
        .as_mut()
        .ok_or((id, "NOT_STARTED", "The hand has not started."))?;
    let mut step = done(id, None);
    step.change = does(table)?;
    step.at = Some(lobby.id.clone());
    Ok(step)
}

fn lobby_of<'a>(inner: &'a mut Inner, user: &str) -> Option<&'a mut Lobby> {
    let id = inner.seated.get(user)?.clone();
    inner.lobbies.get_mut(&id)
}

fn lobby_view(lobby: &Lobby) -> LobbyView {
    LobbyView {
        id: lobby.id.clone(),
        code: lobby.code.clone(),
        host: lobby.host.clone(),
        players: lobby.players,
        teams: lobby.teams,
        first_to_500: lobby.first_to_500,
        bots: lobby.bots,
        members: lobby
            .members
            .iter()
            .map(|member| MemberView {
                user: member.user.clone(),
                name: member.name.clone(),
                ready: member.ready,
                bot: member.bot.is_some(),
            })
            .collect(),
        started: lobby.table.is_some(),
    }
}

/// Queues a frame for this player, if they have a connection.
fn send(inner: &Inner, user: &str, msg: &ServerMsg) {
    let Some(socket) = inner.sockets.get(user) else {
        return;
    };
    match serde_json::to_string(msg) {
        // A socket that is closing takes no more. Its page asks for everything when it is back.
        Ok(text) => drop(socket.tx.send(text)),
        Err(err) => tracing::error!("ocho could not write a frame: {err}"),
    }
}

fn push_lobby(inner: &Inner, lobby: LobbyView) {
    let members: Vec<String> = lobby
        .members
        .iter()
        .map(|member| member.user.clone())
        .collect();
    let msg = ServerMsg::Lobby { lobby };
    for user in members {
        send(inner, &user, &msg);
    }
}

/// Tells everybody at the match what has changed, and `asker` everything there is.
fn publish(inner: &Inner, at: &str, change: Change, asker: Option<&str>, now: Instant) {
    // Human: Who is there comes before the cards, so a page that draws the end of a match already knows who has left. When only that changed, no view is sent, and nobody loses the card they had picked.
    // Agent: READS lobby.members, so whoever has left gets nothing; SENDS the same ocho.seats to each, and to each seat only its own Table::view.
    let Some(lobby) = inner.lobbies.get(at) else {
        return;
    };
    let Some(table) = &lobby.table else {
        return;
    };
    let seats = ServerMsg::Seats(table.standing(now));
    for member in lobby.members.iter().filter(|member| member.bot.is_none()) {
        let change = if asker == Some(member.user.as_str()) {
            Change::Game
        } else {
            change
        };
        if change == Change::Nothing {
            continue;
        }
        send(inner, &member.user, &seats);
        if change != Change::Game {
            continue;
        }
        let Some(seat) = table.seat_of(&member.user) else {
            continue;
        };
        match table.view(seat) {
            Ok(view) => send(inner, &member.user, &ServerMsg::View { view }),
            Err(err) => tracing::error!("ocho could not show a seat its hand: {err}"),
        }
    }
}

fn fresh_id() -> String {
    let mut bytes = [0u8; 16];
    rand::rng().fill(&mut bytes);
    let mut id = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        use std::fmt::Write as _;
        let _ = write!(id, "{byte:02x}");
    }
    id
}

fn fresh_code(used: &HashMap<String, String>) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    loop {
        let mut code = String::with_capacity(6);
        for _ in 0..6 {
            let index = usize::from(rand::random::<u8>()) % ALPHABET.len();
            code.push(char::from(ALPHABET[index]));
        }
        if !used.contains_key(&code) {
            return code;
        }
    }
}

fn dispatch(
    inner: &mut Inner,
    user: &User,
    msg: ClientMsg,
    now: Instant,
) -> Result<StepOk, StepErr> {
    match msg {
        ClientMsg::Hello { id } => Ok(hello(inner, &user.id, id, now)),
        ClientMsg::Create {
            id,
            players,
            teams,
            match_kind,
            bots,
            open,
        } => create(
            inner,
            user,
            id,
            NewTable {
                players,
                teams,
                match_kind,
                bots,
                open,
            },
        ),
        ClientMsg::Join { id, code } => join(inner, user, id, &code),
        ClientMsg::Tables { id } => Ok(list_open(inner, id)),
        ClientMsg::JoinOpen { id, lobby } => join_open(inner, user, id, &lobby),
        ClientMsg::Leave { id } => leave(inner, user, id, now),
        ClientMsg::Ready { id, ready } => set_ready(inner, user, id, ready),
        ClientMsg::Start { id } => start(inner, user, id, now),
        ClientMsg::AddBot { id } => add_bot(inner, user, id),
        ClientMsg::RemoveBot { id, index } => remove_bot(inner, user, id, index),
        ClientMsg::SetBots { id, bots } => set_bots(inner, user, id, bots),
        ClientMsg::Play { id, card, color } => act(
            inner,
            user,
            id,
            Intent::Play {
                card: ocho_engine::CardId::new(card),
                color,
            },
            now,
        ),
        ClientMsg::Draw { id } => act(inner, user, id, Intent::Draw, now),
        ClientMsg::Keep { id } => act(inner, user, id, Intent::Keep, now),
        ClientMsg::Opening { id, color } => act(inner, user, id, Intent::Choose { color }, now),
        ClientMsg::Next { id } => act(inner, user, id, Intent::Next, now),
        ClientMsg::Ping { id } => Ok(done(id, None)),
        ClientMsg::Back { id } => at_table(inner, user, id, |table| Ok(table.back(&user.id, now))),
    }
}

fn bot_name(used: &[String]) -> String {
    const NAMES: [&str; 8] = ["Nico", "Luz", "Sol", "Noor", "Jules", "Rio", "Quinn", "Ada"];
    NAMES
        .into_iter()
        .find(|name| !used.iter().any(|taken| taken == *name))
        .map_or_else(|| format!("Bot {}", used.len()), str::to_owned)
}

#[cfg(test)]
mod match_tests;

#[cfg(test)]
mod tests {
    use super::{
        Change, ClientMsg, Inner, MatchKind, NewTable, ServerMsg, Sitting, Socket, Table, User,
        add_bot, create, detach_socket, hello, join, join_open, leave, list_open, remove_bot,
        set_bots, set_ready, start,
    };
    use ocho_engine::{BotLevel, Game, Phase};
    use tokio::sync::mpsc;
    use tokio::time::Instant;

    fn empty() -> Inner {
        Inner::default()
    }

    fn closed(players: u8, bots: Option<BotLevel>) -> NewTable {
        NewTable {
            players,
            teams: false,
            match_kind: MatchKind::One,
            bots,
            open: false,
        }
    }

    fn user(id: &str) -> User {
        User {
            id: id.to_owned(),
            name: id.to_owned(),
        }
    }

    struct Seq(u32);
    impl ocho_engine::Rng for Seq {
        fn next_u32(&mut self) -> u32 {
            let value = self.0;
            self.0 = self.0.wrapping_add(1);
            value
        }
    }

    #[test]
    fn hello_repeats_a_lobby_that_has_not_dealt() {
        let mut inner = empty();
        create(&mut inner, &user("host"), 1, closed(2, None)).expect("create");
        let step = hello(&mut inner, "host", 2, Instant::now());
        assert!(step.lobby.is_some());
        assert!(!step.everything);
        assert_eq!(step.at, None);
    }

    #[test]
    fn an_old_socket_does_not_drop_the_new_one() {
        let mut inner = empty();
        let (older, _) = mpsc::unbounded_channel();
        let (newer, _) = mpsc::unbounded_channel();
        inner.sockets.insert(
            "host".to_owned(),
            Socket {
                tx: older,
                generation: 1,
            },
        );
        inner.sockets.insert(
            "host".to_owned(),
            Socket {
                tx: newer,
                generation: 2,
            },
        );
        detach_socket(&mut inner, "host", 1);
        assert!(inner.sockets.contains_key("host"));
        detach_socket(&mut inner, "host", 2);
        assert!(!inner.sockets.contains_key("host"));
    }

    #[test]
    fn bots_fill_every_other_seat_and_play_up_to_the_host() {
        let mut inner = empty();
        let host = user("host");
        let step = create(
            &mut inner,
            &host,
            1,
            NewTable {
                players: 4,
                teams: true,
                match_kind: MatchKind::To500,
                bots: Some(BotLevel::Hard),
                open: false,
            },
        )
        .expect("create");
        let lobby = step.lobby.expect("lobby");
        assert_eq!(lobby.bots, Some(BotLevel::Hard));
        assert_eq!(lobby.members.len(), 4);
        assert!(!lobby.members[0].bot);
        assert!(lobby.members[1].bot && lobby.members[1].ready);
        assert_ne!(lobby.members[2].name, lobby.members[3].name);
        let err = join(&mut inner, &user("guest"), 2, &lobby.code);
        assert!(err.is_err());
        set_ready(&mut inner, &host, 3, true).expect("ready");
        let started = start(&mut inner, &host, 4, Instant::now()).expect("start");
        assert_eq!(started.change, Change::Game);
        let lobby_id = inner.seated[&host.id].clone();
        let table = inner.lobbies[&lobby_id].table.as_ref().expect("table");
        let view = table.view(0).expect("view");
        match view.phase {
            Phase::Between | Phase::Over => {}
            Phase::ChooseColor | Phase::Turn | Phase::Drawn => assert_eq!(view.turn, 0),
        }
        assert!(view.partner_hand.is_some());
    }

    #[test]
    fn leaving_a_bot_table_drops_it_when_no_person_remains() {
        let mut inner = empty();
        let host = user("host");
        create(&mut inner, &host, 1, closed(3, Some(BotLevel::Easy))).expect("create");
        leave(&mut inner, &host, 2, Instant::now()).expect("leave");
        assert!(inner.seated.is_empty());
        assert!(inner.lobbies.is_empty());
    }

    #[test]
    fn the_host_adds_and_removes_bots_and_sets_their_skill() {
        let mut inner = empty();
        let host = user("host");
        let step = create(&mut inner, &host, 1, closed(4, None)).expect("create");
        let lobby = step.lobby.expect("lobby");
        assert_eq!(lobby.members.len(), 1);
        assert!(lobby.bots.is_none());
        let seated = add_bot(&mut inner, &host, 2).expect("add");
        let lobby = seated.lobby.expect("lobby");
        assert_eq!(lobby.bots, Some(BotLevel::Normal));
        assert!(lobby.members[1].bot && lobby.members[1].ready);
        assert_eq!(lobby.members[1].name, "Nico");
        add_bot(&mut inner, &host, 3).expect("second");
        let err = add_bot(&mut inner, &user("guest"), 4);
        assert!(err.is_err());
        let skilled = set_bots(&mut inner, &host, 5, Some(BotLevel::Hard)).expect("skill");
        let lobby = skilled.lobby.expect("lobby");
        assert_eq!(lobby.bots, Some(BotLevel::Hard));
        assert!(lobby.members.iter().skip(1).all(|member| member.bot));
        assert!(!lobby.members[0].ready);
        let stored = inner.seated[&host.id].clone();
        assert!(
            inner.lobbies[&stored]
                .members
                .iter()
                .skip(1)
                .all(|member| member.bot == Some(BotLevel::Hard))
        );
        remove_bot(&mut inner, &host, 6, 1).expect("remove");
        let lobby_id = inner.seated[&host.id].clone();
        let lobby = &inner.lobbies[&lobby_id];
        assert_eq!(lobby.members.len(), 2);
        let err = remove_bot(&mut inner, &host, 7, 0);
        assert!(err.is_err());
        add_bot(&mut inner, &host, 8).expect("fill");
        add_bot(&mut inner, &host, 9).expect("full");
        let err = add_bot(&mut inner, &host, 10);
        assert!(err.is_err());
    }

    #[test]
    fn create_without_open_stays_private() {
        let msg: ClientMsg = serde_json::from_str(
            r#"{"t":"ocho.create","id":1,"players":4,"teams":false,"match":"one"}"#,
        )
        .expect("parse");
        let ClientMsg::Create { open, .. } = msg else {
            panic!("create");
        };
        assert!(!open);
        let mut inner = empty();
        create(&mut inner, &user("host"), 1, closed(4, None)).expect("create");
        let step = list_open(&inner, 2);
        assert_eq!(step.tables.expect("tables").len(), 0);
    }

    #[test]
    fn a_public_table_is_listed_without_its_code_and_can_be_sat() {
        let mut inner = empty();
        let first = create(
            &mut inner,
            &user("Anne"),
            1,
            NewTable {
                players: 4,
                teams: false,
                match_kind: MatchKind::One,
                bots: None,
                open: true,
            },
        )
        .expect("create");
        let private = create(&mut inner, &user("friend"), 2, closed(2, None)).expect("private");
        let second = create(
            &mut inner,
            &user("later"),
            3,
            NewTable {
                players: 4,
                teams: true,
                match_kind: MatchKind::To500,
                bots: None,
                open: true,
            },
        )
        .expect("second");
        let rows = list_open(&inner, 4).tables.expect("tables");
        let anne = first.lobby.expect("lobby").id;
        let later = second.lobby.expect("lobby").id;
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].id, anne);
        assert_eq!(rows[0].host_name, "Anne");
        assert_eq!(rows[0].players, 4);
        assert_eq!(rows[0].seated, 1);
        assert!(!rows[0].teams);
        assert_eq!(rows[0].match_kind, MatchKind::One);
        assert_eq!(rows[1].id, later);
        assert!(rows[1].teams);
        assert_eq!(rows[1].match_kind, MatchKind::To500);
        let secret = private.lobby.expect("private").code;
        let text = serde_json::to_string(&ServerMsg::Tables { tables: rows }).expect("json");
        assert!(text.contains("\"t\":\"ocho.tables\""));
        assert!(!text.contains("\"code\""));
        assert!(!text.contains(&secret));
        let hidden = inner.codes[&secret].clone();
        let err = join_open(&mut inner, &user("guest"), 5, &hidden);
        assert!(matches!(err, Err((_, "NOT_FOUND", _))));
        assert!(!inner.seated.contains_key("guest"));
        let err = join_open(&mut inner, &user("guest"), 6, "missing");
        assert!(matches!(err, Err((_, "NOT_FOUND", _))));
        let sat = join_open(&mut inner, &user("guest"), 7, &anne).expect("sit");
        let lobby = sat.lobby.expect("lobby");
        assert_eq!(lobby.members.len(), 2);
        assert!(join(&mut inner, &user("bycode"), 8, &lobby.code).is_ok());
        for (n, name) in ["p1", "p2", "p3"].into_iter().enumerate() {
            join_open(
                &mut inner,
                &user(name),
                20 + u64::try_from(n).expect("seat"),
                &later,
            )
            .expect("fill");
        }
        let err = join_open(&mut inner, &user("extra"), 30, &later);
        assert!(matches!(err, Err((_, "LOBBY_FULL", _))));
        inner.lobbies.get_mut(&anne).expect("row").table = Some(Table::deal(
            Game::create(4, false, false, &mut Seq(1)).expect("game"),
            vec![Sitting {
                user: "Anne".to_owned(),
                name: "Anne".to_owned(),
                bot: None,
                connected: true,
            }],
            false,
            Instant::now(),
            &mut Seq(1),
        ));
        let waiting = list_open(&inner, 31).tables.expect("tables");
        assert!(waiting.iter().all(|row| row.id != anne));
        assert!(waiting.iter().any(|row| row.id == later && row.seated == 4));
    }
}
