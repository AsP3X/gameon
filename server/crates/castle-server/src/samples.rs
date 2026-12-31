//! One sample of every message, and views from games that were really played.
//!
//! A view is never written by hand: a table is laid out with [`stage`], moves are made with
//! [`Game::apply`], and [`Game::view`] says what seat 0, "Niklas", is sent. The sample game is the
//! one under "Done when" in `docs/superpowers/specs/2026-12-26-castle-combo-design.md`, with four
//! seats.

use std::collections::BTreeSet;

use castle_engine::stage::{self, Setup};
use castle_engine::{
    BotLevel, CardId, CardInfo, Deck, Game, Happening, Intent, KeyUse, Phase, Placed, Player, Rng,
    Spot, cards, choose, extra_cards,
};

use crate::export::ExportError;
use crate::wire::{
    ClientFrame, Deadline, ErrorCode, Home, Level, Lobby, Member, MessageId, OpenTable, PROTOCOL,
    Player as Sitter, Record, Running, ServerFrame, TableId, TableInfo, UserId,
};

/// A sample frame, from the page or to it.
pub(crate) enum Sample {
    Client(ClientFrame),
    Server(ServerFrame),
}

/// The players of the samples, by seat. The first is you.
const NAMES: [&str; 5] = ["Niklas", "Calico", "Morgan", "Anne", "Flint"];
const TABLE: &str = "8f14e45f-ea3b-4a7c-9d21-3c6b5a0f7d92";
const CODE: &str = "QK7M2P";
/// Server time in the samples, in milliseconds.
const NOW: u64 = 1_798_300_000_000;
/// The spots of a sample castle, in the order they are filled.
const SPOTS: [(i8, i8); 9] = [
    (0, 0),
    (0, 1),
    (0, -1),
    (1, 0),
    (1, 1),
    (1, -1),
    (-1, 0),
    (-1, 1),
    (-1, -1),
];

