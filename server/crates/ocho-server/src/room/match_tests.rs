//! Whole matches at the room, with everybody's frames. The time is tokio's, and stands still until
//! nothing else is left to do. So a wait of 30 seconds is over at once, and is still 30 seconds.

use std::sync::Arc;
use std::time::Duration;

use ocho_engine::BotLevel;
use serde_json::{Value, json};
use tokio::sync::mpsc;
use tokio::time::{Instant, sleep, timeout};

use super::{ClientMsg, Room, User};

/// Somebody at the page: their frames, in the order they came.
struct Page {
    room: Arc<Room>,
    user: User,
    generation: u64,
    frames: mpsc::UnboundedReceiver<String>,
    next: u64,
}

impl Page {
    async fn open(room: &Arc<Room>, name: &str) -> Self {
        let user = User {
            id: format!("id-{name}"),
            name: name.to_owned(),
        };
        let (tx, frames) = mpsc::unbounded_channel();
        let generation = room.attach(user.id.clone(), tx).await;
        let mut page = Self {
            room: Arc::clone(room),
            user,
            generation,
            frames,
            next: 1,
        };
        page.say(json!({ "t": "hello" })).await;
        page
    }

    /// Sends one frame as the page writes it.
    async fn say(&mut self, mut frame: Value) {
        frame["id"] = self.next.into();
        self.next += 1;
        let msg: ClientMsg = serde_json::from_value(frame).expect("a frame of the contract");
        self.room.handle(&self.user, msg).await;
    }

    /// Everything that has come and was not read yet.
    fn read(&mut self) -> Vec<Value> {
        std::iter::from_fn(|| self.frames.try_recv().ok())
            .map(|text| serde_json::from_str(&text).expect("json"))
            .collect()
    }

    /// The next frame of this kind. The others before it are passed over.
    async fn next(&mut self, kind: &str) -> Value {
        let find = async {
            loop {
                let text = self.frames.recv().await.expect("the socket is open");
                let frame: Value = serde_json::from_str(&text).expect("json");
                if frame["t"] == kind {
                    return frame;
                }
            }
        };
        timeout(Duration::from_secs(600), find)
            .await
            .unwrap_or_else(|_| panic!("no {kind}"))
    }

    /// Waits until the seats look like this.
    async fn until_status(&mut self, seat: usize, status: &str) -> Value {
        loop {
            let frame = self.next("ocho.seats").await;
            if frame["seats"][seat]["status"] == status {
                return frame;
            }
        }
    }

    async fn hang_up(&self) {
        self.room.detach(&self.user.id, self.generation).await;
    }
}

const fn kinds(frames: &[Value]) -> Kinds<'_> {
    Kinds(frames)
}

struct Kinds<'a>(&'a [Value]);

impl Kinds<'_> {
    fn all(&self) -> Vec<&str> {
        self.0
            .iter()
            .filter_map(|frame| frame["t"].as_str())
            .collect()
    }
}

/// People at one table, dealt. The first is the host.
async fn dealt(room: &Arc<Room>, names: &[&str], bots: Option<BotLevel>, seats: u8) -> Vec<Page> {
    let mut pages = Vec::new();
    for name in names {
        pages.push(Page::open(room, name).await);
    }
    pages[0]
        .say(json!({ "t": "ocho.create", "players": seats, "teams": false, "match": "to500" }))
        .await;
    let code = pages[0].next("ocho.lobby").await["lobby"]["code"].clone();
    for page in &mut pages[1..] {
        page.say(json!({ "t": "ocho.join", "code": code })).await;
    }
    if let Some(level) = bots {
        pages[0]
            .say(json!({ "t": "ocho.bots", "bots": level }))
            .await;
        for _ in names.len()..usize::from(seats) {
            pages[0].say(json!({ "t": "ocho.addBot" })).await;
        }
    }
    for page in &mut pages {
        page.say(json!({ "t": "ocho.ready", "ready": true })).await;
    }
    pages[0].say(json!({ "t": "ocho.start" })).await;
    for page in &mut pages {
        page.next("ocho.view").await;
    }
    pages
}

