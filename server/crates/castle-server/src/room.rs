//! Who has sat down at a table, and what the host has set up: the waiting room before a game, and
//! the list of who is still there while one is played.

use crate::hall::User;
use crate::record::Sheet;
use crate::wire::{ErrorCode, Level, Lobby, Member, OpenTable, TableId, UserId};

/// What somebody asks for when they start a table.
#[derive(Debug, Clone, Copy)]
pub(crate) enum Plan {
    /// Against bots, right away.
    Solo {
        /// 1 to 4.
        bots: u8,
        /// How well they play.
        level: Level,
        /// With the twelve extra cards.
        extra: bool,
    },
    /// With others.
    Online {
        /// 2 to 5.
        seats: u8,
        /// Listed for anyone.
        open: bool,
        /// With the twelve extra cards.
        extra: bool,
    },
}

/// The names bots go by. More than the seats of a table, so that one is always free.
const BOTS: [&str; 10] = [
    "Calico", "Morgan", "Anne", "Flint", "Jack", "Mary", "Silver", "Grace", "Teach", "Rackham",
];

/// The people and bots at a table.
#[derive(Debug, Clone)]
pub(crate) struct Room {
    id: TableId,
    /// What others type to join. A solo table has none, and that is what makes it one.
    code: Option<String>,
    host: UserId,
    seats: u8,
    open: bool,
    level: Level,
    /// The next game is dealt with the twelve extra cards.
    extra: bool,
    members: Vec<Member>,
}

impl Room {
    /// An empty room. The host sits down like everybody else.
    pub(crate) fn new(id: TableId, code: Option<String>, host: UserId, plan: Plan) -> Self {
        let (seats, open, level, extra) = match plan {
            Plan::Solo { bots, level, extra } => (bots.saturating_add(1), false, level, extra),
            Plan::Online { seats, open, extra } => (seats, open, Level::Normal, extra),
        };
        Self {
            id,
            code,
            host,
            seats,
            open,
            level,
            extra,
            members: Vec::new(),
        }
    }

    /// The room behind a stored game, as it was when the game began, but for those who have given up
    /// their seat since. Whether it has the `extra` cards only its deal says.
    pub(crate) fn of_game(sheet: &Sheet, extra: bool) -> Self {
        let seats = sheet.seats.iter();
        let members = seats.clone().filter(|seat| !seat.gave_up);
        Self {
            id: sheet.table.clone(),
            code: sheet.code.clone(),
            host: sheet.host.clone(),
            seats: u8::try_from(seats.len()).unwrap_or(u8::MAX),
            open: sheet.open,
            level: seats.map(|seat| seat.level).next().unwrap_or(Level::Normal),
            extra,
            members: members
                .map(|seat| Member {
                    user: seat.user.clone(),
                    name: seat.name.clone(),
                    ready: true,
                    bot: seat.bot,
                })
                .collect(),
        }
    }

    pub(crate) const fn id(&self) -> &TableId {
        &self.id
    }

    pub(crate) fn code(&self) -> Option<&str> {
        self.code.as_deref()
    }

    pub(crate) const fn solo(&self) -> bool {
        self.code.is_none()
    }

    pub(crate) const fn open(&self) -> bool {
        self.open
    }

    pub(crate) const fn host(&self) -> &UserId {
        &self.host
    }

    pub(crate) const fn level(&self) -> Level {
        self.level
    }

    pub(crate) const fn extra(&self) -> bool {
        self.extra
    }

    pub(crate) fn members(&self) -> &[Member] {
        &self.members
    }

    pub(crate) fn has(&self, user: &UserId) -> bool {
        self.people().any(|person| person == user)
    }

    /// Everybody who is not a bot.
    pub(crate) fn people(&self) -> impl Iterator<Item = &UserId> {
        let people = self.members.iter().filter(|member| !member.bot);
        people.map(|member| &member.user)
    }

