//! Who is behind a session cookie. Accounts stay on the API: this only reads its `sessions`.

use sha2::{Digest, Sha256};
use tokio_postgres::NoTls;

use crate::room::User;

/// The account database.
pub struct Accounts {
    db: tokio_postgres::Client,
}

impl Accounts {
    /// Connect to the account database. The connection is driven on its own task.
    ///
    /// # Errors
    ///
    /// The database rejected the URL or the connection.
    pub async fn connect(url: &str) -> Result<Self, tokio_postgres::Error> {
        let (db, connection) = tokio_postgres::connect(url, NoTls).await?;
        tokio::spawn(async move {
            if let Err(err) = connection.await {
                tracing::error!("postgres connection closed: {err}");
            }
        });
        Ok(Self { db })
    }

    /// The account for this session cookie.
    ///
    /// # Errors
    ///
    /// The cookie is unknown, expired, or the database failed.
    pub async fn user(&self, token: &str) -> Result<User, ()> {
        let hash = hash_token(token);
        let user_id: Option<String> = self
            .db
            .query_opt(
                "UPDATE sessions SET last_used = now(), expires_at = now() + interval '30 days' WHERE token_hash = $1 AND expires_at > now() RETURNING user_id",
                &[&hash.as_slice()],
            )
            .await
            .map_err(|_| ())?
            .map(|row| row.get(0));
        let Some(user_id) = user_id else {
            return Err(());
        };
        let name: String = self
            .db
            .query_one("SELECT name FROM users WHERE id = $1", &[&user_id])
            .await
            .map_err(|_| ())?
            .get(0);
        Ok(User { id: user_id, name })
    }
}

/// SHA-256 of the cookie, the same bytes `sessions.token_hash` stores.
fn hash_token(token: &str) -> [u8; 32] {
    let digest = Sha256::digest(token.as_bytes());
    let mut hash = [0u8; 32];
    hash.copy_from_slice(&digest);
    hash
}
