//! The record in Postgres: every game step by step, who sits at one, and what came of it.
//!
//! The log of a game holds what nobody may see. It is read for the task of a table alone, and an
//! error tells what the database said of it, but never the row it was about.

use std::future::Future;
use std::time::Duration;

use futures_util::FutureExt as _;
use sqlx::error::ErrorKind;
use sqlx::migrate::Migrator;
use sqlx::{PgConnection, PgPool, Row as _};
use tokio::time::timeout;

use crate::record::{
    Entry, GameId, Keeper, Kept, Outcome, Place, SavedGame, SavedResult, Sheet, StoreError,
};
use crate::wire::{Home, Record, TableId, UserId};

/// The migrations that all servers of the site share.
pub(crate) static MIGRATIONS: Migrator = sqlx::migrate!("../../migrations/postgres");

/// How long the database may take for one thing. A player waits for the answer, and the others at
/// the table for the move.
const PATIENCE: Duration = Duration::from_secs(5);

/// How often a game may bring its table down before it is ended.
const MAX_FAILURES: i32 = 2;

/// Keeps the games in the database that all servers of the site share.
#[derive(Debug, Clone)]
pub struct Store {
    database: PgPool,
    /// How long the database may take for one thing.
    pub(crate) patience: Duration,
}

impl From<sqlx::Error> for StoreError {
    // Human: Only what the error says of itself is kept. The rest of what Postgres sends can hold the row it refused, and that row can be the order of the decks.
    // Agent: READS the constraint of a unique violation: castle_seated_pkey=Seated; castle_log_pkey, castle_games_pkey, castle_games_running=Behind; everything else keeps its Display text and loses Debug and DETAIL.
    fn from(error: sqlx::Error) -> Self {
        if let sqlx::Error::Database(refused) = &error
            && refused.kind() == ErrorKind::UniqueViolation
        {
            match refused.constraint() {
                Some("castle_seated_pkey") => return Self::Seated,
                Some("castle_log_pkey" | "castle_games_pkey" | "castle_games_running") => {
                    return Self::Behind;
                }
                _ => {}
            }
        }
        Self::Database(error.to_string())
    }
}

impl Store {
    pub(crate) const fn new(database: PgPool) -> Self {
        Self {
            database,
            patience: PATIENCE,
        }
    }

    // Human: One transaction holds the steps, the seats and the results, so no game is over without its result, and no result stands without its last move. Two games can't claim the same account either: the key of castle_seated is the account.
    // Agent: DB tx; WRITES castle_games, castle_log, castle_seated, castle_results; RETURNS Behind when the game is not running any more or has other steps than the writer knows of, Seated when a person sits elsewhere; nothing is written on any error but Slow.
    async fn write(&self, entry: &Entry) -> Result<(), StoreError> {
        let mut tx = self.database.begin().await?;
        if entry.first == 0 {
            begin(&mut tx, entry).await?;
        } else {
            go_on(&mut tx, entry).await?;
        }
        seat(&mut tx, entry).await?;
        add_steps(&mut tx, entry).await?;
        if let Outcome::Finished(results) = &entry.outcome {
            add_results(&mut tx, &entry.game, results).await?;
        }
        tx.commit().await?;
        Ok(())
    }

    /// The home page of somebody: their games, wins and best castle, and the game they sit at.
    /// Without a game that counts there is no record.
    ///
    /// # Errors
    ///
    /// The database fails, or what it holds of the running game makes no sense.
    pub async fn home(&self, user: &UserId) -> Result<Home, StoreError> {
        let (games, wins, best): (i64, i64, Option<i32>) = sqlx::query_as(
            "SELECT count(*), count(*) FILTER (WHERE place = 1), max(total) \
             FROM castle_results WHERE user_id = $1 AND counted",
        )
        .bind(&user.0)
        .fetch_one(&self.database)
        .await?;
        let record = best.map(|best| Record {
            games: u32::try_from(games).unwrap_or(u32::MAX),
            wins: u32::try_from(wins).unwrap_or(u32::MAX),
            best,
        });
        let row = sqlx::query(
            "SELECT game.table_id, game.code, game.open, game.host, game.turn, game.active, \
             game.seats FROM castle_seated AS seated \
             JOIN castle_games AS game ON game.id = seated.game_id \
             WHERE seated.user_id = $1 AND game.outcome = 'running'",
        )
        .bind(&user.0)
        .fetch_optional(&self.database)
        .await?;
        let running = match row {
            Some(row) => sheet(&row)?.running(user),
            None => None,
        };
        Ok(Home { record, running })
    }

