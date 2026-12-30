//! Castle Combo's game server: the messages of `docs/castle-protocol.md`, the tables that speak them,
//! and the generator that writes the page's types, its card data and one sample of every message.
//!
//! The rules live in `castle-engine`. A player is only ever sent a [`castle_engine::View`] made for
//! their seat.
//!
//! How a frame travels: `door` lets the page in, `socket` reads the frame, `hall` knows at which
//! table that account sits, and `table`, one task for each, decides and answers over the account's
//! `line`. A table is made of a waiting `room`, a `play` once the game has begun, and its `clock`.
//!
//! What a move does is seen by nobody before the `store` has it. `record` says what is kept, and a
//! table can be made of it again: after a restart, after a crash, or when a solo game that was put
//! away is wanted back.

mod clock;
mod door;
mod export;
mod hall;
mod line;
mod listen;
mod play;
mod record;
mod room;
mod samples;
mod socket;
mod store;
mod table;
mod wire;

pub use clock::Waits;
pub use door::{App, StartError, router};
pub use export::{
    ExportError, check_fixtures, export, export_typescript, fixture_dir, typescript_dir,
    write_fixtures,
};
pub use listen::{Port, listen};
pub use record::StoreError;
pub use wire::{
    BadFrame, ClientFrame, Deadline, ErrorCode, Home, Level, Lobby, Member, MessageId, OpenTable,
    PROTOCOL, Player, Record, Running, ServerFrame, TableId, TableInfo, UserId,
};

#[cfg(test)]
mod memory;
#[cfg(test)]
mod purse_tests;
#[cfg(test)]
mod record_tests;
#[cfg(test)]
mod socket_tests;
#[cfg(test)]
mod store_tests;
#[cfg(test)]
mod table_tests;
#[cfg(test)]
mod testing;
#[cfg(test)]
mod wire_tests;
