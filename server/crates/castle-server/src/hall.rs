//! Who is connected and who sits where. The hall knows no game: it only finds the way from an
//! account to its table, and it makes sure that everybody has one seat and one connection.
//!
//! All of it is behind one lock that is held for a few lines at a time and never while waiting.
//! Whatever a table has to hear of is queued to it under that same lock, so the order in which the
//! seats and connections of an account change is the order in which its table hears of it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use castle_engine::Game;
use rand::Rng as _;
use tokio::sync::{mpsc, oneshot};

use crate::clock::Waits;
use crate::line::{Line, Refusal};
use crate::play::Deal;
use crate::record::{Keeper, Place, StoreError};
use crate::room::{Plan, Room};
use crate::table::{self, Answer, Ending, Message, Order, Start};
use crate::wire::{ErrorCode, MessageId, OpenTable, ServerFrame, TableId, UserId};

/// A signed-in player.
#[derive(Debug, Clone)]
pub(crate) struct User {
    pub(crate) id: UserId,
    /// As it is stored. The page escapes it.
    pub(crate) name: String,
}

/// Hears of every game that ends.
pub(crate) type OnEnding = Box<dyn Fn(&TableId, &Ending) + Send + Sync>;

/// What every table of this server has in common.
pub(crate) struct House {
    pub(crate) waits: Waits,
    pub(crate) deal: Deal,
    /// Told when a game ends, once the record has it.
    pub(crate) on_ending: OnEnding,
    /// Where the games are kept.
    pub(crate) store: Arc<dyn Keeper>,
}

impl House {
    pub(crate) fn new(waits: Waits, store: Arc<dyn Keeper>) -> Self {
        Self {
            waits,
            deal: Box::new(Game::new),
            on_ending: Box::new(table::log_ending),
            store,
        }
    }
}

/// The code a connection is closed with when another one takes its place.
const SUPERSEDED: u16 = 4001;
/// The code when the server has failed somebody ("internal error"): the table they sat at has
/// crashed, or their `hello` could not be answered.
pub(crate) const FAILED: u16 = 1011;

/// How many open tables a player is shown. Anybody can open one, and everybody who asks gets them all
/// in one frame.
const MOST_LISTED: usize = 100;

/// The accounts and tables of this server.
pub(crate) struct Hall {
    house: House,
    floor: Mutex<Floor>,
}

#[derive(Default)]
struct Floor {
    /// Those who are connected or have a seat, and nobody else.
    accounts: HashMap<UserId, Account>,
    tables: HashMap<TableId, Entry>,
    codes: HashMap<String, TableId>,
    /// The number of the next table, to list the oldest first.
    next: u64,
}

#[derive(Default)]
struct Account {
    /// The connection that has said hello last.
    line: Option<Line>,
    seat: Option<TableId>,
}

struct Entry {
    /// Unbounded, but short: a connection waits for its answer before it asks for anything else.
    inbox: mpsc::UnboundedSender<Message>,
    code: Option<String>,
    /// Whether it may be joined by its id.
    open: bool,
    number: u64,
    /// Its line on the list, while it is open and waiting. The table keeps it up to date.
    listing: Option<OpenTable>,
}

impl Hall {
    pub(crate) fn new(house: House) -> Arc<Self> {
        Arc::new(Self {
            house,
            floor: Mutex::default(),
        })
    }

    pub(crate) const fn house(&self) -> &House {
        &self.house
    }

    pub(crate) fn store(&self) -> &dyn Keeper {
        &*self.house.store
    }

