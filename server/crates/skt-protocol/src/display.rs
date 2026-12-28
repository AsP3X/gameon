//! Public scoreboard.
use crate::{GameId, TableColor};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use ts_rs::TS;
/// Public display seat.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(rename_all = "camelCase", export_to = "DisplaySeat.ts")]
pub struct DisplaySeat {
    /// name in the public projection.
    pub name: String,
    /// color in the public projection.
    pub color: TableColor,
    /// bid in the public projection.
    pub bid: Option<u8>,
    /// won in the public projection.
    pub won: Option<u8>,
    /// total in the public projection.
    pub total: i32,
    /// delta in the public projection.
    pub delta: i32,
    /// bonus in the public projection.
    pub bonus: i32,
    /// streak in the public projection.
    pub streak: u8,
    /// Official server placement, including ranked forfeits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub final_place: Option<u32>,
    /// Longest confirmed exact-bid streak.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub longest_streak: Option<u8>,
    /// Worst prior confirmed standing before the final round.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub worst_place: Option<u8>,
}
/// One completed public score, without private round state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export_to = "DisplayCell.ts")]
pub struct DisplayCell {
    /// Public bid.
    pub bid: u8,
    /// Tricks won.
    pub won: u8,
    /// Net round points.
    pub points: i32,
    /// Earned bonus.
    pub bonus: i32,
    /// Settled bet.
    pub wager: i32,
}
/// Completed tracker round in seating order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(deny_unknown_fields)]
#[ts(export_to = "DisplayRound.ts")]
pub struct DisplayRound {
    /// Cards dealt per seat.
    pub cards: u8,
    /// Dealer seat.
    pub dealer: u8,
    /// Public scoring cells.
    pub cells: Vec<DisplayCell>,
}
/// Public display board.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(rename_all = "camelCase", export_to = "DisplayBoard.ts")]
pub struct DisplayBoard {
    /// round in the public projection.
    pub round: u8,
    /// rounds in the public projection.
    pub rounds: u8,
    /// cards in the public projection.
    pub cards: u8,
    /// dealer in the public projection.
    pub dealer: u8,
    /// destroyed in the public projection.
    pub destroyed: u8,
    /// phase in the public projection.
    pub phase: DisplayPhase,
    /// seats in the public projection.
    pub seats: Vec<DisplaySeat>,
    /// Present only while the physical tracker scoreboard is open.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub scoreboard: Option<Vec<DisplayRound>>,
}
/// Public display reveal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(rename_all = "camelCase", export_to = "DisplayReveal.ts")]
pub struct DisplayReveal {
    /// board in the public projection.
    pub board: DisplayBoard,
    /// age ms in the public projection.
    pub age_ms: u32,
}
/// Public display snapshot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(rename_all = "camelCase", export_to = "DisplaySnapshot.ts")]
pub struct DisplaySnapshot {
    /// revision in the public projection.
    pub revision: u32,
    /// board in the public projection.
    pub board: DisplayBoard,
    /// reveal in the public projection.
    pub reveal: Option<DisplayReveal>,
    /// stale in the public projection.
    pub stale: bool,
    /// Pausable clock for final bidding only.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub showdown_age_ms: Option<u32>,
}
/// Public display phase.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(rename_all = "camelCase", export_to = "DisplayPhase.ts")]
pub enum DisplayPhase {
    Bidding,
    Playing,
    Provisional,
    Result,
    Final,
}
/// Public display request.
#[derive(Debug, Clone, PartialEq, Eq, TS)]
#[ts(tag = "op", rename_all = "camelCase", export_to = "DisplayRequest.ts")]
pub enum DisplayRequest {
    Open {
        game: GameId,
    },
    Local {
        board: DisplayBoard,
    },
    Update {
        writer: String,
        sequence: u32,
        board: DisplayBoard,
    },
    Revoke {
        writer: String,
    },
    Read {
        viewer: String,
    },
}
// Human: How a request is read and written: a field that is no part of it is refused. ts-rs cannot
// read `deny_unknown_fields` on an enum and warns in every build, so the setting stands on this twin.
// Agent: serde `remote` twin of DisplayRequest, no TS. A variant missing here does not compile.
#[derive(Serialize, Deserialize)]
#[serde(
    remote = "DisplayRequest",
    tag = "op",
    rename_all = "camelCase",
    deny_unknown_fields
)]
enum StrictRequest {
    Open {
        game: GameId,
    },
    Local {
        board: DisplayBoard,
    },
    Update {
        writer: String,
        sequence: u32,
        board: DisplayBoard,
    },
    Revoke {
        writer: String,
    },
    Read {
        viewer: String,
    },
}
impl Serialize for DisplayRequest {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        StrictRequest::serialize(self, serializer)
    }
}
impl<'de> Deserialize<'de> for DisplayRequest {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        StrictRequest::deserialize(deserializer)
    }
}
/// Public display reply.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "camelCase")]
#[ts(tag = "op", rename_all = "camelCase", export_to = "DisplayReply.ts")]
pub enum DisplayReply {
    Opened { viewer: String, writer: String },
    Snapshot { snapshot: DisplaySnapshot },
    Ok,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn requests() -> Vec<Value> {
        let board = json!({
            "round": 1, "rounds": 10, "cards": 1, "dealer": 0, "destroyed": 0,
            "phase": "bidding", "seats": [],
        });
        vec![
            json!({"op": "open", "game": "g1"}),
            json!({"op": "local", "board": board}),
            json!({"op": "update", "writer": "w", "sequence": 2, "board": board}),
            json!({"op": "revoke", "writer": "w"}),
            json!({"op": "read", "viewer": "v"}),
        ]
    }

    #[test]
    fn a_request_is_read_as_it_was_written() {
        for sent in requests() {
            let read: DisplayRequest = serde_json::from_value(sent.clone()).unwrap();
            assert_eq!(serde_json::to_value(read).unwrap(), sent);
        }
    }

    #[test]
    fn a_request_with_a_field_that_is_no_part_of_it_is_refused() {
        for mut sent in requests() {
            sent["hand"] = json!([42]);
            assert!(
                serde_json::from_value::<DisplayRequest>(sent.clone()).is_err(),
                "{sent}"
            );
        }
    }

    /// ts-rs reads this setting on a struct. On an enum it prints a warning into every build.
    #[test]
    fn no_exported_enum_has_the_serde_setting_ts_rs_cannot_read() {
        let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut settings = 0;
        for file in std::fs::read_dir(folder).unwrap() {
            let path = file.unwrap().path();
            if path.extension().is_none_or(|kind| kind != "rs") {
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap();
            let mut lines = source.lines();
            while let Some(line) = lines.next() {
                if !(line.starts_with("#[serde(") && line.contains("deny_unknown_fields")) {
                    continue;
                }
                settings += 1;
                let item = lines.by_ref().find(|line| !line.starts_with('#'));
                assert!(
                    item.is_none_or(|item| !item.starts_with("pub enum")),
                    "{item:?} in {}",
                    path.display()
                );
            }
        }
        assert!(settings > 0);
    }
}
