# Castle Combo: twelve extra cards, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Castle Combo game can be dealt with twelve extra cards of our own, whose padlock abilities work as in the owner's expansion; off unless turned on in the game settings.

**Architecture:** The rules live in `castle-engine`: a padlock is one move that names the card and the way it goes, and the end of a turn is a new phase. `castle-server` carries the setting from the waiting room into the deal and reads it back from the deal. The page draws what it is sent.

**Tech Stack:** Rust 2024, axum, sqlx, ts-rs; React 19, strict TypeScript, Vite+ (`vp`); Playwright; Quill.

**Spec:** `docs/superpowers/specs/2026-12-31-castle-combo-extra-cards-design.md`. It has the rules, the table of the twelve cards and the owner's decision.

## Global Constraints

- `AGENTS.md` and `docs/agent-rules/` apply in full. Work on `dev`, commit by path, no push without the owner's word, no AI attribution.
- **Off by default everywhere:** a frame without the setting means off, and the page starts with it off on every visit.
- `cards()` stays the 78. `extra_cards()` is the twelve, ids 78 to 89. `card(id)` finds both.
- A record written before this change replays unchanged. No migration.
- Names only in `web/src/castle/names.ts`. No name, picture or wording of the printed cards anywhere, comments included.
- Protocol 3.
- `vp` is `node node_modules/vite-plus/bin/vp` from `web/`.

## Review Focus

1. **The last card of the game is placed and a padlock is left.** The player is still asked, and gold from it can go on a purse. Task 2.
2. **The time runs out at the end of a turn.** The turn ends or the padlock is used as a Normal bot would; the player is not marked away for having let it run. Task 4.
3. **A new row while the deck is empty.** The discards, the three cards just thrown away among them, are shuffled and turned up. Task 2.
4. **"Play again", or a restart of the server, in a game with extra cards.** The setting stays. Task 4.
5. **A padlock is used and the connection goes before the answer.** The page says that the move got lost only when the table still waits for it. Task 6.

---

### Task 1: The cards and how they score

**Files:** Modify `server/crates/castle-engine/src/{cards,castle,effects,scoring,count,lib}.rs`; test `src/extra_tests.rs` (new), `card_tests.rs`.

**Interfaces, produces:**
- `extra_cards() -> &'static [CardInfo; 12]`; `card(id)` for both sets
- `CardInfo.padlock: Option<Effect>`
- `Effect::NewRow { keys: u8, per: Option<Tally> }`, `Effect::Beside`
- `Tally::{Prices, DifferentPrices, Padlocks}`
- `Score::{Any { points, tally, area }, NoneOf { points, tally }, AllUp { points }}`
- `Placed.key: bool`; `Placed::new(card, spot, up) -> Placed`, with a key exactly when it is face up and has a padlock
- `Player::all_keys(&self) -> u8`: on the counter and on cards

- [ ] Tests: `the_extra_cards_match_their_design` reads the table of the spec (id, slug, deck, price, shields, Messenger); `each_extra_card_scores` has one hand-made castle for each of the twelve with the sum in a comment, and one where the condition fails; `three_shields_are_neither_one_nor_two`; `a_key_on_a_card_counts_one_point_and_for_every_card_that_counts_keys`; `the_count_names_the_cards_behind_the_new_scores`.
- [ ] See them fail, build, see them pass with the 124 older ones.

### Task 2: Using a padlock

**Files:** Modify `game.rs`, `view.rs`, `sums.rs`, `error.rs`, `stage.rs`, `testing.rs`; test `padlock_tests.rs` (new), `view_tests.rs`.

**Interfaces, produces:**
- `Game::new(seats: u8, extra: bool, rng)`; `Game::extra(&self) -> bool`
- `Intent::Unlock { at: u8, option: u8 }`, `Intent::EndTurn`; `Phase::Padlock`
- `Happening::Unlock { seat: u8, at: u8, beside: Option<u8> }` (a place in the castle), `Happening::EndTurn { seat: u8 }`
- `Rejection::{NoPadlock, PadlockUsed}`, both `ILLEGAL_MOVE`
- `View.extra: bool`, `View.padlocks: Vec<Padlock>`, `Padlock { at: u8, options: Vec<ChoiceOption> }`, `PlacedView.key: bool`
- `ChoiceOption.beside: Option<u8>` (a place in your castle), `ChoiceOption.row: Option<Deck>`