    /// A panic while the lock was held leaves nothing half done that `vacate` doesn't clear.
    fn floor(&self) -> MutexGuard<'_, Floor> {
        self.floor.lock().unwrap_or_else(PoisonError::into_inner)
    }

    // ------------------------------------------------------------ games that come back

    // Human: Online games come back at once, because they go on without you: the clock runs, others play, and after ten minutes without anybody the game has to end. A solo game waits for its one player, so it comes back with their `hello`, and those that were put away long ago don't fill the memory.
    // Agent: DB read of the running online games; SPAWNS a table for each, which reads its own log; called once, before anybody can connect.
    /// Opens the tables of a server that was stopped.
    pub(crate) async fn reopen(self: &Arc<Self>) -> Result<(), StoreError> {
        let places = self.store().online().await?;
        if !places.is_empty() {
            tracing::info!(games = places.len(), "running games come back");
        }
        for place in places {
            self.bring_back(place);
        }
        Ok(())
    }

    /// Opens the table of a stored game again, unless it is there.
    pub(crate) fn bring_back(self: &Arc<Self>, place: Place) {
        self.reopen_table(&mut self.floor(), place);
    }

    fn reopen_table(self: &Arc<Self>, floor: &mut Floor, place: Place) {
        let Place {
            game,
            table,
            code,
            open,
        } = place;
        if !floor.tables.contains_key(&table) {
            self.open_table(floor, table, code, open, Start::Saved(game));
        }
    }

    // Human: The seats in the hall are not filled here. Everybody has to say hello before they can do anything, and each `hello` looks for the running game of its account.
    // Agent: WRITES tables, codes; SPAWNS table::run, which lives as long as the table and takes the entry out again; a code that another table has by now stays with that one.
    fn open_table(
        self: &Arc<Self>,
        floor: &mut Floor,
        table: TableId,
        code: Option<String>,
        open: bool,
        start: Start,
    ) {
        let (inbox, messages) = mpsc::unbounded_channel();
        if let Some(code) = &code {
            let codes = floor.codes.entry(code.clone());
            codes.or_insert_with(|| table.clone());
        }
        let number = floor.next;
        floor.next = floor.next.saturating_add(1);
        let entry = Entry {
            inbox,
            code,
            open,
            number,
            listing: None,
        };
        floor.tables.insert(table.clone(), entry);
        tokio::spawn(table::run(Arc::clone(self), table, start, messages));
    }

    // ------------------------------------------------------------ for the door

    // Human: The first `hello` makes this the connection of the account. The one before is told and closed. Another `hello` over a connection that has been replaced doesn't win the account back, so two tabs don't throw each other out in turns.
    // Agent: WRITES accounts.line, and accounts.seat from `place` when the hall knows of no seat; SPAWNS the table of `place` when it is not there; SENDS castle.superseded and closes the old line with 4001; QUEUES Message::Attach; RETURNS None without a seat, and then the caller answers; FORBIDDEN for a repeated hello of a replaced line.
    /// Makes `line` the connection of this account. With a seat, the table answers the `hello`.
    /// `again`: this connection has said hello before. `place`: where the record says that the
    /// account sits. It may be a moment old, so the table has the last word.
    pub(crate) fn greet(
        self: &Arc<Self>,
        user: &User,
        line: &Line,
        id: MessageId,
        again: bool,
        place: Option<Place>,
    ) -> Result<Option<oneshot::Receiver<Result<bool, Refusal>>>, ErrorCode> {
        let mut floor = self.floor();
        if again {
            floor.current(user, line)?;
        }
        let account = floor.accounts.entry(user.id.clone()).or_default();
        if let Some(old) = account.line.replace(line.clone())
            && !old.is(line)
        {
            old.send(&ServerFrame::Superseded);
            old.close(SUPERSEDED);
        }
        if account.seat.is_none()
            && let Some(place) = place
        {
            account.seat = Some(place.table.clone());
            self.reopen_table(&mut floor, place);
        }
        let account = floor.accounts.get(&user.id);
        let Some(table) = account.and_then(|account| account.seat.clone()) else {
            return Ok(None);
        };
        let (reply, answer) = oneshot::channel();
        floor.tell(
            &table,
            Message::Attach {
                user: user.id.clone(),
                line: line.clone(),
                id,
                reply,
            },
        );
        Ok(Some(answer))
    }

    /// Opens a table, with this player as its host and first guest.
    pub(crate) fn open(
        self: &Arc<Self>,
        user: &User,
        line: &Line,
        id: MessageId,
        plan: Plan,
    ) -> Result<oneshot::Receiver<Answer>, ErrorCode> {
        let mut floor = self.floor();
        floor.may_sit(user, line)?;
        let table = TableId(fresh_id());
        let (code, open) = match plan {
            Plan::Solo { .. } => (None, false),
            Plan::Online { open, .. } => (Some(floor.fresh_code()), open),
        };
        let room = Room::new(table.clone(), code.clone(), user.id.clone(), plan);
        self.open_table(&mut floor, table.clone(), code, open, Start::Room(room));
        Ok(floor.sit(user, line, id, table))
    }

    /// Sits down at the table with this code.
    pub(crate) fn join(
        &self,
        user: &User,
        line: &Line,
        id: MessageId,
        code: &str,
    ) -> Result<oneshot::Receiver<Answer>, ErrorCode> {
        let mut floor = self.floor();
        floor.may_sit(user, line)?;
        let table = floor.codes.get(&code.trim().to_ascii_uppercase());
        let table = table.ok_or(ErrorCode::NotFound)?.clone();
        Ok(floor.sit(user, line, id, table))
    }

    /// Sits down at an open table. The id of a private one is answered as if there were none, so
    /// that it doesn't give the table away.
    pub(crate) fn join_open(
        &self,
        user: &User,
        line: &Line,
        id: MessageId,
        table: TableId,
    ) -> Result<oneshot::Receiver<Answer>, ErrorCode> {
        let mut floor = self.floor();
        floor.may_sit(user, line)?;
        if !floor.tables.get(&table).is_some_and(|entry| entry.open) {
            return Err(ErrorCode::NotFound);
        }
        Ok(floor.sit(user, line, id, table))
    }

    /// Passes on what somebody asks of their table.
    pub(crate) fn order(
        &self,
        user: &User,
        line: &Line,
        id: MessageId,
        order: Order,
    ) -> Result<oneshot::Receiver<Answer>, ErrorCode> {
        let floor = self.floor();
        let account = floor.current(user, line)?;
        let table = account.seat.as_ref().ok_or(ErrorCode::NotSeated)?;
        let (reply, answer) = oneshot::channel();
        let user = user.id.clone();
        floor.tell(
            table,
            Message::Do {
                user,
                id,
                order,
                reply,
            },
        );
        Ok(answer)
    }

    /// The newest open tables that are waiting, the oldest of them first.
    pub(crate) fn tables(&self) -> Vec<OpenTable> {
        let floor = self.floor();
        let mut listed: Vec<(u64, &OpenTable)> = floor
            .tables
            .values()
            .filter_map(|entry| Some((entry.number, entry.listing.as_ref()?)))
            .collect();
        listed.sort_by_key(|(number, _)| *number);
        let too_many = listed.len().saturating_sub(MOST_LISTED);
        let newest = listed.into_iter().skip(too_many);
        newest.map(|(_, table)| table.clone()).collect()
    }

    /// This connection is gone. The seat stays. Does nothing when another connection has taken its
    /// place.
    pub(crate) fn hang_up(&self, user: &UserId, line: &Line) {
        let mut floor = self.floor();
        let Some(account) = floor.accounts.get_mut(user) else {
            return;
        };
        if !account.line.as_ref().is_some_and(|held| held.is(line)) {
            return;
        }
        account.line = None;
        if let Some(table) = account.seat.clone() {
            let (user, line) = (user.clone(), line.clone());
            floor.tell(&table, Message::Detach { user, line });
        } else {
            floor.accounts.remove(user);
        }
    }

    // ------------------------------------------------------------ for the tables

    /// What the list of open tables says of this one. `None`: it is not on it.
    pub(crate) fn list(&self, table: &TableId, listing: Option<OpenTable>) {
        if let Some(entry) = self.floor().tables.get_mut(table) {
            entry.listing = listing;
        }
    }

    /// This account no longer sits at this table, and can sit down again.
    pub(crate) fn unseat(&self, user: &UserId, table: &TableId) {
        let mut floor = self.floor();
        let Some(account) = floor.accounts.get_mut(user) else {
            return;
        };
        if account.seat.as_ref() == Some(table) {
            account.seat = None;
            if account.line.is_none() {
                floor.accounts.remove(user);
            }
        }
    }

    // Human: The last thing every table does, however it ends. After a crash the pages of its players still show it, so their connections are closed: they connect again and say hello, and only then does the record say whether they still have a seat. Until then they have no say, or they could sit down somewhere else first.
    // Agent: WRITES tables, codes, and accounts.seat of everybody who sat there; when `crashed`, closes their lines with 1011 and takes them off their accounts; called from Drop, so it must not panic.
    /// Takes a table out of the hall and frees every seat at it.
    pub(crate) fn vacate(&self, table: &TableId, crashed: bool) {
        let mut floor = self.floor();
        if let Some(code) = floor.tables.remove(table).and_then(|entry| entry.code)
            && floor.codes.get(&code) == Some(table)
        {
            floor.codes.remove(&code);
        }
        floor.accounts.retain(|_, account| {
            if account.seat.as_ref() == Some(table) {
                account.seat = None;
                if let Some(line) = account.line.take_if(|_| crashed) {
                    line.close(FAILED);
                }
            }
            account.line.is_some() || account.seat.is_some()
        });
    }
}

