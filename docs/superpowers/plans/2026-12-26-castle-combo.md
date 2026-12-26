# Castle Combo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Castle Combo playable on GameOn, solo against bots or online with 2 to 5 seats, with every possible move showing its points and the reason for them, switched off on the live site until the owner says otherwise.

**Architecture:** A Rust crate `castle-engine` holds the only copy of the rules and works out every number a player sees. A process `castle-server` at `/castle/v1` owns tables, clocks, bots and the stored record. The page draws what it is sent and holds no rules; its card data and message types are generated from Rust.

**Tech Stack:** Rust 2024, axum 0.8, sqlx 0.8 on Postgres 16, ts-rs 12; React 19, strict TypeScript, Vite+ (`vp`), Playwright with Edge.

**Spec:** `docs/superpowers/specs/2026-12-26-castle-combo-design.md` (rules in Appendix A, all 78 cards in Appendix B, screens as `Castle-*` frames in `design/web.quill`). Read it with this plan; the plan does not repeat it.

## Global Constraints

- `AGENTS.md` and `docs/agent-rules/` apply in full. Work on `dev`. No branch, worktree, push or pull request unless the owner asks. Commits start with `ADD:`, `TASK:`, `FIX:`, `BUGFIX:`, `DOCS:` or `CHORE:` and credit no AI.
- **Who builds what.** Claude builds every task, the server included, and ChatGPT makes the character pictures (Task 18). The owner said on 2026-12-26 that there is no Grok here, so where `AGENTS.md` and `docs/agent-rules/` hand server work to Grok, Claude does it and no handover is written. Before the first server task, read `docs/agent-rules/rust-quality.md` and `docs/agent-rules/api-and-migrations.md`; all other rules apply unchanged.
- **Server gate** (from `server/`): `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test --workspace` with `DATABASE_URL` set. It needs Postgres, so Docker Desktop has to be running.
- **Web gate** (from `web/`): `vp check`, `vp test`, `vp build`. On this machine `vp` is `node node_modules/vite-plus/bin/vp`.
- The server decides everything. Never sent to anyone: the order of a deck, and the front of a face-down card.
- Colours only from `web/src/styles/tokens.css`. New token `--purple-bg`: `#f3e5ff` light, `#2b2350` dark. Green buttons, the picked half of a switch and progress bars are `--green` (`#58cc02`), main buttons with a `--green-d` (`#58a700`) edge and dark labels. `--lime` only for points and outlines.
- Both tables are always dark. The shelf and the home follow the theme. Wide layout from 1024 px. Everything works at 360 × 664 without scrolling the table. Targets are at least 44 px. Text contrast is at least 4.5:1.
- The game's name, the Messenger's name and all card names are written in one file, `web/src/castle/names.ts`, and nowhere else in the page. Texts in this plan use today's names; code and tests build them with `cardName()`, `GAME` and `MESSENGER`. Addresses, tables and file names say `castle`, never the working title.
- No art or wording from the published game or its online versions.
- Every task that changes something visible ends by comparing the running page with its frame. If they differ on purpose, the frame in `design/web.quill` changes in the same commit.

## Review Focus

1. **A move is sent twice, or arrives after its turn was played for you.** Nothing happens a second time and nothing counts for the next turn. Pinned in Tasks 3 and 7 (`STALE`) and Task 14 (the button is off while a move is on its way).
2. **You plan ahead and the card you picked is taken by someone else.** The card goes back, one line says who took it, and no old numbers stay on your spots. Pinned in Task 14.
3. **A deck runs dry in a long five-player game.** A row with fewer cards, or a closed row, still draws, still plays, and a key offers only what is possible. Pinned in Tasks 3 and 13.
4. **The same player opens a second tab.** The first says "Playing in another tab" and stays quiet; the two never throw each other out in turns. Pinned in Tasks 7 and 11.
5. **The server restarts while a choice is open.** The same choice comes back with the same options, and nobody loses a turn. Pinned in Task 8.

## Where this plan departs from the approved design

- **Four rows of spots.** The design draws a castle two wide with four columns to choose from. A castle two *high* needs four rows, and those don't fit a phone at full size. While four rows show, castle cards shrink so that the panel keeps its height: from 67 to 50 px wide on a phone, from 50 to 37 px on a small one, with every spot still at least 44 by 44 px to tap (Task 13, with a new frame `Castle-Small-Four-rows`).
- **Switched off.** The app has no "not found" page. With the game off, its addresses lead where every unknown address leads today, Skull King's home (Task 12).
- **Rules page.** The design describes it but has no frame for it. It is drawn before it is built (Task 17).
- **Small gaps filled:** "cheapest castle" means the least gold paid; no award for a value of 0; a shared first place counts as a win; a solo game left for ten minutes is put away and comes back from the record.

---

## Files

| Path | Responsibility | Task |
| --- | --- | --- |
| `docs/castle-protocol.md` | The contract: every message, field and error | 1 |
| `server/crates/castle-engine/src/cards.rs` | The 78 cards as data, and the types that describe them | 2 |
| `…/castle.rs`, `…/effects.rs`, `…/scoring.rs` | A castle's shape and spots; what effects give; points | 2 |
| `…/game.rs`, `…/rng.rs`, `…/error.rs`, `…/stage.rs` | The turn, the steps that replay it, rejections, a game set up by hand | 3 |
| `…/view.rs`, `…/sums.rs`, `…/count.rs` | What a seat is sent, the reason for each number, the finish | 4 |
| `…/bots.rs` | Three skill levels | 5 |
| `server/crates/castle-server/src/wire.rs`, `export.rs`, `bin/export_castle.rs` | Messages, and the generator | 6 |
| `web/src/protocol/generated/castle/`, `fixtures/protocol/castle/` | Generated types, card data, one sample per message | 6 |
| `…/castle-server/src/main.rs`, `door.rs`, `hall.rs`, `table.rs`, `clock.rs` | Start-up; origin, session and rate; who sits where; one task per table; deadlines | 7 |
| `…/castle-server/src/store.rs`, `server/migrations/postgres/007_castle.sql` | The record, resuming | 8 |
| `server/Dockerfile.castle`, `docker-compose*.yml`, `deploy/` | Running it, and the switch | 9 |
| `web/src/castle/names.ts`, `sentences.ts`, `signs.tsx`, `cards.tsx`, `web/src/styles/castle.css` | Names, words, signs, the card | 10 |
| `web/public/cards/castle/` | Small pictures, one per card, and the back | 10, 18 |
| `web/src/castle/wire.ts`, `client.ts`, `transport.ts`, `fake.ts` | The connection, and its stand-in for tests | 11 |
| `web/src/gameon/Games.tsx`, `Landing.tsx`, `GameOn.tsx`, `art.tsx`, `web/src/router/addresses.ts` | Three games instead of two | 12 |
| `web/src/castle/CastlePage.tsx`, `Home.tsx`, `Waiting.tsx` | The game's own page and the waiting room | 12 |
| `web/src/castle/shape.ts`, `Table.tsx`, `Rows.tsx`, `Castle.tsx`, `Rivals.tsx` | The table standing still | 13 |
| `web/src/castle/sums.ts`, `Turn.tsx`, `Choice.tsx`, `CardSheet.tsx`, `RivalSheet.tsx` | Taking a turn | 14 |
| `web/src/castle/motion.ts`, `sounds.ts`, `announce.ts`, `States.tsx` | What moves, sounds, is spoken; connection states | 15 |
| `web/src/castle/Count.tsx`, `Result.tsx`, `countSteps.ts` | The finish | 16 |
| `web/src/castle/Rules.tsx` | Rules and all the cards | 17 |
| `web/e2e/castle.e2e.ts` | Whole games in a real browser | 19 |

Tests sit beside the code: `*_tests.rs` or `mod tests` in Rust, `*.test.ts(x)` in the page.

---

### Task 1: The contract

**Files:**
- Create: `docs/castle-protocol.md`
- Modify: `docs/superpowers/specs/2026-12-26-castle-combo-design.md` (the four points under "Where this plan departs from the approved design")