Order of the options: for "use a card beside it" the cards by their place in the castle, each with its ways in the order of a placed card; for a new row Castle, then Village.

- [ ] Tests, one for each rule of the spec: the key lies on the card only face up; the ability costs that key and no other; one a turn, also on the turn the card is placed; before and after a key; the end of a turn waits only when something can be used, and ends by `EndTurn` or by the use; each of the twelve abilities with its gain; a new row turns up three, reshuffles an empty deck, is not offered for a closed row; beside: up, down, left, right, no discount, no second "beside", another padlock without its key, an "or" card, a card that discards, a card that fills purses, no Messenger; a use that brings nothing is not offered; after the ninth card the use still counts and its gold can go on a purse; keys left on cards join before the count.
- [ ] Random games with 90 cards for 2 to 5 seats: they end, no card is there twice, 90 cards are there, `replay` gives the same game, every option leads where its numbers say.
- [ ] Leak tests: `padlocks` is empty for everybody but the seat that may act; a face-down padlock card has `key: false`; two games that differ only in the order of a deck send the same view.
- [ ] A stored record of a game with 78 cards replays (existing fixtures of the crate and one written out by hand).

### Task 3: Bots

**Files:** Modify `bots.rs`; test `bot_tests.rs`.

- [ ] Tests: every level finishes games with 90 cards without a refused move; an unseen card is never sampled from the twelve in a game without them; Normal uses a gold padlock when that pays for a card at least 1 point better, key included; Normal ends the turn when a use would only cost a point; on the last turn every level but a careless Easy takes a use that adds points; Hard beats Normal and Normal beats Easy over the same number of games as today's test.

### Task 4: The server and the setting

**Files:** Modify `docs/castle-protocol.md` first, then `castle-server/src/{wire,room,play,table,socket,clock,hall,samples,export}.rs`; tests beside them; generated `web/src/protocol/generated/castle/`, `fixtures/protocol/castle/`.

**Interfaces, produces:**
- `castle.solo` and `castle.open` take `extra: boolean` (missing: false); `castle.extra { id, extra }` for the host while waiting; `castle.unlock { id, turn, at, option }`; `castle.endTurn { id, turn }`
- `Lobby.extra`, `OpenTable.extra`; in a game `view.extra`

- [ ] Tests: off when the field is missing; only the host changes it, and only while waiting; a solo game and an online game with it deal 90, without it 78; it survives `castle.again` and a restart; the end of a turn has 30 seconds, and a missed one does not lead to "away" for somebody who places their own cards.
- [ ] Export, samples, wire tests.

### Task 5: Pictures

**Files:** Create `web/public/cards/castle/<slug>.webp` for the twelve, in the size and style of the others.

- [ ] Brief as for the 78. Each picture is compared with the owner's photo of the card with the same rules: another person, pose, clothes and thing in hand.

### Task 6: The page

**Files:** Modify `web/src/castle/{names,sentences,cardWords,signs,cards,Home,Waiting,Castle,Table,Foot,moves,own,taking,announce,motion,sounds,countWhy,countSteps,Rules,AllCards,Legend,Explained}.ts(x)`, `web/src/styles/castle*.css`; create `web/src/castle/Padlock.tsx`; tests beside them.

- [ ] The setting: off at first, sent with solo and open, changed by the host, read by everybody else, named on the list of open tables.
- [ ] The card: padlock and ability signs under the picture, three shields, sentences for "Now" (with the padlock) and "At the end" for the twelve; the key on a card in a castle, the open padlock after its use.
- [ ] Using it: from its card in your castle before you take a card; asked at the end of a turn; each way with what it brings, the way back, one button.
- [ ] Every happening told, animated and heard; the count explains the new scores.
- [ ] Rules, legend, card list.

### Task 7: Designs, browser tests, evidence

- [ ] `Castle-*` frames in `design/web.quill` for: the setting on both home cards and in the waiting room, a card with a padlock, using one, the end of a turn, rules.
- [ ] Browser tests: a solo game with the extra cards to its count; two people, the host turns it on; the setting is off on a fresh visit.
- [ ] All gates of `definition-of-done.md`; commit.
