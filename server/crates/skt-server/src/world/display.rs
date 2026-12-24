//! Opt-in, bounded public snapshots owned by the same actor as the table.
use super::{Tables, World, identity};

use crate::AppError;
use skt_protocol::display::{
    DisplayBoard as Board, DisplayPhase as Phase, DisplayReply as Reply, DisplayRequest as Request,
    DisplayReveal, DisplaySnapshot,
};
use skt_protocol::{ErrorCode, GameId};
use std::collections::HashMap;
use std::time::{Duration, Instant};

#[derive(Default)]
pub(super) struct Displays {
    rooms: Vec<Room>,
    windows: HashMap<String, (Instant, u16, u8)>,
}

/// Independent viewer and host capabilities. No raw capability is retained.
struct Room {
    read: [u8; 32],
    write: [u8; 32],
    source: Option<GameId>,
    sequence: u32,
    revision: u32,
    opened: Instant,
    changed: Instant,
    finished: Option<Instant>,
    board: Board,
    reveal: Option<(Instant, Board)>,
    paused: Option<Instant>,
    showdown: Option<Instant>,
}

fn confirmed(b: &Board) -> bool {
    matches!(b.phase, Phase::Result | Phase::Final)
}

// Human: Only device-owned displays accept updates. Unknown fields are rejected by serde.
// Agent: READS strictly typed public rows. No partial bids or speculative score changes.
fn valid(b: &Board) -> bool {
    (2..=8).contains(&b.seats.len())
        && b.round < b.rounds
        && b.rounds <= 30
        && (1..=10).contains(&b.cards)
        && usize::from(b.dealer) < b.seats.len()
        && b.destroyed <= b.cards
        && b.scoreboard.as_ref().is_none_or(|rows| {
            rows.len() == usize::from(b.round) + usize::from(confirmed(b))
                && rows.iter().all(|r| {
                    (1..=10).contains(&r.cards)
                        && usize::from(r.dealer) < b.seats.len()
                        && r.cells.len() == b.seats.len()
                        && r.cells.iter().all(|c| {
                            c.bid <= r.cards
                                && c.won <= r.cards
                                && [c.points, c.bonus, c.wager]
                                    .iter()
                                    .all(|v| v.unsigned_abs() <= 10000)
                        })
                })
        })
        && b.seats.iter().all(|s| {
            s.final_place.is_none()
                && s.longest_streak
                    .is_none_or(|n| b.phase == Phase::Final && n <= b.rounds)
                && s.worst_place.is_none_or(|n| {
                    b.phase == Phase::Final && n > 0 && usize::from(n) <= b.seats.len()
                })
                && !s.name.trim().is_empty()
                && s.name.len() <= 128
                && !s.name.contains(char::is_control)
                && s.bid.is_none() == (b.phase == Phase::Bidding)
                && s.bid.is_none_or(|n| n <= b.cards)
                && s.won.is_none_or(|n| n <= b.cards)
                && (!confirmed(b) || s.won.is_some())
                && (confirmed(b) || (s.delta == 0 && s.bonus == 0))
                && s.total.unsigned_abs() <= 100_000
                && s.delta.unsigned_abs() <= 10000
                && s.bonus.unsigned_abs() <= 10000
        })
}
impl Room {
    fn alive(&self, now: Instant) -> bool {
        now.duration_since(self.opened) < Duration::from_hours(12)
            && self.finished.map_or_else(
                || now.duration_since(self.changed) < Duration::from_mins(15),
                |end| now.duration_since(end) < Duration::from_mins(30),
            )
    }
    // Human: Preserve the reveal through Next. Never restart it on corrections.
    // Agent: WRITES monotone sequence, snapshot revision, one time origin per round.
    fn publish(&mut self, board: Board, seq: u32, now: Instant) {
        self.changed = now;
        self.sequence = seq;
        if board != self.board || self.revision == 0 {
            self.revision = self.revision.saturating_add(1);
            // Keep the same clock across heartbeats, late joins and host sheet changes.
            if let (Some(paused), Some((at, _))) = (self.paused, &mut self.reveal) {
                *at += now.duration_since(paused);
            }
            if board.phase == Phase::Bidding && board.round + 1 == board.rounds {
                if let Some(start) = &mut self.showdown {
                    if let Some(paused) = self.paused {
                        *start += now.duration_since(paused);
                    }
                } else {
                    self.showdown = Some(now);
                }
            } else {
                self.showdown = None;
            }
            if board.scoreboard.is_some() {
                self.paused = Some(now);
            } else {
                self.paused = None;
            }
            if confirmed(&board) {
                let mut result = board.clone();
                result.scoreboard = None;
                if let Some((_, old)) = &mut self.reveal
                    && old.round == board.round
                {
                    *old = result;
                } else if self
                    .reveal
                    .as_ref()
                    .is_none_or(|(_, old)| old.round < board.round)
                {
                    self.reveal = Some((now, result));
                }
            }
            if board.phase == Phase::Final {
                self.finished.get_or_insert(now);
            }
            self.board = board;
        }
    }
    fn snapshot(&self, now: Instant) -> DisplaySnapshot {
        DisplaySnapshot {
            revision: self.revision,
            showdown_age_ms: self.showdown.map(|at| {
                u32::try_from(self.paused.unwrap_or(now).duration_since(at).as_millis())
                    .unwrap_or(u32::MAX)
            }),
            board: self.board.clone(),
            stale: self.source.is_none()
                && self.finished.is_none()
                && now.duration_since(self.changed) > Duration::from_secs(16),
            reveal: self.reveal.as_ref().map(|(at, b)| DisplayReveal {
                board: b.clone(),
                age_ms: u32::try_from(self.paused.unwrap_or(now).duration_since(*at).as_millis())
                    .unwrap_or(u32::MAX),
            }),
        }
    }
}

