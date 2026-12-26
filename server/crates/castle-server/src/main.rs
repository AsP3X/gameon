//! Castle Combo's lobby and table server.
//!
//! Listens on `CASTLE_HOST`:`CASTLE_PORT`, or `127.0.0.1:8093`. This process does not serve
//! accounts: a player signs in on the API, and this server reads the same `skt_session` cookie.
//! With `CASTLE_ENABLED` set to anything but `1` only the health check answers, and no database is
//! needed.

use std::io::{Error, ErrorKind};

use castle_server::{App, Waits, closed_router, open_router, switched_on};
use tracing_subscriber::EnvFilter;

/// What is logged when `RUST_LOG` says nothing.
const LOG: &str = "info,sqlx=warn";

#[tokio::main]
async fn main() -> Result<(), Error> {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(LOG));
    tracing_subscriber::fmt().with_env_filter(filter).init();
    let address = listen_on()?;
    let router = if switched_on(setting("CASTLE_ENABLED").as_deref()) {
        open_router(connect().await?)
    } else {
        tracing::info!("castle combo is switched off: only the health check answers");
        closed_router()
    };
    let listener = tokio::net::TcpListener::bind(&address).await?;
    tracing::info!("castle combo listening on {address}");
    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown())
        .await
}

/// The game's own part: the database, the clock and the site's address.
async fn connect() -> Result<App, Error> {
    let database = setting("DATABASE_URL")
        .ok_or_else(|| Error::new(ErrorKind::InvalidInput, "DATABASE_URL is required"))?;
    let waits = if setting("CASTLE_FAST").as_deref() == Some("1") {
        tracing::warn!(
            "CASTLE_FAST is on: every wait of a game is 20 times shorter, for tests only"
        );
        Waits::fast()
    } else {
        Waits::default()
    };
    let origin = setting("SKT_PUBLIC_ORIGIN");
    let origin = origin.map(|origin| origin.trim().trim_end_matches('/').to_owned());
    App::connect(&database, waits, origin)
        .await
        .map_err(Error::other)
}

fn setting(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

fn listen_on() -> Result<String, Error> {
    let host = setting("CASTLE_HOST").unwrap_or_else(|| "127.0.0.1".to_owned());
    let port = setting("CASTLE_PORT").unwrap_or_else(|| "8093".to_owned());
    if port.parse::<u16>().is_err() {
        let message = "CASTLE_PORT is not a tcp port";
        return Err(Error::new(ErrorKind::InvalidInput, message));
    }
    Ok(format!("{host}:{port}"))
}

/// Ctrl-C, and SIGTERM where there is one: that is how Docker stops a container.
async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        if let Ok(mut terminate) = signal(SignalKind::terminate()) {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {}
                _ = terminate.recv() => {}
            }
            return;
        }
    }
    let _ = tokio::signal::ctrl_c().await;
}
