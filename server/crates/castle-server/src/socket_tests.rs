//! The whole server with real sockets, each test against a fresh database.

use std::sync::Arc;
use std::time::Duration;

use castle_engine::{Phase, View};
use futures_util::{SinkExt, StreamExt};
use sha2::{Digest, Sha256};
use sqlx::{ConnectOptions, PgPool};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::CloseFrame;
use tokio_tungstenite::tungstenite::{self, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream};

use crate::clock::Waits;
use crate::door::{App, closed_router, open_router};
use crate::hall::House;
use crate::socket::Limits;
use crate::store::Store;
use crate::testing::{face_down, first_thing, frame};
use crate::wire::{
    ClientFrame, ErrorCode, Home, Level, Lobby, MessageId, OpenTable, Running, ServerFrame,
    TableId, TableInfo,
};

/// Far longer than anything here takes. A test that waits this long has failed.
const PATIENCE: Duration = Duration::from_secs(30);
const HERE: &str = "http://localhost:5173";

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

// ---------------------------------------------------------------- a server and its players

struct Server {
    port: u16,
    pool: PgPool,
    app: App,
}

impl Server {
    /// People have all the time in the world, and bots take none.
    async fn new(pool: PgPool) -> Self {
        let waits = Waits {
            turn: Duration::from_secs(600),
            choice: Duration::from_secs(600),
            bot: (Duration::from_millis(1), Duration::from_millis(3)),
            ..Waits::default()
        };
        Self::with(pool, waits, Limits::default()).await
    }

    async fn with(pool: PgPool, waits: Waits, limits: Limits) -> Self {
        let house = House::new(waits, Arc::new(Store::new(pool.clone())));
        let app = App::new(pool.clone(), house, limits, None);
        let port = listen(open_router(app.clone())).await;
        Self { port, pool, app }
    }

    /// Signs somebody up and gives their cookie, as `skt-server` would.
    async fn cookie(&self, name: &str) -> String {
        let token = format!("token-of-{name}");
        let hash = Sha256::digest(token.as_bytes()).to_vec();
        sqlx::query("INSERT INTO users (id, name, color, guest) VALUES ($1, $2, 'red', TRUE)")
            .bind(name.to_lowercase())
            .bind(name)
            .execute(&self.pool)
            .await
            .expect("a user");
        sqlx::query(
            "INSERT INTO sessions (token_hash, user_id, expires_at, last_used) \
             VALUES ($1, $2, now() + interval '1 day', now())",
        )
        .bind(hash)
        .bind(name.to_lowercase())
        .execute(&self.pool)
        .await
        .expect("a session");
        format!("theme=dark; skt_session={token}")
    }

    async fn connect(&self, cookie: &str) -> Client {
        let socket = knock(self.port, Some(HERE), Some(cookie)).await;
        Client {
            socket: socket.expect("a socket"),
            next: 0,
        }
    }

    /// Signs somebody up, connects and says hello. They have no seat yet.
    async fn arrive(&self, name: &str) -> Client {
        let cookie = self.cookie(name).await;
        let mut client = self.connect(&cookie).await;
        let home = client.hello().await;
        assert_eq!((home.record, home.running), (None, None));
        client.no_lobby().await;
        client
    }
}

async fn listen(router: axum::Router) -> u16 {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await;
    let listener = listener.expect("a free port");
    let port = listener.local_addr().expect("an address").port();
    tokio::spawn(async move { axum::serve(listener, router).await });
    port
}

/// Asks for a socket.
async fn knock(
    port: u16,
    origin: Option<&str>,
    cookie: Option<&str>,
) -> Result<Socket, tungstenite::Error> {
    let url = format!("ws://127.0.0.1:{port}/castle/v1/ws");
    let mut request = url.into_client_request().expect("a request");
    for (name, value) in [("origin", origin), ("cookie", cookie)] {
        if let Some(value) = value {
            let value = value.parse().expect("a header");
            request.headers_mut().insert(name, value);
        }
    }
    let (socket, _) = tokio_tungstenite::connect_async(request).await?;
    Ok(socket)
}

/// The status and the body of a refused upgrade.
fn refused(result: Result<Socket, tungstenite::Error>) -> (u16, String) {
    match result {
        Err(tungstenite::Error::Http(response)) => {
            let body = response.body().clone().unwrap_or_default();
            (
                response.status().as_u16(),
                String::from_utf8(body).expect("text"),
            )
        }
        Err(other) => panic!("not refused by the server: {other}"),
        Ok(_) => panic!("not refused"),
    }
}

