# Action graph for the fixes from the audit of 2026-12-29

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to work through this graph step by step. Tick the boxes (`- [ ]`) as you go. A step marked "your yes first" gets its own design, and its own plan if it is large, before anything is built.

**Goal:** Build the 15 findings of the audit, and one fault found while planning, in an order where every step stands on finished ground.

**Architecture:** 18 steps, A to R. An arrow means "has to be finished first". The numbers 1 to 15 are the audit's findings; "new" is the fault found while planning. No step touches files that another step is changing at the same time.

**Tech Stack:** Rust 2024 (axum, sqlx, Postgres 16); React 19, strict TypeScript, Vite+ (`vp`); Playwright; Quill for the drawings.

**Spec:** the findings below, checked against commit `275f71b`. Every step names what it builds.

## The graph

```mermaid
flowchart TD
  A["A · Hosts reach only their own table (new)<br/>critical · 1 subagent"]:::crit
  B["B · Ocho opens with you watching (11)<br/>high · 1"]:::high
  C["C · Browser test that plays Ocho<br/>high · 1"]:::high
  D["D · Ocho's page in parts<br/>medium · 1"]:::med
  E["E · Small fixes (12, 13, 14, 15)<br/>medium · 0"]:::med
  F["F · Skull King: Away and Remove (6)<br/>high · 2"]:::high
  G["G · Ocho and Castle: the same (6)<br/>high · 3"]:::high
  H{{"H · Ocho: Play again (1)<br/>your yes first · high · 3"}}:::high
  I["I · Ocho: saved matches and results (1)<br/>high · 2"]:::high
  J["J · Ocho: what happened, hand on a phone (9, 10)<br/>medium · 2"]:::med
  K{{"K · Emotes in Skull King (2)<br/>your yes first · high · 2"}}:::high
  L["L · Emotes in Ocho and Castle (2)<br/>medium · 3"]:::med
  M["M · Invite links, one field for every code (7)<br/>medium · 2"]:::med
  N["N · Jump back in, all games (8)<br/>medium · 2"]:::med
  O{{"O · Skull King: 2 to 8 seats, pace (3)<br/>your yes first · medium · 1"}}:::med
  P{{"P · One profile, kept awards (5)<br/>your yes first · medium · 4"}}:::med
  Q{{"Q · Watch a game again (4)<br/>your yes first · low · 4"}}:::low
  R["R · Everything checked and played<br/>high · 3"]:::high

  A --> F --> G
  B --> C --> D --> E
  D --> G
  E --> H
  G --> H --> I
  E --> J
  E --> K --> L
  I --> L
  J --> L
  G --> M --> N
  I --> N
  M --> O
  N --> P --> Q
  L --> R
  O --> R
  Q --> R

  classDef crit fill:#ffd9d9,stroke:#c0392b,color:#1f1f1f
  classDef high fill:#ffe9c7,stroke:#c77700,color:#1f1f1f
  classDef med fill:#dcebff,stroke:#2f6fb7,color:#1f1f1f
  classDef low fill:#ececec,stroke:#7a7a7a,color:#1f1f1f
```

| Step | Builds | Finding | Importance | Subagents | Waits for |
| --- | --- | --- | --- | --- | --- |
| A | A host can only remove players at their own table | new | Critical: any player can throw others out | 1: checks | – |
| B | Ocho opens with you watching | 11 | High: unfair start | 1: checks | – |
| C | A browser test that plays real Ocho matches | – | High: the later Ocho steps lean on it | 1: builds | B |
| D | Ocho's page split into one file per screen | – | Medium: makes the Ocho steps smaller | 1: builds | C |
| E | Places, award texts, "Play again", three wrong texts | 12, 13, 14, 15 | Medium: seen at the end of every game | 0 | D |
| F | Skull King: "Away", "Remove", seats that free themselves | 6 | High: one lost player stops a table | 2: builds, checks | A |
| G | The same in Ocho and Castle Combo | 6 | High: as F | 3: two build, one checks | D, F |
| H | "Play again" in Ocho | 1 | High: a short match ends in a dead end | 3: reads the design, builds, checks | E, G, your yes |
| I | Ocho's matches and results are saved | 1 | High: every server update ends all matches | 2: builds, checks | H |
| J | Ocho says what happened, and the hand fits a phone | 9, 10 | Medium: clearer in every game | 2: builds, checks | E |
| K | Emotes in Skull King | 2 | High: much fun for little work, the server is ready | 2: builds, checks | E, your yes |
| L | Emotes in Ocho and Castle Combo | 2 | Medium: the same for the others | 3: two build, one checks | I, J, K |
| M | Invite links in every game, one field for every code | 7 | Medium: friends get in faster | 2: builds, checks | G |
| N | "Jump back in" for all three games | 8 | Medium: running games are found again | 2: builds, checks | I, M |
| O | Skull King with 2 to 8 seats and a pace | 3 | Medium: needs a decision first | 1: builds | M, your yes |
| P | One profile for all games, with kept awards | 5 | Medium: large, nothing breaks without it | 4: reads the design, two build, one checks | N, your yes |
| Q | Watch a finished Skull King game again | 4 | Low: nice to have, large | 4: reads the design, two build, one checks | P, your yes |
| R | Everything checked and played as a whole | all | High: the proof | 3: servers, page, player | L, O, Q |