**Interfaces:**
- Produces: the names below. Every later task uses them exactly. JSON is camelCase; Rust types have the same names in PascalCase.

```ts
type Deck = 'castle' | 'village';
type Level = 'easy' | 'normal' | 'hard';
type KeyUse = 'move' | 'cards';
// A spot is counted from the first card, which lies at 0,0. Rows grow downward. Always −2…2.

interface View {
  you: number; turn: number; turns: number;            // turn counts from 0 over the whole game; turns = 9 × seats
  phase: 'turn' | 'choice' | 'over'; active: number;
  messenger: Deck; rows: { castle: Row; village: Row };
  seats: Seat[];
  keyUses: KeyUse[];                                    // what you may do with a key right now
  choice: { seat: number; card: number; options: Option[] | null } | null;  // options only to that seat
  mine: Mine; happened: Happening[]; count: Count | null;
}
interface Row { cards: number[]; deck: number; discard: number; closed: boolean }
interface Seat { gold: number; keys: number; castleOff: number; villageOff: number; castle: Placed[] }
interface Placed { row: number; col: number; card: number | null; purse: number | null }  // null card: face down
interface Mine {
  points: number; keys: number; cards: { at: number; points: number }[];   // `at` is a place in your castle list
  offers: Offer[];                                      // all cards in both rows, on anyone's turn
  down: Outcome[];                                      // face down is the same for every card
}
interface Offer {
  card: number; price: number; reach: boolean; payable: boolean;
  now: Gain[];                                          // two entries when the card says "or"
  least: number; most: number;                          // the card's own points over your open spots
  loses: { at: number; before: number; after: number }[];  // only losses that hold at every spot
  spots: Outcome[];                                     // empty when not payable
}
interface Gain { gold: number; keys: number; purses: number }
interface Outcome { row: number; col: number; gold: number; keys: number; points: number; adds: number; parts: Part[] }
interface Part { kind: 'card' | 'down' | 'keys' | 'other'; card: number | null; points: number; spent: number | null }
interface Option { gold: number; keys: number; purses: number; points: number; adds: number; discard: number | null; fill: number[] }

type Happening =
  | { t: 'key'; seat: number; use: KeyUse }
  | { t: 'take'; seat: number; deck: Deck; slot: number; up: boolean; card: number | null; row: number; col: number; paid: number }
  | { t: 'gain'; seat: number; gold: number; keys: number; whose: number; from: number[] }
  | { t: 'purse'; seat: number; at: number; gold: number }
  | { t: 'discard'; seat: number | null; deck: Deck; slot: number }
  | { t: 'messenger'; to: Deck }
  | { t: 'fill'; deck: Deck; slot: number; card: number }
  | { t: 'closed'; deck: Deck };

interface Count { order: number[]; castles: CastleCount[]; awards: AwardGiven[] }   // order: last place first
interface CastleCount {
  seat: number; moved: { at: number; gold: number }[];
  cards: { at: number; points: number; counted: { at: number; points: number }[] }[];  // reading order
  keys: number; gold: number; total: number; place: number;
}
interface AwardGiven {
  award: 'strongestRow' | 'bestCard' | 'fullestPurses' | 'mostKeys' | 'cheapest' | 'mostOfOneShield';
  value: number; winners: { seat: number; card: number | null; shield: Shield | null }[];  // one or two
}
interface TableInfo {
  id: string; code: string | null; solo: boolean;
  players: { name: string; bot: boolean; away: boolean }[];
  deadline: { at: number; now: number; lengthMs: number } | null;   // server time, ms
}
interface Lobby { id: string; code: string; host: string; seats: number; open: boolean; level: Level;
  members: { user: string; name: string; ready: boolean; bot: boolean }[] }
interface OpenTable { id: string; hostName: string; seats: number; seated: number }
interface Home { record: { games: number; wins: number; best: number } | null;
  running: { solo: boolean; turn: number; bots: number; people: number } | null }   // turn: yours, 1…9
```

From the page, each with `id: number`:

| `t` | Fields | Who |
| --- | --- | --- |
| `hello` | `protocol: 1` | first frame; answered by `castle.home`, and by `castle.lobby` or `castle.view` when seated |
| `castle.solo` | `bots` 1–4, `level` | not seated; the game starts at once |
| `castle.open` | `seats` 2–5, `open` | not seated |
| `castle.join` | `code` | not seated |
| `castle.tables` | | anyone |
| `castle.joinOpen` | `table` | not seated |
| `castle.leave` | | a member. Waiting: gives up the seat. Solo: ends the game without a result. Online game: a Normal bot takes the seat to the end. Over: leaves the table |
| `castle.ready` | `ready` | a member, waiting |
| `castle.start`, `castle.addBot`, `castle.removeBot` (`index`), `castle.bots` (`level`) | | the host, waiting |
| `castle.again` | | a member, when it is over; everyone still there goes back to the waiting room |
| `castle.back` | | an away seat: "I'm back" |
| `castle.key` | `turn`, `use` | the active seat |
| `castle.take` | `turn`, `card`, `row`, `col`, `up` | the active seat |
| `castle.choose` | `turn`, `option` (its place in `options`) | the seat with the open choice |

From the server: `ok {re}`, `err {re, code, message}`, `castle.home {home}`, `castle.lobby {lobby | null}`, `castle.tables {tables}`, `castle.view {view, table}`, `castle.superseded`. Error codes: `PROTOCOL_UNSUPPORTED`, `UNAUTHENTICATED`, `FORBIDDEN`, `RATE_LIMITED`, `VALIDATION`, `ALREADY_SEATED`, `NOT_FOUND`, `LOBBY_FULL`, `NOT_SEATED`, `GAME_RUNNING`, `NOT_HOST`, `NOT_READY`, `NOT_STARTED`, `NOT_YOUR_TURN`, `STALE`, `ILLEGAL_MOVE`, `INTERNAL`. No message carries a seat or a user id from the page.

- [ ] **Step 1: Write `docs/castle-protocol.md`** in the style of `docs/ocho-protocol.md`: the two tables and the types above with one line of meaning per field, the clock (60 s a turn, 30 s a choice, 1.5 s for an away seat, bots 0.8 to 1.5 s, two missed deadlines in a row mark a seat away, none in solo), what is never sent, and the switch: `CASTLE_ENABLED=1` turns the game on, anything else leaves only `/castle/v1/health` answering.
- [ ] **Step 2: Read it against the design's "Server and messages".** Every bullet there names a field or message here. Expected: no bullet left over. Correct the design in the places listed in this plan under "Where this plan departs from the approved design".
- [ ] **Step 3: Commit the approved design, this plan, the contract and the art** (four paths: `docs/superpowers/`, `docs/castle-protocol.md`, `design/web.quill`, `design/card-art/castle-combo/`). Message: `DOCS: Add the approved Castle Combo design, its screens, card art, build plan and message contract`.

### Task 2: The cards, a castle, effects and points

**Files:**
- Create: `server/crates/castle-engine/{Cargo.toml,src/lib.rs,src/cards.rs,src/castle.rs,src/effects.rs,src/scoring.rs,src/card_tests.rs}`
- Modify: `server/Cargo.toml` (member), `server/Cargo.lock`, and the lists of crates (their `Cargo.toml` and stand-in sources) in `server/Dockerfile`, `Dockerfile.skt`, `Dockerfile.ocho`

**Interfaces:**
- Produces, all `Serialize + TS` in camelCase, enums tagged with `kind`:

```rust
pub struct CardId(pub u8);            // 0–38 Castle, 39–77 Village, in the order of Appendix B
pub enum Deck { Castle, Village }
pub enum Shield { Nobility, Faith, Scholarship, Military, Crafts, Peasantry }
pub struct CardInfo { pub id: CardId, pub slug: &'static str, pub deck: Deck, pub cost: u8,
    pub shields: &'static [Shield], pub messenger: bool,
    pub effects: &'static [Effect], pub either: bool,   // either: "or", one of the two
    pub score: Score, pub purse: Option<u8> }
pub enum Unit { Gold, Keys }
pub enum Effect {
    Gain { unit: Unit, amount: u8, per: Option<Tally>, neighbour: bool },
    Everyone { unit: Unit, amount: u8 }, Opponents { unit: Unit, amount: u8 },
    Purses { gold: u8 }, FillTwo,
    Discard { from: Deck, unit: Unit },
    Discount { castle: bool, village: bool } }
pub enum Tally { Shields { of: &'static [Shield] }, Types, MissingTypes, Cards { deck: Deck }, Placed, Empty,
    OneShield, TwoShields, Cost { is: u8 }, CostFrom { least: u8 }, PurseCards, DiscountCards }
pub enum Area { Castle, Row, Column, Cross }
pub enum Place { TopRow, MiddleRow, BottomRow, LeftColumn, MiddleColumn, RightColumn, Corner, EdgeMiddle }
pub enum Score {
    Per { points: u8, tally: Tally, area: Area },
    Set { points: u8, of: &'static [Shield] }, Pair { points: u8 },     // Pair: one Castle and one Village card
    Three { points: u8, village: bool },                                // three identical shields, or three Village cards
    At { points: u8, place: Place }, Without { points: u8, shield: Shield }, FaceDown { points: u8 },
    Keys { points: u8 }, Purse, AllPurses }

pub fn cards() -> &'static [CardInfo; 78];
pub fn card(id: CardId) -> Option<&'static CardInfo>;
pub struct Spot { pub row: i8, pub col: i8 }
pub struct Placed { pub spot: Spot, pub card: CardId, pub up: bool, pub purse: u8 }
pub struct Castle(/* Vec<Placed> */);
impl Castle { pub fn open_spots(&self) -> Vec<Spot>; pub fn cards(&self) -> &[Placed]; }
pub struct Player { pub gold: u8, pub keys: u8, pub castle: Castle, pub paid: u16 }  // paid: all gold paid for cards
pub struct Gain { pub gold: u8, pub keys: u8, pub purses: u8 }
pub struct Points { pub cards: Vec<i32>, pub keys: i32, pub total: i32 }             // by place in the castle list
pub fn points_so_far(player: &Player) -> Points;      // counts loose gold into purses; settled places only
pub fn price(player: &Player, card: &CardInfo) -> u8;
pub fn gains(card: &CardInfo, players: &[Player], seat: usize) -> Vec<Gain>;         // after the card is placed
```

  Slugs are lower case with hyphens and shorten nothing: `queen-mother`, `her-majesty-the-queen`, `spice-merchant`, `stonemason`.

- [ ] **Step 1: Write the data test.** `cards_match_the_design` reads Appendix B from `docs/superpowers/specs/2026-12-26-castle-combo-design.md` and compares id order, name against slug, cost, shields and ⇄ for all 78 rows, and "Purse N" against `purse`. It asserts 39 and 39.
- [ ] **Step 2: Write the shape tests.**

```rust
#[test] fn the_first_card_has_one_spot()   // open_spots of an empty castle == [(0,0)]
#[test] fn one_card_offers_four_spots()    // (−1,0) (1,0) (0,−1) (0,1)
#[test] fn two_beside_each_other_offer_six_spots()       // (0,0),(0,1): (0,−1) (0,2) and both above, both below
#[test] fn a_row_of_three_grows_no_wider() // (0,−1),(0,0),(0,1): no spot has col −2 or 2
#[test] fn no_castle_has_more_than_eight_open_spots()    // walk every reachable shape; the most is exactly 8
```

- [ ] **Step 3: Write the two card tables** in `card_tests.rs`: `EFFECTS` and `SCORES`, one row or more per card. A row holds a castle written out by hand, neighbours where the card needs them, and the expected gold, keys, purse gold or points **worked out from Appendix B on paper**, never copied from a run. A test asserts that each table names all 78 cards. These need a second row:
  - every `At` card: once settled in place, once with the castle not yet three high or wide, which gives 0;
  - every `Without` and `FaceDown` card: once with and once without what it asks about;
  - every "neighbour" card: left and right differ, and the larger one counts;
  - Judge, Glassblower, Officer, Doctor, Mercenary, Her Majesty the Queen: one complete set and one half;
  - General and Brigand: five of a kind count once;
  - cross cards: the card itself counts once;
  - purse cards: a purse with 1 free place takes 1 of 2 gold.
- [ ] **Step 4: Write the shared rules.** `face_down_cards_count_for_nothing_but_the_carpenter`, `a_card_does_not_discount_itself`, `a_price_never_goes_below_zero`, `discounts_add_up` (three cards with −1 make a 4 cost 1), `loose_gold_counts_into_purses_up_to_the_limit`, `conditions_read_the_printed_price`.
- [ ] **Step 5: Run** `cargo test -p castle-engine`. Expected: FAIL, nothing exists yet.
- [ ] **Step 6: Write the data and the functions above** until it passes. No card is handled by its id: everything goes through `Effect` and `Score`. Run the server gate. Expected: PASS, clippy silent.
- [ ] **Step 7: Commit** `ADD: Castle Combo's 78 cards with their effects and scoring`.

### Task 3: The turn, and replaying it

**Files:**
- Create: `server/crates/castle-engine/src/{game.rs,rng.rs,error.rs,stage.rs,game_tests.rs}`
- Modify: `server/crates/castle-engine/src/lib.rs`

**Interfaces:**
- Consumes: Task 2.
- Produces:

```rust
pub trait Rng { fn next_u32(&mut self) -> u32; }
pub enum KeyUse { Move, Cards }
pub enum Intent { Key { kind: KeyUse }, Take { card: CardId, spot: Spot, up: bool }, Choose { option: u8 } }
pub enum Step { Deal { seats: u8, first: u8, castle: Vec<CardId>, village: Vec<CardId> },
    Shuffled { deck: Deck, cards: Vec<CardId> }, Move { seat: u8, intent: Intent } }     // Serialize + Deserialize
pub enum Phase { Turn, Choice, Over }
pub enum Happening { /* the eight kinds of Task 1, tagged with `t` */ }
pub struct Applied { pub happened: Vec<Happening>, pub steps: Vec<Step> }
pub enum Rejection { NotYourTurn, NotNow, NotInReach, CannotPay, BadSpot, NoKey, KeyUsed, BadOption }
impl Rejection { pub fn code(self) -> &'static str; pub fn message(self) -> &'static str; }
pub struct Game(/* not Serialize */);
impl Game {
    pub fn new(seats: u8, rng: &mut impl Rng) -> Result<(Self, Step), CreateError>;       // 2 to 5
    pub fn apply(&mut self, seat: u8, intent: Intent, rng: &mut impl Rng) -> Result<Applied, StepError>;
    pub fn replay(steps: &[Step]) -> Result<Self, ReplayError>;
    pub fn turn(&self) -> u16; pub fn active(&self) -> u8; pub fn phase(&self) -> Phase;
}
pub mod stage { pub struct Setup { /* players, both rows, messenger, active, turn */ }
    pub fn game(setup: Setup) -> Result<Game, CreateError>; }   // for tests and samples; the server never calls it
```

  `NotYourTurn` has the code `NOT_YOUR_TURN`; every other rejection is `ILLEGAL_MOVE` with its own message: `NotInReach` "That card is no longer in reach.", `CannotPay` "You don't have enough gold for that.", `BadSpot` "That card can't go there.", `NoKey` "You have no key left.", `KeyUsed` "You have used your key this turn.", `NotNow` "That isn't possible right now.", `BadOption` "Choose one of the options."

- [ ] **Step 1: Write the turn tests** in `game_tests.rs`, each on a `stage` game:

