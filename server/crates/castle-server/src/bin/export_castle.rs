//! Write `web/src/protocol/generated/castle` and `fixtures/protocol/castle`.

fn main() {
    if let Err(error) = castle_server::export() {
        eprintln!("export-castle: {error}");
        std::process::exit(1);
    }
}