37 subagents over all steps, never more than four at once. A fault that a check finds goes back to the same two; it needs no new ones.

**What the importance means.** Critical: players can harm others today. High: it spoils whole games, or later steps lean on it. Medium: noticed in many games, but nothing breaks without it. Low: nice to have.

## Order of work

At most two subagents write at the same time, and only in separate files. Checkers only read.

| Round | Steps | At once |
| --- | --- | --- |
| 1 | A, then B | up to 2 |
| 2 | C. Meanwhile the lead writes and draws the designs for H with I and for K with L, and asks for both | 1 or 2 |
| 3 | D, then E | 1 |
| 4 | F | 2 |
| 5 | G | 3 |
| 6 | H beside K | 4 |
| 7 | I beside J | 4 |
| 8 | L | 3 |
| 9 | M | 2 |
| 10 | N beside O | 3 |
| 11 | P | 3 |
| 12 | Q | 3 |
| 13 | R | 3 |

Without a yes for H or K, the work goes on with J, then M.

## What the yes to this graph covers

- The order, the importance and the subagents.
- Steps A, B, C, D, E, F, G, J, M and N as they are described below. Their descriptions are the design.

These are asked about one by one, each with a short design and drawings: **H with I**, **K with L**, **O**, **P** and **Q**.

## Global Constraints

- `AGENTS.md` and `docs/agent-rules/` apply in full. Work on `dev`. No branch, worktree, push or pull request unless the owner asks. Commits start with `ADD:`, `TASK:`, `FIX:`, `BUGFIX:`, `DOCS:` or `CHORE:` and credit no AI.
- Castle Combo stays public and always on.
- The server decides everything and sends nobody what they may not know. New fields and messages are optional, so an open page and a new server understand each other during an update.
- A contract change starts in its document: `docs/protocol.md`, `docs/ocho-protocol.md` or `docs/castle-protocol.md`. Generated files and `fixtures/` come from their generators only.
- Migrations 001 to 007 are never edited. The next numbers are 008 (step I) and 009 (step P).
- Every visible change is drawn in `design/web.quill` before it is built, and checked against the drawing after. Only the lead writes that file.
- Everything holds at 360 px, in light and dark, with targets of at least 44 px and text contrast of at least 4.5:1. Player names are hostile input: the old table renderer passes them through `esc()`.
- **Server gate** (from `server/`, Postgres running): `cargo fmt --check`; `cargo clippy --all-targets -p skt-server -p castle-engine -p castle-server -p ocho-engine -p ocho-server -- -D warnings`; `cargo test --workspace`.
- **Web gate** (from `web/`): `vp check`, `vp test`, `vp build`.

## Working with subagents

The subagents are helpers inside the session the owner started, as they were for Castle Combo. No other agent's program is used.