```rust
a_key_moves_the_messenger_or_brings_three_new_cards_once_a_turn   // second key: KeyUsed; no key: NoKey
a_key_after_taking_a_card_is_refused
only_the_messengers_row_is_in_reach                                // NotInReach from the other row
face_down_is_always_allowed_and_gives_six_gold_and_two_keys        // with 0 gold; and the Messenger stays
a_card_with_the_sign_moves_the_messenger_only_face_up
both_rows_are_full_again_before_the_next_player
the_effect_comes_before_the_messenger_and_the_new_cards            // Gravedigger picks from the row as it lay
a_choice_waits_and_nobody_else_can_act                             // phase Choice; others: NotYourTurn
the_steward_asks_only_when_more_than_two_purses_have_room
an_or_card_asks_even_when_one_side_gives_nothing
everyone_plays_nine_turns_and_then_it_is_over                      // turns == 9 × seats; further moves: NotNow
a_refused_move_changes_nothing                                     // steps empty, replay state identical
```

- [ ] **Step 2: Write the empty-deck tests.** `an_empty_deck_is_refilled_from_its_discards` (one `Step::Shuffled`), `a_row_that_cannot_be_filled_closes` (row closed, Messenger at the other one, `Happening::Closed`, `KeyUse::Move` refused with `NotNow`), `a_five_player_game_with_every_key_spent_on_new_cards_finishes` (500 random games, no error).
- [ ] **Step 3: Write the sample game test** `the_sample_game_scores_81`: the table under "Done when" in the design. The design counts rows and columns from 1 in the finished castle; from the first card the spots are Farmer 0,0 · Princess −1,0 · Vicar −2,0 · Monk 0,−1 · Philosopher −2,1 · Jester −1,1 · Professor −2,−1 · Shepherd 0,1 · Queen Mother −1,−1. Assert gold and keys after each turn, 23 points after turn 3, 31 after turn 4, every card's final points, and 81.
- [ ] **Step 4: Write** `replaying_the_steps_gives_the_same_game`: 200 random games, 2 to 5 seats; after each move `Game::replay` of the steps so far equals the running game (compare through a test-only `PartialEq`).
- [ ] **Step 5: Run** `cargo test -p castle-engine game_tests`. Expected: FAIL.
- [ ] **Step 6: Implement** until it passes, then the server gate. Shuffling is Fisher–Yates on `Rng` with rejection sampling, as `ocho-engine/src/rng.rs` does it.
- [ ] **Step 7: Commit** `ADD: Castle Combo's turns, choices, refills and exact replay`.

### Task 4: What each player is sent

**Files:**
- Create: `server/crates/castle-engine/src/{view.rs,sums.rs,count.rs,view_tests.rs,count_tests.rs}`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- Produces: `impl Game { pub fn view(&self, seat: u8, happened: &[Happening]) -> Option<View>; }` and the types `View`, `Row`, `Seat`, `Mine`, `Offer`, `Outcome`, `Part`, `Choice`, `ChoiceOption` (called `Option` in TypeScript), `Count`, `CastleCount`, `AwardGiven`, `Award` exactly as in Task 1, all `Serialize + Deserialize + TS`.

- [ ] **Step 1: Write the number tests** on the sample game before turn 4 (Vicar, Princess, Farmer placed; 9 gold, 3 keys; Village row Philosopher, Woodcutter, Monk with the Messenger; Castle row Knight, Jester, Banker):

```rust
// 23 points so far. What the Monk adds, by spot:
[((-2,-1), 4), ((-2,1), 4), ((-1,-1), 4), ((-1,1), 4), ((0,-1), 8), ((0,1), 8)]
// parts at (0,-1): [Card(Monk) 6, Keys 2], and `points` 31, gold 5, keys 5
// offer: price 4, now [Gain { gold: 0, keys: 2, purses: 0 }], least 2, most 6, loses []
// Castle row prices with the Princess's discount: Knight 4, Jester 2, Banker 6
// face down: gold 15, keys 5, points 25
```

  And after turn 4: the Philosopher adds 6 at every spot, parts `[Card 10, Other(Vicar) −4 spent 2]`, `loses == [Vicar 10 → 6]`.
- [ ] **Step 2: Write** `an_offer_is_what_really_happens`: in 300 random games, for each seat on its turn, each payable offer and each spot, play it on a replayed copy, taking the best option when a choice opens. Gold, keys and points equal the `Outcome`; `adds` equals the sum of `parts`. The same for `down`.
- [ ] **Step 3: Write** `a_card_that_asks_shows_its_best_option`: the Banker on the sample castle before turn 4 with one key spent on moving the Messenger. Before the choice 21 points, options `[purses 2 → 27 points, keys 3 → 24 points]`, and the offer's number is the one of 27.
- [ ] **Step 4: Write the leak tests.** For every seat's view in 300 random games, collect all card numbers in the JSON. They are a subset of both rows, all face-up cards, and cards named by this step's `happened`. No view differs when the unseen part of a deck is put in another order, or when the front of a face-down card is swapped for a card still in a deck. `choice.options` is `null` for every seat but the one that chooses. No rival's points appear before `count`.
- [ ] **Step 5: Write the count tests:** the sample game's `cards` in reading order `6, 10, 10, 4, 12, 8, 8, 7, 12`, keys 4, total 81; the Jester's `counted` is four shields' worth, 8 in all; `moved` fills purses up to their limit and no further; `order` runs from last to first; ties go to more gold outside purses, then share a place; awards come in the design's order, skip a winner who already has one, are not given for a tie of three, and not for a value of 0. "Cheapest castle" is the least gold paid.
- [ ] **Step 6: Run** `cargo test -p castle-engine`. Expected: the new tests FAIL.
- [ ] **Step 7: Implement.** An outcome is worked out by placing the card on a copy of the player's castle and calling the same functions a real move uses. A `Part` for another card carries `spent` when its change comes from gold leaving or reaching the counter. After the last turn `offers` and `down` are empty. Server gate: PASS. One view for five players takes under 5 ms in a release build (`cargo test --release view_speed -- --nocapture` prints it).
- [ ] **Step 8: Commit** `ADD: Every number a Castle Combo player sees, with its reason and the final count`.

### Task 5: Bots

**Files:**
- Create: `server/crates/castle-engine/src/{bots.rs,bot_tests.rs}`

**Interfaces:**
- Produces: `pub enum BotLevel { Easy, Normal, Hard }` and `pub fn choose(view: &View, level: BotLevel, rng: &mut impl Rng) -> Result<Intent, StepError>`. A bot is given a `View` and nothing else.

