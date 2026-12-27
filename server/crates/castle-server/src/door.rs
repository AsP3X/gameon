//! The way in: the routes, which pages may connect, and who is behind a connection. What is said
//! over it afterwards is the business of `socket`.

use std::sync::Arc;

use axum::extract::State;
use axum::extract::ws::WebSocketUpgrade;
use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use serde_json::json;
use sha2::{Digest, Sha256};
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use thiserror::Error;

use crate::clock::Waits;
use crate::hall::{Hall, House, User};
use crate::record::StoreError;
use crate::socket::{Limits, Rate, drive};
use crate::store::{MIGRATIONS, Store, within};
use crate::wire::{ErrorCode, UserId};

/// The longest message a page may send, in bytes. A longer one is never read into memory.
const LONGEST: usize = 4096;

/// Whether this value of `CASTLE_ENABLED` turns the game on. Anything but `1` leaves it off, as in
/// the page's config.
#[must_use]
pub fn switched_on(value: Option<&str>) -> bool {
    value == Some("1")
}

/// The running server.
#[derive(Clone)]
pub struct App(pub(crate) Arc<Inner>);

pub(crate) struct Inner {
    pub(crate) hall: Arc<Hall>,
    /// The shared database, for nothing but the sessions.
    sessions: PgPool,
    pub(crate) rate: Rate,
    pub(crate) limits: Limits,
    /// The site's own origin, besides local pages.
    origin: Option<String>,
}