- **Lead** (the session itself): designs, drawings, briefs, step E, the small changes in A and B, both gates, the look at the running page, and the last word on every commit.
- **Builder:** one step, its own files, test first. Commits only its own files, by name.
- **Checker:** only reads. Gets the commits, the step's text and the rules, not the lead's opinion.
- Each brief is a file with the goal, the files it may change, the files worth reading, the tests, and what done means.
- `.superpowers/sdd/2026-12-26-castle-combo/` (on the owner's machine, not in git) has the rules for working side by side (`parallel-rules.md`), the lock for heavy test runs (`gate.sh`) and `review-commits.sh`. Copy them to `.superpowers/sdd/2026-12-29-audit-action-graph/`, change the paths in them, and keep the log there in `progress.md`.
- Two server builders each get their own cargo target folder. Database tests run with `RUST_TEST_THREADS=4`. Cargo tests and `vp test` never run at the same time.
- Step D can go to a cheaper model. Every other subagent uses the session's own.

## Review Focus

1. **The host removes somebody at the moment they press Ready, leave or come back.** The person is named by account, never by their place in the list, so nobody else is hit. Pinned in F and G.
2. **Two players press "Play again" at once, or one leaves while the other presses.** One new match, no lost seat, no ghost. Pinned in H.
3. **The Ocho server stops while a colour is being picked, or while a drawn card waits.** The same question comes back with the same cards. Pinned in I.
4. **An old page meets a new server, or the other way round.** Unknown fields and messages are ignored, and no button leads nowhere. Pinned in F, G, H, K, L and N.
5. **A name with markup in it, or sixteen wide letters.** It shows as text and breaks no line or bubble. Pinned in E, J, K and L.

---

## The steps

### A. Hosts reach only their own table (new, critical)

`lobby.kick` never looks whether the named player sits at the host's table (`server/crates/skt-server/src/world.rs:776`). Shown on 2026-12-29 with a test on a copy of the server: a host of one table named a player of another one. The server answered `ok`, that player got `lobby.closed` with `kicked` and was at no table any more, and their old table still listed them. Player ids are easy to come by: every row of the ladder has one.

- [ ] Test first, in `server/crates/skt-server/src/phase1_tests.rs`: `a_host_cannot_remove_a_player_of_another_table`. The host gets `VALIDATION`. The other player gets no message, and their next `lobby.ready` is `ok`.
- [ ] Refuse a target who is not a person at this lobby with `VALIDATION`, as the page's mock server does (`web/src/net/mock/server.ts:1096`).
- [ ] `remove_member` clears a player's table only when it is this one.
- [ ] One sentence at `lobby.kick` in `docs/protocol.md` §5.3.

**Subagents, 1:** the checker reads the fix, and every message of all three servers for the same gap: can it reach somebody who is not at the sender's table?

### B. Ocho opens with you watching (11, high)

Today the bots play their opening turns before anybody sees the table. With three bots, 2.8 cards were gone on average, and in 24% of 150 starts a draw stack was already aimed at the player.

- [ ] Take `run_bots` out of `Table::deal` (`server/crates/ocho-server/src/table.rs:183`) and `deal_next` (`:444`). The clock then plays each bot after 1.5 s, as in the rest of the hand.
- [ ] The first move of a hand, when a bot has it, comes after 3 s. The page shuffles and deals for about 2.6 s, and a view that arrives earlier breaks that off (`web/src/ocho/motion.ts`).
- [ ] The contract says so: the paragraph after the server's messages and the table of times in `docs/ocho-protocol.md`.
- [ ] Two tests change with the rule: `bots_begin_a_hand_so_that_it_opens_with_a_person` (`table/tests.rs:524`) and `bots_fill_every_other_seat_and_play_up_to_the_host` (`room.rs:1192`). New: a hand opens with no card played, for the first deal and for the next one.

**Subagents, 1:** the checker looks at the clock, a player alone with bots, and seats that are away or gone.

### C. A browser test that plays real Ocho matches (high)

`web/e2e/ocho.e2e.ts` answers the socket itself. Nothing in the project plays a hand against the real Ocho server in a browser.

- [ ] `web/e2e/stage.ts`: `openStage({ ocho: true })`, with `SKT_OCHO_TARGET` for the server.
- [ ] New `web/e2e/ochoPlayer.ts` (one player's page and hands) and `web/e2e/ocho-play.e2e.ts`, described in `web/e2e/README.md`.
- [ ] Three matches side by side: one person with three bots to the end page; two people, one of whom loses the connection and comes back to the same hand; four people in teams.
- [ ] It checks step B on the page: the first picture has no card played. No page logs an error.

**Subagents, 1:** the builder. The lead runs the script against real servers.

### D. Ocho's page in parts (medium)

`web/src/ocho/Ocho.tsx` has 1322 lines, and eight of the findings change it: 1, 2, 6, 7, 9, 10, 12 and 15. Castle Combo already has one file per screen.

- [ ] Move only: `Waiting.tsx`, `Table.tsx`, `Score.tsx`, `Won.tsx`, `Rules.tsx`, shared pieces in `parts.tsx`. `Ocho.tsx` keeps the page and its connection.
- [ ] No test changes what it expects. `ocho.e2e.ts` and step C's script pass. Pictures from before and after are the same.

**Subagents, 1:** the builder. The lead compares the moved code.

### E. Small fixes (12, 13, 14, 15, medium)

One commit each, a test first, the drawing with it.

- [ ] **12.** Equal points share a place on Ocho's score and end page (1st, 2nd, 2nd, 4th). The button on the end page says "Back to Ocho" and leads to Ocho's home.
- [ ] **13.** "1 bid made" instead of "1 bids made" (`web/src/tableview/awards.ts:91`). In every award the result comes before the names, so that only names can be cut: "-50 in one round · Ana & Ben".
- [ ] **14.** "Play again" after a solo game of Skull King deals at once, with the same bots and rules, on the server and on the device (`web/src/App.tsx:144` and the `exit` of a solo table). The page after leaving a game still leads to the setup.
- [ ] **15.** Skull King's rules sheet says that the number of cards depends on the length of the game (`web/src/tableview/views.ts:749`). Ocho's rules say that you draw when no card matches. The landing page on a phone no longer calls Skull King the first game (`web/src/gameon/Landing.tsx:427`).

**Subagents, 0:** explaining these takes longer than doing them.

### F. Skull King: "Away" and "Remove" (6, high)

Whoever has no connection is marked "Away" in the waiting room. The host can remove them with the button that bots already have. A guest who stays away loses the seat after 2 minutes, and the host after 5 while somebody else is there; the next person who is connected becomes the host. A table nobody is connected to closes after 10 minutes. These are Castle Combo's times.

- [ ] Contract: `docs/protocol.md` §5.3 with the times. Whoever lost a seat this way is told at the next `hello` with `lobby.closed` and `idle`, a reason the contract has and no server sends yet.
- [ ] Server: `world.rs` (`tick`, `mark_connected`, `remove_member`), with tests that move the clock. Whoever is back in time keeps the seat.
- [ ] Page: `web/src/online/LobbyRoom.tsx`, `web/src/net/online.ts`, `web/src/net/mock/server.ts`. `noticeText` in `OnlineScreens.tsx` says "The table was closed" for `idle` today; it has to say that the seat was given up.

**Subagents, 2:** one builder for both sides, because both sides are small; one checker.

### G. Ocho and Castle Combo: the same (6, high)

- [ ] **Ocho:** the lobby's `members` say who is connected; the host has a message that removes a person, named by account; the times are those of F. `docs/ocho-protocol.md`, `ocho-server/src/room.rs`, `web/src/ocho/wire.ts`, `client.ts`, `Waiting.tsx`.
- [ ] **Castle Combo:** seats free themselves already, but the page shows "Ready" for somebody who is gone, and the host has no button. `docs/castle-protocol.md`, `castle-server/src/wire.rs`, `room.rs`, `table.rs`, the generated types and samples, `web/src/castle/Waiting.tsx`. This replaces decision R80 in `2026-12-26-castle-combo-decisions.md`.

**Subagents, 3:** one builder per game, side by side; one checker for both.

### H. "Play again" in Ocho (1, high, your yes first)

- [ ] One design for H and I: `docs/superpowers/specs/`, name ending in `ocho-rematch-and-record-design.md`. Proposal: as in Castle Combo. Everybody who is still there goes back to the waiting room, bots ready and people not. Alone with bots, the next match starts at once.
- [ ] Contract, `ocho-server/src/room.rs`, `web/src/ocho/wire.ts`, `client.ts`, `Won.tsx`. The end page has "Play again" and "Back to Ocho".
- [ ] Step C's script plays a second match.

**Subagents, 3:** one reads the design for gaps before the owner gets it; one builder; one checker.

### I. Ocho's matches and results are saved (1, high)

- [ ] `server/migrations/postgres/008_ocho.sql`: matches, steps, who sits where, results, after the model of `007_castle.sql`.
- [ ] A step is stored before anybody sees it, together with the random results it used: a reshuffle or an X-Ray can't be worked out again. This is the project's own rule: "Every game stores its deals and its accepted actions in order, enough to replay it exactly."
- [ ] `ocho-server` moves from one `tokio-postgres` connection to `sqlx`, applies the migrations when it starts, and stops cleanly when Docker stops it (today only on Ctrl-C, `main.rs:70`). `server/Dockerfile.ocho` gets the migrations.
- [ ] Tests: stopped in the middle of a hand and started again, the match has the same hands, turn, stack and points; a result is stored once; nothing hidden is in a message or a log line; the migrations run from an empty database.
- [ ] The privacy page (`web/src/gameon/Pages.tsx`) and `README.md` say what is stored. Step C's script restarts the server once.

All servers have to be rebuilt together with this step: a server that does not know migration 008 refuses to start on a database that has it.

**Subagents, 2:** one builder; one checker who looks for hidden cards, lost steps and double results.

### J. Ocho says what happened, and the hand fits a phone (9, 10, medium)

Page only: `web/src/ocho/Table.tsx`, `Score.tsx`, `motion.ts`, `web/src/styles/ocho.css`, `flows.css`.

- [ ] A line at the piles says each move until the next one: "Ana played Skip", "Ben drew 4". It comes from the comparison the page makes already (`changes` in `motion.ts`), and a screen reader hears it.
- [ ] In a team match, the score shows each team's sum and how far it is from 500.
- [ ] On a phone the hand is sorted by colour and takes two rows as soon as one is too short. Where cards are still out of sight, the edge shows that there is more. Today a hand of 15 shows seven at 390 px.

**Subagents, 2:** one builder; one checker.

### K. Emotes in Skull King (2, high, your yes first)

- [ ] One short design with drawings for all three games. Proposal: a button at the table opens the eight emotes the server knows; the bubble shows at the player's seat; a switch on the device turns them off; none in solo games.
- [ ] Page only, the server has them (`EMOTES` in `server/crates/skt-protocol/src/rest.rs:98`, one every 2 s): `web/src/net/online.ts`, `web/src/table/remoteTable.ts`, `web/src/tableview/`, the mock server.

**Subagents, 2:** one builder; one checker.

### L. Emotes in Ocho and Castle Combo (2, medium)

- [ ] The same eight, the same limit and the same look. Both contracts, `ocho-server/src/room.rs`, `castle-server/src/wire.rs` and `table.rs`, Castle's generated types and samples, both pages.

**Subagents, 3:** one builder per game, side by side; one checker for both.

### M. Invite links in every game, one field for every code (7, medium)

Page only.

- [ ] "Invite" in all three waiting rooms: the share sheet, or a copied link. The link opens the right game with the code filled in. New addresses for Ocho and Castle Combo in `web/src/router/addresses.ts`, next to Skull King's.
- [ ] A code field takes any code and finds the game: the page asks the three servers one after another. That goes for Games (`Games.tsx:655`) and for the landing page, which asks for the game today (`Invitation` in `Landing.tsx`).

**Subagents, 2:** one builder; one checker.

### N. "Jump back in" for all three games (8, medium)

- [ ] `GET /me` gets an optional list of running games in Ocho and Castle Combo, read from `castle_seated` and from step I's table. `docs/protocol.md`, `skt-protocol/src/rest.rs`, `skt-server/src/store.rs`, the generated types and samples.
- [ ] Landing and Games show every game that is not over, each with "Continue": `web/src/gameon/Resume.tsx`, `Landing.tsx`, `Games.tsx`.

**Subagents, 2:** one builder; one checker.

### O. Skull King with 2 to 8 seats and a pace (3, medium, your yes first)

- [ ] The question first: commit `954a689` took both choices out on purpose in October. Proposal: tables of friends get both back. Public and ranked tables stay at four seats and the standard pace.
- [ ] Page only, the server accepts it: `web/src/online/settings.ts` (`FIXED`), `SettingsForm.tsx`, `OnlineScreens.tsx`, their tests, `web/README.md`, `web/e2e/four-players.e2e.ts`.

**Subagents, 1:** the builder. The lead checks, with a table of eight on a phone.

### P. One profile for all games, with kept awards (5, medium, your yes first)

- [ ] The design settles what other players may see, which awards count, and what happens to games played before.
- [ ] Server: numbers and finished games of all three games in one answer; Skull King's awards worked out by the server and stored with the result (migration 009, `store.rs`, `docs/protocol.md`, `skt-protocol`).
- [ ] Page: `web/src/gameon/Profile.tsx`, `web/src/skullking/Home.tsx`.

**Subagents, 4:** one reads the design; one builder for the server and one for the page, once the contract stands; one checker.

### Q. Watch a finished Skull King game again (4, low, your yes first)

- [ ] The design settles who plays the steps back (proposal: the server, so that the online page needs no rules of its own), whose cards are open, and where a replay starts (proposal: "Your games" and the end page).
- [ ] `web/src/online/GameRecord.tsx`, `server/crates/skt-server/src/world/replay.rs`, `docs/protocol.md`. Only somebody who sat in the game may watch it, as today.

**Subagents, 4:** as in P.

### R. Everything checked and played as a whole (high)

- [ ] Both gates, every browser script, and an update of a database from before step I.
- [ ] A whole game of each kind in the browser: solo and with friends, light and dark, 360 px and wide, one lost connection each.
- [ ] `design/web.quill` matches the page. The owner gets one report: what was built, what was checked, what is open.

**Subagents, 3:** one reads all server and contract changes, one all page changes, one plays the three games to the end.
