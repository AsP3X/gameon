//! Castle Combo's game server: the messages of `docs/castle-protocol.md`, and the generator that
//! writes the page's types, its card data and one sample of every message.
//!
//! The rules live in `castle-engine`. A player is only ever sent a [`castle_engine::View`] made for
//! their seat.

mod export;
mod samples;
mod wire;

pub use export::{
    ExportError, check_fixtures, export, export_typescript, fixture_dir, typescript_dir,
    write_fixtures,
};
pub use wire::{
    BadFrame, ClientFrame, Deadline, ErrorCode, Home, Level, Lobby, Member, MessageId, OpenTable,
    PROTOCOL, Player, Record, Running, ServerFrame, TableId, TableInfo, UserId,
};

#[cfg(test)]
mod wire_tests;
