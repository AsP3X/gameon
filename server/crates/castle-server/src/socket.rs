//! One connection: how much it may say, and the task that reads its frames, has them answered and
//! writes what comes back.

use std::collections::{HashMap, VecDeque};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::extract::ws::{CloseFrame, Message, WebSocket};
use castle_engine::{Intent, Spot};
use futures_util::stream::{SplitSink, SplitStream};
use futures_util::{SinkExt, StreamExt};
use tokio::sync::oneshot;
use tokio::time::{Instant, MissedTickBehavior, interval_at, sleep, timeout, timeout_at};

use crate::door::{App, Inner};
use crate::hall::{FAILED, Hall, User};
use crate::line::{Line, Out, Outbox, Refusal};
use crate::room::Plan;
use crate::table::{Answer, Order};
use crate::wire::{ClientFrame, ErrorCode, MessageId, ServerFrame, UserId};

/// The longest join code or table id worth looking up. Real ones have 6 and 32 characters.
const LONGEST_NAME: usize = 64;
/// How many messages an account may send in [`WINDOW`].
const MESSAGES: usize = 30;
const WINDOW: Duration = Duration::from_secs(10);
/// How long a connection that says too much is left waiting before it is read again.
const COOL_DOWN: Duration = Duration::from_millis(50);
/// How long one message may take to go out.
const SLOWEST_SEND: Duration = Duration::from_secs(10);
/// How long the other side has to take note of a close.
const GOODBYE: Duration = Duration::from_secs(1);

/// The close code for a message that is too long.
const TOO_LONG: u16 = 1009;
const NORMAL: u16 = 1000;

/// How long the server puts up with a connection that says nothing, and with a database that doesn't
/// say who is behind it. These are no waits of the game, so `CASTLE_FAST` leaves them as they are.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Limits {
    /// Until the session of somebody who connects is found.
    pub(crate) session: Duration,
    /// Until `hello`.
    pub(crate) hello: Duration,
    /// Between two pings. Every browser answers them by itself.
    pub(crate) ping: Duration,
    /// Without a sign of life. Then the player is no longer connected.
    pub(crate) silence: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            session: Duration::from_secs(5),
            hello: Duration::from_secs(5),
            ping: Duration::from_secs(20),
            silence: Duration::from_secs(50),
        }
    }
}

/// When each account sent its last messages. It belongs to the account and not to a connection, so
/// that connecting again doesn't start a new count.
#[derive(Default)]
pub(crate) struct Rate(Mutex<Counts>);

#[derive(Default)]
struct Counts {
    sent: HashMap<UserId, VecDeque<Instant>>,
    swept: Option<Instant>,
}

impl Rate {
    /// Counts a message. False when it is one too many, and then it doesn't count.
    fn allows(&self, user: &UserId, now: Instant) -> bool {
        let old = |at: &Instant| now.saturating_duration_since(*at) >= WINDOW;
        let mut counts = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        // Now and then those who have been quiet are forgotten.
        if counts.swept.is_none_or(|at| old(&at)) {
            counts.swept = Some(now);
            counts
                .sent
                .retain(|_, sent| sent.back().is_some_and(|last| !old(last)));
        }
        let sent = counts.sent.entry(user.clone()).or_default();
        while sent.front().is_some_and(old) {
            sent.pop_front();
        }
        let allowed = sent.len() < MESSAGES;
        if allowed {
            sent.push_back(now);
        }
        allowed
    }
}

// ---------------------------------------------------------------- one connection

/// Somebody who is connected.
pub(crate) struct Visitor {
    pub(crate) user: User,
    pub(crate) line: Line,
    /// Whether they have said `hello`. Nothing else is listened to before.
    greeted: bool,
}

impl Visitor {
    pub(crate) const fn new(user: User, line: Line) -> Self {
        Self {
            user,
            line,
            greeted: false,
        }
    }
}

/// Tells the hall that a connection is gone, however its task ends.
struct HangUp {
    hall: Arc<Hall>,
    user: UserId,
    line: Line,
}

impl Drop for HangUp {
    fn drop(&mut self) {
        self.hall.hang_up(&self.user, &self.line);
    }
}

