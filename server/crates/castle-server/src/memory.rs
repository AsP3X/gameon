//! A record in memory, for the tests in tokio's paused time, that can be made to fail in every way
//! a database can. What Postgres does is tested in `store_tests`.

use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use castle_engine::Step;
use futures_util::FutureExt as _;

use crate::record::{
    Entry, GameId, Keeper, Kept, Outcome, Place, SavedGame, SavedSeat, Sheet, StoreError,
};
use crate::wire::{Home, TableId, UserId};

#[derive(Default)]
pub(crate) struct Memory(Mutex<Books>);

/// What goes wrong with a write.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Trouble {
    /// It is refused.
    Fails(StoreError),
    /// It goes through, and the answer is lost.
    AnswerLost,
    /// The task that writes panics.
    Panics,
}

#[derive(Default)]
struct Books {
    /// In the order they were dealt.
    games: Vec<Game>,
    /// What happens to the writes to come, after this many good ones.
    trouble: Option<(usize, Trouble)>,
    /// Whether reads are refused.
    unreadable: Option<StoreError>,
    /// How many writes were tried.
    tried: usize,
    /// How often a game was read.
    loaded: usize,
}

#[derive(Clone)]
struct Game {
    id: GameId,
    sheet: Sheet,
    steps: Vec<Step>,
    outcome: Outcome,
    failures: u8,
}

impl Game {
    fn place(&self) -> Place {
        Place {
            game: self.id.clone(),
            table: self.sheet.table.clone(),
            code: self.sheet.code.clone(),
            open: self.sheet.open,
        }
    }

    fn seats(&self, user: &UserId) -> bool {
        self.outcome == Outcome::Running && self.sheet.people().any(|person| person == user)
    }
}

impl Memory {
    pub(crate) fn new() -> Arc<Self> {
        Arc::default()
    }

    fn books(&self) -> MutexGuard<'_, Books> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// What a server that starts now finds. The old one goes on with its own.
    pub(crate) fn as_found(&self) -> Arc<Self> {
        let games = self.books().games.clone();
        let books = Books {
            games,
            ..Books::default()
        };
        Arc::new(Self(Mutex::new(books)))
    }

    /// From now on this happens to every write.
    pub(crate) fn writes(&self, trouble: Trouble) {
        self.writes_after(0, trouble);
    }

    /// The same, after this many writes that go well.
    pub(crate) fn writes_after(&self, good: usize, trouble: Trouble) {
        self.books().trouble = Some((good, trouble));
    }

    /// From now on every read of a game or a home page is refused.
    pub(crate) fn reads(&self, error: StoreError) {
        self.books().unreadable = Some(error);
    }

    /// All is well again.
    pub(crate) fn heal(&self) {
        let mut books = self.books();
        books.trouble = None;
        books.unreadable = None;
    }

    /// How many writes were tried.
    pub(crate) fn tried(&self) -> usize {
        self.books().tried
    }

    /// How often a game was read.
    pub(crate) fn loaded(&self) -> usize {
        self.books().loaded
    }

    /// The seats of the last game, as they are written down.
    pub(crate) fn seats(&self) -> Vec<SavedSeat> {
        let books = self.books();
        books.games.last().expect("a game").sheet.seats.clone()
    }

    /// How every game stands, in the order they were dealt.
    pub(crate) fn outcomes(&self) -> Vec<Outcome> {
        let books = self.books();
        books
            .games
            .iter()
            .map(|game| game.outcome.clone())
            .collect()
    }