    async fn place(&self, user: &UserId) -> Result<Option<Place>, StoreError> {
        let row = sqlx::query(
            "SELECT game.id, game.table_id, game.code, game.open FROM castle_seated AS seated \
             JOIN castle_games AS game ON game.id = seated.game_id \
             WHERE seated.user_id = $1 AND game.outcome = 'running'",
        )
        .bind(&user.0)
        .fetch_optional(&self.database)
        .await?;
        row.as_ref().map(place).transpose()
    }

    async fn online(&self) -> Result<Vec<Place>, StoreError> {
        let rows = sqlx::query(
            "SELECT id, table_id, code, open FROM castle_games \
             WHERE outcome = 'running' AND NOT solo ORDER BY started_at",
        )
        .fetch_all(&self.database)
        .await?;
        rows.iter().map(place).collect()
    }

    // Human: This is the only place that reads hidden cards. A step that is no step is reported as unreadable and not quoted.
    // Agent: DB read castle_games, castle_log in one statement, so both are from the same moment; RETURNS None only when the game is not running, so whoever was sent here by `place` never comes round again for the same game; Unreadable for a missing step, also when all are, or bad JSON.
    async fn load(&self, id: &GameId) -> Result<Option<SavedGame>, StoreError> {
        let rows = sqlx::query(
            "SELECT game.table_id, game.code, game.open, game.host, game.turn, game.active, \
             game.seats, game.steps, log.seq, log.body FROM castle_games AS game \
             LEFT JOIN castle_log AS log ON log.game_id = game.id \
             WHERE game.id = $1 AND game.outcome = 'running' ORDER BY log.seq",
        )
        .bind(&id.0)
        .fetch_all(&self.database)
        .await?;
        let Some(first) = rows.first() else {
            return Ok(None);
        };
        let sheet = sheet(first)?;
        let count: i32 = first.try_get("steps")?;
        if number(rows.len())? != count {
            return Err(StoreError::Unreadable);
        }
        let steps = (0i32..).zip(&rows).map(|(expected, row)| {
            let seq: Option<i32> = row.try_get("seq")?;
            let body: Option<&str> = row.try_get("body")?;
            let body = body.filter(|_| seq == Some(expected));
            let body = body.ok_or(StoreError::Unreadable)?;
            serde_json::from_str(body).map_err(|_| StoreError::Unreadable)
        });
        let steps = steps.collect::<Result<_, _>>()?;
        Ok(Some(SavedGame {
            id: id.clone(),
            sheet,
            steps,
        }))
    }

    // Human: The count is on the game and in the database, so it is the same after a restart, and a game that brings its table down each time is tried once more and no more.
    // Agent: DB tx; WRITES castle_games.failures, and outcome=ended with castle_seated cleared at the limit; RETURNS None when nothing is left to bring back.
    async fn failed(&self, table: &TableId) -> Result<Option<Place>, StoreError> {
        let mut tx = self.database.begin().await?;
        let row = sqlx::query(
            "UPDATE castle_games SET failures = failures + 1, \
             outcome = CASE WHEN failures + 1 >= $2 THEN 'ended' ELSE outcome END, \
             ended_at = CASE WHEN failures + 1 >= $2 THEN now() ELSE ended_at END \
             WHERE table_id = $1 AND outcome = 'running' \
             RETURNING id, table_id, code, open, outcome",
        )
        .bind(&table.0)
        .bind(MAX_FAILURES)
        .fetch_optional(&mut *tx)
        .await?;
        let Some(row) = row else {
            return Ok(None);
        };
        let outcome: String = row.try_get("outcome")?;
        let place = place(&row)?;
        let again = outcome == "running";
        if !again {
            sqlx::query("DELETE FROM castle_seated WHERE game_id = $1")
                .bind(&place.game.0)
                .execute(&mut *tx)
                .await?;
        }
        tx.commit().await?;
        Ok(again.then_some(place))
    }
}

