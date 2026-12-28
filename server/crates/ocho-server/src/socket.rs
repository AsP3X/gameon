//! One connection: reads its frames, writes what the room sends, and notices when it is gone.

use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket};
use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval_at, sleep_until, timeout};

use crate::room::{ClientMsg, Room, User};

/// How long the server puts up with a connection that says nothing.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// Between two pings. Every browser answers them by itself.
    pub ping: Duration,
    /// Without a sign of life. Then the player has no connection any more.
    pub silence: Duration,
    /// How long one frame may take to go out.
    pub send: Duration,
}

impl Default for Limits {
    /// The same times as `castle-server`.
    fn default() -> Self {
        Self {
            ping: Duration::from_secs(20),
            silence: Duration::from_secs(50),
            send: Duration::from_secs(10),
        }
    }
}

// Human: One task for each socket. A network that just goes away closes nothing, so the server pings, and a page that has not answered for a while is gone. Only then can the table say so.
// Agent: OWNS the socket; CALLS Room::attach, handle and detach; ENDS on a close, an error, a newer socket for the account, a send that takes too long, or silence.
pub async fn drive(room: Arc<Room>, user: User, mut socket: WebSocket, limits: Limits) {
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let generation = room.attach(user.id.clone(), tx).await;
    let mut pings = interval_at(Instant::now() + limits.ping, limits.ping);
    pings.set_missed_tick_behavior(MissedTickBehavior::Delay);
    let mut heard = Instant::now();
    loop {
        let frame = tokio::select! {
            outgoing = rx.recv() => {
                let Some(text) = outgoing else { break };
                Message::Text(text.into())
            }
            incoming = socket.recv() => {
                let Some(Ok(message)) = incoming else { break };
                heard = Instant::now();
                let Message::Text(text) = message else { continue };
                if let Ok(msg) = serde_json::from_str::<ClientMsg>(&text) {
                    room.handle(&user, msg).await;
                    continue;
                }
                let bad = r#"{"t":"err","re":0,"code":"VALIDATION","message":"bad message"}"#;
                Message::Text(bad.into())
            }
            _ = pings.tick() => Message::Ping(Vec::new().into()),
            () = sleep_until(heard + limits.silence) => break,
        };
        if !matches!(timeout(limits.send, socket.send(frame)).await, Ok(Ok(()))) {
            break;
        }
    }
    room.detach(&user.id, generation).await;
}

#[cfg(test)]
mod tests {
    use std::net::Ipv4Addr;
    use std::sync::Arc;
    use std::time::Duration;

    use axum::Router;
    use axum::extract::ws::WebSocketUpgrade;
    use axum::extract::{Path, State};
    use axum::response::Response;
    use axum::routing::get;
    use futures_util::{SinkExt, StreamExt};
    use tokio::net::TcpListener;
    use tokio::time::{sleep, timeout};
    use tokio_tungstenite::connect_async;
    use tokio_tungstenite::tungstenite::Message;

    use super::{Limits, drive};
    use crate::room::{Room, User};

    const SHORT: Limits = Limits {
        ping: Duration::from_millis(40),
        silence: Duration::from_millis(200),
        send: Duration::from_secs(1),
    };

    async fn enter(
        State(room): State<Arc<Room>>,
        Path(name): Path<String>,
        ws: WebSocketUpgrade,
    ) -> Response {
        let user = User {
            id: name.clone(),
            name,
        };
        ws.on_upgrade(move |socket| drive(room, user, socket, SHORT))
    }

    /// A server of its own. Returns its room and where it listens.
    async fn serve() -> (Arc<Room>, String) {
        let room = Room::new();
        let app = Router::new()
            .route("/{name}", get(enter))
            .with_state(Arc::clone(&room));
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .expect("a port");
        let address = listener.local_addr().expect("address");
        tokio::spawn(async move { axum::serve(listener, app).await });
        (room, format!("ws://{address}"))
    }

    #[tokio::test]
    async fn a_page_that_answers_the_pings_stays_connected() {
        let (room, at) = serve().await;
        let (mut page, _) = connect_async(format!("{at}/ana")).await.expect("connect");
        // Reading is what answers a ping.
        let _ = timeout(Duration::from_millis(600), async {
            while page.next().await.is_some() {}
        })
        .await;
        assert!(room.is_connected("ana").await);
        page.send(Message::Text(r#"{"t":"hello","id":7}"#.into()))
            .await
            .expect("send");
        let answer = loop {
            if let Message::Text(text) = page.next().await.expect("frame").expect("frame") {
                break text;
            }
        };
        assert_eq!(answer.as_str(), r#"{"t":"ok","re":7}"#);
    }

    #[tokio::test]
    async fn a_page_that_has_gone_silent_is_no_longer_connected() {
        let (room, at) = serve().await;
        // Never read again, so no ping is answered: the network is gone, and nothing was closed.
        let (_page, _) = connect_async(format!("{at}/ana")).await.expect("connect");
        assert!(room.is_connected("ana").await);
        sleep(Duration::from_millis(600)).await;
        assert!(!room.is_connected("ana").await);
    }
}