// Human: One task for each socket. It reads and writes at the same time, and stops as soon as one of the two is done: when the page is gone, when the server has said goodbye, or when the page has stopped reading.
// Agent: OWNS the socket and the Outbox; RUNS `listen` and `write` side by side; DROPS HangUp first, so the table knows before the goodbye is over.
pub(crate) async fn drive(app: App, user: User, socket: WebSocket) {
    let (line, outbox) = Line::new();
    let hang_up = HangUp {
        hall: Arc::clone(&app.0.hall),
        user: user.id.clone(),
        line: line.clone(),
    };
    let (sink, mut stream) = socket.split();
    let mut visitor = Visitor::new(user, line);
    let closing = tokio::select! {
        closing = write(sink, outbox, app.0.limits.ping) => closing,
        () = listen(&app.0, &mut visitor, &mut stream) => false,
    };
    drop(hang_up);
    if closing {
        // Closing a socket with something unread in it could take our last words with it.
        let rest = async { while let Some(Ok(_)) = stream.next().await {} };
        let _ = timeout(GOODBYE, rest).await;
    }
}

/// Sends what is queued, and pings. True once a close has been sent, false when the connection is
/// broken or given up.
async fn write(
    mut sink: SplitSink<WebSocket, Message>,
    mut outbox: Outbox,
    ping: Duration,
) -> bool {
    let mut pings = interval_at(Instant::now() + ping, ping);
    pings.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        let message = tokio::select! {
            biased;
            out = outbox.next() => match out {
                Some(Out::Text(text)) => Message::Text(text.into()),
                Some(Out::Close(code)) => Message::Close(Some(CloseFrame {
                    code,
                    reason: "".into(),
                })),
                None => return false,
            },
            _ = pings.tick() => Message::Ping(Vec::new().into()),
        };
        let closes = matches!(message, Message::Close(_));
        let sent = tokio::select! {
            biased;
            () = outbox.cut() => return false,
            sent = timeout(SLOWEST_SEND, sink.send(message)) => matches!(sent, Ok(Ok(()))),
        };
        if closes || !sent {
            return sent;
        }
    }
}

/// Reads and answers one message after the other. Returns when the page is gone. To end the
/// connection from here, it queues a close and leaves the rest to `write`.
async fn listen(app: &Inner, visitor: &mut Visitor, stream: &mut SplitStream<WebSocket>) {
    let hello_by = Instant::now() + app.limits.hello;
    let code = loop {
        let now = Instant::now();
        // A page that never stops talking is never waited for, so its time to say hello is looked
        // at here and not only while waiting.
        if !visitor.greeted && now >= hello_by {
            break NORMAL;
        }
        let quiet_until = now + app.limits.silence;
        let wait_until = if visitor.greeted {
            quiet_until
        } else {
            quiet_until.min(hello_by)
        };
        let message = match timeout_at(wait_until, stream.next()).await {
            Err(_) => break NORMAL,
            Ok(None) => return,
            Ok(Some(message)) => message,
        };
        let text = match message {
            Ok(Message::Text(text)) => text,
            // Not a frame, and answered like any other text that isn't one.
            Ok(Message::Binary(_)) => "".into(),
            // These count too. A browser sends nothing but the answers to our pings, far too few to
            // get in the way of a player. There is no frame to answer here, so whoever sends more is
            // only read more slowly.
            Ok(Message::Ping(_) | Message::Pong(_)) => {
                if !app.rate.allows(&visitor.user.id, Instant::now()) {
                    sleep(COOL_DOWN).await;
                }
                continue;
            }
            // The goodbye is answered when the stream is read once more, and then it ends.
            Ok(Message::Close(_)) => continue,
            Err(error) if is_too_long(&error) => break TOO_LONG,
            Err(_) => return,
        };
        take(app, visitor, &text).await;
    };
    visitor.line.close(code);
    std::future::pending::<()>().await;
}