/// The first entry of a game.
async fn begin(tx: &mut PgConnection, entry: &Entry) -> Result<(), StoreError> {
    let sheet = &entry.sheet;
    sqlx::query(
        "INSERT INTO castle_games \
         (id, table_id, code, solo, open, host, turn, active, seats, steps) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
    )
    .bind(&entry.game.0)
    .bind(&sheet.table.0)
    .bind(&sheet.code)
    .bind(sheet.code.is_none())
    .bind(sheet.open)
    .bind(&sheet.host.0)
    .bind(i32::from(sheet.turn))
    .bind(i32::from(sheet.active))
    .bind(seats(sheet)?)
    .bind(number(entry.steps.len())?)
    .execute(tx)
    .await?;
    Ok(())
}

// Human: Whoever writes says how many steps they know of. A table that has missed one would otherwise write its old idea of the seats over the newer one, also when it adds no step itself.
// Agent: DB row lock on castle_games until the transaction ends; RETURNS Behind unless running and steps = entry.first.
/// Every entry after the first.
async fn go_on(tx: &mut PgConnection, entry: &Entry) -> Result<(), StoreError> {
    let sheet = &entry.sheet;
    let outcome = match entry.outcome {
        Outcome::Running => "running",
        Outcome::Finished(_) => "finished",
        Outcome::Ended => "ended",
    };
    let changed = sqlx::query(
        "UPDATE castle_games SET host = $2, turn = $3, active = $4, seats = $5, outcome = $6, \
         ended_at = CASE WHEN $6 = 'running' THEN NULL ELSE now() END, steps = $7 + $8 \
         WHERE id = $1 AND outcome = 'running' AND steps = $7",
    )
    .bind(&entry.game.0)
    .bind(&sheet.host.0)
    .bind(i32::from(sheet.turn))
    .bind(i32::from(sheet.active))
    .bind(seats(sheet)?)
    .bind(outcome)
    .bind(number(entry.first)?)
    .bind(number(entry.steps.len())?)
    .execute(tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(StoreError::Behind);
    }
    Ok(())
}

// Human: The seats are those of the entry, whatever stood here before. A table may not know that somebody's leaving was stored, and then they still play, and need their seat after a restart.
// Agent: DB DELETE and INSERT on castle_seated within the caller's transaction; a person who sits at another game violates castle_seated_pkey, which is Seated.
/// Whoever still holds a seat in a running game is seated, and nobody else.
async fn seat(tx: &mut PgConnection, entry: &Entry) -> Result<(), StoreError> {
    let running = entry.outcome == Outcome::Running;
    let people = entry.sheet.people().filter(|_| running);
    let people: Vec<&str> = people.map(|user| user.0.as_str()).collect();
    sqlx::query("DELETE FROM castle_seated WHERE game_id = $1 AND user_id <> ALL ($2)")
        .bind(&entry.game.0)
        .bind(&people)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO castle_seated (user_id, game_id) \
         SELECT user_id, $1 FROM UNNEST($2::text[]) AS person (user_id) \
         WHERE NOT EXISTS (SELECT FROM castle_seated AS seated \
         WHERE seated.user_id = person.user_id AND seated.game_id = $1)",
    )
    .bind(&entry.game.0)
    .bind(&people)
    .execute(tx)
    .await?;
    Ok(())
}