#[tokio::test(start_paused = true)]
async fn everybody_is_told_who_sits_where_before_the_first_hand() {
    let room = Room::new();
    let mut pages = Vec::new();
    for name in ["Ana", "Ben"] {
        pages.push(Page::open(&room, name).await);
    }
    pages[0]
        .say(json!({ "t": "ocho.create", "players": 2, "teams": false, "match": "one" }))
        .await;
    let code = pages[0].next("ocho.lobby").await["lobby"]["code"].clone();
    pages[1]
        .say(json!({ "t": "ocho.join", "code": code }))
        .await;
    for page in &mut pages {
        page.say(json!({ "t": "ocho.ready", "ready": true })).await;
    }
    pages[0].read();
    pages[1].read();
    pages[0].say(json!({ "t": "ocho.start" })).await;
    let frames = pages[1].read();
    assert_eq!(
        kinds(&frames).all(),
        ["ocho.lobby", "ocho.seats", "ocho.view"]
    );
    assert_eq!(
        frames[1]["seats"],
        json!([{ "name": "Ana", "status": "online" }, { "name": "Ben", "status": "online" }])
    );
    assert_eq!(frames[1]["clock"]["of"], 30_000);
}

#[tokio::test(start_paused = true)]
async fn a_lost_connection_is_told_at_once_and_without_a_new_view() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben", "Cleo"], None, 3).await;
    pages[0].read();
    pages[2].hang_up().await;
    let frames = pages[0].read();
    assert_eq!(kinds(&frames).all(), ["ocho.seats"]);
    assert_eq!(frames[0]["seats"][2]["status"], "offline");

    // Back again: only who is new gets the whole table.
    let mut cleo = Page::open(&room, "Cleo").await;
    let frames = pages[0].read();
    assert!(!kinds(&frames).all().contains(&"ocho.view"));
    assert_eq!(
        frames.last().expect("frames")["seats"][2]["status"],
        "online"
    );
    assert_eq!(
        kinds(&cleo.read()).all(),
        ["ok", "ocho.lobby", "ocho.seats", "ocho.view"]
    );
}

#[tokio::test(start_paused = true)]
async fn an_older_socket_that_closes_does_not_make_anybody_offline() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], None, 2).await;
    let _newer = Page::open(&room, "Ben").await;
    pages[0].read();
    pages[1].hang_up().await;
    assert_eq!(pages[0].read(), Vec::<Value>::new());
}

#[tokio::test(start_paused = true)]
async fn a_turn_nobody_plays_is_over_after_thirty_seconds() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], None, 2).await;
    let before = Instant::now();
    pages[0].next("ocho.view").await;
    assert_eq!(before.elapsed().as_secs(), 30);
}

#[tokio::test(start_paused = true)]
async fn who_misses_two_turns_without_a_connection_loses_the_seat_to_a_bot() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben", "Cleo"], Some(BotLevel::Easy), 4).await;
    pages[2].hang_up().await;
    let frame = pages[0].until_status(2, "out").await;
    assert_eq!(frame["seats"][2]["name"], "Cleo");
    assert_eq!(frame["seats"][3]["status"], "bot");
    // It goes on: that seat gets its turns.
    pages[0].next("ocho.view").await;

    let mut cleo = Page::open(&room, "Cleo").await;
    assert_eq!(kinds(&cleo.read()).all(), ["ok", "ocho.lost"]);
    cleo.say(json!({ "t": "hello" })).await;
    assert_eq!(kinds(&cleo.read()).all(), ["ok"], "it is said once");
    cleo.say(json!({ "t": "ocho.create", "players": 2, "teams": false, "match": "one" }))
        .await;
    assert_eq!(kinds(&cleo.read()).all(), ["ok", "ocho.lobby"]);
}

#[tokio::test(start_paused = true)]
async fn a_match_without_bots_ends_when_the_other_one_is_gone() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], None, 2).await;
    pages[1].hang_up().await;
    pages[0].until_status(1, "gone").await;
    let end = pages[0].next("ocho.view").await;
    assert_eq!(end["view"]["phase"], "over");
    assert_eq!(end["view"]["matchWinner"], Value::Null);
}

#[tokio::test(start_paused = true)]
async fn you_can_leave_a_running_match_and_the_others_play_on() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben", "Cleo"], None, 3).await;
    for page in &mut pages {
        page.read();
    }
    pages[0].say(json!({ "t": "ocho.leave" })).await;
    assert_eq!(kinds(&pages[0].read()).all(), ["ok"]);
    let frames = pages[1].read();
    assert_eq!(
        kinds(&frames).all(),
        ["ocho.lobby", "ocho.seats", "ocho.view"]
    );
    assert_eq!(frames[0]["lobby"]["host"], "id-Ben");
    assert_eq!(
        frames[1]["seats"][0],
        json!({ "name": "Ana", "status": "gone" })
    );
    assert_eq!(frames[2]["view"]["counts"][0], 0);

    // Ana sits somewhere else now, and hears no more of this table.
    pages[0]
        .say(json!({ "t": "ocho.create", "players": 2, "teams": false, "match": "one" }))
        .await;
    pages[0].read();
    sleep(Duration::from_secs(90)).await;
    assert_eq!(pages[0].read(), Vec::<Value>::new());
    assert_ne!(pages[1].read(), Vec::<Value>::new());
}