async fn get(port: u16, path: &str) -> (u16, String) {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let mut stream = TcpStream::connect(("127.0.0.1", port)).await.expect("tcp");
    let request = format!("GET {path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).await.expect("write");
    let mut text = String::new();
    stream.read_to_string(&mut text).await.expect("read");
    let status = text.split(' ').nth(1).and_then(|code| code.parse().ok());
    let body = text.split("\r\n\r\n").nth(1).unwrap_or_default();
    (status.expect("a status"), body.to_owned())
}

struct Client {
    socket: Socket,
    next: u64,
}

impl Client {
    async fn send_text(&mut self, text: &str) {
        self.socket.send(Message::text(text)).await.expect("send");
    }

    async fn send(&mut self, frame: impl FnOnce(MessageId) -> ClientFrame) -> MessageId {
        self.next += 1;
        let id = MessageId(self.next);
        let text = serde_json::to_string(&frame(id)).expect("json");
        self.send_text(&text).await;
        id
    }

    /// The next message that is not a ping. `None` when the connection is over.
    async fn message(&mut self) -> Option<Message> {
        loop {
            let next = tokio::time::timeout(PATIENCE, self.socket.next()).await;
            match next.expect("something should have arrived") {
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                Some(Ok(message)) => return Some(message),
                Some(Err(_)) | None => return None,
            }
        }
    }

    async fn frame(&mut self) -> ServerFrame {
        match self.message().await {
            Some(Message::Text(text)) => serde_json::from_str(&text).expect("a server frame"),
            other => panic!("no frame but {other:?}"),
        }
    }

    /// The code the server closes the connection with.
    async fn closed(&mut self) -> Option<u16> {
        match self.message().await {
            Some(Message::Close(Some(CloseFrame { code, .. }))) => Some(code.into()),
            Some(Message::Close(None)) | None => None,
            other => panic!("not closed but {other:?}"),
        }
    }

    async fn accepted(&mut self, frame: impl FnOnce(MessageId) -> ClientFrame) {
        let id = self.send(frame).await;
        let answer = self.frame().await;
        assert_eq!(answer, ServerFrame::Ok { re: id });
    }

    async fn refused(&mut self, frame: impl FnOnce(MessageId) -> ClientFrame) -> ErrorCode {
        self.refused_saying(frame).await.0
    }

    async fn refused_saying(
        &mut self,
        frame: impl FnOnce(MessageId) -> ClientFrame,
    ) -> (ErrorCode, String) {
        let id = self.send(frame).await;
        match self.frame().await {
            ServerFrame::Err { re, code, message } => {
                assert_eq!(re, id);
                (code, message)
            }
            other => panic!("not refused but {other:?}"),
        }
    }

    async fn hello(&mut self) -> Home {
        self.accepted(|id| ClientFrame::Hello { id, protocol: 1 })
            .await;
        self.home().await
    }

    async fn home(&mut self) -> Home {
        match self.frame().await {
            ServerFrame::Home { home } => home,
            other => panic!("not home but {other:?}"),
        }
    }

    async fn lobby(&mut self) -> Lobby {
        match self.frame().await {
            ServerFrame::Lobby { lobby: Some(lobby) } => lobby,
            other => panic!("no waiting room but {other:?}"),
        }
    }

    async fn no_lobby(&mut self) {
        let frame = self.frame().await;
        assert_eq!(frame, ServerFrame::Lobby { lobby: None });
    }

    async fn view(&mut self) -> (View, TableInfo) {
        match self.frame().await {
            ServerFrame::View { view, table } => (*view, table),
            other => panic!("no view but {other:?}"),
        }
    }

    async fn tables(&mut self) -> Vec<OpenTable> {
        let id = self.send(|id| ClientFrame::Tables { id }).await;
        let ServerFrame::Tables { tables } = self.frame().await else {
            panic!("no list");
        };
        assert_eq!(self.frame().await, ServerFrame::Ok { re: id });
        tables
    }

    async fn open(&mut self, seats: u8, open: bool) -> Lobby {
        self.accepted(|id| ClientFrame::Open { id, seats, open })
            .await;
        self.lobby().await
    }

    async fn join(&mut self, code: &str) -> Lobby {
        let code = code.to_owned();
        self.accepted(|id| ClientFrame::Join { id, code }).await;
        self.lobby().await
    }

    async fn leave(&mut self) {
        self.accepted(|id| ClientFrame::Leave { id }).await;
        self.no_lobby().await;
        self.home().await;
    }

    /// Makes this move and gives the view it leads to.
    async fn play(&mut self, turn: u16, intent: castle_engine::Intent) -> (View, TableInfo) {
        self.accepted(|id| frame(id, turn, intent)).await;
        self.view().await
    }
}

/// Everybody sits down by code, the first is the host. Then all are ready and the host starts.
/// Gives the first view of each.
async fn start_together(clients: &mut [Client]) -> Vec<(View, TableInfo)> {
    let seats = u8::try_from(clients.len()).expect("small");
    let code = clients[0].open(seats, false).await.code;
    for joins in 1..clients.len() {
        clients[joins].join(&code).await;
        for seated in &mut clients[..joins] {
            assert_eq!(seated.lobby().await.members.len(), joins + 1);
        }
    }
    all_ready(clients).await;
    clients[0].accepted(|id| ClientFrame::Start { id }).await;
    everyones_view(clients).await
}

async fn all_ready(clients: &mut [Client]) {
    for says in 0..clients.len() {
        clients[says]
            .accepted(|id| ClientFrame::Ready { id, ready: true })
            .await;
        for client in &mut *clients {
            assert!(client.lobby().await.members[says].ready);
        }
    }
}

async fn everyones_view(clients: &mut [Client]) -> Vec<(View, TableInfo)> {
    let mut views = Vec::new();
    for client in clients {
        views.push(client.view().await);
    }
    views
}

/// The one whose turn it is plays, until the game is over. Gives everybody's last view.
async fn play_together(
    clients: &mut [Client],
    mut views: Vec<(View, TableInfo)>,
    policy: impl Fn(&View) -> castle_engine::Intent,
) -> Vec<View> {
    while views[0].0.phase != Phase::Over {
        let active = usize::from(views[0].0.active);
        let view = &views[active].0;
        let (turn, intent) = (view.turn, policy(view));
        clients[active].accepted(|id| frame(id, turn, intent)).await;
        views = everyones_view(clients).await;
    }
    for client in clients {
        let home = client.home().await;
        assert_eq!(home.running, None);
    }
    views.into_iter().map(|(view, _)| view).collect()
}

// ---------------------------------------------------------------- the tests

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn solo_starts_at_once_with_the_chosen_bots(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    anna.accepted(|id| ClientFrame::Solo {
        id,
        bots: 3,
        level: Level::Hard,
    })
    .await;
    let (mut view, table) = anna.view().await;
    assert_eq!((view.you, view.seats.len(), view.turns), (0, 4, 36));
    assert!(table.solo);
    assert_eq!((table.code, table.deadline), (None, None));
    let bots: Vec<bool> = table.players.iter().map(|player| player.bot).collect();
    assert_eq!(bots, [false, true, true, true]);
    assert_eq!(table.players[0].name, "Anna");

    // The bots play by themselves, and the game goes on to its end.
    while view.phase != Phase::Over {
        view = if view.active == view.you {
            anna.play(view.turn, face_down(&view)).await.0
        } else {
            anna.view().await.0
        };
    }
    assert_eq!(view.count.expect("the count").castles.len(), 4);
    assert_eq!(anna.home().await.running, None);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn five_people_open_join_ready_start_and_play_a_whole_game(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut clients = Vec::new();
    for name in ["Anna", "Ben", "Cleo", "Dora", "Emil"] {
        clients.push(server.arrive(name).await);
    }
    let views = start_together(&mut clients).await;
    for (seat, (view, table)) in (0u8..).zip(&views) {
        assert_eq!((view.you, view.turn, view.turns), (seat, 0, 45));
        assert!(!table.solo);
        assert!(table.code.is_some());
        assert_eq!(table.deadline.map(|clock| clock.length_ms), Some(600_000));
        assert_eq!(view.active, views[0].0.active);
    }
    let last = play_together(&mut clients, views, first_thing).await;
    let count = last[0].count.clone().expect("the count");
    assert_eq!(count.castles.len(), 5);
    for view in &last {
        assert_eq!(view.count.as_ref(), Some(&count), "everybody sees the same");
        assert!(view.seats.iter().all(|seat| seat.castle.len() == 9));
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn an_open_table_is_listed_until_it_starts_and_a_private_one_never(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let mut ben = server.arrive("Ben").await;
    let mut cleo = server.arrive("Cleo").await;
    let mut dora = server.arrive("Dora").await;
    let hidden = cleo.open(2, false).await;
    assert_eq!(anna.tables().await, []);
    let first = anna.open(2, true).await;
    let row = |lobby: &Lobby, name: &str, seated| OpenTable {
        id: lobby.id.clone(),
        host_name: name.to_owned(),
        seats: 2,
        seated,
    };
    assert_eq!(ben.tables().await, [row(&first, "Anna", 1)]);
    let second = dora.open(2, true).await;
    let both = [row(&first, "Anna", 1), row(&second, "Dora", 1)];
    assert_eq!(ben.tables().await, both, "oldest first");

    // A private table can't be found by its id either.
    let refusal = ben
        .refused(|id| ClientFrame::JoinOpen {
            id,
            table: hidden.id,
        })
        .await;
    assert_eq!(refusal, ErrorCode::NotFound);
    let table = first.id.clone();
    ben.accepted(|id| ClientFrame::JoinOpen { id, table }).await;
    assert_eq!(ben.lobby().await.members.len(), 2);
    anna.lobby().await;
    let full = [row(&first, "Anna", 2), row(&second, "Dora", 1)];
    assert_eq!(cleo.tables().await, full, "a full one stays on the list");
    let mut pair = [anna, ben];
    all_ready(&mut pair).await;
    pair[0].accepted(|id| ClientFrame::Start { id }).await;
    everyones_view(&mut pair).await;
    assert_eq!(cleo.tables().await, [row(&second, "Dora", 1)]);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_full_table_and_a_missing_table_have_their_own_answers(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let mut ben = server.arrive("Ben").await;
    let mut cleo = server.arrive("Cleo").await;
    let lobby = anna.open(2, true).await;
    ben.join(&lobby.code.to_lowercase()).await;
    let full = (ErrorCode::LobbyFull, "That table is full.".to_owned());
    let code = lobby.code.clone();
    let answer = cleo.refused_saying(|id| ClientFrame::Join { id, code });
    assert_eq!(answer.await, full);
    let table = lobby.id.clone();
    let answer = cleo.refused_saying(|id| ClientFrame::JoinOpen { id, table });
    assert_eq!(answer.await, full);

    let gone = (ErrorCode::NotFound, "That table is gone.".to_owned());
    let code = "NOSUCH".to_owned();
    let answer = cleo.refused_saying(|id| ClientFrame::Join { id, code });
    assert_eq!(answer.await, gone);
    let table = TableId("nowhere".to_owned());
    let answer = cleo.refused_saying(|id| ClientFrame::JoinOpen { id, table });
    assert_eq!(answer.await, gone);

    // Nobody's code is this long.
    let code = "A".repeat(65);
    let answer = cleo.refused(|id| ClientFrame::Join { id, code });
    assert_eq!(answer.await, ErrorCode::Validation);
    let table = TableId("a".repeat(65));
    let answer = cleo.refused(|id| ClientFrame::JoinOpen { id, table });
    assert_eq!(answer.await, ErrorCode::Validation);

    // A refused seat is no seat.
    cleo.open(2, false).await;
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn one_seat_at_a_time(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let mut ben = server.arrive("Ben").await;
    let theirs = ben.open(3, true).await;
    assert_eq!(
        anna.refused(|id| ClientFrame::Leave { id }).await,
        ErrorCode::NotSeated
    );
    let early = ClientFrame::Ready {
        id: MessageId(0),
        ready: true,
    };
    assert_eq!(
        anna.refused(|id| with_id(&early, id)).await,
        ErrorCode::NotSeated
    );
    let solo = ClientFrame::Solo {
        id: MessageId(0),
        bots: 1,
        level: Level::Easy,
    };
    anna.accepted(|id| with_id(&solo, id)).await;
    let again = [
        solo,
        ClientFrame::Open {
            id: MessageId(0),
            seats: 2,
            open: true,
        },
        ClientFrame::Join {
            id: MessageId(0),
            code: theirs.code,
        },
        ClientFrame::JoinOpen {
            id: MessageId(0),
            table: theirs.id,
        },
    ];
    // Bots may move in between: views are passed over.
    for frame in &again {
        let id = anna.send(|id| with_id(frame, id)).await;
        loop {
            match anna.frame().await {
                ServerFrame::View { .. } => {}
                ServerFrame::Err { re, code, .. } => {
                    assert_eq!((re, code), (id, ErrorCode::AlreadySeated));
                    break;
                }
                other => panic!("{other:?}"),
            }
        }
    }
    assert_eq!(
        ben.tables().await.first().map(|table| table.seated),
        Some(1)
    );
}

/// The same frame with this id.
fn with_id(frame: &ClientFrame, id: MessageId) -> ClientFrame {
    let mut value = serde_json::to_value(frame).expect("json");
    value["id"] = id.0.into();
    serde_json::from_value(value).expect("a frame")
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn moves_out_of_turn_out_of_date_and_illegal_change_nothing(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut clients = [server.arrive("Anna").await, server.arrive("Ben").await];
    let code = clients[0].open(2, false).await.code;
    clients[1].join(&code).await;
    clients[0].lobby().await;
    let early = clients[0]
        .refused(|id| ClientFrame::Choose {
            id,
            turn: 0,
            option: 0,
        })
        .await;
    assert_eq!(early, ErrorCode::NotStarted);
    all_ready(&mut clients).await;
    clients[0].accepted(|id| ClientFrame::Start { id }).await;
    let views = everyones_view(&mut clients).await;
    let active = usize::from(views[0].0.active);
    let waits = 1 - active;
    let good = face_down(&views[active].0);
    let turn = views[active].0.turn;

    let early = clients[waits].refused(|id| frame(id, turn, good)).await;
    assert_eq!(early, ErrorCode::NotYourTurn);
    let stale = clients[active]
        .refused(|id| frame(id, turn + 1, good))
        .await;
    assert_eq!(stale, ErrorCode::Stale);
    let unknown = castle_engine::Intent::Choose { option: 0 };
    let illegal = clients[active].refused(|id| frame(id, turn, unknown)).await;
    assert_eq!(illegal, ErrorCode::IllegalMove);
    let castle_engine::Intent::Take { card, up, .. } = good else {
        panic!("a card is taken");
    };
    let far = castle_engine::Intent::Take {
        card,
        spot: castle_engine::Spot { row: 2, col: 2 },
        up,
    };
    let (code, message) = clients[active]
        .refused_saying(|id| frame(id, turn, far))
        .await;
    assert_eq!(code, ErrorCode::IllegalMove);
    assert_eq!(message, "That card can't go there.");
    let running = clients[active]
        .refused(|id| ClientFrame::Start { id })
        .await;
    assert_eq!(running, ErrorCode::GameRunning);

    // The next thing anybody else hears is the good move: the bad ones reached nobody.
    clients[active].accepted(|id| frame(id, turn, good)).await;
    for (view, _) in everyones_view(&mut clients).await {
        assert_eq!(view.turn, turn + 1);
        let sizes: Vec<usize> = view.seats.iter().map(|seat| seat.castle.len()).collect();
        assert_eq!((sizes[active], sizes[waits]), (1, 0));
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn the_same_take_sent_twice_places_one_card(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut clients = [server.arrive("Anna").await, server.arrive("Ben").await];
    let views = start_together(&mut clients).await;
    let active = usize::from(views[0].0.active);
    let take = face_down(&views[active].0);
    let first = clients[active].send(|id| frame(id, 0, take)).await;
    let second = clients[active].send(|id| frame(id, 0, take)).await;
    assert_eq!(clients[active].frame().await, ServerFrame::Ok { re: first });
    let (view, _) = clients[active].view().await;
    assert_eq!(view.seats[active].castle.len(), 1);
    let ServerFrame::Err { re, code, .. } = clients[active].frame().await else {
        panic!("the second one is refused");
    };
    assert_eq!((re, code), (second, ErrorCode::Stale));
    let (view, _) = clients[1 - active].view().await;
    assert_eq!((view.turn, view.seats[active].castle.len()), (1, 1));
    let next = face_down(&view);
    let (view, _) = clients[1 - active].play(1, next).await;
    assert_eq!(view.seats[active].castle.len(), 1);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_second_tab_replaces_the_first(pool: PgPool) {
    let server = Server::new(pool).await;
    let cookie = server.cookie("Anna").await;
    let mut first = server.connect(&cookie).await;
    first.hello().await;
    first.no_lobby().await;
    let lobby = first.open(3, false).await;

    // A tab that has not said hello takes nothing away.
    let mut second = server.connect(&cookie).await;
    assert_eq!(first.tables().await, []);

    second.hello().await;
    assert_eq!(
        second.lobby().await,
        lobby,
        "the seat goes with the account"
    );
    assert_eq!(first.frame().await, ServerFrame::Superseded);
    assert_eq!(first.closed().await, Some(4001));
    assert_eq!(first.message().await, None, "and nothing follows");

    // The first tab stays quiet and is not in the way.
    second
        .accepted(|id| ClientFrame::Ready { id, ready: true })
        .await;
    assert!(second.lobby().await.members[0].ready);
    assert_eq!(second.tables().await, []);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_dropped_player_comes_back_to_the_same_castle(pool: PgPool) {
    let server = Server::new(pool).await;
    let cookie = server.cookie("Anna").await;
    let mut anna = server.connect(&cookie).await;
    anna.hello().await;
    anna.no_lobby().await;
    let mut clients = [anna, server.arrive("Ben").await];
    let mut views = start_together(&mut clients).await;
    // Everybody has had two turns, and Anna's third is still to come.
    while views[0].0.turn < 4 {
        let active = usize::from(views[0].0.active);
        let (turn, take) = (views[active].0.turn, face_down(&views[active].0));
        clients[active].accepted(|id| frame(id, turn, take)).await;
        views = everyones_view(&mut clients).await;
    }
    let [anna, mut ben] = clients;
    // No goodbye: the connection is just gone.
    drop(anna);
    let mut anna = server.connect(&cookie).await;
    let home = anna.hello().await;
    let running = Running {
        solo: false,
        turn: 3,
        bots: 0,
        people: 2,
    };
    assert_eq!(home.running, Some(running));
    let (view, table) = anna.view().await;
    assert_eq!(view.seats, views[0].0.seats);
    assert_eq!((view.you, view.turn), (0, 4));
    assert_eq!(view.happened, []);
    assert!(!table.players[0].away);

    // And she plays on from there.
    let active = usize::from(view.active);
    let mine = [&view, &views[1].0][active];
    let (turn, take) = (mine.turn, face_down(mine));
    let mover = if active == 0 { &mut anna } else { &mut ben };
    mover.accepted(|id| frame(id, turn, take)).await;
    assert_eq!(anna.view().await.0.turn, 5);
    assert_eq!(ben.view().await.0.turn, 5);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn giving_up_an_online_seat_puts_a_bot_there(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut clients = [
        server.arrive("Anna").await,
        server.arrive("Ben").await,
        server.arrive("Cleo").await,
    ];
    start_together(&mut clients).await;
    let [mut anna, mut ben, mut cleo] = clients;
    anna.leave().await;
    // She can open another table right away.
    assert_eq!(anna.open(2, false).await.members.len(), 1);

    // The game goes on to its end without her.
    let (view, table) = ben.view().await;
    assert_eq!(table.players[0].name, "Anna");
    assert!(table.players[0].bot && !table.players[0].away);
    let mut views = [view, cleo.view().await.0];
    let mut pair = [ben, cleo];
    while views[0].phase != Phase::Over {
        if let Some(mover) = usize::from(views[0].active).checked_sub(1) {
            let (turn, take) = (views[mover].turn, face_down(&views[mover]));
            pair[mover].accepted(|id| frame(id, turn, take)).await;
        }
        let [ben, cleo] = &mut pair;
        views = [ben.view().await.0, cleo.view().await.0];
    }
    assert!(views[0].seats.iter().all(|seat| seat.castle.len() == 9));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn play_again_keeps_the_people(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let mut ben = server.arrive("Ben").await;
    let mut cleo = server.arrive("Cleo").await;
    let code = anna.open(4, false).await.code;
    ben.join(&code).await;
    cleo.join(&code).await;
    for (client, changes) in [(&mut anna, 2), (&mut ben, 1)] {
        for _ in 0..changes {
            client.lobby().await;
        }
    }
    anna.accepted(|id| ClientFrame::Bots {
        id,
        level: Level::Easy,
    })
    .await;
    anna.lobby().await;
    anna.accepted(|id| ClientFrame::AddBot { id }).await;
    anna.lobby().await;
    for client in [&mut ben, &mut cleo] {
        client.lobby().await;
        client.lobby().await;
    }
    let mut clients = [anna, ben, cleo];
    all_ready(&mut clients).await;
    clients[0].accepted(|id| ClientFrame::Start { id }).await;
    let mut views = everyones_view(&mut clients).await;
    while views[0].0.phase != Phase::Over {
        let active = usize::from(views[0].0.active);
        if let Some(client) = clients.get_mut(active) {
            let (turn, take) = (views[active].0.turn, face_down(&views[active].0));
            client.accepted(|id| frame(id, turn, take)).await;
        }
        views = everyones_view(&mut clients).await;
    }
    for client in &mut clients {
        client.home().await;
    }

    // Cleo has had enough. The others see the table without her, then all three seats that are
    // left go back to one waiting room.
    clients[2].leave().await;
    for client in &mut clients[..2] {
        assert_eq!(client.view().await.0.phase, Phase::Over);
    }
    clients[1].accepted(|id| ClientFrame::Again { id }).await;
    for client in &mut clients[..2] {
        let lobby = client.lobby().await;
        assert_eq!(
            (lobby.seats, lobby.level, lobby.code.as_str()),
            (4, Level::Easy, &*code)
        );
        let members = lobby.members.iter();
        let who: Vec<_> = members
            .map(|member| (member.name.as_str(), member.ready, member.bot))
            .collect();
        assert_eq!(who[..2], [("Anna", false, false), ("Ben", false, false)]);
        assert_eq!((who.len(), who[2].1, who[2].2), (3, true, true));
    }
    // And they can play once more, with somebody else in the free seat.
    clients[2].join(&code).await;
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_foreign_page_cannot_connect(pool: PgPool) {
    let server = Server::new(pool).await;
    let cookie = server.cookie("Anna").await;
    let forbidden =
        "{\"error\":{\"code\":\"FORBIDDEN\",\"message\":\"That isn't allowed from here.\"}}";
    let evil = knock(server.port, Some("https://evil.example"), Some(&cookie)).await;
    assert_eq!(refused(evil), (403, forbidden.to_owned()));
    let nameless = knock(server.port, None, Some(&cookie)).await;
    assert_eq!(refused(nameless).0, 403);

    let stranger = knock(server.port, Some(HERE), None).await;
    let (status, body) = refused(stranger);
    assert_eq!(status, 401);
    assert!(body.contains("\"UNAUTHENTICATED\""), "{body}");
    let forged = knock(server.port, Some(HERE), Some("skt_session=forged")).await;
    assert_eq!(refused(forged).0, 401);
    sqlx::query("UPDATE sessions SET expires_at = now() - interval '1 minute'")
        .execute(&server.pool)
        .await
        .expect("the session runs out");
    let late = knock(server.port, Some(HERE), Some(&cookie)).await;
    assert_eq!(refused(late).0, 401);
}

#[tokio::test]
async fn switched_off_only_health_answers() {
    let port = listen(closed_router()).await;
    assert_eq!(
        get(port, "/castle/v1/health").await,
        (200, "{\"ok\":true}".to_owned())
    );
    let socket = knock(port, Some(HERE), Some("skt_session=any")).await;
    assert_eq!(refused(socket).0, 404);
    assert_eq!(get(port, "/castle/v1/other").await.0, 404);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn switched_on_health_answers_too(pool: PgPool) {
    let server = Server::new(pool).await;
    assert_eq!(get(server.port, "/castle/v1/health").await.0, 200);
    assert_eq!(get(server.port, "/castle/v1/other").await.0, 404);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn forty_frames_a_second_are_answered_with_rate_limited(pool: PgPool) {
    let server = Server::new(pool).await;
    let cookie = server.cookie("Anna").await;
    let mut anna = server.connect(&cookie).await;
    anna.hello().await;
    anna.no_lobby().await;
    let mut sent = Vec::new();
    for _ in 0..40 {
        sent.push(anna.send(|id| ClientFrame::Tables { id }).await);
    }
    // `hello` was the first of the thirty.
    for (nth, id) in sent.into_iter().enumerate() {
        if nth < 29 {
            assert_eq!(anna.frame().await, ServerFrame::Tables { tables: vec![] });
            assert_eq!(anna.frame().await, ServerFrame::Ok { re: id });
        } else {
            let ServerFrame::Err { re, code, .. } = anna.frame().await else {
                panic!("frame {nth} should be one too many");
            };
            assert_eq!((re, code), (id, ErrorCode::RateLimited));
        }
    }
    // It is the account that is counted: a new connection doesn't help.
    let mut again = server.connect(&cookie).await;
    let hello = |id| ClientFrame::Hello { id, protocol: 1 };
    assert_eq!(again.refused(hello).await, ErrorCode::RateLimited);
    // Somebody else has a count of their own.
    server.arrive("Ben").await;
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn pings_and_pongs_count_like_any_other_frame(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    for nth in 0..29 {
        let bytes = Vec::new().into();
        let control = if nth % 2 == 0 {
            Message::Ping(bytes)
        } else {
            Message::Pong(bytes)
        };
        anna.socket.send(control).await.expect("send");
    }
    let refused = anna.refused(|id| ClientFrame::Tables { id }).await;
    assert_eq!(refused, ErrorCode::RateLimited);
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn what_is_not_a_frame_is_refused_and_a_long_one_closes_the_connection(pool: PgPool) {
    let server = Server::new(pool).await;
    let cookie = server.cookie("Anna").await;
    let mut anna = server.connect(&cookie).await;
    let bad = |re, code: ErrorCode| ServerFrame::Err {
        re: MessageId(re),
        code,
        message: code.message().to_owned(),
    };
    // Nothing but `hello` before `hello`.
    assert_eq!(
        anna.refused(|id| ClientFrame::Tables { id }).await,
        ErrorCode::Forbidden
    );
    anna.send_text(r#"{"t":"hello","id":9,"protocol":2}"#).await;
    assert_eq!(anna.frame().await, bad(9, ErrorCode::ProtocolUnsupported));
    anna.hello().await;
    anna.no_lobby().await;
    anna.send_text("hello").await;
    assert_eq!(anna.frame().await, bad(0, ErrorCode::Validation));
    anna.send_text(r#"{"t":"castle.cheat","id":7}"#).await;
    assert_eq!(anna.frame().await, bad(7, ErrorCode::Validation));
    let bytes = Message::binary(br#"{"t":"castle.tables","id":8}"#.to_vec());
    anna.socket.send(bytes).await.expect("send");
    assert_eq!(anna.frame().await, bad(0, ErrorCode::Validation));

    let padded = |length: usize| {
        let empty = r#"{"t":"castle.tables","id":5,"x":""}"#;
        let x = "a".repeat(length - empty.len());
        format!(r#"{{"t":"castle.tables","id":5,"x":"{x}"}}"#)
    };
    anna.send_text(&padded(4096)).await;
    assert_eq!(anna.frame().await, ServerFrame::Tables { tables: vec![] });
    assert_eq!(anna.frame().await, ServerFrame::Ok { re: MessageId(5) });
    anna.send_text(&padded(4097)).await;
    assert_eq!(anna.closed().await, Some(1009));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_socket_that_never_says_hello_is_closed(pool: PgPool) {
    let limits = Limits {
        hello: Duration::from_millis(300),
        ..Limits::default()
    };
    let server = Server::with(pool, Waits::default(), limits).await;
    let cookie = server.cookie("Anna").await;
    let mut silent = server.connect(&cookie).await;
    assert_eq!(silent.closed().await, Some(1000));
    // Other frames don't count as hello, however many there are. To answer all of these would take
    // the server more than eight seconds.
    let mut chatty = server.connect(&cookie).await;
    for _ in 0..200 {
        if chatty.socket.send(Message::text("{}")).await.is_err() {
            break;
        }
    }
    let mut answers = 0;
    let end = loop {
        match chatty.message().await {
            Some(Message::Text(_)) => answers += 1,
            end => break end,
        }
    };
    assert!(answers < 200, "{answers}");
    // What the server has not read must not cost the page the last words.
    assert!(matches!(end, Some(Message::Close(_))), "{end:?}");
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_page_that_says_goodbye_is_answered(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let goodbye = CloseFrame {
        code: 1000.into(),
        reason: "".into(),
    };
    anna.socket.close(Some(goodbye)).await.expect("send");
    assert_eq!(anna.closed().await, Some(1000));
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_dead_connection_is_noticed_and_a_living_one_is_kept(pool: PgPool) {
    // Answers to pings count as frames, so not more than thirty of them in ten seconds.
    let limits = Limits {
        ping: Duration::from_millis(500),
        silence: Duration::from_secs(3),
        ..Limits::default()
    };
    let server = Server::with(pool, Waits::default(), limits).await;
    let mut dead = server.arrive("Anna").await;
    let mut alive = server.arrive("Ben").await;
    dead.open(2, true).await;
    // Ben reads, and so answers the pings. Anna does neither.
    let seated = || server.app.hall().connected();
    let started = tokio::time::Instant::now();
    while seated() == 2 {
        assert!(
            started.elapsed() < PATIENCE,
            "Anna is still taken for connected"
        );
        let quiet = tokio::time::timeout(Duration::from_millis(20), alive.socket.next()).await;
        assert!(!matches!(quiet, Ok(None | Some(Err(_)))), "Ben was cut off");
    }
    assert_eq!(alive.tables().await.len(), 1, "her seat is kept");
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_connection_whose_line_is_full_is_dropped(pool: PgPool) {
    let server = Server::new(pool).await;
    let mut anna = server.arrive("Anna").await;
    let line = server.app.hall().line_of("anna").expect("her line");
    // Without a pause, so that nothing can be written in between.
    for _ in 0..=crate::line::QUEUE {
        line.send(&ServerFrame::Ok { re: MessageId(0) });
    }
    while anna.message().await.is_some() {}
    let started = tokio::time::Instant::now();
    while server.app.hall().connected() > 0 {
        assert!(started.elapsed() < PATIENCE, "her line is still there");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn a_player_whose_table_ended_while_they_were_away_is_told(pool: PgPool) {
    let waits = Waits {
        empty: Duration::from_millis(100),
        ..Waits::default()
    };
    let server = Server::with(pool, waits, Limits::default()).await;
    let cookie = server.cookie("Anna").await;
    let mut anna = server.connect(&cookie).await;
    anna.hello().await;
    anna.no_lobby().await;
    anna.open(2, true).await;
    drop(anna);
    let hall = Arc::clone(server.app.hall());
    let started = tokio::time::Instant::now();
    while hall.left_behind() != (0, 0, 0) {
        assert!(started.elapsed() < PATIENCE, "the table is still there");
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    let mut anna = server.connect(&cookie).await;
    assert_eq!(anna.hello().await.running, None);
    anna.no_lobby().await;
    anna.open(2, true).await;
}

/// Nobody can read or write this table until the transaction is over.
async fn locked(pool: &PgPool, table: &str) -> sqlx::Transaction<'static, sqlx::Postgres> {
    let mut lock = pool.begin().await.expect("a transaction");
    let query = format!("LOCK TABLE {table} IN ACCESS EXCLUSIVE MODE");
    sqlx::query(&query)
        .execute(&mut *lock)
        .await
        .expect("the lock");
    lock
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn whoever_connects_is_not_left_waiting_for_the_database(pool: PgPool) {
    let limits = Limits {
        session: Duration::from_millis(200),
        ..Limits::default()
    };
    let server = Server::with(pool, Waits::default(), limits).await;
    let cookie = server.cookie("Anna").await;
    let lock = locked(&server.pool, "sessions").await;
    let answer = knock(server.port, Some(HERE), Some(&cookie));
    let answer = tokio::time::timeout(PATIENCE, answer).await;
    let (status, body) = refused(answer.expect("an answer"));
    assert_eq!(status, 500);
    assert!(body.contains("\"INTERNAL\""), "{body}");
    lock.rollback().await.expect("the lock is gone");
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn tables_that_wait_for_the_database_keep_nobody_from_connecting(pool: PgPool) {
    let url = pool.connect_options().to_url_lossy();
    let app = App::connect(url.as_str(), Waits::default(), None).await;
    let app = app.expect("a server");
    let port = listen(open_router(app.clone())).await;
    let server = Server { port, pool, app };
    let cookie = server.cookie("Anna").await;
    let lock = locked(&server.pool, "castle_games").await;
    // More than there are connections to the database, over and over.
    let reads = (0..15).map(|_| {
        let hall = Arc::clone(server.app.hall());
        tokio::spawn(async move { while hall.store().online().await.is_err() {} })
    });
    let reads: Vec<_> = reads.collect();
    tokio::time::sleep(Duration::from_millis(200)).await;
    let answer = knock(server.port, Some(HERE), Some(&cookie)).await;
    assert!(answer.is_ok(), "{:?}", refused(answer));
    lock.rollback().await.expect("the lock is gone");
    for read in reads {
        read.await.expect("a read");
    }
}

#[sqlx::test(migrations = "../../migrations/postgres")]
async fn it_starts_only_when_the_sessions_can_be_read(pool: PgPool) {
    let options = pool.connect_options();
    let url = options.to_url_lossy();
    App::connect(url.as_str(), Waits::default(), None)
        .await
        .expect("a database with sessions");
    sqlx::query("ALTER TABLE sessions RENAME TO elsewhere")
        .execute(&pool)
        .await
        .expect("a database without them");
    let refused = App::connect(url.as_str(), Waits::default(), None).await;
    assert!(refused.is_err());
}
