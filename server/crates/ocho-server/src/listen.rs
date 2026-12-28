//! How this server takes connections.

use axum::serve::{ListenerExt, TapIo};
use tokio::net::{TcpListener, TcpStream};

/// The open port, as [`listen`] returns it.
pub(crate) type Port = TapIo<TcpListener, fn(&mut TcpStream)>;

/// Opens the port. Every connection it takes sends a message the moment it is written.
///
/// # Errors
///
/// The address is not one of this machine's, or it is taken.
// Human: By default a small message waits until the one before it is confirmed, and Linux confirms
// up to 40 ms late. An answer right behind a table update reached the player that much later.
// Agent: CALLS TcpListener::bind; WRITES TCP_NODELAY on every accepted stream; RETURNS the listener.
pub(crate) async fn listen(address: &str) -> std::io::Result<Port> {
    let port = TcpListener::bind(address).await?;
    Ok(port.tap_io(send_at_once))
}

/// A connection that refuses the setting still works, only slower.
fn send_at_once(stream: &mut TcpStream) {
    if let Err(error) = stream.set_nodelay(true) {
        tracing::warn!("a connection may hold back small messages: {error}");
    }
}

#[cfg(test)]
mod tests {
    use std::net::SocketAddr;

    use axum::serve::Listener;

    use super::*;

    #[tokio::test]
    async fn a_connection_does_not_hold_back_a_small_message() {
        let mut port = listen("127.0.0.1:0").await.expect("port");
        let address: SocketAddr = port.local_addr().expect("address");
        let _player = TcpStream::connect(address).await.expect("connect");
        let (taken, _) = port.accept().await;
        assert!(taken.nodelay().expect("setting"));
    }
}