async fn add_steps(tx: &mut PgConnection, entry: &Entry) -> Result<(), StoreError> {
    let mut numbers = Vec::new();
    let mut bodies = Vec::new();
    for (seq, step) in (entry.first..).zip(&entry.steps) {
        numbers.push(number(seq)?);
        bodies.push(serde_json::to_string(step).map_err(|_| StoreError::Unreadable)?);
    }
    sqlx::query(
        "INSERT INTO castle_log (game_id, seq, body) \
         SELECT $1, seq, body FROM UNNEST($2::int[], $3::text[]) AS step (seq, body)",
    )
    .bind(&entry.game.0)
    .bind(&numbers)
    .bind(&bodies)
    .execute(tx)
    .await?;
    Ok(())
}

async fn add_results(
    tx: &mut PgConnection,
    game: &GameId,
    results: &[SavedResult],
) -> Result<(), StoreError> {
    for (seat, result) in (0i32..).zip(results) {
        sqlx::query(
            "INSERT INTO castle_results (game_id, seat, user_id, total, place, gold, counted) \
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(&game.0)
        .bind(seat)
        .bind(result.user.as_ref().map(|user| &user.0))
        .bind(result.total)
        .bind(i32::from(result.place))
        .bind(i32::from(result.gold))
        .bind(result.counted)
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}

/// A count as the database has it.
fn number(count: usize) -> Result<i32, StoreError> {
    i32::try_from(count).map_err(|_| StoreError::Unreadable)
}

fn seats(sheet: &Sheet) -> Result<String, StoreError> {
    serde_json::to_string(&sheet.seats).map_err(|_| StoreError::Unreadable)
}

fn sheet(row: &sqlx::postgres::PgRow) -> Result<Sheet, StoreError> {
    let (turn, active): (i32, i32) = (row.try_get("turn")?, row.try_get("active")?);
    let seats: &str = row.try_get("seats")?;
    Ok(Sheet {
        table: TableId(row.try_get("table_id")?),
        code: row.try_get("code")?,
        open: row.try_get("open")?,
        host: UserId(row.try_get("host")?),
        turn: u16::try_from(turn).map_err(|_| StoreError::Unreadable)?,
        active: u8::try_from(active).map_err(|_| StoreError::Unreadable)?,
        seats: serde_json::from_str(seats).map_err(|_| StoreError::Unreadable)?,
    })
}

fn place(row: &sqlx::postgres::PgRow) -> Result<Place, StoreError> {
    Ok(Place {
        game: GameId(row.try_get("id")?),
        table: TableId(row.try_get("table_id")?),
        code: row.try_get("code")?,
        open: row.try_get("open")?,
    })
}

// Human: A database that hangs must not hang the tables with it, nor whoever connects. Whatever takes too long counts as failed, though it may still be done later; the table finds that out with its next write.
// Agent: RETURNS Slow after `patience` and drops the work, which rolls an open transaction back; LOGS each failure once with what was tried, never an account or a card.
pub(crate) async fn within<T>(
    patience: Duration,
    what: &'static str,
    work: impl Future<Output = Result<T, StoreError>> + Send,
) -> Result<T, StoreError> {
    let answer = timeout(patience, work).await;
    let answer = answer.unwrap_or(Err(StoreError::Slow));
    if let Err(error) = &answer {
        tracing::error!(%error, what, "the database failed");
    }
    answer
}

impl Keeper for Store {
    fn write<'a>(&'a self, entry: &'a Entry) -> Kept<'a, ()> {
        within(self.patience, "write", Self::write(self, entry)).boxed()
    }

    fn home<'a>(&'a self, user: &'a UserId) -> Kept<'a, Home> {
        within(self.patience, "home", Self::home(self, user)).boxed()
    }

    fn place<'a>(&'a self, user: &'a UserId) -> Kept<'a, Option<Place>> {
        within(self.patience, "place", Self::place(self, user)).boxed()
    }

    fn online(&self) -> Kept<'_, Vec<Place>> {
        within(self.patience, "online", Self::online(self)).boxed()
    }

    fn load<'a>(&'a self, game: &'a GameId) -> Kept<'a, Option<SavedGame>> {
        within(self.patience, "load", Self::load(self, game)).boxed()
    }

    fn failed<'a>(&'a self, table: &'a TableId) -> Kept<'a, Option<Place>> {
        within(self.patience, "failed", Self::failed(self, table)).boxed()
    }
}