/// Why the server can't start.
#[derive(Debug, Error)]
pub enum StartError {
    /// The database can't be reached.
    #[error("the database can't be reached: {0}")]
    Database(#[from] sqlx::Error),
    /// The database has no sessions to read.
    #[error("the sessions can't be read: {0}")]
    Sessions(#[source] StoreError),
    /// The shared migrations don't fit the database.
    #[error("the database can't be migrated: {0}")]
    Migrations(#[from] sqlx::migrate::MigrateError),
    /// The running games can't be read.
    #[error("the running games can't be read: {0}")]
    Games(#[from] StoreError),
}

impl App {
    // Human: Every server applies the shared migrations when it starts, whichever is first. sqlx holds a lock while it does, so they don't get in each other's way. The sessions have connections of their own: when every table waits for the database, whoever connects doesn't have to queue behind them.
    // Agent: DB connect twice (5 for the games, 2 for the sessions), migrate, one read of sessions, then the running games come back; RETURNS before anybody can connect.
    /// Connects to the shared database and brings the running games back. `origin` is the site's
    /// own, such as `https://tavern.example`; local pages are always let in.
    ///
    /// # Errors
    ///
    /// The database can't be reached or migrated, or its sessions or games can't be read.
    pub async fn connect(
        database: &str,
        waits: Waits,
        origin: Option<String>,
    ) -> Result<Self, StartError> {
        let pool = |most| PgPoolOptions::new().max_connections(most).connect(database);
        let games = pool(5).await?;
        MIGRATIONS.run(&games).await?;
        let sessions = pool(2).await?;
        let house = House::new(waits, Arc::new(Store::new(games)));
        let app = Self::new(sessions, house, Limits::default(), origin);
        app.0.user("").await.map_err(StartError::Sessions)?;
        app.0.hall.reopen().await?;
        Ok(app)
    }

    pub(crate) fn new(
        sessions: PgPool,
        house: House,
        limits: Limits,
        origin: Option<String>,
    ) -> Self {
        Self(Arc::new(Inner {
            hall: Hall::new(house),
            sessions,
            rate: Rate::default(),
            limits,
            origin,
        }))
    }

    #[cfg(test)]
    pub(crate) fn hall(&self) -> &Arc<Hall> {
        &self.0.hall
    }
}

// ---------------------------------------------------------------- the routes

/// The routes while the game is on.
pub fn open_router(app: App) -> Router {
    let socket = Router::new().route("/castle/v1/ws", get(socket));
    closed_router().merge(socket.with_state(app))
}

/// The routes while the game is off: only the health check answers.
pub fn closed_router() -> Router {
    Router::new()
        .route(
            "/castle/v1/health",
            get(async || Json(json!({ "ok": true }))),
        )
        .fallback(async || Closed(ErrorCode::NotFound, "There is nothing here."))
}

/// A request that is turned away, in the error shape of the other servers.
#[derive(Debug)]
struct Closed(ErrorCode, &'static str);

impl From<ErrorCode> for Closed {
    fn from(code: ErrorCode) -> Self {
        Self(code, code.message())
    }
}

impl IntoResponse for Closed {
    fn into_response(self) -> Response {
        let Self(code, message) = self;
        let status = match code {
            ErrorCode::Validation => StatusCode::BAD_REQUEST,
            ErrorCode::Unauthenticated => StatusCode::UNAUTHORIZED,
            ErrorCode::Forbidden => StatusCode::FORBIDDEN,
            ErrorCode::NotFound => StatusCode::NOT_FOUND,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let body = json!({ "error": { "code": code, "message": message } });
        (status, Json(body)).into_response()
    }
}

// Human: A page of another site can open a socket and the browser adds the cookie, so the origin is asked for first and the session second.
// Agent: HTTP GET /castle/v1/ws; READS Origin, the skt_session cookie; DB sessions, users (read only); RETURNS 403, 401, 400 or 500 in the error envelope, else upgrades and runs `drive`.
async fn socket(
    State(app): State<App>,
    headers: HeaderMap,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
) -> Result<Response, Closed> {
    let origin = headers.get(header::ORIGIN).and_then(|it| it.to_str().ok());
    if !origin.is_some_and(|origin| may_connect(origin, app.0.origin.as_deref())) {
        return Err(ErrorCode::Forbidden.into());
    }
    let token = session_cookie(&headers).ok_or(ErrorCode::Unauthenticated)?;
    let user = app.0.user(token).await.map_err(|_| ErrorCode::Internal)?;
    let user = user.ok_or(ErrorCode::Unauthenticated)?;
    let upgrade = upgrade.map_err(|_| ErrorCode::Validation)?;
    let upgrade = upgrade.max_message_size(LONGEST).max_frame_size(LONGEST);
    Ok(upgrade.on_upgrade(move |socket| drive(app, user, socket)))
}

/// `http://localhost` and `http://127.0.0.1`, with or without a port, and the site's own origin.
/// The same rule as in `skt-server`.
fn may_connect(origin: &str, site: Option<&str>) -> bool {
    let local = origin
        .strip_prefix("http://localhost")
        .or_else(|| origin.strip_prefix("http://127.0.0.1"));
    local.is_some_and(|rest| rest.is_empty() || rest.starts_with(':'))
        || site.is_some_and(|site| !site.is_empty() && site == origin)
}

fn session_cookie(headers: &HeaderMap) -> Option<&str> {
    let cookies = headers.get(header::COOKIE)?.to_str().ok()?;
    cookies.split(';').find_map(|cookie| {
        let (name, token) = cookie.trim().split_once('=')?;
        (name == "skt_session").then_some(token)
    })
}

impl Inner {
    // Human: The database only knows the hash of a token. Whoever connects waits for this answer, so it has to come soon or not at all.
    // Agent: DB sessions, users (read only) over the sessions' own pool; RETURNS Slow after Limits::session; LOGS a failure in store::within, never the token.
    /// The account behind this session token.
    async fn user(&self, token: &str) -> Result<Option<User>, StoreError> {
        let hash = Sha256::digest(token.as_bytes()).to_vec();
        within(self.limits.session, "session", async {
            let found: Option<(String, String)> = sqlx::query_as(
                "SELECT users.id, users.name FROM sessions \
                 JOIN users ON users.id = sessions.user_id \
                 WHERE sessions.token_hash = $1 AND sessions.expires_at > now()",
            )
            .bind(hash)
            .fetch_optional(&self.sessions)
            .await?;
            Ok(found.map(|(id, name)| User {
                id: UserId(id),
                name,
            }))
        })
        .await
    }
}

#[cfg(test)]
mod tests {
    use axum::http::{HeaderMap, HeaderValue, header};

    use super::{may_connect, session_cookie, switched_on};

    /// The cases of `skt-server/src/origin.rs`.
    #[test]
    fn local_pages_are_allowed() {
        assert!(may_connect("http://localhost", None));
        assert!(may_connect("http://localhost:5173", None));
        assert!(may_connect("http://localhost:54659", None));
        assert!(may_connect("http://127.0.0.1:8080", None));
        assert!(!may_connect("http://localhost.evil.com", None));
        assert!(!may_connect("https://localhost:5173", None));
        assert!(!may_connect("http://example.com", None));
        let site = Some("https://tavern.example");
        assert!(may_connect("https://tavern.example", site));
        assert!(!may_connect("https://tavern.example.evil", site));
        assert!(!may_connect("https://tavern.example", None));
        assert!(!may_connect("", Some("")));
    }

    #[test]
    fn it_is_on_for_exactly_one() {
        assert!(switched_on(Some("1")));
        for other in [None, Some(""), Some("0"), Some("true"), Some(" 1")] {
            assert!(!switched_on(other), "{other:?}");
        }
    }

    #[test]
    fn the_session_is_found_among_other_cookies() {
        let with = |value: &'static str| {
            let mut headers = HeaderMap::new();
            headers.insert(header::COOKIE, HeaderValue::from_static(value));
            session_cookie(&headers).map(str::to_owned)
        };
        assert_eq!(with("a=b; skt_session=x=y; c=d").as_deref(), Some("x=y"));
        assert_eq!(with("not_skt_session=x"), None);
        assert_eq!(session_cookie(&HeaderMap::new()), None);
    }
}