#[tokio::test(start_paused = true)]
async fn leaving_a_match_with_bots_leaves_a_bot_in_the_seat() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], Some(BotLevel::Normal), 3).await;
    pages[0].read();
    pages[1].say(json!({ "t": "ocho.leave" })).await;
    let frames = pages[0].read();
    // The cards have not changed, so nobody loses the card they had picked.
    assert_eq!(kinds(&frames).all(), ["ocho.lobby", "ocho.seats"]);
    assert_eq!(frames[1]["seats"][1]["status"], "out");
}

#[tokio::test(start_paused = true)]
async fn leaving_a_match_alone_with_bots_ends_it() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana"], Some(BotLevel::Normal), 4).await;
    pages[0].say(json!({ "t": "ocho.leave" })).await;
    pages[0].read();
    let inner = room.inner.lock().await;
    assert!(inner.lobbies.is_empty() && inner.codes.is_empty() && inner.seated.is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_table_nobody_comes_back_to_is_cleared_away() {
    let room = Room::new();
    let pages = dealt(&room, &["Ana", "Ben"], Some(BotLevel::Normal), 3).await;
    pages[0].hang_up().await;
    pages[1].hang_up().await;
    sleep(Duration::from_secs(600)).await;
    let inner = room.inner.lock().await;
    assert!(inner.lobbies.is_empty() && inner.codes.is_empty() && inner.seated.is_empty());
}

#[tokio::test(start_paused = true)]
async fn who_is_away_says_that_they_are_back() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], Some(BotLevel::Normal), 3).await;
    pages[0].until_status(0, "away").await;
    pages[0].read();
    pages[0].say(json!({ "t": "ocho.back" })).await;
    let frames = pages[0].read();
    assert_eq!(kinds(&frames).all(), ["ok", "ocho.seats"]);
    assert_eq!(frames[1]["seats"][0]["status"], "online");
}

#[tokio::test(start_paused = true)]
async fn a_ping_is_answered_and_is_no_move() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben"], None, 2).await;
    pages[0].until_status(0, "online").await;
    pages[0].read();
    pages[1].read();
    let before = room
        .inner
        .lock()
        .await
        .lobbies
        .values()
        .map(|l| l.woken)
        .collect::<Vec<_>>();
    pages[0].say(json!({ "t": "ping" })).await;
    assert_eq!(kinds(&pages[0].read()).all(), ["ok"]);
    assert_eq!(pages[1].read(), Vec::<Value>::new());
    let after = room
        .inner
        .lock()
        .await
        .lobbies
        .values()
        .map(|l| l.woken)
        .collect::<Vec<_>>();
    assert_eq!(before, after);
}

#[tokio::test(start_paused = true)]
async fn nobody_ever_gets_the_cards_of_another_seat() {
    let room = Room::new();
    let mut pages = dealt(&room, &["Ana", "Ben", "Cleo"], Some(BotLevel::Normal), 4).await;
    pages[2].hang_up().await;
    pages[0].until_status(2, "out").await;
    for (seat, page) in pages.iter_mut().take(2).enumerate() {
        for frame in page.read() {
            match frame["t"].as_str() {
                Some("ocho.view") => {
                    assert_eq!(frame["view"]["you"], seat);
                    assert_eq!(frame["view"]["partnerHand"], Value::Null);
                }
                Some("ocho.seats") => {
                    let text = frame.to_string();
                    assert!(!text.contains("id-") && !text.contains("hand"), "{text}");
                }
                _ => {}
            }
        }
    }
}

#[tokio::test(start_paused = true)]
async fn the_host_can_choose_a_table_without_bots() {
    let room = Room::new();
    let mut ana = Page::open(&room, "Ana").await;
    ana.say(json!({ "t": "ocho.create", "players": 3, "teams": false, "match": "one" }))
        .await;
    ana.say(json!({ "t": "ocho.addBot" })).await;
    ana.say(json!({ "t": "ocho.ready", "ready": true })).await;
    ana.read();
    ana.say(json!({ "t": "ocho.bots", "bots": null })).await;
    let lobby = ana.next("ocho.lobby").await["lobby"].clone();
    assert_eq!(lobby.get("bots"), None);
    assert_eq!(lobby["members"].as_array().map(Vec::len), Some(1));
    assert_eq!(lobby["members"][0]["ready"], false);
}