- [ ] **Step 1: Write the tests.** `a_bot_never_makes_an_illegal_move` (1,000 games, all levels, 2 to 5 seats, closed rows included). `normal_takes_the_most_points` (sample game before turn 4: the Philosopher, which adds 10 at every spot; the Monk's best is 8). `normal_pays_a_key_when_the_other_row_is_worth_more_than_the_key`. `hard_denies` (a stage where two moves add the same and one leaves the next player a card worth 10: Hard plays the other). `levels_are_in_order`: over 400 four-seat games with seats rotated, Normal averages at least 8 points more than Easy, and Hard at least as much as Normal.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** Normal: the largest `adds`, then the lower price, then the lower card number, then row and column; a key moves the Messenger when the best card there adds at least 2 more. Easy: like Normal, but one time in three any payable card at any spot, and it never spends a key. Hard: `adds` minus half of what the best card left in reach would add for the next seat, worked out from the open castles in the view.
- [ ] **Step 4: Run the server gate and commit** `ADD: Three bot levels for Castle Combo`.

### Task 6: Messages, generated types and samples

**Files:**
- Create: `server/crates/castle-server/{Cargo.toml,src/lib.rs,src/wire.rs,src/export.rs,src/bin/export_castle.rs,src/wire_tests.rs}`, `web/src/protocol/generated/castle/*.ts`, `fixtures/protocol/castle/*.json`
- Modify: `server/Cargo.toml`, `server/Cargo.lock`, the crate lists in the three Dockerfiles, `server/crates/skt-protocol/src/{rest.rs,samples.rs}`, `server/crates/skt-server/src/world.rs`, `docs/protocol.md` (`GET /config`), `web/src/protocol/generated/ServerConfig.ts`, the config sample in `fixtures/protocol/`

**Interfaces:**
- Produces: `enum ClientFrame` and `enum ServerFrame`, tagged with `t`, names as in Task 1; `cargo run -p castle-server --bin export-castle` writes both folders. The generated folder has one file per type, an `index.ts`, and `cards.ts` with `export const CARDS: readonly CardInfo[]`.
- Produces: `ServerConfig.castle: Option<bool>`, left out when absent, `castle?: boolean` in TypeScript. `skt-server` sets it from `CASTLE_ENABLED == "1"`.
- Produces samples, made from real games: one per message, and the views `view-first`, `view-turn-4` (sample game, your turn, 23 points), `view-turn-5` (after the Monk), `view-planning` (turn 4 with someone else active), `view-choice-banker`, `view-choice-steward`, `view-choice-gravedigger`, `view-closed-row`, `view-five`, `view-over` (81 points, four castles). Player names in samples: Niklas as you, then Calico, Morgan, Anne, Flint.

- [ ] **Step 1: Write the tests:** every sample parses back to the same value; the generator's output equals what is on disk (`the_contract_regenerates_clean`); an unknown `t`, an unknown field value and `protocol: 2` are refused with `VALIDATION` and `PROTOCOL_UNSUPPORTED`; `skt-protocol`'s own "regenerates clean" test still passes beside the new folders.
- [ ] **Step 2: Run them, expect FAIL. Implement. Run the generator twice;** the second run changes nothing (`git status --short` is the same).
- [ ] **Step 3: Run the server gate, and the web gate to prove the page is not affected.** Expected: both PASS.
- [ ] **Step 4: Commit** `ADD: Castle Combo's messages with generated types, card data and samples`.

### Task 7: Tables, sockets and the clock

**Files:**
- Create: `server/crates/castle-server/src/{main.rs,door.rs,hall.rs,table.rs,clock.rs,table_tests.rs,socket_tests.rs}`

**Interfaces:**
- Consumes: Tasks 3 to 6.
- Produces: routes `GET /castle/v1/health` and `GET /castle/v1/ws`; environment `CASTLE_HOST` (127.0.0.1), `CASTLE_PORT` (8093), `CASTLE_ENABLED`, `DATABASE_URL`, `SKT_PUBLIC_ORIGIN`, and for tests `CASTLE_FAST=1`, which divides every wait by 20. `pub struct Waits { pub turn: Duration, pub choice: Duration, pub away: Duration, pub bot: (Duration, Duration), pub empty: Duration }`.

- [ ] **Step 1: Write the socket tests** with real sockets (`tokio-tungstenite`, as in `skt-server/src/phase1_tests.rs`), each against a fresh database:

```rust
solo_starts_at_once_with_the_chosen_bots
five_people_open_join_ready_start_and_play_a_whole_game
an_open_table_is_listed_until_it_starts_and_a_private_one_never
a_full_table_and_a_missing_table_have_their_own_answers      // LOBBY_FULL "That table is full.", NOT_FOUND "That table is gone."
one_seat_at_a_time                                           // ALREADY_SEATED while a game runs
moves_out_of_turn_out_of_date_and_illegal_change_nothing     // NOT_YOUR_TURN, STALE, ILLEGAL_MOVE; other seats get no frame
the_same_take_sent_twice_places_one_card
a_second_tab_replaces_the_first                              // first gets castle.superseded and is closed; it is not closed again
a_dropped_player_comes_back_to_the_same_castle
giving_up_an_online_seat_puts_a_bot_there                    // game goes on; the player can open another table
play_again_keeps_the_people                                  // everyone left is in one waiting room, not ready
a_foreign_page_cannot_connect                                // Origin https://evil.example: 403
switched_off_only_health_answers                             // CASTLE_ENABLED unset: ws is 404
forty_frames_a_second_are_answered_with_rate_limited         // 30 frames in 10 s allowed, 4 KB each at most
```

- [ ] **Step 2: Write the clock tests** with tokio's paused time: a missed turn plays a Normal bot's move; so does a missed choice, after 30 s; using a key doesn't restart the 60 s; two misses in a row set `away`; an away seat plays after 1.5 s; `castle.back` or any accepted move ends it; solo has no deadline; an online game with nobody connected for ten minutes ends without a result.
- [ ] **Step 3: Run them.** Expected: FAIL.
- [ ] **Step 4: Implement.** One tokio task owns one table and is reached by messages; `hall.rs` knows which account sits where and holds no game state. The session check is Ocho's (SHA-256 of `skt_session` against `sessions`); the origin check follows `skt-server/src/origin.rs`, with its test cases copied. Randomness is `rand::rngs::StdRng::from_os_rng()`, one per game. Names go out as they are stored; the page escapes them.
- [ ] **Step 5: Run the server gate and commit** `ADD: Castle Combo's server with tables, bots, reconnecting and a clock`.

### Task 8: The record

**Files:**
- Create: `server/migrations/postgres/007_castle.sql`, `server/crates/castle-server/src/{store.rs,store_tests.rs}`
- Modify: `hall.rs`, `table.rs`, `main.rs`

**Interfaces:**
- Produces: tables `castle_games` (id, code, solo, open, started_at, ended_at, outcome `running`/`finished`/`ended`, seats as JSON: user, name, bot, level, away, missed turns, gave up), `castle_log` (game, seq, body as a JSON `Step`), `castle_results` (game, seat, user, total, place, gold, counted). `pub async fn home(&self, user: &UserId) -> Result<Home, StoreError>`.

- [ ] **Step 1: Write the tests** with `#[sqlx::test(migrations = "../../migrations/postgres")]`:

```rust
a_finished_game_can_be_replayed_from_the_record                 // log → Game::replay → same Count
the_result_is_written_once_and_whole                            // one transaction; a second write changes nothing
a_running_game_survives_a_restart                               // new process state; same view for every seat
a_restart_during_a_choice_brings_the_same_options_back          // and the 30 s start again
five_missed_turns_leave_no_result_and_four_do                   // counted = false, not in `home`
giving_up_leaves_no_result
a_solo_game_replaced_by_a_new_one_leaves_no_result
the_record_counts_games_wins_and_the_best_castle                // a shared first place is a win; null before the first game
a_failed_write_refuses_the_move_and_keeps_the_table             // INTERNAL; nobody is sent the new view
```

- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Implement.** A move is stored before its view is sent. A solo game with nobody connected for ten minutes leaves memory and is rebuilt from its log when its player says hello. The process applies the shared migrations at start, as `skt-game` does.
- [ ] **Step 4: Run the server gate and commit** `ADD: Castle Combo's games are stored, resumed after a restart and counted on the record`.

### Task 9: Running it, and the switch

**Files:**
- Create: `server/Dockerfile.castle`
- Modify: `docker-compose.yml`, `docker-compose.local.yml`, `.env.example`, `deploy.sh` (only where it lists containers), `deploy/web/Dockerfile`, `deploy/nginx/nginx.conf.template`, `deploy/nginx/nginx-tls.conf.template`, `README.md`

**Interfaces:**
- Produces: the service `castle` (container `gameon-castle`, port 8093), and one setting in `.env`, `CASTLE_ENABLED`, empty by default, passed to `api`, `castle` and `web`.

- [ ] **Step 1: Add the service** in the shape of `ocho`, with `migrations` copied into the image as `Dockerfile.skt` does.
- [ ] **Step 2: Add `location /castle/`** to both templates. It answers 404 unless `CASTLE_ENABLED` is `1`, and otherwise passes the socket on as `/ocho/` does.
- [ ] **Step 3: Check it switched off.** `docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build`, then `curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8081/castle/v1/health` prints `404` and `curl -s http://127.0.0.1:8081/api/v1/config` has no `"castle":true`.
- [ ] **Step 4: Check it switched on.** With `CASTLE_ENABLED=1` in `.env` and the containers recreated, the same two print `200` and `"castle":true`. Set it back to empty afterwards. Never use `down -v` or `deploy.sh --reset`.
- [ ] **Step 5: Commit** `ADD: Castle Combo's container and proxy, off until CASTLE_ENABLED is 1`.

### Task 10: The card on the page

**Files:**
- Create: `web/src/castle/{names.ts,sentences.ts,signs.tsx,cards.tsx}`, `web/src/styles/castle.css`, `web/public/cards/castle/*.jpg`
- Modify: `web/src/styles/tokens.css`, `web/src/main.tsx`, `web/vite.config.ts` (precache), `web/src/styles/classes.test.ts`, `design/card-art/castle-combo/tools/plates.py`
- Test: `sentences.test.ts`, `cards.test.tsx`, `names.test.ts`

**Interfaces:**
- Consumes: `CARDS`, `CardInfo`, `Gain` from `protocol/generated/castle`.
- Produces:

```ts
// names.ts
export const GAME = { name: 'Castle Combo', first: 'Castle', second: 'Combo', line: 'Build a castle in nine cards' };
export const MESSENGER = 'Messenger';
export const cardName = (id: number): string;
// sentences.ts
export function nowSentence(card: CardInfo): string;
export function endSentence(card: CardInfo): string;
export function gainWords(gains: Gain[]): string;           // "2 keys", "3 gold or 2 keys", "2 gold on purses"
export function spokenCard(card: CardInfo, price: number): string;
// cards.tsx
export function CardFront(p: { card: CardInfo; width: number; price?: number; payable?: boolean; picked?: boolean; dim?: boolean });
export function CastleCard(p: { card: CardInfo; width: number; points: number; purse: number | null; falls?: { before: number; after: number } });
export function CardBack(p: { width: number });
export function SmallCastle(p: { castle: Placed[]; width: number });
```

- [ ] **Step 1: Write the sentence tests** with the approved wording, then a row for each kind of `Effect` and `Score`:

```ts
expect(nowSentence(monk)).toBe('1 key for each Faith shield in your castle.');
expect(endSentence(monk)).toBe('2 points for each Peasantry shield in its row and its column.');
expect(nowSentence(philosopher)).toBe('Castle cards cost you 1 gold less from now on.');
expect(endSentence(philosopher)).toBe('10 points if you have no Military shield.');
expect(nowSentence(vicar)).toBe('1 gold for each Village card in your castle.');
expect(endSentence(vicar)).toBe('Its purse holds up to 5 gold. Each gold on it is worth 2 points.');
expect(nowSentence(banker)).toBe('2 gold on each of your purses, or 3 keys.');
expect(nowSentence(gravedigger)).toBe('Discard a card from the Village row and gain its price in gold.');
expect(nowSentence(barbarian)).toBe('1 gold for each Scholarship shield of one neighbour, or 2 keys.');
expect(endSentence(judge)).toBe('3 points for each pair of one Castle and one Village card.');
expect(spokenCard(monk, 4)).toBe(`${cardName(monk.id)}, Village card, costs 4 gold, Faith and Peasantry shields, moves the ${MESSENGER}. ` +
  'Now: 1 key for each Faith shield in your castle. At the end: 2 points for each Peasantry shield in its row and its column.');
```

  Plus: all 78 cards give two sentences, none empty, none with `undefined`, none equal to another card's pair unless the data is equal.
- [ ] **Step 2: Write the name test.** It searches the sources, as `classes.test.ts` does: `GAME.name` stands in no other file under `web/src`, and in `web/src/castle` no string or JSX text outside `names.ts` holds `MESSENGER` or a card name as a whole word. All 78 cards have a name.
- [ ] **Step 3: Write the card tests** (jsdom): a two-effect card has two effect lines; an unaffordable price has the class for the red coin; the "−1" shows only when `price < cost`; below 130 px there is no ribbon; `CardBack` and a face-down `SmallCastle` square never contain a card number; a picture that fails to load leaves the deck colour, price, shields and both lines.
- [ ] **Step 4: Run** `vp test src/castle`. Expected: FAIL.
- [ ] **Step 5: Build the pictures.** Give the 28 figure files the slugs of Task 2 (`queen` → `queen-mother`, `spice` → `spice-merchant`, `mason` → `stonemason`), let `plates.py` take the deck from a slug list instead of guessing, run it into a scratch folder, and copy the 520 px pictures, `back.jpg`, `messenger-head.jpg` and the wall into `web/public/cards/castle/`. Not under `/castle/`: that address belongs to the game's server.
- [ ] **Step 6: Implement**, drawing signs as inline SVG after `Castle-Cards`. Leave `/cards/castle/` out of the precache list in `vite.config.ts`, so that opening GameOn doesn't download 9 MB.
- [ ] **Step 7: Run the web gate**, then check that the built `dist/sw.js` has no `/cards/castle/`. Compare all 27 fronts with `Castle-Deck` and the states with `Castle-Cards` in the browser.
- [ ] **Step 8: Commit** `ADD: Castle Combo's playing cards, signs and card texts on the page`.

### Task 11: The connection

**Files:**
- Create: `web/src/castle/{wire.ts,transport.ts,client.ts,fake.ts}`
- Modify: `web/vite.config.ts` (proxy `/castle/`, `SKT_CASTLE_TARGET`, default `http://127.0.0.1:8093`), `web/src/sw.ts` (leave `/castle/` alone, like `/ocho/`), `web/src/App.tsx` (one `CastleClient`, prop `castleSocket` for tests)
- Test: `wire.test.ts`, `client.test.ts`

**Interfaces:**
- Produces:

```ts
export type CastleLink = 'idle' | 'connecting' | 'online' | 'offline' | 'superseded' | 'unsupported';
export interface CastleState { link: CastleLink; home: Home | null; lobby: Lobby | null; view: View | null; table: TableInfo | null; tables: OpenTable[] | null }
export type CastleResult = { ok: true } | { ok: false; code: string; message: string };
export class CastleClient { constructor(transport: Transport); subscribe; getState; open(): void; close(): void; retry(): void; forget(): void; send(intent: Intent): Promise<CastleResult> }
export function parseFrame(data: unknown): ServerFrame | null;
export function fakeCastle(): FakeCastle;                    // push, ok, err, drop, sent, opened: as fakeOcho
export function sample(name: string): { view: View; table: TableInfo };   // fixtures/protocol/castle
```

- [ ] **Step 1: Write the tests.** Every file in `fixtures/protocol/castle/` that the server can send parses to itself; unknown `t` and non-JSON give `null`. The client: says `hello` with `protocol: 1` first; settles each `send` once; answers `OFFLINE` without a socket; waits 500 ms, then doubles up to 15 s; **after `castle.superseded` it does not reconnect until `retry()`**; after `PROTOCOL_UNSUPPORTED` it never does; `forget()` keeps `home`.
- [ ] **Step 2: Run, expect FAIL. Implement** with the same public methods as `OchoClient`. The wire types come from the generated folder; only the tag is checked, as `src/net/messages.ts` does.
- [ ] **Step 3: Web gate, then commit** `ADD: The page's connection to Castle Combo's server`.

### Task 12: Three games on the shelf, the home and the waiting room

**Files:**
- Create: `web/src/castle/{CastlePage.tsx,Home.tsx,Waiting.tsx}`
- Modify: `web/src/router/addresses.ts`, `web/src/gameon/{Landing.tsx,Games.tsx,GameOn.tsx,art.tsx,catalog.ts,Resume.tsx}`, `web/src/net/mock/server.ts` (config with `castle: true`), `web/src/styles/{gameon.css,castle.css}`
- Test: `addresses.test.ts`, `GameOn.test.tsx`, `web/src/castle/Home.test.tsx`

**Interfaces:**
- Consumes: Tasks 10 and 11.
- Produces: `AT.castle = '/games/castle'`, `AT.castleTable = '/games/castle/table'`, `AT.castleRules = '/games/castle/cards'` with pages `castle`, `castleTable`, `castleRules`. `Door` gains `game: 'sk' | 'ocho' | 'castle'`, `rules: string`, `players: string`, `tone: string` and `shown(shelf: Shelf): boolean`; `export function doors(config: ServerConfig | null): Door[]` leaves Castle out unless `config.castle === true`. `export function CastleFan()` in `art.tsx` draws the fan of three. `Landing` takes `onInvite(game: 'ocho' | 'castle', code: string)` in place of `onOchoInvite`.

- [ ] **Step 1: Write the shelf tests.** With `castle: true`: three live games on Games and on the landing in the order Skull King, Ocho, Castle; a third filter over the open games; a third choice beside "Have a table code?", and the code goes to Castle's home. With `castle` missing or false: exactly today's two everywhere, no socket to `/castle/` is opened, and Castle's three addresses lead where an unknown address leads. While the config is loading, a Castle address shows its shapes, not another page. An open Castle table is listed as "Calico’s table", "Castle Combo", "2 of 5 seats" (the name from `names.ts`). Castle's server failing leaves the other games' tables listed.
- [ ] **Step 2: Write the home tests.** Solo opens to 1–4 bots with 3 chosen and Easy/Normal/Hard with Normal chosen, and sends `castle.solo`. Online opens to the seats (2–5), "Open" or "Private", the open tables and a code. The record is missing until `home.record`, then shows games, wins and best castle. "Jump back in" says "Solo · turn 4 of 9 · 3 bots". Starting solo with a solo game running asks "End the game you have running?" and sends `castle.leave`, then `castle.solo`. Opening or joining with an online seat asks "Keep my seat" or "Give up my seat". The two error lines and the empty line are word for word those in the design's States table, with the name from `names.ts`.
- [ ] **Step 3: Write the waiting-room and address tests.** `/games/castle/table` shows the waiting room, the table or the finish, as the server says, and leads to the home when you have no seat; an accepted `castle.solo`, `castle.open` or join goes there. In the waiting room the host adds and removes bots, sets one skill, and can start only when every seat is filled and ready; the code is shown.
- [ ] **Step 4: Run, expect FAIL. Implement.** The home uses `Choice` and `Option` from `src/skullking/parts.tsx` and `Jump` from `Resume.tsx`, which takes the game's name as a prop. The waiting room uses Ocho's classes and its exported `Stepper` and `ChoiceButton`. The running Games page keeps its layout; only the lists grow.
- [ ] **Step 5: Web gate.** Compare with `Castle-Shelf`, `Castle-Home` and `Castle-Phone-Home` at 1440, 390 and 360 px in both themes, with the tile switched on by the mock.
- [ ] **Step 6: Commit** `ADD: Castle Combo on the shelf, its home and its waiting room, shown only when the server has it on`.

### Task 13: The table, standing still

**Files:**
- Create: `web/src/castle/{shape.ts,Table.tsx,Rows.tsx,Castle.tsx,Rivals.tsx}`
- Test: `shape.test.ts`, `Table.test.tsx`

**Interfaces:**
- Produces: `export function shape(castle: Placed[], choosing: boolean): { rows: number[]; cols: number[] }`, and `Table(p: { view: View; table: TableInfo; send: CastleClient['send']; onLeave: () => void })`.

- [ ] **Step 1: Write the shape tests.** Not choosing: `[-1, 0, 1]` until a side is three long, then from its first to its last. Choosing: one card gives `[-1, 0, 1]`, two wide gives one more on either side (four), three wide gives three. Rows the same: two high gives four rows. All `Outcome`s of every sample view lie inside.
- [ ] **Step 2: Write the table tests** from the samples:
  - `view-turn-4`: "Messenger is here: take a card" over the Village row; three bright cards; 9 gold, 3 keys, "23 points so far"; "What you would score if the game ended now".
  - `view-planning`: "Anne is choosing", who comes next, and the last move in words.
  - `view-five`: four rivals with names, gold and keys; a 24-letter name and the name `<img src=x onerror=alert(1)>` stay text and don't widen the strip; no rival's points anywhere.
  - `view-closed-row`: the closed row says "No cards left here", the open row still works, and "Move Messenger" is off.
  - A row with two cards keeps its three places.
  - A wide screen has the book icon for the rules and a sound button; a phone has one menu at the top right with both.
- [ ] **Step 3: Draw `Castle-Small-Four-rows`** (360 × 664, a castle two wide and two high with a card picked) in `design/web.quill`: four rows and four columns, cards 37 px wide, spots at least 44 by 44 px, the panel as high as in `Castle-Small-Place`. At 390 × 844 the cards are 50 px wide.
- [ ] **Step 4: Run, expect FAIL. Implement** both layouts: phone below 1024 px and centred, wide from 1024 px. Heights below 844 px give way in the design's order: castle cards from 67 to 50 px, then the row out of reach to one line, then the words of a picked card in place of the rivals.
- [ ] **Step 5: Web gate.** Compare with `Castle-Table`, `Castle-Table-Five`, `Castle-Phone-Your-turn`, `Castle-Phone-Waiting` and `Castle-Small-Your-turn`. At 360 × 664 and 390 × 844 `document.documentElement.scrollHeight <= innerHeight`, and there is no sideways scroll. At 360 × 600 the page scrolls and the main button stays in view.
- [ ] **Step 6: Commit** `ADD: Castle Combo's table on phones and wide screens`.

### Task 14: Taking a turn

**Files:**
- Create: `web/src/castle/{sums.ts,Turn.tsx,Choice.tsx,CardSheet.tsx,RivalSheet.tsx}`
- Modify: `Table.tsx`, `Rows.tsx`, `Castle.tsx`, `Rivals.tsx`
- Test: `sums.test.ts`, `Turn.test.tsx`, `Choice.test.tsx`

**Interfaces:**
- Consumes: `Outcome`, `Offer`, `Option`, `shape`, `gainWords`, `cardName`.
- Produces: `export function sumLine(o: { adds: number; parts: Part[] }, limit = 60): string`, `export function spotName(row: number, col: number, s: { rows: number[]; cols: number[] }): string`, and `type Picked = { card: number; up: boolean; spot: { row: number; col: number } | null } | null`.

- [ ] **Step 1: Write the sum tests.** `"+8 = Monk 6 + 2 keys"`; `"+6 = Philosopher 10 − 4 from the Vicar (2 gold spent)"`; face down `"+2 = 2 keys. Face down, the card scores 0"`; a sum longer than the limit names its two biggest parts and `"+ 3 from the rest"`; a sum of 0 reads `"0 = Knight 0"`. Every outcome in every sample gives a line within the limit whose numbers add up to `adds`.
- [ ] **Step 2: Write the turn tests** on `view-turn-4`:
  - Picking the Monk shows 8, 8, 4, 4, 4, 4 on its six spots and both sentences; no spot is chosen.
  - Choosing bottom left shows 23 → 31 points, 9 → 5 gold, 3 → 5 keys and the sum; the button reads "Place Monk for 4 gold"; pressing it sends one `castle.take` with `turn`, `card`, `row: 0`, `col: -1`, `up: true`. A second tap on the same spot does the same.
  - While a move is on its way the button is off, and a second press sends nothing.
  - A card that is not payable has "Face up" off and "Face down" chosen.
  - The first card's one spot is chosen already.
  - ✕, Escape and picking another card put the card back and send nothing.
  - `err` puts the card back and shows the server's message.
  - On `view-planning` picking works for all six cards, and there is no place button.
  - **A new view in which the picked card is gone from the rows clears the pick and says "Calico took the Knight."**; one in which it is still there keeps it, with the new numbers.
  - Both key buttons send `castle.key`; they are off when `keyUses` lacks them.
- [ ] **Step 3: Write the choice tests.** `view-choice-banker`: two options with their points, nothing chosen, the button off and reading "Choose one", "It stays on your purse" under the gold. `view-choice-steward`: two purses are tapped and the matching option is sent; a third tap replaces the first. `view-choice-gravedigger`: three cards of the other row, each with what it gives. Another seat's choice shows whose it is and offers nothing.
- [ ] **Step 4: Write the sheet tests.** The explained card opens from "i", a long press or a tap on the lifted card and gives the range "2 to 6 points", with "On your open spots"; the rival's castle shows cards, gold, keys and purses and no points.
- [ ] **Step 5: Write the keyboard test.** Spots are buttons in a grid with arrow keys, named "Bottom left, adds 8 points".
- [ ] **Step 6: Run, expect FAIL. Implement. Web gate.** Compare with `Castle-Phone-Place`, `-Growing`, `-Face-down`, `-Card`, `-Choice`, `-Rival`, `Castle-Small-Place`, `Castle-Small-Four-rows` and `Castle-Table`. Every spot measures at least 44 by 44 px at 360, 390 and 1440 px wide.
- [ ] **Step 7: Commit** `ADD: Taking a turn in Castle Combo, with every spot's points and the reason for them`.

### Task 15: Motion, sound, clock and lost connections

**Files:**
- Create: `web/src/castle/{motion.ts,sounds.ts,announce.ts,States.tsx}`
- Modify: `Table.tsx`, `CastlePage.tsx`, `web/src/sound/sound.ts` (one new sound, `key`), `web/src/styles/castle.css`
- Test: `motion.test.ts`, `sounds.test.ts`, `announce.test.ts`, `States.test.tsx`

**Interfaces:**
- Produces: `export function scenes(happened: Happening[]): Scene[]`, `class CastleSounds { view(next: View): void; reset(): void }`, `export function spoken(view: View, table: TableInfo): string[]`.

- [ ] **Step 1: Write the tests.** The scenes of a take are, in order: card to spot (420 ms), gains from the cards that earned them (300 ms), Messenger (400 ms), then the row slides and fills, while points, gold and keys count up; nothing else moves, and with reduced motion the list is empty. A view that is drawn twice sounds once; your turn sounds once. The live region says "Your turn, 4 of 9.", "Calico took the Knight for 5 gold." and "2 keys for you.".
- [ ] **Step 2: Write the state tests.** The ring runs from `deadline`, corrected by `now`, and takes `lengthMs` for its full circle; no ring in solo. `offline` puts "Connection lost" with "Try now" over the table, which takes no input; `superseded` says "Playing in another tab" with "Play here"; `unsupported` says "Reload to update". No spinner before 500 ms. An away seat of yours shows "I'm back", which sends `castle.back`. ✕ asks "Keep my seat" or "Give up my seat" online, and goes straight home in solo.
- [ ] **Step 3: Run, expect FAIL. Implement**, reusing the ring of `online.css` and the wording and box of `src/online/TableOverlay.tsx`.
- [ ] **Step 4: Web gate. Play a solo game** against the running server from first card to last, once with reduced motion.
- [ ] **Step 5: Commit** `ADD: Castle Combo's table moves, sounds, keeps time and survives a lost connection`.

### Task 16: The finish

**Files:**
- Create: `web/src/castle/{countSteps.ts,Count.tsx,Result.tsx}`
- Modify: `CastlePage.tsx`
- Test: `countSteps.test.ts`, `Result.test.tsx`

**Interfaces:**
- Consumes: `Count`, `CastleCount`, `AwardGiven`, `endSentence`, `confetti` from `src/tableview/motion.ts` (exported through `src/tableview/index.ts`).
- Produces: `export function countSteps(view: View): CountStep[]`, where a step has the seat, the scoring place or `'purses' | 'keys'`, the ringed places with their shares, the total after it and the line of why.

- [ ] **Step 1: Write the tests** on `view-over`. The steps run from last place to first; in each castle first the gold onto purses, then nine cards in reading order, then the keys; your castle ends at 81; the Jester's step is "8 from the Jester" with its shields' shares ringed; a castle takes 8 s in all. the bars of all players follow the running totals; a phone shows the line of why where the awards come later; "Skip the count" goes to the result at once, on this page only. With reduced motion there is one step per castle.
- [ ] **Step 2: Write the result tests.** Places with a crown, shared places both crowned; your castle first; picking a player shows theirs; two awards on a phone, up to four on a wide screen; "Play again" sends `castle.again`, "Leave" sends `castle.leave` and goes to Castle's home; confetti once, only for a winner.
- [ ] **Step 3: Run, expect FAIL. Implement. Web gate.** Compare with `Castle-Count`, `Castle-Result` and `Castle-Phone-Count`.
- [ ] **Step 4: Commit** `ADD: Castle Combo's count, result and awards`.

### Task 17: Rules and all the cards

**Files:**
- Create: `web/src/castle/Rules.tsx`
- Test: `Rules.test.tsx`

- [ ] **Step 1: Write the tests.** The page has the rules in short, then two tabs, Castle and Village, with 39 cards each; a card opens the explained card without numbers from a table; it opens from the home, from the table's book icon and from the phone's menu, and Back returns to where it was opened, with the game still there. Every sign on `Castle-Cards` is in the legend.
- [ ] **Step 2: Run, expect FAIL. Implement.** Pictures load as they come into view (`loading="lazy"`). This page is not among the drawn frames: draw it as `Castle-Rules` (1440 × 900 and 390 × 844) in `design/web.quill` first, from the parts already there.
- [ ] **Step 3: Web gate, then commit** `ADD: Castle Combo's rules and a page with all its cards`.

### Task 18: The other 51 characters

**Files:**
- Create: `design/card-art/castle-combo/figures/<slug>.webp` (51), `web/public/cards/castle/<slug>.jpg` (51)
- Modify: `design/card-art/castle-combo/PROMPTS.md`

The pictures can be made in a scratch folder at any time after Task 1; they are added to the repo between two other tasks.

- [ ] **Step 1: Write 51 descriptions of our own** into `PROMPTS.md`, one line each, after its brief. Never describe or attach the published art.
- [ ] **Step 2: Make them** with the owner's ChatGPT sign-in as before (Codex CLI, about 5 per run), and look at every one: two hands with five fingers, one figure, no letters, cut off cleanly at the foot, transparent ground, no two alike.
- [ ] **Step 3: Run `plates.py`, copy the web pictures, and add a test** to `cards.test.tsx`: all 78 slugs have a picture file, each under 160 KB.
- [ ] **Step 4: Show the owner one sheet with all 78** before they are committed.
- [ ] **Step 5: Commit** `ADD: Pictures for the remaining 51 Castle Combo characters`.

### Task 19: Whole games in a real browser

**Files:**
- Create: `web/e2e/castle.e2e.ts`
- Modify: `web/e2e/stage.ts` (pass `SKT_CASTLE_TARGET`), `web/e2e/README.md`, `web/e2e/pwa.e2e.ts`

- [ ] **Step 1: Write the runs**, against a real `castle-server` with `CASTLE_ENABLED=1` and `CASTLE_FAST=1`:
  1. Solo with 4 bots at 360 × 664, light theme: nine turns by tapping only, one key, one face-down card, count, result. The main button is inside the window on every turn, and nothing scrolls.
  2. Five browsers at one table, three at 1440 × 900 and two at 390 × 844, dark theme: open, join by code, ready, start, nine turns, the same totals and places on all five.
  3. In run 2, player 3 loses the network on turn 4 and comes back to the same castle.
  4. A second tab for player 1: the first says "Playing in another tab" and opens no new socket for 5 s.
  5. From the console of player 2: a take out of turn, a card that isn't in the row, and a stale turn are refused, and no other player sees a change.
  6. A finished solo game shows up in the record on the home.
  7. The offline page still opens, and `/cards/castle/` is not in the cache (in `pwa.e2e.ts`).
- [ ] **Step 2: Run them** (`SKT_E2E=1`, set in-process on this machine). Expected: PASS. A failure goes back to the task that owns the code, with its test.
- [ ] **Step 3: Walk the design's "What would make it a failure" list** and the States table in the browser, both themes, 360, 390, 1024 and 1440 px, keyboard only once. Write down what was seen.
- [ ] **Step 4: Bring `design/web.quill` in line** with whatever changed while building, save it, and compare the `Castle-*` frames with the running page one last time.
- [ ] **Step 5: Run both gates on the final tree and commit** `TASK: Prove whole Castle Combo games in the browser`.

The game stays off. Turning it on is the owner's step, after the name and the rights are settled: `CASTLE_ENABLED=1` in the site's `.env`.