    /// Somebody takes the next seat, not ready yet.
    pub(crate) fn sit(&mut self, user: &User) -> Result<(), ErrorCode> {
        self.has_room()?;
        self.members.push(Member {
            user: user.id.clone(),
            name: user.name.clone(),
            ready: false,
            bot: false,
        });
        Ok(())
    }

    /// Bots take every seat that is left.
    pub(crate) fn fill_with_bots(&mut self) {
        while self.has_room().is_ok() {
            self.seat_a_bot();
        }
    }

    // Human: Hardly anything happens in a waiting room without its host, and a host without a connection is waited for longer than a guest. So the next one is somebody who is there, if there is anybody.
    // Agent: READS `there`, whether a person is connected; WRITES members, and host when it was `user`.
    /// Somebody gives up their seat. If they were the host, the next person who is there is it.
    pub(crate) fn leave(&mut self, user: &UserId, there: impl Fn(&UserId) -> bool) {
        self.members.retain(|member| member.user != *user);
        let next = self.people().find(|person| there(person));
        let next = next.or_else(|| self.people().next()).cloned();
        if self.host == *user
            && let Some(next) = next
        {
            self.host = next;
        }
    }

    pub(crate) fn set_ready(&mut self, user: &UserId, ready: bool) {
        for member in &mut self.members {
            if member.user == *user {
                member.ready = ready;
            }
        }
    }

    pub(crate) fn add_bot(&mut self, by: &UserId) -> Result<(), ErrorCode> {
        self.only_host(by)?;
        self.has_room()?;
        self.seat_a_bot();
        Ok(())
    }

    pub(crate) fn remove_bot(&mut self, by: &UserId, index: u8) -> Result<(), ErrorCode> {
        self.only_host(by)?;
        let index = usize::from(index);
        if !self.members.get(index).is_some_and(|member| member.bot) {
            return Err(ErrorCode::Validation);
        }
        self.members.remove(index);
        Ok(())
    }

    pub(crate) fn set_level(&mut self, by: &UserId, level: Level) -> Result<(), ErrorCode> {
        self.only_host(by)?;
        self.level = level;
        Ok(())
    }

    pub(crate) fn set_extra(&mut self, by: &UserId, extra: bool) -> Result<(), ErrorCode> {
        self.only_host(by)?;
        self.extra = extra;
        Ok(())
    }

    /// Whether this player may start now: the host, once every seat is filled and ready.
    pub(crate) fn may_start(&self, by: &UserId) -> Result<(), ErrorCode> {
        self.only_host(by)?;
        let ready = self.members.iter().all(|member| member.ready);
        if self.has_room().is_ok() || !ready {
            return Err(ErrorCode::NotReady);
        }
        Ok(())
    }

    /// Back to waiting after a game: nobody but the bots is ready. Whoever is not there loses the
    /// seat, and is named here.
    pub(crate) fn wait_again(&mut self, there: impl Fn(&UserId) -> bool) -> Vec<UserId> {
        let gone: Vec<UserId> = self.people().filter(|user| !there(user)).cloned().collect();
        for user in &gone {
            self.leave(user, &there);
        }
        for member in &mut self.members {
            member.ready = member.bot;
        }
        gone
    }

    /// The waiting room as its members see it. `None` for a solo table, which never waits.
    pub(crate) fn lobby(&self) -> Option<Lobby> {
        Some(Lobby {
            id: self.id.clone(),
            code: self.code.clone()?,
            host: self.host.clone(),
            seats: self.seats,
            open: self.open,
            level: self.level,
            extra: self.extra,
            members: self.members.clone(),
        })
    }

    /// Its line on the list of open tables. `None` for a private one. It says no code.
    pub(crate) fn listing(&self) -> Option<OpenTable> {
        if !self.open {
            return None;
        }
        let host = self.members.iter().find(|member| member.user == self.host);
        Some(OpenTable {
            id: self.id.clone(),
            host_name: host?.name.clone(),
            seats: self.seats,
            seated: u8::try_from(self.members.len()).ok()?,
            extra: self.extra,
        })
    }

    pub(crate) fn is_host(&self, user: &UserId) -> bool {
        self.host == *user
    }