/// Whether reading failed because of the length of a message, and not of the connection.
fn is_too_long(error: &axum::Error) -> bool {
    use std::error::Error as _;
    use tokio_tungstenite::tungstenite::Error;
    let source = error.source();
    let source = source.and_then(|source| source.downcast_ref::<Error>());
    matches!(source, Some(Error::Capacity(_)))
}

/// Counts, reads and answers one message.
async fn take(app: &Inner, visitor: &mut Visitor, text: &str) {
    let frame = ClientFrame::parse(text);
    // The page's ids start at 1. 0 answers a message whose id can't be read.
    let id = match &frame {
        Ok(frame) => frame.id(),
        Err(bad) => bad.id.unwrap_or(MessageId(0)),
    };
    if !app.rate.allows(&visitor.user.id, Instant::now()) {
        visitor.line.refuse(id, ErrorCode::RateLimited.into());
        sleep(COOL_DOWN).await;
        return;
    }
    match frame {
        Ok(frame) => answer(&app.hall, visitor, frame).await,
        Err(bad) => visitor.line.refuse(id, bad.code.into()),
    }
}

// Human: One frame is answered to the end before the next one is read. So the replies to a connection never mix, and whoever is told `ok` can count on it with their next frame.
// Agent: CALLS Hall for the account of the session, never for one named in the frame; the table queues `ok` and what follows, a refusal is queued here; a table that is gone answers as NOT_FOUND to a join, and a `hello` looks for the game once more; a `hello` that ends in INTERNAL and a refusal that says so also close the connection with 1011.
/// Answers a frame. Everything that belongs to the answer is queued when this returns.
pub(crate) async fn answer(hall: &Arc<Hall>, visitor: &mut Visitor, frame: ClientFrame) {
    let id = frame.id();
    let Visitor {
        user,
        line,
        greeted,
    } = visitor;
    let says_hello = matches!(frame, ClientFrame::Hello { .. });
    let result = if says_hello {
        let again = std::mem::replace(greeted, true);
        hello(hall, user, line, id, again).await
    } else if *greeted {
        ask(hall, user, line, frame).await
    } else {
        Err(ErrorCode::Forbidden.into())
    };
    if let Err(refusal) = result {
        line.refuse(id, refusal);
        // Without its `hello` a page can do nothing. When it connects again it says it again.
        if refusal.closes() || (says_hello && refusal.code() == ErrorCode::Internal) {
            line.close(FAILED);
        }
    }
}

// Human: Where somebody sits is asked of the record every time, so a game that is only there comes back: a solo game that was put away, or one whose table has crashed. When the table ends just before it can answer, the record is asked again.
// Agent: DB place(), and home() for an account without a seat; CALLS Hall::greet, which may open the table again; the table answers when there is one; each further round needs another table that has ended.
/// `ok`, the home page, and where you sit.
async fn hello(
    hall: &Arc<Hall>,
    user: &User,
    line: &Line,
    id: MessageId,
    mut again: bool,
) -> Answer {
    loop {
        let place = hall.store().place(&user.id).await?;
        let Some(seated) = hall.greet(user, line, id, again, place)? else {
            break;
        };
        again = true;
        match seated.await {
            Ok(answer) if answer? => return Ok(()),
            Ok(_) => break,
            Err(_) => {}
        }
    }
    let home = hall.store().home(&user.id).await?;
    line.send(&ServerFrame::Ok { re: id });
    line.send(&ServerFrame::Home { home });
    line.send(&ServerFrame::Lobby { lobby: None });
    Ok(())
}

