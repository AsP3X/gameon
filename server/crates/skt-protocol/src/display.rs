//! Public scoreboard.
use crate::{GameId, TableColor};
use serde::{Deserialize, Serialize};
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
#[serde(rename_all = "camelCase", deny_unknown_fields)]
#[ts(rename_all = "camelCase", export_to = "DisplayPhase.ts")]
pub enum DisplayPhase {
    Bidding,
    Playing,
    Provisional,
    Result,
    Final,
}
/// Public display request.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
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
/// Public display reply.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
#[ts(tag = "op", rename_all = "camelCase", export_to = "DisplayReply.ts")]
pub enum DisplayReply {
    Opened { viewer: String, writer: String },
    Snapshot { snapshot: DisplaySnapshot },
    Ok,
}