impl Floor {
    /// The account, when `line` is the connection that speaks for it. One that has been replaced
    /// may still have sent something; it has no say any more.
    fn current(&self, user: &User, line: &Line) -> Result<&Account, ErrorCode> {
        let account = self.accounts.get(&user.id);
        let speaks = |account: &&Account| account.line.as_ref().is_some_and(|held| held.is(line));
        account.filter(speaks).ok_or(ErrorCode::Forbidden)
    }

    fn may_sit(&self, user: &User, line: &Line) -> Result<(), ErrorCode> {
        if self.current(user, line)?.seat.is_some() {
            return Err(ErrorCode::AlreadySeated);
        }
        Ok(())
    }

    // Human: The seat is taken here first and asked for at the table second, so one account can't sit down at two tables at once. The table gives it back when it has no room.
    // Agent: WRITES accounts.seat; QUEUES Message::Join in the same critical section.
    fn sit(
        &mut self,
        user: &User,
        line: &Line,
        id: MessageId,
        table: TableId,
    ) -> oneshot::Receiver<Answer> {
        let (reply, answer) = oneshot::channel();
        let message = Message::Join {
            user: user.clone(),
            line: line.clone(),
            id,
            reply,
        };
        self.tell(&table, message);
        if let Some(account) = self.accounts.get_mut(&user.id) {
            account.seat = Some(table);
        }
        answer
    }