    fn put(&self, entry: &Entry) -> Result<(), StoreError> {
        let mut books = self.books();
        let table = &entry.sheet.table;
        let running = |game: &&Game| game.outcome == Outcome::Running;
        if entry.first == 0 {
            let mut games = books.games.iter().filter(running);
            if games.any(|game| game.sheet.table == *table) {
                return Err(StoreError::Behind);
            }
            let mut people = entry.sheet.people();
            if people.any(|user| books.games.iter().any(|game| game.seats(user))) {
                return Err(StoreError::Seated);
            }
            books.games.push(Game {
                id: entry.game.clone(),
                sheet: entry.sheet.clone(),
                steps: entry.steps.clone(),
                outcome: entry.outcome.clone(),
                failures: 0,
            });
            return Ok(());
        }
        let mut games = books.games.iter_mut();
        let game = games.find(|game| game.id == entry.game);
        let game = game.filter(|game| game.outcome == Outcome::Running);
        let game = game.ok_or(StoreError::Behind)?;
        if game.steps.len() != entry.first {
            return Err(StoreError::Behind);
        }
        game.sheet = entry.sheet.clone();
        game.steps.extend(entry.steps.iter().cloned());
        game.outcome = entry.outcome.clone();
        Ok(())
    }

    /// What is to happen to this write.
    fn trouble(&self) -> Option<Trouble> {
        let mut books = self.books();
        books.tried += 1;
        match &mut books.trouble {
            Some((good @ 1.., _)) => {
                *good -= 1;
                None
            }
            Some((_, trouble)) => Some(trouble.clone()),
            None => None,
        }
    }

    fn readable(&self) -> Result<MutexGuard<'_, Books>, StoreError> {
        let books = self.books();
        match &books.unreadable {
            Some(error) => Err(error.clone()),
            None => Ok(books),
        }
    }
}

impl Keeper for Memory {
    fn write<'a>(&'a self, entry: &'a Entry) -> Kept<'a, ()> {
        async move {
            match self.trouble() {
                None => self.put(entry),
                Some(Trouble::Fails(error)) => Err(error),
                Some(Trouble::AnswerLost) => self.put(entry).and(Err(StoreError::Slow)),
                Some(Trouble::Panics) => panic!("a test lets this table crash"),
            }
        }
        .boxed()
    }

    fn home<'a>(&'a self, user: &'a UserId) -> Kept<'a, Home> {
        async move {
            let books = self.readable()?;
            let game = books.games.iter().find(|game| game.seats(user));
            Ok(Home {
                record: None,
                running: game.and_then(|game| game.sheet.running(user)),
            })
        }
        .boxed()
    }

    fn place<'a>(&'a self, user: &'a UserId) -> Kept<'a, Option<Place>> {
        async move {
            let books = self.books();
            let game = books.games.iter().find(|game| game.seats(user));
            Ok(game.map(Game::place))
        }
        .boxed()
    }

    fn online(&self) -> Kept<'_, Vec<Place>> {
        async move {
            let books = self.books();
            let games = books.games.iter();
            let online =
                games.filter(|game| game.outcome == Outcome::Running && game.sheet.code.is_some());
            Ok(online.map(Game::place).collect())
        }
        .boxed()
    }

    fn load<'a>(&'a self, id: &'a GameId) -> Kept<'a, Option<SavedGame>> {
        async move {
            self.books().loaded += 1;
            let books = self.readable()?;
            let mut games = books.games.iter();
            let game = games.find(|game| game.id == *id && game.outcome == Outcome::Running);
            Ok(game.map(|game| SavedGame {
                id: game.id.clone(),
                sheet: game.sheet.clone(),
                steps: game.steps.clone(),
            }))
        }
        .boxed()
    }

    fn failed<'a>(&'a self, table: &'a TableId) -> Kept<'a, Option<Place>> {
        async move {
            let mut books = self.books();
            let mut games = books.games.iter_mut();
            let game =
                games.find(|game| game.sheet.table == *table && game.outcome == Outcome::Running);
            let Some(game) = game else { return Ok(None) };
            game.failures += 1;
            if game.failures > 1 {
                game.outcome = Outcome::Ended;
                return Ok(None);
            }
            Ok(Some(game.place()))
        }
        .boxed()
    }
}