impl Displays {
    // Human: Refresh server games on engine changes, even when nobody is polling.
    // Agent: Dropped games lose their rooms. Finished boards live independently for 30 minutes.
    pub(super) fn tick(&mut self, tables: &Tables, now: Instant) {
        self.rooms.retain_mut(|r| {
            if !r.alive(now) {
                return false;
            }
            if let Some(id) = &r.source
                && r.finished.is_none()
            {
                let Some(rev) = tables.display_rev(id) else {
                    return false;
                };
                if rev != r.sequence {
                    let Some(b) = tables.display(id) else {
                        return false;
                    };
                    r.publish(b, rev, now);
                }
            }
            true
        });
        self.windows
            .retain(|_, (since, _, _)| now.duration_since(*since) < Duration::from_mins(1));
    }

    fn create(
        &mut self,
        source: Option<GameId>,
        seq: u32,
        board: Board,
        now: Instant,
    ) -> Result<Reply, AppError> {
        if self.rooms.len() >= 512
            || source.is_some() && self.rooms.iter().filter(|r| r.source == source).count() >= 8
        {
            return Err(AppError::limited(60));
        }
        let viewer = identity::token();
        let writer = identity::token();
        let mut room = Room {
            read: identity::hash_token(&viewer),
            write: identity::hash_token(&writer),
            source,
            sequence: seq,
            revision: 0,
            opened: now,
            changed: now,
            finished: None,
            board: board.clone(),
            reveal: None,
            paused: None,
            showdown: None,
        };
        room.publish(board, seq, now);
        self.rooms.push(room);
        Ok(Reply::Opened { viewer, writer })
    }
}
impl World {
    pub(crate) fn display_limit(&mut self, key: String, open: bool) -> Result<(), AppError> {
        let now = Instant::now();
        let windows = &mut self.displays.windows;
        if windows.len() >= 4096 && !windows.contains_key(&key) {
            return Err(AppError::limited(60));
        }
        let w = windows.entry(key).or_insert((now, 0, 0));
        if now.duration_since(w.0) >= Duration::from_mins(1) {
            *w = (now, 0, 0);
        }
        if w.1 >= 900 || open && w.2 >= 12 {
            return Err(AppError::limited(60));
        }
        w.1 += 1;
        if open {
            w.2 += 1;
        }
        Ok(())
    }
    // Human: A reader cannot issue host actions. Online writes are impossible even with a control key.
    // Agent: Open checks session, active socket and game membership. Only Local accepts board payloads.
    pub(crate) fn display_request(
        &mut self,
        req: Request,
        session: Option<&str>,
        now: Instant,
    ) -> Result<Reply, AppError> {
        let missing = AppError::new(ErrorCode::NotFound);
        let invalid = AppError::new(ErrorCode::Validation);
        let d = &mut self.displays;
        d.rooms.retain(|r| r.alive(now));
        match req {
            Request::Open { game } => {
                let user = session
                    .and_then(|t| self.identity.user_for_token(t))
                    .ok_or(AppError::new(ErrorCode::Unauthenticated))?;
                if !self.live.contains_key(&user)
                    || self.tables.game_of(&user).as_ref() != Some(&game)
                {
                    return Err(missing);
                }
                let b = self.tables.display(&game).ok_or(missing)?;
                let seq = self.tables.display_rev(&game).ok_or(missing)?;
                d.create(Some(game), seq, b, now)
            }
            Request::Local { board } => {
                if !valid(&board) {
                    return Err(invalid);
                }
                d.create(None, 0, board, now)
            }
            Request::Read { viewer } => {
                let key = identity::hash_token(&viewer);
                let room = d.rooms.iter().find(|r| r.read == key).ok_or(missing)?;
                Ok(Reply::Snapshot {
                    snapshot: room.snapshot(now),
                })
            }
            Request::Revoke { writer } => {
                let key = identity::hash_token(&writer);
                let i = d.rooms.iter().position(|r| r.write == key).ok_or(missing)?;
                d.rooms.swap_remove(i);
                Ok(Reply::Ok)
            }
            Request::Update {
                writer,
                sequence,
                board,
            } => {
                let key = identity::hash_token(&writer);
                let room = d
                    .rooms
                    .iter_mut()
                    .find(|r| r.write == key && r.source.is_none())
                    .ok_or(missing)?;
                if sequence <= room.sequence
                    || !valid(&board)
                    || board.seats.len() != room.board.seats.len()
                    || board.round < room.board.round
                    || board.rounds != room.board.rounds
                    || room.finished.is_some() && board.phase != Phase::Final
                {
                    return Err(invalid);
                }
                room.publish(board, sequence, now);
                Ok(Reply::Ok)
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use skt_protocol::{TableColor, display::DisplaySeat};
    fn board() -> Board {
        Board {
            scoreboard: None,
            phase: Phase::Bidding,
            round: 0,
            rounds: 10,
            cards: 1,
            dealer: 0,
            destroyed: 0,
            seats: vec![
                DisplaySeat {
                    name: "Test".into(),
                    color: TableColor::Sky,
                    bid: None,
                    won: None,
                    total: 0,
                    delta: 0,
                    bonus: 0,
                    streak: 0,
                    final_place: None,
                    longest_streak: None,
                    worst_place: None,
                };
                3
            ],
        }
    }
    #[test]
    fn display_rejects_private_fields_and_partial_bids() {
        let mut b = board();
        let mut value = serde_json::to_value(&b).unwrap();
        value["seats"][0]["hand"] = serde_json::json!([42]);
        assert!(serde_json::from_value::<Board>(value).is_err());
        b.seats[0].final_place = Some(1);
        assert!(!valid(&b));
        b.seats[0].final_place = None;
        b.seats[0].bid = Some(0);
        assert!(!valid(&b));
        b.phase = Phase::Provisional;
        assert!(!valid(&b));
    }
    #[test]
    fn display_capabilities_expire_and_revoke() {
        let mut w = World::new();
        let now = Instant::now();
        let Reply::Opened { viewer, writer } = w
            .display_request(Request::Local { board: board() }, None, now)
            .unwrap()
        else {
            panic!()
        };
        assert_ne!(viewer, writer);
        assert!(
            w.display_request(
                Request::Read {
                    viewer: writer.clone()
                },
                None,
                now
            )
            .is_err()
        );
        assert!(
            w.display_request(
                Request::Revoke {
                    writer: viewer.clone()
                },
                None,
                now
            )
            .is_err()
        );
        assert!(
            w.display_request(
                Request::Update {
                    writer: viewer.clone(),
                    board: board(),
                    sequence: 1
                },
                None,
                now
            )
            .is_err()
        );
        let read = Request::Read { viewer };
        assert!(w.display_request(read.clone(), None, now).is_ok());
        w.display_request(Request::Revoke { writer }, None, now)
            .unwrap();
        assert!(w.display_request(read, None, now).is_err());
        let Reply::Opened { viewer, .. } = w
            .display_request(Request::Local { board: board() }, None, now)
            .unwrap()
        else {
            panic!()
        };
        assert!(
            w.display_request(
                Request::Read { viewer },
                None,
                now + Duration::from_secs(901)
            )
            .is_err()
        );
    }

    #[test]
    fn display_sheet_pauses_and_resumes_without_new_reveal() {
        use skt_protocol::display::{DisplayCell, DisplayRound};
        let mut world = World::new();
        let t = Instant::now();
        let mut b = board();
        b.phase = Phase::Result;
        for seat in &mut b.seats {
            seat.bid = Some(0);
            seat.won = Some(0);
            seat.total = 10;
            seat.delta = 10;
        }
        let Reply::Opened { viewer, writer } = world
            .display_request(Request::Local { board: b.clone() }, None, t)
            .unwrap()
        else {
            panic!()
        };
        let mut open = b.clone();
        let cell = DisplayCell {
            bid: 0,
            won: 0,
            points: 10,
            bonus: 0,
            wager: 0,
        };
        let mut row = DisplayRound {
            cards: 1,
            dealer: 0,
            cells: vec![cell; 3],
        };
        open.scoreboard = Some(vec![row.clone()]);
        let update = |key: &str, sequence, board| Request::Update {
            writer: key.to_owned(),
            sequence,
            board,
        };
        assert!(
            world
                .display_request(update(&viewer, 1, open.clone()), None, t)
                .is_err()
        );
        world
            .display_request(
                update(&writer, 1, open.clone()),
                None,
                t + Duration::from_secs(1),
            )
            .unwrap();
        let read = |world: &mut World, secs| {
            let Reply::Snapshot { snapshot } = world
                .display_request(
                    Request::Read {
                        viewer: viewer.clone(),
                    },
                    None,
                    t + Duration::from_secs(secs),
                )
                .unwrap()
            else {
                panic!()
            };
            snapshot
        };
        let paused = read(&mut world, 6);
        assert_eq!(paused.board, open);
        let reveal = paused.reveal.unwrap();
        assert_eq!(reveal.age_ms, 1000);
        assert!(reveal.board.scoreboard.is_none());
        world
            .display_request(
                update(&writer, 2, b.clone()),
                None,
                t + Duration::from_secs(7),
            )
            .unwrap();
        assert!(
            world
                .display_request(
                    update(&writer, 1, open.clone()),
                    None,
                    t + Duration::from_secs(8)
                )
                .is_err()
        );
        let resumed = read(&mut world, 9);
        assert_eq!(resumed.board, b);
        assert_eq!(resumed.reveal.unwrap().age_ms, 3000);
        let mut json = serde_json::to_value(&open).unwrap();
        json["scoreboard"][0]["cells"][0]["hand"] = serde_json::json!([7]);
        assert!(serde_json::from_value::<Board>(json).is_err());
        let mut sealed = board();
        sealed.scoreboard = Some(vec![row.clone()]);
        assert!(!valid(&sealed));
        row.cells.pop();
        open.scoreboard = Some(vec![row]);
        assert!(!valid(&open));
    }

    #[test]
    fn display_check_then_next_keeps_a_single_reveal() {
        let mut w = World::new();
        let t = Instant::now();
        let mut b = board();
        b.rounds = 2;
        b.phase = Phase::Provisional;
        b.destroyed = 1;
        for s in &mut b.seats {
            s.bid = Some(0);
        }
        let Reply::Opened { viewer, writer } = w
            .display_request(Request::Local { board: b.clone() }, None, t)
            .unwrap()
        else {
            panic!()
        };
        let read = Request::Read { viewer };
        let Reply::Snapshot { snapshot } = w.display_request(read.clone(), None, t).unwrap() else {
            panic!()
        };
        assert!(snapshot.reveal.is_none());
        b.phase = Phase::Result;
        for s in &mut b.seats {
            s.won = Some(0);
            s.delta = 10;
            s.total = 10;
        }
        let check = Request::Update {
            writer: writer.clone(),
            sequence: 1,
            board: b,
        };
        w.display_request(check.clone(), None, t).unwrap();
        assert!(w.display_request(check, None, t).is_err());
        let mut next = board();
        next.round = 1;
        next.rounds = 2;
        next.cards = 2;
        w.display_request(
            Request::Update {
                writer,
                board: next,
                sequence: 2,
            },
            None,
            t + Duration::from_secs(1),
        )
        .unwrap();
        for _ in 0..2 {
            let Reply::Snapshot { snapshot } = w
                .display_request(read.clone(), None, t + Duration::from_secs(3))
                .unwrap()
            else {
                panic!()
            };
            assert_eq!(snapshot.board.round, 1);
            assert_eq!(snapshot.showdown_age_ms, Some(2000));
            let reveal = snapshot.reveal.unwrap();
            assert_eq!(reveal.age_ms, 3000);
            assert_eq!(reveal.board.round, 0);
        }
    }
}