async fn ask(hall: &Arc<Hall>, user: &User, line: &Line, frame: ClientFrame) -> Answer {
    let id = frame.id();
    let order = match frame {
        ClientFrame::Hello { .. } => return Ok(()),
        ClientFrame::Tables { .. } => {
            let tables = hall.tables();
            line.send(&ServerFrame::Tables { tables });
            line.send(&ServerFrame::Ok { re: id });
            return Ok(());
        }
        ClientFrame::Solo {
            bots, level, extra, ..
        } => {
            let plan = Plan::Solo { bots, level, extra };
            return settled(hall.open(user, line, id, plan)?, ErrorCode::Internal).await;
        }
        ClientFrame::Open {
            seats, open, extra, ..
        } => {
            let plan = Plan::Online { seats, open, extra };
            return settled(hall.open(user, line, id, plan)?, ErrorCode::Internal).await;
        }
        ClientFrame::Join { code, .. } => {
            short_enough(&code)?;
            return settled(hall.join(user, line, id, &code)?, ErrorCode::NotFound).await;
        }
        ClientFrame::JoinOpen { table, .. } => {
            short_enough(&table.0)?;
            return settled(hall.join_open(user, line, id, table)?, ErrorCode::NotFound).await;
        }
        ClientFrame::Leave { .. } => {
            settled(
                hall.order(user, line, id, Order::Leave)?,
                ErrorCode::Internal,
            )
            .await?;
            // The seat is free, whatever comes of this. The next `hello` brings what is left out.
            if let Ok(home) = hall.store().home(&user.id).await {
                line.send(&ServerFrame::Home { home });
            }
            return Ok(());
        }
        ClientFrame::Ready { ready, .. } => Order::Ready(ready),
        ClientFrame::Start { .. } => Order::Start,
        ClientFrame::AddBot { .. } => Order::AddBot,
        ClientFrame::RemoveBot { index, .. } => Order::RemoveBot(index),
        ClientFrame::Bots { level, .. } => Order::Bots(level),
        ClientFrame::Extra { extra, .. } => Order::Extra(extra),
        ClientFrame::Again { .. } => Order::Again,
        ClientFrame::Back { .. } => Order::Back,
        ClientFrame::Key { turn, key_use, .. } => Order::Move {
            turn,
            intent: Intent::Key { kind: key_use },
        },
        ClientFrame::Take {
            turn,
            card,
            row,
            col,
            up,
            ..
        } => Order::Move {
            turn,
            intent: Intent::Take {
                card,
                spot: Spot { row, col },
                up,
            },
        },
        ClientFrame::Choose { turn, option, .. } => Order::Move {
            turn,
            intent: Intent::Choose { option },
        },
        ClientFrame::Unlock {
            turn, at, option, ..
        } => Order::Move {
            turn,
            intent: Intent::Unlock { at, option },
        },
        ClientFrame::EndTurn { turn, .. } => Order::Move {
            turn,
            intent: Intent::EndTurn,
        },
        ClientFrame::Stow { turn, gold, .. } => Order::Move {
            turn,
            intent: Intent::Stow { gold },
        },
    };
    settled(hall.order(user, line, id, order)?, ErrorCode::Internal).await
}

/// The table's answer, or `gone` when its task ended before it could give one. For somebody who
/// wanted to join, the table is just gone. For everybody else it has crashed.
async fn settled(answer: oneshot::Receiver<Answer>, gone: ErrorCode) -> Answer {
    answer.await.unwrap_or(Err(gone.into()))
}

fn short_enough(name: &str) -> Result<(), Refusal> {
    if name.len() > LONGEST_NAME {
        return Err(ErrorCode::Validation.into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use tokio::time::Instant;

    use super::{MESSAGES, Rate, WINDOW};
    use crate::wire::UserId;

    #[test]
    fn thirty_messages_in_ten_seconds_for_each_account() {
        let (anna, ben) = (UserId("anna".to_owned()), UserId("ben".to_owned()));
        let rate = Rate::default();
        let start = Instant::now();
        for nth in 0..30 {
            let at = start + Duration::from_millis(100) * nth;
            assert!(rate.allows(&anna, at), "message {nth}");
        }
        let soon = start + Duration::from_secs(9);
        assert!(!rate.allows(&anna, soon));
        assert!(rate.allows(&ben, soon), "somebody else has their own count");
        // The first one is ten seconds old now, and only the first.
        assert!(rate.allows(&anna, start + WINDOW));
        assert!(!rate.allows(&anna, start + WINDOW));
        // Nobody is remembered for longer than it matters.
        assert!(rate.allows(&ben, start + WINDOW * 4));
        let counts = rate.0.lock().expect("lock");
        assert_eq!(counts.sent.len(), 1);
        assert_eq!(MESSAGES, 30);
    }
}
