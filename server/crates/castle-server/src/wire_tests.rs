use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use castle_engine::{CardId, Deck, Happening, KeyUse, Phase, View, card};
use serde_json::{Value, json};

use crate::{
    BadFrame, ClientFrame, ErrorCode, Level, MessageId, ServerFrame, TableInfo, check_fixtures,
    export_typescript, fixture_dir, typescript_dir, write_fixtures,
};

// ---------------------------------------------------------------- the generated files

#[test]
fn every_sample_parses_back_to_the_same_value() {
    check_fixtures(&fixture_dir()).expect("the samples on disk");
}

#[test]
fn the_contract_regenerates_clean() {
    let ts = scratch("ts");
    export_typescript(&ts).expect("export");
    assert_same(&typescript_dir(), &ts);
    fs::remove_dir_all(&ts).expect("cleanup");

    let samples = scratch("json");
    write_fixtures(&samples).expect("write");
    assert_same(&fixture_dir(), &samples);
    fs::remove_dir_all(&samples).expect("cleanup");
}

#[test]
fn the_generator_clears_no_other_folder() {
    let other = std::env::temp_dir().join("not-a-contract");
    assert!(export_typescript(&other).is_err());
    assert!(write_fixtures(&other).is_err());
}

#[test]
fn the_card_data_has_all_90_cards_in_order() {
    let text = fs::read_to_string(typescript_dir().join("cards.ts")).expect("cards.ts");
    assert!(text.contains("export const CARDS: readonly CardInfo[] = ["));
    let cards: Vec<Value> = text
        .lines()
        .filter(|line| line.starts_with("  {"))
        .map(|line| serde_json::from_str(line.trim().trim_end_matches(',')).expect(line))
        .collect();
    assert_eq!(cards.len(), 90);
    for (id, printed) in (0u8..).zip(&cards) {
        let card = card(CardId(id)).expect("a card");
        assert_eq!(*printed, serde_json::to_value(card).expect("json"));
    }
}

/// Every message of the two tables in the contract has a sample, and no sample is another one.
#[test]
fn every_message_of_the_contract_has_a_sample() {
    let contract = include_str!("../../../../docs/castle-protocol.md");
    let table = |heading: &str| -> BTreeSet<String> {
        let (_, rest) = contract.split_once(heading).expect(heading);
        rest.split("\n#")
            .next()
            .unwrap_or(rest)
            .lines()
            .filter_map(|line| line.strip_prefix("| `")?.split_once("` |"))
            .map(|(t, _)| t.to_owned())
            .filter(|t| t != "t")
            .collect()
    };
    let (mut client, mut server) = (BTreeSet::new(), BTreeSet::new());
    for (name, value) in samples() {
        let t = value["t"].as_str().expect("a frame").to_owned();
        if value.get("id").is_some() && value.get("view").is_none() {
            serde_json::from_value::<ClientFrame>(value).expect(&name);
            client.insert(t);
        } else {
            serde_json::from_value::<ServerFrame>(value).expect(&name);
            server.insert(t);
        }
    }
    assert_eq!(client, table("\n## Client\n"));
    assert_eq!(server, table("\n## Server\n"));
}

/// The codes are the ones in the contract's table.
#[test]
fn the_error_codes_are_the_contracts() {
    let contract = include_str!("../../../../docs/castle-protocol.md");
    let (_, rest) = contract.split_once("\n### Errors\n").expect("errors");
    let listed: Vec<&str> = rest
        .split("\n## ")
        .next()
        .expect("a section")
        .lines()
        .filter_map(|line| line.strip_prefix("| `")?.split_once("` |"))
        .map(|(code, _)| code)
        .filter(|code| *code != "code")
        .collect();
    let written: Vec<String> = ErrorCode::ALL
        .iter()
        .map(|code| {
            let value = serde_json::to_value(code).expect("json");
            value.as_str().expect("a string").to_owned()
        })
        .collect();
    assert_eq!(written, listed);
}

// ---------------------------------------------------------------- what is refused

fn refused(text: &str, code: ErrorCode, id: Option<u64>) {
    let id = id.map(MessageId);
    assert_eq!(
        ClientFrame::parse(text),
        Err(BadFrame { id, code }),
        "{text}"
    );
}