    fn only_host(&self, user: &UserId) -> Result<(), ErrorCode> {
        if self.is_host(user) {
            Ok(())
        } else {
            Err(ErrorCode::NotHost)
        }
    }

    fn has_room(&self) -> Result<(), ErrorCode> {
        if self.members.len() < usize::from(self.seats) {
            Ok(())
        } else {
            Err(ErrorCode::LobbyFull)
        }
    }

    /// A bot with a name and an id nobody here has.
    fn seat_a_bot(&mut self) {
        let free = |name: &&str| self.members.iter().all(|member| member.name != *name);
        let name = BOTS.into_iter().find(free).unwrap_or("Bot").to_owned();
        let ids = (1..=self.seats).map(|n| UserId(format!("bot-{n}")));
        let free = |id: &UserId| self.members.iter().all(|member| member.user != *id);
        let user = ids.into_iter().find(free);
        self.members.push(Member {
            user: user.unwrap_or_else(|| UserId("bot".to_owned())),
            name,
            ready: true,
            bot: true,
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{Plan, Room};
    use crate::hall::User;
    use crate::wire::{ErrorCode, Level, TableId, UserId};

    fn user(name: &str) -> User {
        User {
            id: UserId(name.to_lowercase()),
            name: name.to_owned(),
        }
    }

    fn id(name: &str) -> UserId {
        user(name).id
    }

    /// A room for this many, with these people in it. The first is the host.
    fn room(seats: u8, names: &[&str]) -> Room {
        let plan = Plan::Online {
            seats,
            open: true,
            extra: false,
        };
        let code = Some("QK7M2P".to_owned());
        let mut room = Room::new(TableId("t".to_owned()), code, id(names[0]), plan);
        for name in names {
            room.sit(&user(name)).expect("a free seat");
        }
        room
    }

    fn names(room: &Room) -> Vec<&str> {
        let members = room.members().iter();
        members.map(|member| member.name.as_str()).collect()
    }

    #[test]
    fn a_seat_for_each_and_no_more() {
        let mut room = room(2, &["Anna", "Ben"]);
        assert_eq!(room.sit(&user("Cleo")), Err(ErrorCode::LobbyFull));
        assert_eq!(room.add_bot(&id("Anna")), Err(ErrorCode::LobbyFull));
        assert_eq!(names(&room), ["Anna", "Ben"]);
    }

    #[test]
    fn it_starts_when_every_seat_is_filled_and_ready() {
        let mut room = room(3, &["Anna", "Ben"]);
        room.set_ready(&id("Anna"), true);
        room.set_ready(&id("Ben"), true);
        assert_eq!(room.may_start(&id("Anna")), Err(ErrorCode::NotReady));
        room.add_bot(&id("Anna")).expect("a free seat");
        assert_eq!(room.may_start(&id("Anna")), Ok(()), "a bot is ready");
        assert_eq!(room.may_start(&id("Ben")), Err(ErrorCode::NotHost));
        room.set_ready(&id("Anna"), false);
        assert_eq!(room.may_start(&id("Anna")), Err(ErrorCode::NotReady));
    }

    #[test]
    fn only_the_host_deals_with_bots() {
        let mut room = room(5, &["Anna", "Ben"]);
        let (anna, ben) = (id("Anna"), id("Ben"));
        assert_eq!(room.add_bot(&ben), Err(ErrorCode::NotHost));
        assert_eq!(room.remove_bot(&ben, 1), Err(ErrorCode::NotHost));
        assert_eq!(room.set_level(&ben, Level::Hard), Err(ErrorCode::NotHost));
        room.add_bot(&anna).expect("a free seat");
        room.add_bot(&anna).expect("a free seat");
        room.set_level(&anna, Level::Hard).expect("the host may");
        assert_eq!(room.level(), Level::Hard);
        // A person can't be removed, and nobody sits at 4.
        assert_eq!(room.remove_bot(&anna, 1), Err(ErrorCode::Validation));
        assert_eq!(room.remove_bot(&anna, 4), Err(ErrorCode::Validation));
        room.remove_bot(&anna, 2).expect("a bot");
        room.add_bot(&anna).expect("a free seat");
        let bots: Vec<_> = room.members()[2..].iter().collect();
        assert_ne!(bots[0].user, bots[1].user);
        assert_ne!(bots[0].name, bots[1].name);
    }

    #[test]
    fn only_the_host_says_whether_the_extra_cards_are_in() {
        let mut room = room(3, &["Anna", "Ben"]);
        let shown = |room: &Room| {
            let (lobby, listing) = (room.lobby(), room.listing());
            (lobby.expect("waiting").extra, listing.expect("open").extra)
        };
        assert_eq!(shown(&room), (false, false));
        let refused = room.set_extra(&id("Ben"), true);
        assert_eq!((refused, room.extra()), (Err(ErrorCode::NotHost), false));
        room.set_ready(&id("Ben"), true);
        room.set_extra(&id("Anna"), true).expect("the host may");
        assert_eq!((shown(&room), room.extra()), ((true, true), true));
        assert!(room.members()[1].ready, "nobody has to say it again");
        room.wait_again(|_| true);
        assert!(room.extra(), "it stays for the next game");
    }

    #[test]
    fn a_bot_takes_nobodys_name() {
        let mut room = room(5, &["Calico", "Anne"]);
        room.fill_with_bots();
        assert_eq!(names(&room), ["Calico", "Anne", "Morgan", "Flint", "Jack"]);
    }

    #[test]
    fn the_next_person_is_host_and_not_a_bot() {
        let mut room = room(4, &["Anna"]);
        room.add_bot(&id("Anna")).expect("a free seat");
        room.sit(&user("Ben")).expect("a free seat");
        room.sit(&user("Cleo")).expect("a free seat");
        room.leave(&id("Anna"), |_| false);
        assert!(room.is_host(&id("Ben")), "nobody is there");
        assert_eq!(room.lobby().expect("a waiting room").host, id("Ben"));
        assert_eq!(room.listing().expect("open").host_name, "Ben");
        room.sit(&user("Dora")).expect("a free seat");
        room.leave(&id("Ben"), |person| *person == id("Dora"));
        assert!(room.is_host(&id("Dora")), "she is there and Cleo is not");
        room.leave(&id("Cleo"), |_| true);
        assert!(room.is_host(&id("Dora")));
        room.leave(&id("Dora"), |_| true);
        assert_eq!(room.people().count(), 0);
        assert_eq!(room.listing(), None);
    }

    #[test]
    fn after_a_game_those_who_are_there_wait_again() {
        let mut room = room(4, &["Anna", "Ben", "Cleo"]);
        room.add_bot(&id("Anna")).expect("a free seat");
        for name in ["Anna", "Ben", "Cleo"] {
            room.set_ready(&id(name), true);
        }
        let gone = room.wait_again(|user| *user != id("Anna"));
        assert_eq!(gone, [id("Anna")]);
        let ready: Vec<bool> = room.members().iter().map(|who| who.ready).collect();
        assert_eq!(ready, [false, false, true]);
        assert_eq!(room.lobby().expect("a waiting room").host, id("Ben"));
    }

    #[test]
    fn a_solo_table_has_no_code_and_is_on_no_list() {
        let plan = Plan::Solo {
            bots: 3,
            level: Level::Easy,
            extra: true,
        };
        let mut room = Room::new(TableId("t".to_owned()), None, id("Anna"), plan);
        room.sit(&user("Anna")).expect("a free seat");
        room.fill_with_bots();
        assert_eq!(room.members().len(), 4);
        assert!(room.solo() && room.extra());
        assert_eq!((room.lobby(), room.listing()), (None, None));
        let mut private = Room::new(
            TableId("t".to_owned()),
            Some("QK7M2P".to_owned()),
            id("Anna"),
            Plan::Online {
                seats: 2,
                open: false,
                extra: true,
            },
        );
        private.sit(&user("Anna")).expect("a free seat");
        assert_eq!(private.listing(), None);
    }
}