    /// Queues something for a table. When it is gone, whoever waits for an answer hears that from
    /// the channel.
    fn tell(&self, table: &TableId, message: Message) {
        if let Some(entry) = self.tables.get(table) {
            let _ = entry.inbox.send(message);
        }
    }

    /// Six characters that are hard to mix up, and that no other table has.
    fn fresh_code(&self) -> String {
        const LETTERS: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        loop {
            let mut rng = rand::rng();
            let letters = (0..6).filter_map(|_| LETTERS.get(rng.random_range(0..LETTERS.len())));
            let code: String = letters.map(|letter| char::from(*letter)).collect();
            if !self.codes.contains_key(&code) {
                return code;
            }
        }
    }
}

/// 128 random bits as text: nobody can guess the id of a table.
fn fresh_id() -> String {
    format!("{:032x}", rand::rng().random::<u128>())
}

#[cfg(test)]
impl Hall {
    /// How many accounts, tables and codes the hall still knows.
    pub(crate) fn left_behind(&self) -> (usize, usize, usize) {
        let floor = self.floor();
        let Floor {
            accounts,
            tables,
            codes,
            ..
        } = &*floor;
        (accounts.len(), tables.len(), codes.len())
    }

    /// How many accounts are connected.
    pub(crate) fn connected(&self) -> usize {
        let floor = self.floor();
        let accounts = floor.accounts.values();
        accounts.filter(|account| account.line.is_some()).count()
    }

    /// The connection of this account.
    pub(crate) fn line_of(&self, user: &str) -> Option<Line> {
        let floor = self.floor();
        floor.accounts.get(&UserId(user.to_owned()))?.line.clone()
    }
}