#[test]
fn what_is_not_a_frame_is_refused() {
    for text in [
        "",
        "not json",
        "null",
        "[1]",
        "\"hello\"",
        "{}",
        "{\"t\":5}",
    ] {
        refused(text, ErrorCode::Validation, None);
    }
    // A frame is one object: serde would also read these, in the order of the fields.
    for text in [
        r#"["hello",1,2]"#,
        r#"["castle.leave",5]"#,
        r#"["castle.take",5,0,1,0,0,true]"#,
    ] {
        refused(text, ErrorCode::Validation, None);
    }
    // `t` is a name, never the place of a kind in the list.
    refused(
        r#"{"t":0,"id":1,"protocol":3}"#,
        ErrorCode::Validation,
        Some(1),
    );
    refused(r#"{"t":6,"id":7}"#, ErrorCode::Validation, Some(7));
    refused(
        r#"{"t":"castle.fly","id":4}"#,
        ErrorCode::Validation,
        Some(4),
    );
    refused(r#"{"id":4}"#, ErrorCode::Validation, Some(4));
    refused(r#"{"t":"castle.back"}"#, ErrorCode::Validation, None);
    refused(
        r#"{"t":"castle.back","id":-1}"#,
        ErrorCode::Validation,
        None,
    );
    refused(
        r#"{"t":"castle.back","id":"4"}"#,
        ErrorCode::Validation,
        None,
    );
}

#[test]
fn a_wrong_value_is_refused() {
    for frame in [
        json!({"t": "castle.solo", "id": 7, "bots": 2, "level": "expert"}),
        json!({"t": "castle.solo", "id": 7, "bots": 0, "level": "easy"}),
        json!({"t": "castle.solo", "id": 7, "bots": 5, "level": "easy"}),
        json!({"t": "castle.solo", "id": 7, "level": "easy"}),
        json!({"t": "castle.open", "id": 7, "seats": 1, "open": true}),
        json!({"t": "castle.open", "id": 7, "seats": 6, "open": true}),
        json!({"t": "castle.open", "id": 7, "seats": 2, "open": "yes"}),
        json!({"t": "castle.open", "id": 7, "seats": 2, "open": true, "extra": "yes"}),
        json!({"t": "castle.solo", "id": 7, "bots": 2, "level": "easy", "extra": null}),
        json!({"t": "castle.extra", "id": 7}),
        json!({"t": "castle.extra", "id": 7, "extra": 1}),
        json!({"t": "castle.unlock", "id": 7, "turn": 0, "at": 9, "option": 0}),
        json!({"t": "castle.unlock", "id": 7, "turn": 0, "at": -1, "option": 0}),
        json!({"t": "castle.unlock", "id": 7, "turn": 0, "at": 0}),
        json!({"t": "castle.endTurn", "id": 7}),
        json!({"t": "castle.removeBot", "id": 7, "index": 5}),
        json!({"t": "castle.bots", "id": 7, "level": 1}),
        json!({"t": "castle.bots", "id": 7, "level": {"easy": null}}),
        json!({"t": "castle.solo", "id": 7, "bots": 2, "level": {"easy": null}}),
        json!({"t": "castle.key", "id": 7, "turn": 0, "use": {"move": null}}),
        json!({"t": "castle.key", "id": 7, "turn": 0, "use": "open"}),
        json!({"t": "castle.key", "id": 7, "turn": -1, "use": "move"}),
        json!({"t": "castle.take", "id": 7, "turn": 0, "card": 90, "row": 0, "col": 0, "up": true}),
        json!({"t": "castle.take", "id": 7, "turn": 0, "card": 1, "row": 3, "col": 0, "up": true}),
        json!({"t": "castle.take", "id": 7, "turn": 0, "card": 1, "row": 0, "col": -3, "up": true}),
        json!({"t": "castle.take", "id": 7, "turn": 0, "card": 1, "row": 0.5, "col": 0, "up": true}),
        json!({"t": "castle.choose", "id": 7, "turn": 0, "option": 256}),
        json!({"t": "castle.stow", "id": 7, "turn": 18, "gold": [0, 0, 0, 0, 0, 0, 0, 0]}),
        json!({"t": "castle.stow", "id": 7, "turn": 18, "gold": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]}),
        json!({"t": "castle.stow", "id": 7, "turn": 18, "gold": [0, 0, 0, 0, 0, 0, 0, 0, -1]}),
        json!({"t": "castle.stow", "id": 7, "turn": 18, "gold": [0, 0, 0, 0, 0, 0, 0, 0, 256]}),
        json!({"t": "castle.stow", "id": 7, "turn": 18, "gold": 3}),
        json!({"t": "castle.stow", "id": 7, "turn": 18}),
        json!({"t": "hello", "id": 7, "protocol": "1"}),
        json!({"t": "hello", "id": 7}),
    ] {
        refused(&frame.to_string(), ErrorCode::Validation, Some(7));
    }
}

#[test]
fn another_protocol_is_not_spoken() {
    // The page from before players placed their leftover gold could not finish a game, and the one
    // from before there were padlocks could not end a turn.
    for old in [1, 2] {
        let other = format!(r#"{{"t":"hello","id":1,"protocol":{old}}}"#);
        refused(&other, ErrorCode::ProtocolUnsupported, Some(1));
    }
    // Whatever else a newer page puts into its first frame.
    let newer = r#"{"t":"hello","protocol":4,"session":{}}"#;
    refused(newer, ErrorCode::ProtocolUnsupported, None);
    assert!(ClientFrame::parse(r#"{"t":"hello","id":1,"protocol":3}"#).is_ok());
}

#[test]
fn unknown_fields_are_ignored() {
    let text =
        r#"{"t":"castle.take","id":9,"turn":12,"card":3,"row":-2,"col":2,"up":false,"seat":1}"#;
    let frame = ClientFrame::parse(text).expect("a frame");
    assert_eq!(
        frame,
        ClientFrame::Take {
            id: MessageId(9),
            turn: 12,
            card: CardId(3),
            row: -2,
            col: 2,
            up: false,
        }
    );
    assert_eq!(frame.id(), MessageId(9));
    // A field that another kind of frame has is unknown to this one, whatever it holds.
    let back = r#"{"t":"castle.back","id":3,"level":{"easy":null},"use":7}"#;
    assert_eq!(
        ClientFrame::parse(back),
        Ok(ClientFrame::Back { id: MessageId(3) })
    );
}

#[test]
fn the_extra_cards_are_off_unless_somebody_turns_them_on() {
    let id = MessageId(2);
    for (field, extra) in [
        ("", false),
        (r#","extra":false"#, false),
        (r#","extra":true"#, true),
    ] {
        let solo = format!(r#"{{"t":"castle.solo","id":2,"bots":4,"level":"hard"{field}}}"#);
        let level = Level::Hard;
        let bots = 4;
        assert_eq!(
            ClientFrame::parse(&solo),
            Ok(ClientFrame::Solo {
                id,
                bots,
                level,
                extra
            })
        );
        let open = format!(r#"{{"t":"castle.open","id":2,"seats":3,"open":true{field}}}"#);
        assert_eq!(
            ClientFrame::parse(&open),
            Ok(ClientFrame::Open {
                id,
                seats: 3,
                open: true,
                extra
            })
        );
    }
}

#[test]
fn every_client_sample_is_accepted() {
    let mut seen = 0;
    for (name, value) in samples() {
        if value.get("id").is_some() {
            ClientFrame::parse(&value.to_string()).expect(&name);
            seen += 1;
        }
    }
    assert_eq!(seen, 21);
}

#[test]
fn a_reply_without_a_lobby_says_null() {
    let text = serde_json::to_value(ServerFrame::Lobby { lobby: None }).expect("json");
    assert_eq!(text, json!({"t": "castle.lobby", "lobby": null}));
}

// ---------------------------------------------------------------- what the sample views show

fn view(name: &str) -> (View, TableInfo) {
    let path = fixture_dir().join(format!("{name}.json"));
    let text = fs::read_to_string(path).expect(name);
    match serde_json::from_str(&text).expect(name) {
        ServerFrame::View { view, table } => {
            assert_eq!(view.you, 0, "{name}");
            assert_eq!(table.players.len(), view.seats.len(), "{name}");
            assert_eq!(table.players[0].name, "Niklas", "{name}");
            let names = ["Niklas", "Calico", "Morgan", "Anne", "Flint"];
            for (player, expected) in table.players.iter().zip(names) {
                assert_eq!(player.name, expected, "{name}");
            }
            (*view, table)
        }
        other => panic!("{name}: {other:?}"),
    }
}

#[test]
fn the_sample_views_are_the_ones_of_the_sample_game() {
    let (first, table) = view("view-first");
    assert_eq!((first.turn, first.active, first.mine.points), (0, 0, 2));
    assert_eq!((first.seats[0].gold, first.seats[0].keys), (15, 2));
    assert!(table.solo && table.code.is_none() && table.deadline.is_none());

    let (turn4, table) = view("view-turn-4");
    assert_eq!((turn4.turns, turn4.turn, turn4.active), (36, 12, 0));
    assert_eq!(turn4.mine.points, 23);
    assert_eq!((turn4.seats[0].gold, turn4.seats[0].keys), (9, 3));
    assert_eq!(turn4.messenger, Deck::Village);
    assert_eq!(turn4.seats[0].castle.len(), 3);
    assert_eq!(turn4.happened.len(), 0);
    assert!(!table.solo && table.deadline.is_some());

    let (planning, _) = view("view-planning");
    assert_eq!((planning.turn, planning.active), (11, 3));
    assert_eq!(planning.rows.castle.cards, turn4.rows.castle.cards);
    assert_eq!(planning.rows.village.cards, turn4.rows.village.cards);
    assert_eq!(planning.key_uses.len(), 0);
    assert_ne!(planning.happened.len(), 0);
    assert_eq!(planning.mine.offers.len(), 6);

    let (turn5, _) = view("view-turn-5");
    assert_eq!((turn5.turn, turn5.active, turn5.mine.points), (16, 0, 31));
    assert_eq!((turn5.seats[0].gold, turn5.seats[0].keys), (5, 5));
    assert_ne!(turn5.happened.len(), 0);
}

#[test]
fn the_sample_choices_have_something_to_choose() {
    let (banker, table) = view("view-choice-banker");
    assert_eq!(banker.phase, Phase::Choice);
    assert_eq!(banker.mine.points, 21);
    let options = banker.choice.expect("a choice").options.expect("yours");
    let told: Vec<_> = options
        .iter()
        .map(|o| (o.purses, o.keys, o.points))
        .collect();
    assert_eq!(told, [(2, 0, 27), (0, 3, 24)]);
    assert_eq!(table.deadline.expect("a clock").length_ms, 30_000);

    let (steward, _) = view("view-choice-steward");
    let options = steward.choice.expect("a choice").options.expect("yours");
    assert!(options.len() > 2 && options.iter().all(|o| o.fill.len() == 2));

    let (digger, _) = view("view-choice-gravedigger");
    let options = digger.choice.expect("a choice").options.expect("yours");
    let thrown: Vec<_> = options.iter().filter_map(|o| o.discard).collect();
    assert_eq!(thrown, digger.rows.village.cards);
    assert_eq!(thrown.len(), 3);
}

#[test]
fn the_other_sample_views_show_what_their_names_say() {
    let (closed, _) = view("view-closed-row");
    assert!(closed.rows.castle.closed);
    assert_eq!(closed.rows.castle.cards.len(), 0);
    assert_eq!(closed.messenger, Deck::Village);
    assert!(!closed.key_uses.contains(&KeyUse::Move));
    assert_eq!(closed.seats.len(), 5);
    assert!(
        closed
            .happened
            .contains(&Happening::Closed { deck: Deck::Castle })
    );

    let (five, _) = view("view-five");
    assert_eq!((five.seats.len(), five.active), (5, 0));

    let (over, table) = view("view-over");
    assert_eq!(over.phase, Phase::Over);
    assert!(table.deadline.is_none());
    assert_ne!(over.happened.len(), 0);
    let count = over.count.expect("the count");
    assert_eq!(count.castles.len(), 4);
    assert_eq!(count.awards.len(), 5, "three share the shields");
    assert_eq!((count.castles[0].total, count.castles[0].place), (81, 1));
    assert_eq!((count.castles[0].keys, count.castles[0].gold), (4, 0));
    assert_eq!(over.seats[0].gold, 0);
    assert_eq!(over.seats[0].castle[2].purse, Some(5));
}

#[test]
fn the_sample_purses_wait_for_you_and_then_for_the_others() {
    let (yours, table) = view("view-purses");
    assert_eq!((yours.phase, yours.active), (Phase::Purses, 0));
    assert_eq!((yours.turn, yours.turns), (36, 36));
    assert_eq!(yours.count, None);
    // 81 less the 3 gold that are not on the Vicar yet.
    assert_eq!((yours.seats[0].gold, yours.mine.points), (3, 75));
    let leftover = yours.leftover.expect("leftover gold");
    let rooms = leftover.purses.expect("yours");
    let rooms: Vec<_> = rooms.iter().map(|purse| (purse.at, purse.room)).collect();
    assert_eq!(rooms, [(2, 3), (8, 3)]);
    assert_eq!(table.deadline.expect("a clock").length_ms, 30_000);

    let (waiting, _) = view("view-purses-waiting");
    assert_eq!((waiting.phase, waiting.mine.points), (Phase::Purses, 81));
    let left = waiting.leftover.expect("leftover gold");
    assert_eq!(
        (&left.seats[..], &left.purses),
        (&leftover.seats[1..], &None)
    );
    let stow = Happening::Stow {
        seat: 0,
        gold: 3,
        left: 0,
    };
    let purse = Happening::Purse {
        seat: 0,
        at: 2,
        gold: 3,
    };
    assert_eq!(waiting.happened, [stow, purse]);
}

#[test]
fn the_sample_padlocks_can_be_used_before_and_after_the_card() {
    let (yours, _) = view("view-padlocks");
    assert_eq!((yours.phase, yours.extra), (Phase::Turn, true));
    let keys: Vec<bool> = yours.seats[0].castle.iter().map(|one| one.key).collect();
    assert_eq!(keys, [true, true, false, true, false]);
    let on_others = yours.seats[1..].iter().flat_map(|seat| &seat.castle);
    assert!(on_others.filter(|one| one.key).count() > 0);
    let at: Vec<u8> = yours.padlocks.iter().map(|padlock| padlock.at).collect();
    assert_eq!(at, [0, 1, 3]);
    // Of the Village Elder a new row, of the Puppeteer what the Elder, the Relic Guard and the Nun do.
    let [puppeteer, elder, _] = yours.padlocks.as_slice() else {
        panic!("three padlocks");
    };
    let rows: Vec<_> = elder
        .options
        .iter()
        .map(|one| (one.row, one.keys))
        .collect();
    assert_eq!(rows, [(Some(Deck::Castle), 6), (Some(Deck::Village), 4)]);
    let beside: BTreeSet<_> = puppeteer.options.iter().map(|one| one.beside).collect();
    assert_eq!(beside, BTreeSet::from([Some(1), Some(3), Some(4)]));

    let (after, _) = view("view-new-row");
    assert_eq!((after.turn, after.phase), (yours.turn, Phase::Turn));
    assert_eq!(after.padlocks, []);
    assert_eq!(after.seats[0].keys, yours.seats[0].keys + 6);
    assert!(!after.seats[0].castle[1].key);
    assert!(matches!(
        after.happened[0],
        Happening::Unlock {
            seat: 0,
            at: 1,
            beside: None
        }
    ));

    let (end, table) = view("view-padlock-end");
    assert_eq!((end.turn, end.active), (yours.turn, 0));
    assert_eq!((end.phase, end.padlocks.len()), (Phase::Padlock, 3));
    assert_eq!(end.key_uses, []);
    assert_eq!(table.deadline.expect("a clock").length_ms, 30_000);
}

// ---------------------------------------------------------------- reading folders

fn samples() -> Vec<(String, Value)> {
    names(&fixture_dir())
        .into_iter()
        .map(|name| {
            let text = fs::read_to_string(fixture_dir().join(&name)).expect("read");
            (name, serde_json::from_str(&text).expect("json"))
        })
        .collect()
}

fn scratch(kind: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("castle-server-{kind}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
}

fn assert_same(left: &Path, right: &Path) {
    let found = names(left);
    assert_eq!(found, names(right));
    for name in found {
        let left = fs::read(left.join(&name)).expect("read");
        let right = fs::read(right.join(&name)).expect("read");
        assert!(left == right, "{name} is not what the generator writes");
    }
}

fn names(dir: &Path) -> Vec<String> {
    let mut found: Vec<String> = fs::read_dir(dir)
        .expect("dir")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    found.sort();
    found
}
