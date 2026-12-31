# Castle Combo game server

The account API stays `skt-server` at `/api/v1`. Castle Combo's lobby and tables are a separate
process, `castle-server`, at `/castle/v1`. The page proxies that prefix and opens its socket at
`/castle/v1/ws`. The browser sends the same `skt_session` cookie. Castle Combo checks it against
`sessions` and does not issue cookies.

A frame is one JSON object. `t` is the kind. Field names are camelCase; the Rust types have the
same names in PascalCase. The page's types are generated from the Rust types. The page ignores
messages and fields it doesn't know. The server ignores unknown fields, but answers a frame whose
`t` it doesn't know, or with a value out of range, with `VALIDATION`.

The server holds the only copy of the rules and works out every number a player sees. The page
draws what it is sent and sends what the player wants to do.

## The connection

| Limit | What happens |
| --- | --- |
| `hello` within 5 seconds | The connection is closed |
| 30 frames in 10 seconds for each account, over all its connections | Any more are answered with `RATE_LIMITED`. WebSocket pings and pongs count too, but no frame answers them: whoever sends more is read more slowly |
| 4 KB (4096 bytes) a frame | The connection is closed |
| 50 seconds without a sign of life | The connection is closed. The server pings every 20 seconds, and a browser answers by itself |

| Close code | Meaning |
| --- | --- |
| 1000 | No `hello` in time, or silent for too long |
| 1009 | A frame was too long |
| 1011 | The server failed: the table has crashed, a `hello` could not be answered, or this account has a game the server had lost sight of ([The record](#the-record)). The page connects again and says `hello`. A game comes back as it was after its last move; one that has crashed for the second time has ended without a result, and then the page is told that it has no seat |
| 4001 | Another connection of this account took over, right after `castle.superseded` |

A connection that doesn't read what it is sent is dropped without a close code. The seat is kept.

## Client

Every frame carries `id`, a number. The server's `ok` or `err` names it in `re`. The page's ids start
at 1: an `err` for a frame whose `id` can't be read carries `re: 0`.

| `t` | Fields | Who |
| --- | --- | --- |
| `hello` | `id`, `protocol` (`3`) | first frame |
| `castle.solo` | `id`, `bots` (1–4), `level`, `extra` | anyone not seated. The game starts at once |
| `castle.open` | `id`, `seats` (2–5), `open` (true: listed for anyone; false: by code only), `extra` | anyone not seated |
| `castle.join` | `id`, `code` | anyone not seated |
| `castle.tables` | `id` | anyone |
| `castle.joinOpen` | `id`, `table` (the `id` of an open table) | anyone not seated |
| `castle.leave` | `id` | a member. What it does is under [Leaving](#leaving) |
| `castle.ready` | `id`, `ready` | a member, while waiting |
| `castle.start` | `id` | the host, while waiting, when every seat is filled and ready |
| `castle.addBot` | `id` | the host, while waiting and a seat is open. The bot is ready and plays at `lobby.level` |
| `castle.removeBot` | `id`, `index` (place in `lobby.members`) | the host, while waiting. That member must be a bot |
| `castle.bots` | `id`, `level` | the host, while waiting. Every bot takes that level |
| `castle.extra` | `id`, `extra` | the host, while waiting. Nobody has to be ready again |
| `castle.again` | `id` | a member, when the game is over. See [Playing again](#playing-again) |
| `castle.back` | `id` | a member: "I'm back". When you are not away it is `ok` and changes nothing |
| `castle.key` | `id`, `turn`, `use` | the active seat |
| `castle.take` | `id`, `turn`, `card`, `row`, `col`, `up` | the active seat |
| `castle.choose` | `id`, `turn`, `option` (place in `choice.options`, from 0) | the seat with the open choice |
| `castle.unlock` | `id`, `turn`, `at` (place in your castle), `option` (place in the `options` of that padlock, from 0) | the active seat, with a padlock of `padlocks` ([Padlocks](#padlocks)) |
| `castle.endTurn` | `id`, `turn` | the active seat, in the phase `padlock` |
| `castle.stow` | `id`, `turn`, `gold` (nine numbers, by the place of the card in your castle) | a seat of `leftover.seats` ([Leftover gold](#leftover-gold)) |

`level` is `easy`, `normal` or `hard`. `use` is `move` (the Messenger walks to the other row) or
`cards` (the Messenger's row is replaced). A key is spent before the card is taken, one a turn.

`extra` is true to deal the game with the twelve extra cards ([Card data](#card-data)). They are **off
unless somebody turns them on**: a frame without `extra` means false.

In `castle.take`, `card` is the card's id, `row` and `col` are the spot it goes to, and `up` is
true to pay for it and place it face up, false to place it face down.

In every move, `turn` is `view.turn` as the player saw it. A move for any other turn is
refused with `STALE`, so a move sent twice, or one that arrives after the turn was played for
you, never counts for a later turn.

The acting seat is the session. No message from the page carries a seat or a user id.

## Server

| `t` | Fields | When |
| --- | --- | --- |
| `ok` | `re` | a frame was accepted |
| `err` | `re`, `code`, `message` | a frame was refused. Nothing changed. `message` is safe to show |
| `castle.home` | `home` ([Home](#home-lobby-and-tables)) | in answer to `hello`, after `castle.leave`, and when a game you played ends |
| `castle.lobby` | `lobby` ([Lobby](#home-lobby-and-tables)), or `null`: you have no seat any more | while waiting, after every change; `null` after `castle.leave`, and after `hello` when you have no seat |
| `castle.tables` | `tables`, a list of `OpenTable` | only to the player who asked, before `ok` for that `id` |
| `castle.view` | `view` ([View](#the-view)), `table` ([TableInfo](#the-view)) | once a game has started, after every change. Each seat gets its own |
| `castle.superseded` | | this account opened another connection, which now holds the seat. The page says "Playing in another tab" and does not reconnect by itself |

**After `hello`** the replies come in this order: `ok`, then `castle.home`, then exactly one of
these: `castle.lobby` (this account is seated and the table is waiting), `castle.view` (its game has
started), or `castle.lobby` with `null` (it has no seat). So a page that comes back after its table
has ended drops what it still shows. A `hello` with a `protocol` the server does not speak is
answered with `PROTOCOL_UNSUPPORTED` alone, and the page says "Reload to update".

After any other accepted frame, `castle.leave` aside (below), the server sends `ok`, then the new `castle.lobby` or
`castle.view` to everyone at the table. `castle.tables` is the one answer that comes before its
`ok`.

**What replaces what.** A `castle.view` replaces the lobby: no `null` lobby is sent when a game
starts. After an online `castle.again`, a `castle.lobby` replaces the view. A `castle.lobby` with
`null` makes the page drop both lobby and view.

**After `castle.leave`**, wherever you were, you get `ok`, then `castle.lobby` with `null`, then a
fresh `castle.home`. Others still at the table get its new lobby or view.

**When a game ends**, each player gets the `over` view and right after it `castle.home`, because
the record and the game to jump back into have changed.

### Errors

| `code` | Meaning |
| --- | --- |
| `PROTOCOL_UNSUPPORTED` | The page is too old or too new for this server |
| `UNAUTHENTICATED` | There is no valid session |
| `FORBIDDEN` | This connection is not allowed to do that, for example from another origin |
| `RATE_LIMITED` | Too many frames in a short time |
| `VALIDATION` | A frame has an unknown `t`, or a field has the wrong shape or is out of range |
| `ALREADY_SEATED` | You already have a Castle Combo seat |
| `NOT_FOUND` | No such table: "That table is gone." A private id given to `castle.joinOpen` too |
| `LOBBY_FULL` | The table is full or already dealt: "That table is full." |
| `NOT_SEATED` | You are not at a table |
| `GAME_RUNNING` | The game has started, and this is only possible before that. Also the answer to `castle.again` before the end |
| `NOT_HOST` | Only the host may do that |
| `NOT_READY` | `castle.start` while a seat is empty or not ready |
| `NOT_STARTED` | A move before the game has started |
| `NOT_YOUR_TURN` | Another seat is to move |
| `STALE` | The move names a `turn` that is not the current one |
| `ILLEGAL_MOVE` | The rules don't allow it now |
| `INTERNAL` | The server failed, for example because a move could not be stored. After a `hello` the connection is then closed with 1011 |

## Home, lobby and tables

```ts
type Level = 'easy' | 'normal' | 'hard';
interface Home {
  record: { games: number; wins: number; best: number } | null;
  running: { solo: boolean; turn: number; bots: number; people: number } | null;
}
interface Lobby {
  id: string; code: string; host: string; seats: number; open: boolean; level: Level; extra: boolean;
  members: { user: string; name: string; ready: boolean; bot: boolean }[];
}
interface OpenTable { id: string; hostName: string; seats: number; seated: number; extra: boolean }
```

| Field | Meaning |
| --- | --- |
| `Home.record` | Your finished games; `null` until there is one |
| `record.games`, `wins`, `best` | Games finished; games won, a shared first place included; your highest castle in points |
| `Home.running` | The game to jump back into, or `null`. A solo game that was put away is one too |
| `running.solo` | True for a game against bots that only you sit at |
| `running.turn` | **Your** turn in that game, 1 to 9; it stays 9 once your nine turns are done. Not the same count as `view.turn` |
| `running.bots`, `people` | How many seats are bots, and how many are people, you included |
| `Lobby.id`, `code` | The table's id, and the code others type to join |
| `Lobby.host` | The user id of the host |
| `Lobby.seats` | Seats the table will deal, 2 to 5 |
| `Lobby.open` | True when the table is listed for anyone |
| `Lobby.level` | The skill of every bot at this table |
| `Lobby.extra` | True when the game will be dealt with the extra cards |
| `Lobby.members` | Who has sat down: user id, name, ready, and whether it is a bot |
| `OpenTable.id` | What `castle.joinOpen` takes as `table` |
| `OpenTable.hostName`, `seats`, `seated` | The host's name, the seats, and how many are taken |
| `OpenTable.extra` | As `Lobby.extra` |

`castle.tables` lists the open tables that are still waiting, full ones included, oldest first. When
there are more than 100, it lists the 100 newest. A private table is not on it, and neither is any
join code.

## The view

```ts
type Deck = 'castle' | 'village';
type KeyUse = 'move' | 'cards';

interface View {
  you: number; turn: number; turns: number; extra: boolean;
  phase: 'turn' | 'choice' | 'padlock' | 'purses' | 'over'; active: number;
  messenger: Deck; rows: { castle: Row; village: Row };
  seats: Seat[];
  keyUses: KeyUse[]; padlocks: Padlock[];
  choice: { seat: number; card: number; options: Option[] | null } | null;
  leftover: Leftover | null;
  mine: Mine; happened: Happening[]; count: Count | null;
}
interface Row { cards: number[]; deck: number; discard: number; closed: boolean }
interface Seat { gold: number; keys: number; castleOff: number; villageOff: number; castle: Placed[] }
interface Placed { row: number; col: number; card: number | null; purse: number | null; key: boolean }

interface TableInfo {
  id: string; code: string | null; solo: boolean;
  players: { name: string; bot: boolean; away: boolean }[];
  deadline: { at: number; now: number; lengthMs: number } | null;
}
```

Cards are named by their id, a number from 0 to 89 (see [Card data](#card-data)). Seats are
numbered from 0 in the order of play; `seats`, `players` and every `seat` field use that number.

**Spots.** `row` and `col` count from the first card of that castle, which lies at 0,0. Rows grow
downward and columns to the right. Both are always −2 to 2.

**`at`** is a place in a castle list: the index into `seats[n].castle`, from 0. In `mine` it is
your own list. Cards are listed in the order they were placed, so a card's `at` never changes.

**`turn`** counts from 0 over the whole game, not per player. `turns` is 9 × the number of seats.
Once all turns are played, `turn` equals `turns`.

| Field | Meaning |
| --- | --- |
| `View.you` | Your seat |
| `View.turn`, `turns` | The turn being played, and how many the game has |
| `View.extra` | True when this game was dealt with the extra cards |
| `View.phase` | `turn`: the active seat may spend a key and takes a card. `choice`: an effect waits for a decision. `padlock`: the active seat has placed its card, and can use a padlock or end the turn. `purses`: all turns are played, and somebody still has to say where their gold goes. `over`: the game has ended |
| `View.active` | The seat whose turn it is. In `purses`, the first of `leftover.seats`; in `over`, the seat that moved last |
| `View.messenger` | The row the Messenger stands at; cards are taken from it |
| `View.rows` | The two rows, Castle and Village |
| `View.seats` | Every castle and what its owner holds |
| `View.keyUses` | What you may do with a key right now; empty when you may not |
| `View.padlocks` | The padlocks **you** can use right now, by the place of their card ([Padlocks](#padlocks)); empty when you can't, and on everyone else's turn |
| `View.choice` | The open decision, or `null` |
| `choice.seat`, `card` | Who decides, and the card that asks |
| `choice.options` | The options, only to the seat that decides; `null` to everyone else |
| `View.leftover` | Who still has to say where their gold goes ([Leftover gold](#leftover-gold)); `null` in every phase but `purses` |
| `View.mine` | The numbers about your own castle ([Your numbers](#your-numbers)) |
| `View.happened` | What the move behind this view did; `[]` when no move did ([What happened](#what-happened)) |
| `View.count` | The finish ([The count](#the-count)); `null` until the game is over |
| `Row.cards` | The cards lying open in the row, left to right ([Rows](#rows)) |
| `Row.deck`, `discard` | How many cards are left in the draw pile and in the discard pile |
| `Row.closed` | True when the row has left the game |
| `Seat.gold`, `keys` | Gold and keys held, not counting gold on purses |
| `Seat.castleOff`, `villageOff` | Gold taken off the price of this seat's next Castle and Village cards |
| `Seat.castle` | The cards placed, face up and face down |
| `Placed.row`, `col` | Where the card lies |
| `Placed.card` | The card, or `null` when it lies face down |
| `Placed.purse` | Gold that lies on the card's purse; `null` for a card without a purse and for a face-down card |
| `Placed.key` | True while a key lies on the card, for its padlock. It is not among `Seat.keys` |
| `TableInfo.id` | The table |
| `TableInfo.code` | The join code; `null` for a solo game |
| `TableInfo.solo` | True for a game against bots that only you sit at |
| `TableInfo.players` | One per seat: name, whether a bot plays it, whether it is away |
| `TableInfo.deadline` | The clock that is running; `null` in solo, once the game is over, and while a bot or an away seat is about to move ([The clock](#the-clock)) |
| `deadline.at` | When it runs out, in server time, milliseconds |
| `deadline.now` | Server time when this frame was sent, milliseconds, so the page can correct its own |
| `deadline.lengthMs` | The full length of this clock, for the ring |

**A face-down card** looks the same to everyone, its owner included: a spot with `card: null`,
`purse: null` and `key: false`. Before it was taken it lay open in the row, as at a real table; after that no
message says which card it is.

### Rows

An open row always holds 3 cards, except while a choice is open, when the row the card was taken
from holds 2. An empty deck is refilled from its discards. A row that can't be filled to 3 even
after reshuffling closes: it is sent as `cards: []`, `deck: 0`, `discard: 0`, `closed: true`. Its
leftover cards are out of the game and are not in `offers`. The Messenger goes to, or stays at,
the other row, and `keyUses` never has `move` again. The two rows can never both close. A card
that discards from a row with no cards asks nothing and gives nothing.

## Your numbers

`mine` is worked out for each seat and sent only to that seat. No one else's points are sent
before the count.

```ts
interface Mine {
  points: number; keys: number; cards: { at: number; points: number }[];
  offers: Offer[];
  down: Outcome[];
}
interface Offer {
  card: number; price: number; reach: boolean; payable: boolean;
  now: Gain[]; upTo: Gain | null;
  least: number; most: number;
  loses: { at: number; before: number; after: number }[];
  spots: Outcome[];
}
interface Gain { gold: number; keys: number; purses: number }
interface Outcome { row: number; col: number; gold: number; keys: number; points: number; adds: number; parts: Part[] }
interface Part { kind: 'card' | 'down' | 'keys' | 'other'; card: number | null; points: number; spent: number | null }
interface Option {
  gold: number; keys: number; purses: number;
  points: number; adds: number;
  have: { gold: number; keys: number };
  changes: { at: number; before: number; after: number }[];
  discard: number | null; fill: number[];
  beside: number | null; row: Deck | null;
}
```

**Points so far** is your score if the game ended now, by the end rules: the gold you hold counted as
if you put it on your purses, one point per key, those on cards included, and a position counted only once it is settled. No
gold is moved for that: what lies on a purse is `Placed.purse`. In `purses` and `over`, `points` and
`cards` are what your castle is worth as it lies, and gold you hold is worth nothing. **`adds`** is the
change of points so far: what it would be afterwards minus what it is now.

`offers` covers all the cards in both rows, on anyone's turn, so you can plan while others play.
`offers` and `down` are empty when you have no open spot left or all turns are played.

| Field | Meaning |
| --- | --- |
| `Mine.points` | Points so far |
| `Mine.keys` | The part of `points` that your keys give, those on cards included |
| `Mine.cards` | Each card in your castle and the points it gives now |
| `Mine.offers` | One entry for each card in the two rows, the Castle row first, each from left to right; or none, as said above |
| `Mine.down` | One outcome per open spot for placing a card face down. It is the same for every card |
| `Offer.card` | The card |
| `Offer.price` | What you would pay, after your discounts |
| `Offer.reach` | True when the card is in the Messenger's row |
| `Offer.payable` | True when you have the gold for `price` |
| `Offer.now` | What the card's effect would give you if placed face up now. Two entries only when the card says "or". A card that asks which purses to fill or which card to discard has one: the best option, the same one the numbers in `spots` use |
| `Offer.upTo` | Only of a card that asks which purses to fill or which card to discard: the most gold, the most keys and the most gold on purses that any one of its options gives. It can be more than `now`, because gold that finds no room on a purse gives no points, and of options with equal points `now` is the first. `null` when there is nothing to choose, and for an "or" card, whose options are both in `now` |
| `Offer.least`, `most` | The lowest and highest points the card itself would score over your open spots. When the card asks for a decision, each spot counts with the option that gives the most points so far |
| `Offer.loses` | Your cards that lose points whatever you do with this card: at every open spot and, when it asks for a decision, with every option. Each entry has the card's place, its points now (`before`) and `after`. A card that keeps its points at one spot or with one option is not listed. When the amount differs, `after` is the highest result over all spots and options, because that much is certain |
| `Offer.spots` | One outcome per open spot for placing the card face up; empty when the card isn't payable |
| `Gain.gold`, `keys` | Gold and keys that reach your counters |
| `Gain.purses` | Gold that goes onto your purses and stays there |
| `Outcome.row`, `col` | The spot |
| `Outcome.gold`, `keys`, `points` | Your gold, keys and points so far **after** placing there |
| `Outcome.adds` | The change of points so far. When the card asks for a decision, the choice with the most points is taken |
| `Outcome.parts` | The sum behind `adds`; the parts add up to it |

**`parts`** says where the number comes from, so the page never works out a reason itself.

| `kind` | `card` | `points` | `spent` |
| --- | --- | --- | --- |
| `card` | the card placed face up | what that card would score | `null` |
| `down` | `null` | what the face-down card itself scores: 0 | `null` |
| `keys` | `null` | the change in points from keys, the one that comes to lie on the card included | `null` |
| `other` | another card of yours whose points change | the change, negative for a loss | the gold that left your counter in the end, after what the card gives, and so caused the whole change; negative when gold came in; `null` when all or part of the change has another reason |

Parts of 0 points are left out, except `card` and `down`, which are always there.

An `Option`, one way to decide an open choice or to use a padlock:

| Field | Meaning |
| --- | --- |
| `gold`, `keys`, `purses` | What this option gives, as in `Gain` |
| `points` | Your points so far after taking it |
| `adds` | `points` minus `mine.points` of this view |
| `have` | Your gold and keys after taking it, not counting gold on purses, as `Outcome.gold` and `keys` say it for a spot |
| `changes` | Your cards whose points it changes, for better or worse: the card's place, its points now (`before`) and its points afterwards (`after`). The biggest change comes first, a loss of 4 before a gain of 3; of equals the lower place. A card that keeps its points is not listed |
| `discard` | The card of the other row that this option throws away, or `null` |
| `fill` | The places (`at`) of the purses this option fills; empty when it picks none |
| `beside` | Only of a padlock: the place of the card beside it whose ability this is, or `null` when it is its own |
| `row` | Only of a padlock: the row that gets three new cards, or `null` |

`changes` and the new keys, at one point each, add up to `adds`; of a padlock, less one point for the key
that is used. So the page can give the reason for an
option's points without working anything out.

## Padlocks

Only extra cards have a padlock ([Card data](#card-data)). When one is placed face up, a key from the supply
comes to lie on it (`Placed.key`). That key pays for the card's ability, once a game.

```ts
interface Padlock { at: number; options: Option[] }
```

| Field | Meaning |
| --- | --- |
| `Padlock.at` | The place of the card in your castle |
| `Padlock.options` | The ways to use it, at least one. For a card that uses one beside it, they are ordered by the place of that card and then as that card asks; for a new row, the Castle row comes first |

**When.** The active seat can use one padlock a turn: in the phase `turn`, before or after a key is spent, and
in the phase `padlock`. That phase comes when the card is placed, its choice is made and the rows are full
again, but only if no padlock was used in this turn and one can be. `castle.unlock` ends the turn there, and
so does `castle.endTurn`. In the phase `turn` it leaves the turn as it was.

**What is offered.** A use that gives you nothing and throws no card away is not among the `options`, and a
padlock without options is not in `padlocks`. A card that uses one beside it can use another padlock, whose own
key stays where it is, but not a discount, and not another card that uses one beside it. The Messenger never
walks. No option tells which cards a new row would bring.

**At the end.** When all turns are played, the keys that still lie on cards join those of their owners, before
anything else (`keys` in [What happened](#what-happened)).

## Leftover gold

Gold goes from a player's hand onto a purse only when that player says so, and only after the last
turn. Then `phase` is `purses`, and every seat that holds gold and has room on a purse decides, all at
the same time. Without such a seat the last turn leads to `over` at once.

```ts
interface Leftover {
  seats: number[];
  purses: { at: number; room: number; gives: { at: number; points: number }[] }[] | null;
}
```

| Field | Meaning |
| --- | --- |
| `Leftover.seats` | The seats that still have to decide, in ascending order |
| `Leftover.purses` | Your purses with room, in the order the cards were placed; `null` unless you still have to decide |
| `purses[].at` | The place of the card in your castle |
| `purses[].room` | How much more gold its purse holds |
| `purses[].gives` | Your cards that score more for **each** gold put there, and how many points more. Every gold gives the same, so two give twice as much |

`castle.stow` is the decision, once and for all of them together. `gold` has nine numbers: how much goes
on the card at that place, 0 for every card that gets none. What is not put on a purse stays in the
hand: it scores nothing and breaks ties, so nine zeros are a decision too. More than a purse has room
for, or more than the player holds, is `ILLEGAL_MOVE`. When the last seat has decided, the game is
over.

## What happened

`happened` lists, in order, what a move did, so the page can animate it. Everyone at the table
gets the same public facts. A move the server plays for a bot, for an away seat or after a missed
deadline is a move too. In every view that a move did not produce (someone goes away, "I'm back",
a reconnect) `happened` is `[]`.

```ts
type Happening =
  | { t: 'key'; seat: number; use: KeyUse }
  | { t: 'take'; seat: number; deck: Deck; slot: number; up: boolean; card: number | null; row: number; col: number; paid: number }
  | { t: 'unlock'; seat: number; at: number; beside: number | null }
  | { t: 'endTurn'; seat: number }
  | { t: 'keys'; seat: number; from: number[] }
  | { t: 'gain'; seat: number; gold: number; keys: number; whose: number; from: number[] }
  | { t: 'purse'; seat: number; at: number; gold: number }
  | { t: 'stow'; seat: number; gold: number; left: number }
  | { t: 'discard'; seat: number | null; deck: Deck; slot: number }
  | { t: 'messenger'; to: Deck }
  | { t: 'fill'; deck: Deck; slot: number; card: number }
  | { t: 'closed'; deck: Deck };
```

`deck` names a row, and `slot` is a place in that row's `cards`, from 0. When a card leaves a row,
the cards to its right move up to close the gap, and new cards come in at the right end. `slot` in
`take`, `discard` and `fill` is the place in the row at that moment, going through `happened` in
order.

| `t` | Meaning |
| --- | --- |
| `key` | `seat` spent a key on `use` |
| `take` | `seat` took the card at `slot` and put it at `row`, `col`. `up` says which way; `card` is `null` face down; `paid` is the gold paid |
| `unlock` | `seat` used the padlock of the card at `at` with the key that lay on it. `beside` is the place of the card whose ability it used, `null` when it was its own. What it did follows |
| `endTurn` | `seat` used no padlock at the end of the turn, though it could have |
| `keys` | All turns are played, and the key on each of the cards at `from` joined those of `seat` |
| `gain` | `seat` received `gold` and `keys`. `from` are the places, in the castle of seat `whose`, of the cards that earned them; empty when no card did, and then `whose` equals `seat` |
| `purse` | `gold` was added to the purse of the card at `at` in the castle of `seat`. It comes from the supply, or after a `stow` from the hand of `seat` |
| `stow` | After the last turn `seat` put `gold` in all on their purses and keeps `left`. A `purse` follows for each purse that got some |
| `discard` | The card at `slot` was thrown away. `seat` is whose card did it, by its effect or its padlock, and `null` when `castle.key` replaced the row |
| `messenger` | The Messenger walked to the row `to` |
| `fill` | `card` was turned up at `slot` |
| `closed` | That row left the game |

## The count

```ts
interface Count { order: number[]; castles: CastleCount[]; awards: AwardGiven[] }
interface CastleCount {
  seat: number;
  cards: { at: number; points: number; counted: { at: number; points: number }[] }[];
  keys: number; gold: number; total: number; place: number;
}
interface AwardGiven {
  award: 'strongestRow' | 'bestCard' | 'fullestPurses' | 'mostKeys' | 'cheapest' | 'mostOfOneShield';
  value: number; winners: { seat: number; card: number | null; shield: Shield | null }[];
}
```

| Field | Meaning |
| --- | --- |
| `Count.order` | The seats in the order to count them: last place first. Those who share a place come in the order of play |
| `Count.castles` | One count per seat, by seat number |
| `Count.awards` | The awards given, in the order they are shown: every award that was earned, up to six. One player can have several |
| `CastleCount.seat` | Whose castle |
| `CastleCount.cards` | All nine cards in reading order, top row first, left to right. `at` is a place in that seat's castle. A face-down card is listed with 0 points and nothing counted |
| `cards[].points` | What the card scores |
| `cards[].counted` | The cards it counted, in reading order, and what each of those gave (below) |
| `CastleCount.keys` | Points from keys |
| `CastleCount.gold` | Gold left outside purses; it scores nothing and breaks ties |
| `CastleCount.total` | The castle's points |
| `CastleCount.place` | 1 for first. A shared place has the same number, and the next number is left out: 1, 1, 3 |
| `AwardGiven.award` | Which award: strongest row, best single card, fullest purses, most keys left, cheapest castle (least gold paid), most shields of one kind |
| `AwardGiven.value` | The number it was won with. For `fullestPurses`, the gold on all purses of the castle together. No award is given for 0 |
| `AwardGiven.winners` | One winner, or two when tied; no award for a tie of more than two |
| `winners[].seat` | Who won it |
| `winners[].card` | That winner's card, for `bestCard`, the first in reading order when several are equal; else `null` |
| `winners[].shield` | That winner's shield, for `mostOfOneShield`, the first in the order of `Shield` when several are equal; else `null` |

**`counted`** depends on how the card scores (`Score.kind`, see [Card data](#card-data)). Unless it
is empty, its points add up to the card's `points`. A card can count itself and is then in its own
list. A card that scores 0 has an empty list.

| `Score.kind` | `counted` |
| --- | --- |
| `per` | Each card that was counted, with the points it gave. For `types`, the first card that shows a type has the points for it. For `missingTypes`, empty |
| `set`, `pair`, `three` | The card that completes one has all its points, the others it needs have 0. Cards left over are not listed |
| `faceDown` | The first face-down card, with all the points |
| `allPurses` | Each card with gold on its purse, with a point per gold |
| `any` | The first card that shows what is asked for, with all the points |
| `at`, `without`, `noneOf`, `allUp`, `keys`, `purse` | Empty, because no card is counted |

The count moves no gold. In the `over` view, `Seat.gold` and `Placed.purse` are what the players
decided, and `CastleCount.gold` is the same as `Seat.gold`.

## The clock

The server keeps the time. The page only shows it.

| Case | Time |
| --- | --- |
| A turn | 60 s |
| A choice | 30 s |
| The end of a turn (`padlock`) | 30 s |
| Leftover gold | 30 s for everybody who still has to decide. It starts once the bots and away seats among them have |
| An away seat | played after 1.5 s |
| A bot | moves after 0.8 to 1.5 s |
| Solo | no clock; `deadline` is `null` |
| A guest without a connection in a waiting room | loses the seat after 2 minutes ([Leaving](#leaving)) |
| The host without a connection in a waiting room | loses the seat after 5 minutes, once somebody else is connected ([Leaving](#leaving)) |

A missed deadline plays a Normal bot's move for that turn. In `padlock`, that is a use that adds enough points, or
the end of the turn. With leftover gold, a bot puts all it can on
its purses, in the order the cards were placed, and so does the server for everybody whose time is up.
Two missed deadlines in a row mark the
seat away. `castle.back`, or any move, ends that.

## Playing again

After a solo game, `castle.again` starts a new solo game at once, with the same number of bots and
the same level, with the extra cards if it had them. After an online game, everyone still there goes back to the waiting room. People
are not ready; bots are ready. The table keeps its settings. "Still there" means connected: anyone else loses the seat.

## Leaving

What `castle.leave` does depends on where you are.

| Where | What happens |
| --- | --- |
| Waiting | You give up the seat |
| Solo game | The game ends without a result |
| Online game | A Normal bot takes the seat to the end. You get no result |
| Over | You leave the table. Those who stay see you as `away` |

Going back to the home page keeps the seat and sends nothing, and so does a dropped connection:
the clock runs on. A player gets no result when the server took the card for them in five or more of
the nine turns, after a missed deadline or while they were away. After ten minutes without a person
at the table, an online game ends without results and a solo game is put away; it comes back from the
record with your next `hello`.

**In a waiting room**, a guest who has been without a connection for 2 minutes loses the seat, as if
they had sent `castle.leave`, and everybody else gets the new `castle.lobby`. The host loses it in the
same way after 5 minutes, but only while somebody else is connected. If nobody is by then, it happens
as soon as somebody else connects or sits down. Whoever is back in time keeps the seat, and is still
ready if they were; the next time they are gone, the time starts anew. When the host leaves or loses
the seat, the next person who is connected is the host. A waiting room nobody is connected to ends
after ten minutes.

## The record

Every game is stored move by move, and **a move is stored before anybody sees it**. When that fails, the
player who made it gets `INTERNAL`, nobody gets a view, and the table is as it was: the same move can be
sent again. A move of the server's own, for a bot, an away seat or a missed deadline, is made again after
5 seconds, and a missed deadline still counts once. In the rare case that the server can't tell whether a
move was stored, a later view shows it if it was.

**Leaving a running game** is stored in the same way. When that fails, the answer is `INTERNAL` and you keep
the seat. A seat in a waiting room or at a finished game is not stored, so `castle.leave` always frees it.
When the server can't read your home page after `castle.leave` or at the end of a game, it leaves
`castle.home` out, and your next `hello` brings it. Until then the last one the page has may be old: after a
`null` lobby there is no game to jump back into, whatever its `running` says.

**A deal the server can't tell about** is refused with `INTERNAL`, and may be stored all the same. Then you
have a game that no table knows of, and can't be dealt another one: `castle.solo` is answered with
`ALREADY_SEATED`, and the connection is closed with 1011. The next `hello` leads to that game, unless it was
dealt in a waiting room that is still there. Whoever has left that room gets a `null` lobby until the room is
gone or its host starts again: that start is refused with `INTERNAL`, and everybody in the room has their
connection closed with 1011. After that, `hello` leads to the game.

In another waiting room it shows when the host starts: whoever has such a game loses the seat, and their
connection is closed with 1011. The others get the new `castle.lobby`, and a host who is still there gets
`NOT_READY`.

**After a restart of the server**, a running game is as it was: the same seats, names, bots and level, who
is away and how many of their cards the server took, whether the extra cards are in it, seats given up, the join code, and an open choice with
the same options. The clock that was running starts anew with its full length. The page notices only that
its connection was lost, and `hello` is answered with the view. Nobody has to come back: the ten minutes
without a person at the table begin with the restart.

Waiting rooms and results on display are not stored. After a restart they are gone, and `hello` is
answered with a `null` lobby.

**The result** is stored together with the last move, once. `Home.record` counts the finished games, solo and
online, in which a player kept the seat and the server took fewer than five cards for them.

## Card data

The 78 cards and the twelve extra ones reach the page as a generated file, `cards.ts`, under
`web/src/protocol/generated/castle/`. A card id is a number: 0 to 38 are Castle cards, 39 to 77
Village cards. The extra cards are 78 to 83 (Castle) and 84 to 89 (Village). Names are not in it.

A game is dealt with the 78 cards, or with all 90 when its table was set up with the extra cards.

```ts
type Shield = 'nobility' | 'faith' | 'scholarship' | 'military' | 'crafts' | 'peasantry';
type Deck = 'castle' | 'village';
type Unit = 'gold' | 'keys';
interface CardInfo {
  id: number; slug: string; deck: Deck; cost: number; shields: Shield[]; messenger: boolean;
  effects: Effect[]; either: boolean; score: Score; purse: number | null; padlock: Effect | null;
}
type Effect =
  | { kind: 'gain'; unit: Unit; amount: number; per: Tally | null; neighbour: boolean }
  | { kind: 'everyone'; unit: Unit; amount: number }
  | { kind: 'opponents'; unit: Unit; amount: number }
  | { kind: 'purses'; gold: number }
  | { kind: 'fillTwo' }
  | { kind: 'discard'; from: Deck; unit: Unit }
  | { kind: 'discount'; castle: boolean; village: boolean }
  | { kind: 'newRow'; keys: number; per: Tally | null }
  | { kind: 'beside' };
type Tally =
  | { kind: 'shields'; of: Shield[] }
  | { kind: 'types' } | { kind: 'missingTypes' }
  | { kind: 'cards'; deck: Deck }
  | { kind: 'placed' } | { kind: 'empty' }
  | { kind: 'oneShield' } | { kind: 'twoShields' }
  | { kind: 'cost'; is: number } | { kind: 'costFrom'; least: number }
  | { kind: 'purseCards' } | { kind: 'discountCards' }
  | { kind: 'prices' } | { kind: 'differentPrices' } | { kind: 'padlocks' };
type Area = 'castle' | 'row' | 'column' | 'cross';
type Place = 'topRow' | 'middleRow' | 'bottomRow' | 'leftColumn' | 'middleColumn' | 'rightColumn' | 'corner' | 'edgeMiddle';
type Score =
  | { kind: 'per'; points: number; tally: Tally; area: Area }
  | { kind: 'set'; points: number; of: Shield[] }
  | { kind: 'pair'; points: number }
  | { kind: 'three'; points: number; village: boolean }
  | { kind: 'at'; points: number; place: Place }
  | { kind: 'without'; points: number; shield: Shield }
  | { kind: 'faceDown'; points: number }
  | { kind: 'keys'; points: number }
  | { kind: 'purse' }
  | { kind: 'allPurses' }
  | { kind: 'any'; points: number; tally: Tally; area: Area }
  | { kind: 'noneOf'; points: number; tally: Tally }
  | { kind: 'allUp'; points: number };
```

| Type | Meaning |
| --- | --- |
| `Shield` | One of the six shield types |
| `Deck` | Which of the two decks, and which row |
| `Unit` | What an effect pays in |
| `CardInfo` | One card: its `id`, `slug` (for file names), `deck`, printed `cost`, `shields`, whether it moves the Messenger, its `effects`, `either` (true: you get one of the two, "or"), how it scores, `purse`, the most gold its purse holds, or `null`, and `padlock`, what its owner can do once with the key on it, or `null`. A card with a padlock has no `effects` |
| `Effect` | What happens when the card is placed face up, or when its padlock is used (below) |
| `Tally` | What is counted (below) |
| `Area` | Where it is counted: the whole castle, the card's row, its column, or both (`cross`, the card itself once) |
| `Place` | A position that scores; `edgeMiddle` is the middle of an edge |
| `Score` | How the card scores at the end (below) |

| `Effect.kind` | Meaning |
| --- | --- |
| `gain` | You gain `amount` of `unit`, once for each thing `per` counts, or once when `per` is `null`. `neighbour`: counted in the castle of the neighbour that gives more |
| `everyone` | Every player gains `amount` of `unit` |
| `opponents` | Every other player gains `amount` of `unit` |
| `purses` | `gold` goes onto each of your purses |
| `fillTwo` | Two of your purses are filled |
| `discard` | Throw away one card of the row `from`; gain its printed cost in `unit` |
| `discount` | Later cards cost 1 gold less: Castle cards (`castle`), Village cards (`village`) |
| `newRow` | Only a padlock: throw away the three cards of a row you pick and turn up three new ones. You gain `keys` keys for each thing `per` counts on the cards thrown away; none when `per` is `null` |
| `beside` | Only a padlock: do what a card above, below, left or right of this one does ([Padlocks](#padlocks)) |

| `Tally.kind` | Counts |
| --- | --- |
| `shields` | Shields of the types in `of` |
| `types`, `missingTypes` | Different shield types present; types absent |
| `cards` | Cards of `deck` |
| `placed`, `empty` | Filled spots; empty spots |
| `oneShield`, `twoShields` | Cards with one shield; with two |
| `cost`, `costFrom` | Cards with printed cost `is`; with printed cost `least` or more |
| `purseCards`, `discountCards` | Cards with a purse; with a discount |
| `prices`, `differentPrices` | The printed costs together; different printed costs, 0 among them |
| `padlocks` | Cards with a padlock, used or not |

| `Score.kind` | Scores |
| --- | --- |
| `per` | `points` for each thing `tally` counts in `area` |
| `set` | `points` for each complete set of the shields in `of` |
| `pair` | `points` for each pair of one Castle and one Village card |
| `three` | `points` for each three identical shields, or, when `village` is true, each three Village cards |
| `at` | `points` if the card lies at `place` |
| `without` | `points` if the castle has no `shield` |
| `faceDown` | `points` if the castle has a face-down card |
| `keys` | `points` for each key |
| `purse` | 2 points for each gold on this card's purse |
| `allPurses` | 1 point for each gold on all your purses |
| `any` | `points` once if `tally` counts at least one in `area` |
| `noneOf` | `points` if `tally` counts nothing in the whole castle |
| `allUp` | `points` if no card of the castle lies face down |

## What is never sent

- The order of either deck.
- The front of a face-down card, to anyone, its owner included.
- Another player's points, before the count.
- Another player's `mine` numbers, choice options or padlock options.
- The cards a new row would bring, before it is there.

Shuffles use the operating system's randomness. Bots get the view a player in that seat gets.