/// Every sample by its file name without `.json`.
pub(crate) fn all() -> Result<Vec<(&'static str, Sample)>, ExportError> {
    let mut samples: Vec<(&'static str, Sample)> = client()?
        .into_iter()
        .map(|(name, frame)| (name, Sample::Client(frame)))
        .collect();
    let server = server().into_iter().chain(views()?);
    samples.extend(server.map(|(name, frame)| (name, Sample::Server(frame))));
    Ok(samples)
}

// ---------------------------------------------------------------- the frames around a game

fn client() -> Result<Vec<(&'static str, ClientFrame)>, ExportError> {
    let id = MessageId;
    let mut frames = vec![
        (
            "hello",
            ClientFrame::Hello {
                id: id(1),
                protocol: PROTOCOL,
            },
        ),
        (
            "castle.solo",
            ClientFrame::Solo {
                id: id(2),
                bots: 3,
                level: Level::Normal,
                extra: false,
            },
        ),
        (
            "castle.open",
            ClientFrame::Open {
                id: id(3),
                seats: 4,
                open: true,
                extra: true,
            },
        ),
        (
            "castle.join",
            ClientFrame::Join {
                id: id(4),
                code: CODE.into(),
            },
        ),
        ("castle.tables", ClientFrame::Tables { id: id(5) }),
        (
            "castle.joinOpen",
            ClientFrame::JoinOpen {
                id: id(6),
                table: TableId(TABLE.into()),
            },
        ),
        ("castle.leave", ClientFrame::Leave { id: id(7) }),
        (
            "castle.ready",
            ClientFrame::Ready {
                id: id(8),
                ready: true,
            },
        ),
        ("castle.start", ClientFrame::Start { id: id(9) }),
        ("castle.addBot", ClientFrame::AddBot { id: id(10) }),
        (
            "castle.removeBot",
            ClientFrame::RemoveBot {
                id: id(11),
                index: 2,
            },
        ),
        (
            "castle.bots",
            ClientFrame::Bots {
                id: id(12),
                level: Level::Hard,
            },
        ),
        ("castle.again", ClientFrame::Again { id: id(13) }),
        ("castle.back", ClientFrame::Back { id: id(14) }),
        (
            "castle.extra",
            ClientFrame::Extra {
                id: id(19),
                extra: true,
            },
        ),
    ];
    frames.extend(moves()?);
    Ok(frames)
}

/// The moves.
fn moves() -> Result<Vec<(&'static str, ClientFrame)>, ExportError> {
    let id = MessageId;
    let monk = info("monk")?.id;
    Ok(vec![
        (
            "castle.key",
            ClientFrame::Key {
                id: id(15),
                turn: 12,
                key_use: KeyUse::Move,
            },
        ),
        (
            "castle.take",
            ClientFrame::Take {
                id: id(16),
                turn: 12,
                card: monk,
                row: 0,
                col: -1,
                up: true,
            },
        ),
        (
            "castle.choose",
            ClientFrame::Choose {
                id: id(17),
                turn: 12,
                option: 0,
            },
        ),
        (
            "castle.stow",
            ClientFrame::Stow {
                id: id(18),
                turn: 36,
                gold: [0, 0, 3, 0, 0, 0, 0, 0, 0],
            },
        ),
        (
            "castle.unlock",
            ClientFrame::Unlock {
                id: id(20),
                turn: 20,
                at: 1,
                option: 0,
            },
        ),
        (
            "castle.endTurn",
            ClientFrame::EndTurn {
                id: id(21),
                turn: 20,
            },
        ),
    ])
}

fn server() -> Vec<(&'static str, ServerFrame)> {
    let [you, calico, morgan, ..] = NAMES;
    let member = |number: u8, name: &str, ready, bot| Member {
        user: UserId(format!("user-{number}")),
        name: name.to_owned(),
        ready,
        bot,
    };
    let lobby = Lobby {
        id: TableId(TABLE.into()),
        code: CODE.into(),
        host: UserId("user-1".into()),
        seats: 4,
        open: true,
        level: Level::Normal,
        extra: false,
        members: vec![
            member(1, you, true, false),
            member(2, calico, false, false),
            member(3, morgan, true, true),
        ],
    };
    let home = Home {
        record: Some(Record {
            games: 12,
            wins: 5,
            best: 81,
        }),
        running: Some(Running {
            solo: true,
            turn: 4,
            bots: 3,
            people: 1,
        }),
    };
    let new_home = Home {
        record: None,
        running: None,
    };
    vec![
        ("ok", ServerFrame::Ok { re: MessageId(16) }),
        (
            "err",
            ServerFrame::Err {
                re: MessageId(4),
                code: ErrorCode::LobbyFull,
                message: ErrorCode::LobbyFull.message().into(),
            },
        ),
        ("castle.home", ServerFrame::Home { home }),
        ("castle.home-new", ServerFrame::Home { home: new_home }),
        ("castle.lobby", ServerFrame::Lobby { lobby: Some(lobby) }),
        ("castle.lobby-gone", ServerFrame::Lobby { lobby: None }),
        (
            "castle.tables-list",
            ServerFrame::Tables {
                tables: vec![OpenTable {
                    id: TableId(TABLE.into()),
                    host_name: "Calico".into(),
                    seats: 5,
                    seated: 2,
                    extra: true,
                }],
            },
        ),
        ("castle.superseded", ServerFrame::Superseded),
    ]
}

// ---------------------------------------------------------------- the views

/// Who is at the table of a view.
#[derive(Clone, Copy)]
enum At {
    /// People, with this clock running.
    Online { left_ms: u64, length_ms: u32 },
    /// You and bots, no clock.
    Solo,
    /// People, the game is over.
    Done,
}

const TURN: At = At::Online {
    left_ms: 47_000,
    length_ms: 60_000,
};
const CHOICE: At = At::Online {
    left_ms: 24_000,
    length_ms: 30_000,
};

fn views() -> Result<Vec<(&'static str, ServerFrame)>, ExportError> {
    Ok(vec![
        ("view-first", first()?),
        ("view-turn-4", turn_four()?),
        ("view-turn-5", turn_five()?),
        ("view-asking", asking()?),
        ("view-planning", planning()?),
        ("view-choice-banker", banker()?),
        ("view-choice-steward", steward()?),
        ("view-choice-gravedigger", gravedigger()?),
        ("view-closed-row", closed_row()?),
        ("view-five", five()?),
        ("view-purses", purses()?),
        ("view-purses-waiting", purses_waiting()?),
        ("view-over", over()?),
        ("view-padlocks", padlocks()?),
        ("view-new-row", new_row()?),
        ("view-padlock-end", padlock_end()?),
    ])
}

/// The first turn of the sample game, played against bots.
fn first() -> Result<ServerFrame, ExportError> {
    let players = vec![newcomer(); 4];
    let game = Layout::new(players, "knight nun judge", "baker farmer spy").staged()?;
    frame(&game, &[], At::Solo)
}

/// Your fourth turn: 23 points so far.
fn turn_four() -> Result<ServerFrame, ExportError> {
    let game = before_turn_four(Deck::Village)?.staged()?;
    frame(&game, &[], TURN)
}

/// Your fourth turn with two cards in the rows that would ask. The Vicar is full at the end anyway, so
/// the Executioner gives as many points with the free card as with the one that costs 7.
fn asking() -> Result<ServerFrame, ExportError> {
    let castle = "steward knight patron";
    let village = "executioner barbarian monk";
    let mut layout = before_turn_four(Deck::Village)?;
    let used = names(&[castle, village, "farmer princess vicar"]);
    let mut pool = Pool::without(&used)?;
    for player in layout.players.iter_mut().skip(1) {
        *player = pool.player(3)?;
    }
    layout.castle = castle;
    layout.village = village;
    frame(&layout.staged()?, &[], TURN)
}

/// The rows of `view-turn-4` while you wait: Morgan has just taken a card, and Anne is to move.
fn planning() -> Result<ServerFrame, ExportError> {
    let mut layout = before_turn_four(Deck::Village)?;
    // Morgan and Anne have not had their third turn.
    for player in layout.players.iter_mut().skip(2) {
        drop_last(player);
    }
    layout.village = "beggar philosopher woodcutter | monk baker witch";
    layout.active = 2;
    layout.turn = 10;
    let mut game = layout.staged()?;
    let happened = take(&mut game, "beggar", (1, 0), true)?;
    frame(&game, &happened, TURN)
}

/// Your fifth turn, after the Monk: 31 points so far. Anne has just moved.
fn turn_five() -> Result<ServerFrame, ExportError> {
    let you = Player {
        gold: 5,
        keys: 5,
        castle: stage::castle(vec![
            placed("farmer", (0, 0))?,
            placed("princess", (-1, 0))?,
            placed("vicar", (-2, 0))?,
            placed("monk", (0, -1))?,
        ]),
        paid: 12,
    };
    let castle = "knight nun judge";
    let village = "baker philosopher witch | spy";
    let used = names(&[castle, village, "farmer princess vicar monk"]);
    let mut pool = Pool::without(&used)?;
    let players = vec![you, pool.player(4)?, pool.player(4)?, pool.player(3)?];
    let mut layout = Layout::new(players, castle, village);
    layout.active = 3;
    layout.turn = 15;
    let mut game = layout.staged()?;
    let happened = take(&mut game, "baker", (-1, 0), false)?;
    frame(&game, &happened, TURN)
}

/// The Banker asks: 2 gold on each purse, or 3 keys. You moved the Messenger to reach him.
fn banker() -> Result<ServerFrame, ExportError> {
    let mut game = before_turn_four(Deck::Village)?.staged()?;
    spend_key(&mut game)?;
    let happened = take(&mut game, "banker", (0, -1), true)?;
    frame(&game, &happened, CHOICE)
}

/// The Gravedigger asks which card of the Village row to throw away.
fn gravedigger() -> Result<ServerFrame, ExportError> {
    let mut layout = before_turn_four(Deck::Village)?;
    layout.castle = "knight jester gravedigger | nun judge";
    let mut game = layout.staged()?;
    spend_key(&mut game)?;
    let happened = take(&mut game, "gravedigger", (0, -1), true)?;
    frame(&game, &happened, CHOICE)
}

/// The Steward fills two purses, and four have room.
fn steward() -> Result<ServerFrame, ExportError> {
    let you = Player {
        gold: 9,
        keys: 3,
        castle: stage::castle(vec![
            placed("farmhand", (0, 0))?,
            placed("vicar", (-1, 0))?,
            placed("beekeeper", (0, 1))?,
        ]),
        paid: 2,
    };
    let castle = "knight jester steward";
    let village = "philosopher woodcutter monk";
    let used = names(&[castle, village, "farmhand vicar beekeeper"]);
    let mut pool = Pool::without(&used)?;
    let players = vec![you, pool.player(3)?, pool.player(3)?, pool.player(3)?];
    let mut layout = Layout::new(players, castle, village);
    layout.messenger = Deck::Castle;
    layout.turn = 12;
    let mut game = layout.staged()?;
    let happened = take(&mut game, "steward", (0, -1), true)?;
    frame(&game, &happened, CHOICE)
}

/// Late in a game of five: Flint takes a card from a Castle row that has nothing left to fill it
/// with, so the row closes. Your ninth turn follows.
fn closed_row() -> Result<ServerFrame, ExportError> {
    let castle = "knight nun judge";
    let village = "philosopher woodcutter monk";
    let mut pool = Pool::without(&names(&[castle, village]))?;
    let mut players = Vec::new();
    for cards in [8, 8, 8, 8, 7] {
        players.push(pool.player(cards)?);
    }
    let mut layout = Layout::new(players, castle, village);
    layout.messenger = Deck::Castle;
    layout.active = 4;
    layout.turn = 39;
    layout.castle_has_no_more = true;
    let mut game = layout.staged()?;
    let spot = game
        .view(4, &[])
        .and_then(|view| view.mine.down.first().map(|out| (out.row, out.col)))
        .ok_or_else(|| sample("Flint has no open spot"))?;
    let happened = take(&mut game, "knight", spot, false)?;
    frame(&game, &happened, TURN)
}

/// Five at the table, your fifth turn.
fn five() -> Result<ServerFrame, ExportError> {
    let castle = "knight nun judge";
    let village = "philosopher woodcutter monk";
    let mut pool = Pool::without(&names(&[castle, village]))?;
    let mut players = Vec::new();
    for _ in 0..5 {
        players.push(pool.player(4)?);
    }
    let mut layout = Layout::new(players, castle, village);
    layout.turn = 20;
    frame(&layout.staged()?, &[], TURN)
}

/// Anne places the last card of the game. You hold 3 gold and have room on two purses, and some of the
/// others have something to decide too.
fn purses() -> Result<ServerFrame, ExportError> {
    let (game, happened) = last_card()?;
    if !game.deciding().starts_with(&[0]) || game.deciding().len() < 2 {
        return Err(sample("you and somebody else have gold to place"));
    }
    frame(&game, &happened, CHOICE)
}

/// You have put 3 gold on the Vicar and wait for the others.
fn purses_waiting() -> Result<ServerFrame, ExportError> {
    let (mut game, _) = last_card()?;
    let happened = put_yours(&mut game)?;
    frame(&game, &happened, CHOICE)
}

/// Everybody has decided about their gold, and the castles are counted. Yours is the sample game's: 81
/// points.
fn over() -> Result<ServerFrame, ExportError> {
    let (mut game, _) = last_card()?;
    let mut happened = put_yours(&mut game)?;
    while game.phase() == Phase::Purses {
        let view = game.view(game.active(), &[]);
        let view = view.ok_or_else(|| sample("no view for a seat"))?;
        let intent = choose(&view, BotLevel::Normal, &mut NoShuffle)
            .map_err(|error| sample(&error.to_string()))?;
        happened = apply(&mut game, intent)?;
    }
    frame(&game, &happened, At::Done)
}

/// Your 3 gold go on the Vicar.
fn put_yours(game: &mut Game) -> Result<Vec<Happening>, ExportError> {
    let gold = [0, 0, 3, 0, 0, 0, 0, 0, 0];
    apply(game, Intent::Stow { gold })
}

/// The last card of the sample game, with four seats, and what it did.
fn last_card() -> Result<(Game, Vec<Happening>), ExportError> {
    let yours = [
        ("farmer", (0, 0), 0),
        ("princess", (-1, 0), 0),
        ("vicar", (-2, 0), 2),
        ("monk", (0, -1), 0),
        ("philosopher", (-2, 1), 0),
        ("jester", (-1, 1), 0),
        ("professor", (-2, -1), 0),
        ("shepherd", (0, 1), 0),
        ("queen-mother", (-1, -1), 2),
    ];
    let mut mine = Vec::new();
    for (slug, spot, purse) in yours {
        mine.push(Placed {
            purse,
            ..placed(slug, spot)?
        });
    }
    let you = Player {
        gold: 3,
        keys: 4,
        castle: stage::castle(mine),
        paid: 23,
    };
    let castle = "knight nun judge";
    let village = "baker witch spy";
    let mut used = names(&[castle, village]);
    used.extend(yours.iter().map(|(slug, ..)| *slug));
    let mut pool = Pool::without(&used)?;
    let mut players = vec![you, pool.player(9)?, pool.player(9)?, pool.player(8)?];
    // Morgan holds more keys than you and nothing for the purses, and Anne paid less: awards for
    // them too.
    if let [_, _, morgan, anne] = players.as_mut_slice() {
        morgan.keys = 8;
        morgan.gold = 0;
        let emptied = morgan.castle.cards().iter();
        morgan.castle = stage::castle(emptied.map(|card| Placed { purse: 0, ..*card }).collect());
        anne.paid = 9;
    }
    let mut layout = Layout::new(players, castle, village);
    layout.active = 3;
    layout.turn = 35;
    let mut game = layout.staged()?;
    let happened = take(&mut game, "baker", SPOTS[8], false)?;
    Ok((game, happened))
}

/// Before your fourth turn of the sample game: Farmer, Princess and Vicar, 9 gold, 3 keys. Seat 0
/// is to move, and everybody has had three turns.
fn before_turn_four(messenger: Deck) -> Result<Layout, ExportError> {
    let you = Player {
        gold: 9,
        keys: 3,
        castle: stage::castle(vec![
            placed("farmer", (0, 0))?,
            placed("princess", (-1, 0))?,
            placed("vicar", (-2, 0))?,
        ]),
        paid: 8,
    };
    let castle = "knight jester banker | nun judge";
    let village = "philosopher woodcutter monk | baker witch";
    let used = names(&[castle, village, "farmer princess vicar beggar gravedigger"]);
    let mut pool = Pool::without(&used)?;
    let players = vec![you, pool.player(3)?, pool.player(3)?, pool.player(3)?];
    let mut layout = Layout::new(players, castle, village);
    layout.messenger = messenger;
    layout.turn = 12;
    Ok(layout)
}

/// A game with the extra cards, before your sixth turn. Of your four padlocks the Cartographer's is
/// used. The Puppeteer in the middle can use what the three beside him do.
fn with_padlocks() -> Result<Layout, ExportError> {
    let cartographer = Placed {
        key: false,
        ..placed("cartographer", (1, 1))?
    };
    let you = Player {
        gold: 6,
        keys: 1,
        castle: stage::castle(vec![
            placed("puppeteer", (0, 0))?,
            placed("village-elder", (0, 1))?,
            cartographer,
            placed("relic-guard", (1, 0))?,
            placed("nun", (0, -1))?,
        ]),
        paid: 18,
    };
    let castle = "astronomer judge banker | baron knight";
    let village = "inventor woodcutter monk | baker auctioneer witch";
    let mine = "village-elder puppeteer cartographer relic-guard nun";
    let used = names(&[castle, village, mine]);
    let mut pool = Pool::with_the_extra_cards(&used)?;
    let players = vec![you, pool.player(5)?, pool.player(5)?, pool.player(5)?];
    let mut layout = Layout::new(players, castle, village);
    layout.turn = 20;
    layout.extra = true;
    Ok(layout)
}

/// Your turn, and three of your padlocks have a key and something to do.
fn padlocks() -> Result<ServerFrame, ExportError> {
    frame(&with_padlocks()?.staged()?, &[], TURN)
}

/// The Village Elder has turned up a new Castle row, for 2 keys a Scholarship. Your turn goes on.
fn new_row() -> Result<ServerFrame, ExportError> {
    let mut game = with_padlocks()?.staged()?;
    let happened = apply(&mut game, Intent::Unlock { at: 1, option: 0 })?;
    frame(&game, &happened, TURN)
}

/// You have taken the Woodcutter, and can still use a padlock or end the turn.
fn padlock_end() -> Result<ServerFrame, ExportError> {
    let mut game = with_padlocks()?.staged()?;
    let happened = take(&mut game, "woodcutter", (1, -1), true)?;
    frame(&game, &happened, CHOICE)
}

// ---------------------------------------------------------------- laying out a table

/// A table before the next move. A row is written as its open cards from left to right and, after
/// a bar, the next cards of its deck; every card named nowhere follows below those.
struct Layout {
    players: Vec<Player>,
    castle: &'static str,
    village: &'static str,
    messenger: Deck,
    active: u8,
    turn: u16,
    /// The Castle row has its open cards and nothing to refill them from.
    castle_has_no_more: bool,
    /// The twelve extra cards are in the game.
    extra: bool,
}

impl Layout {
    /// The Messenger at the Village row and seat 0 to move in the first turn.
    fn new(players: Vec<Player>, castle: &'static str, village: &'static str) -> Self {
        Self {
            players,
            castle,
            village,
            messenger: Deck::Village,
            active: 0,
            turn: 0,
            castle_has_no_more: false,
            extra: false,
        }
    }

    fn staged(self) -> Result<Game, ExportError> {
        let mut taken: BTreeSet<CardId> = BTreeSet::new();
        for player in &self.players {
            taken.extend(player.castle.cards().iter().map(|placed| placed.card));
        }
        for slug in names(&[self.castle, self.village]) {
            taken.insert(info(slug)?.id);
        }
        let row = |text: &str, deck: Deck, filled: bool| -> Result<stage::Row, ExportError> {
            let (open, next) = text.split_once('|').unwrap_or((text, ""));
            let mut pile = ids(next)?;
            if filled {
                let extra = extra_cards().iter().filter(|_| self.extra);
                let below = cards()
                    .iter()
                    .chain(extra)
                    .filter(|card| card.deck == deck && !taken.contains(&card.id));
                pile.extend(below.map(|card| card.id));
            }
            Ok(stage::Row {
                cards: ids(open)?,
                deck: pile,
                discard: Vec::new(),
            })
        };
        let setup = Setup {
            castle: row(self.castle, Deck::Castle, !self.castle_has_no_more)?,
            village: row(self.village, Deck::Village, true)?,
            players: self.players,
            messenger: self.messenger,
            active: self.active,
            turn: self.turn,
        };
        stage::game(setup).map_err(|error| sample(&error.to_string()))
    }
}

/// Deals the castles of the other players: the cards nobody else has, well mixed, some face down.
struct Pool {
    left: Vec<&'static CardInfo>,
    dealt: usize,
}

impl Pool {
    /// All cards but `used`, in a fixed order that mixes both decks.
    fn without(used: &[&str]) -> Result<Self, ExportError> {
        Self::mixed(&cards().iter().collect::<Vec<_>>(), used)
    }

    /// The same of all 90.
    fn with_the_extra_cards(used: &[&str]) -> Result<Self, ExportError> {
        Self::mixed(
            &cards().iter().chain(extra_cards()).collect::<Vec<_>>(),
            used,
        )
    }

    fn mixed(all: &[&'static CardInfo], used: &[&str]) -> Result<Self, ExportError> {
        let mut left = Vec::new();
        // 29 has no common divisor with 78 or 90, so every card comes up once.
        for nth in 0..all.len() {
            let card = all.get(nth * 29 % all.len());
            let card = card.ok_or_else(|| sample("no such card"))?;
            if !used.contains(&card.slug) {
                left.push(*card);
            }
        }
        left.reverse();
        Ok(Self { left, dealt: 0 })
    }

    /// A player with a castle of `size` cards.
    fn player(&mut self, size: usize) -> Result<Player, ExportError> {
        let mut castle = Vec::new();
        let mut paid = 0;
        for (row, col) in SPOTS.into_iter().take(size) {
            let card = self.left.pop().ok_or_else(|| sample("no card left"))?;
            self.dealt += 1;
            let up = !self.dealt.is_multiple_of(7);
            if up {
                paid += u16::from(card.cost);
            }
            let purse = card.purse.filter(|_| up).map_or(0, |limit| limit.min(2));
            castle.push(Placed {
                purse,
                ..Placed::new(card.id, Spot { row, col }, up)
            });
        }
        let dealt = u8::try_from(self.dealt % 11).map_err(|_| sample("too many cards"))?;
        Ok(Player {
            gold: 2 + dealt,
            keys: 1 + dealt % 4,
            castle: stage::castle(castle),
            paid,
        })
    }
}

fn newcomer() -> Player {
    Player {
        gold: 15,
        keys: 2,
        castle: stage::castle(Vec::new()),
        paid: 0,
    }
}

/// Takes the last card out of a castle again.
fn drop_last(player: &mut Player) {
    let mut cards = player.castle.cards().to_vec();
    cards.pop();
    player.castle = stage::castle(cards);
}

// ---------------------------------------------------------------- moves and frames

/// For the sample moves, which never need a deck to be shuffled.
struct NoShuffle;

impl Rng for NoShuffle {
    fn next_u32(&mut self) -> u32 {
        0
    }
}

fn apply(game: &mut Game, intent: Intent) -> Result<Vec<Happening>, ExportError> {
    let seat = game.active();
    let applied = game
        .apply(seat, intent, &mut NoShuffle)
        .map_err(|error| sample(&format!("{intent:?}: {error}")))?;
    Ok(applied.happened)
}

fn spend_key(game: &mut Game) -> Result<(), ExportError> {
    apply(game, Intent::Key { kind: KeyUse::Move }).map(drop)
}

/// The seat to move takes `slug` and puts it at `spot`.
fn take(
    game: &mut Game,
    slug: &str,
    (row, col): (i8, i8),
    up: bool,
) -> Result<Vec<Happening>, ExportError> {
    let intent = Intent::Take {
        card: info(slug)?.id,
        spot: Spot { row, col },
        up,
    };
    apply(game, intent)
}

/// The `castle.view` that seat 0 gets.
fn frame(game: &Game, happened: &[Happening], at: At) -> Result<ServerFrame, ExportError> {
    let view = game
        .view(0, happened)
        .ok_or_else(|| sample("no view for seat 0"))?;
    let solo = matches!(at, At::Solo);
    let players = NAMES
        .iter()
        .enumerate()
        .take(view.seats.len())
        .map(|(seat, name)| Sitter {
            name: (*name).to_owned(),
            bot: solo && seat > 0,
            away: false,
        })
        .collect();
    let deadline = match at {
        At::Online { left_ms, length_ms } => Some(Deadline {
            at: NOW + left_ms,
            now: NOW,
            length_ms,
        }),
        At::Solo | At::Done => None,
    };
    Ok(ServerFrame::View {
        view: Box::new(view),
        table: TableInfo {
            id: TableId(TABLE.into()),
            code: (!solo).then(|| CODE.to_owned()),
            solo,
            players,
            deadline,
        },
    })
}

// ---------------------------------------------------------------- cards by name

fn sample(what: &str) -> ExportError {
    ExportError::Sample(what.to_owned())
}

fn info(slug: &str) -> Result<&'static CardInfo, ExportError> {
    cards()
        .iter()
        .chain(extra_cards())
        .find(|card| card.slug == slug)
        .ok_or_else(|| sample(&format!("no card {slug}")))
}

/// The slugs written in these texts.
fn names<'a>(texts: &[&'a str]) -> Vec<&'a str> {
    texts
        .iter()
        .flat_map(|text| text.split_whitespace())
        .filter(|word| *word != "|")
        .collect()
}

fn ids(slugs: &str) -> Result<Vec<CardId>, ExportError> {
    slugs
        .split_whitespace()
        .map(|slug| info(slug).map(|card| card.id))
        .collect()
}

fn placed(slug: &str, (row, col): (i8, i8)) -> Result<Placed, ExportError> {
    Ok(Placed::new(info(slug)?.id, Spot { row, col }, true))
}
