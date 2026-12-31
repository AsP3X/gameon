//! The way back to one connection: a short queue, so that a page that doesn't read never holds up
//! the table it sits at.

use std::sync::Arc;

use castle_engine::StepError;
use tokio::sync::{Notify, mpsc};

use crate::record::StoreError;
use crate::wire::{ErrorCode, MessageId, ServerFrame};

/// How many messages may wait for one connection. A game sends a few in a second, so a queue this
/// long means that nobody reads.
pub(crate) const QUEUE: usize = 64;

/// Something for the socket.
#[derive(Debug)]
pub(crate) enum Out {
    /// A server frame as JSON.
    Text(String),
    /// Close with this code. Nothing after it is sent.
    Close(u16),
}

/// The sending end. The hall and the table hold copies of it.
#[derive(Debug, Clone)]
pub(crate) struct Line {
    queue: mpsc::Sender<Out>,
    cut: Arc<Notify>,
}

/// The receiving end, held by the task of the socket.
#[derive(Debug)]
pub(crate) struct Outbox {
    queue: mpsc::Receiver<Out>,
    cut: Arc<Notify>,
}

impl Line {
    pub(crate) fn new() -> (Self, Outbox) {
        let (sender, receiver) = mpsc::channel(QUEUE);
        let cut = Arc::new(Notify::new());
        let line = Self {
            queue: sender,
            cut: Arc::clone(&cut),
        };
        let outbox = Outbox {
            queue: receiver,
            cut,
        };
        (line, outbox)
    }

    /// Whether both belong to one connection.
    pub(crate) fn is(&self, other: &Self) -> bool {
        self.queue.same_channel(&other.queue)
    }

    /// Queues a frame.
    pub(crate) fn send(&self, frame: &ServerFrame) {
        match serde_json::to_string(frame) {
            Ok(text) => self.push(Out::Text(text)),
            Err(error) => tracing::error!(%error, "a frame could not be written"),
        }
    }

    /// Queues a refusal of the frame `re`.
    pub(crate) fn refuse(&self, re: MessageId, refusal: Refusal) {
        self.send(&ServerFrame::Err {
            re,
            code: refusal.code,
            message: refusal.message.to_owned(),
        });
    }

    /// Closes the connection once everything queued so far is sent.
    pub(crate) fn close(&self, code: u16) {
        self.push(Out::Close(code));
    }

    // Human: Never waits. Whoever lets the queue fill up loses the connection, not the seat: the page connects again and gets the newest view, which is all it needs.
    // Agent: WRITES queue; on a full one NOTIFIES cut, which ends the socket task (socket::drive); a closed queue is a connection that is already gone.
    fn push(&self, out: Out) {
        if let Err(mpsc::error::TrySendError::Full(_)) = self.queue.try_send(out) {
            tracing::debug!("a connection doesn't read and is dropped");
            self.cut.notify_one();
        }
    }
}

impl Outbox {
    /// The next thing to send. `None` once the connection is given up.
    pub(crate) async fn next(&mut self) -> Option<Out> {
        tokio::select! {
            biased;
            () = self.cut.notified() => None,
            out = self.queue.recv() => out,
        }
    }

    /// Waits until the connection is given up.
    pub(crate) async fn cut(&self) {
        self.cut.notified().await;
    }

    /// What is queued, without waiting.
    #[cfg(test)]
    pub(crate) fn try_next(&mut self) -> Option<Out> {
        self.queue.try_recv().ok()
    }

    /// Whether the connection has been given up. Asking forgets it.
    #[cfg(test)]
    pub(crate) fn is_cut(&self) -> bool {
        use futures_util::FutureExt;
        self.cut.notified().now_or_never().is_some()
    }
}

/// Why a frame was refused, with the sentence for the player.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Refusal {
    code: ErrorCode,
    message: &'static str,
    /// Only another `hello` can tell this page where it stands, so its connection is closed.
    closes: bool,
}

impl Refusal {
    pub(crate) const fn code(self) -> ErrorCode {
        self.code
    }

    pub(crate) const fn closes(self) -> bool {
        self.closes
    }
}

impl From<ErrorCode> for Refusal {
    fn from(code: ErrorCode) -> Self {
        Self {
            code,
            message: code.message(),
            closes: false,
        }
    }
}

impl From<StepError> for Refusal {
    /// The rules say why in their own words. A fault of the engine says nothing about the game.
    fn from(error: StepError) -> Self {
        use castle_engine::Rejection;
        match error {
            StepError::Rejected(rejection) => Self {
                code: match rejection {
                    Rejection::NotYourTurn => ErrorCode::NotYourTurn,
                    Rejection::NotNow
                    | Rejection::NotInReach
                    | Rejection::CannotPay
                    | Rejection::BadSpot
                    | Rejection::NoKey
                    | Rejection::KeyUsed
                    | Rejection::BadOption
                    | Rejection::NoPadlock
                    | Rejection::PadlockUsed
                    | Rejection::NoRoom => ErrorCode::IllegalMove,
                },
                message: rejection.message(),
                closes: false,
            },
            StepError::Broken => ErrorCode::Internal.into(),
        }
    }
}

impl From<StoreError> for Refusal {
    /// What went wrong with the record is for the log, and no business of a player. A game that only
    /// the record knows of is: `hello` leads to it.
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::Seated => Self {
                closes: true,
                ..ErrorCode::AlreadySeated.into()
            },
            StoreError::Database(_)
            | StoreError::Slow
            | StoreError::Behind
            | StoreError::Unreadable => ErrorCode::Internal.into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use castle_engine::{Rejection, StepError};

    use super::{Line, Out, QUEUE, Refusal};
    use crate::wire::{ErrorCode, MessageId, ServerFrame};

    #[tokio::test]
    async fn a_full_queue_gives_the_connection_up() {
        let (line, mut outbox) = Line::new();
        for _ in 0..QUEUE {
            line.send(&ServerFrame::Superseded);
        }
        assert!(!outbox.is_cut());
        line.send(&ServerFrame::Superseded);
        assert!(outbox.next().await.is_none(), "not even what is queued");
    }

    #[tokio::test]
    async fn what_is_queued_comes_out_in_order() {
        let (line, mut outbox) = Line::new();
        line.refuse(MessageId(4), ErrorCode::Stale.into());
        line.close(4001);
        let Some(Out::Text(text)) = outbox.next().await else {
            panic!("the refusal comes first");
        };
        let expected = r#"{"t":"err","re":4,"code":"STALE","message":"That turn has passed."}"#;
        assert_eq!(text, expected);
        assert!(matches!(outbox.next().await, Some(Out::Close(4001))));
    }

    #[test]
    fn a_rejection_keeps_its_own_words() {
        let refusal = |rejection: Rejection| {
            let Refusal { code, message, .. } = StepError::from(rejection).into();
            (code, message)
        };
        assert_eq!(
            refusal(Rejection::NotYourTurn),
            (ErrorCode::NotYourTurn, "It isn't your turn.")
        );
        assert_eq!(
            refusal(Rejection::NoKey),
            (ErrorCode::IllegalMove, "You have no key left.")
        );
        let broken = Refusal::from(StepError::Broken);
        assert_eq!(broken, ErrorCode::Internal.into());
    }
}
