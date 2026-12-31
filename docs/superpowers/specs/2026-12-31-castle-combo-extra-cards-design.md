# Castle Combo: twelve extra cards with padlocks

Approved by the owner on 2026-12-31, with one change to what was proposed: **the extra cards are off by
default, and are turned on in the game settings.**

It adds to `2026-12-26-castle-combo-design.md`. What that document says still holds; this one says only what
is new.

## Intent

The owner plays the card game with a small expansion of twelve cards and wants our game to have the same. The
repository is public, so nothing printed is copied: the prices, shields and rules work the same, and the
characters, names, pictures and words are our own.

## Goals

- A game can be dealt with 78 cards, as today, or with 90.
- The rules of the twelve cards are right, also in the rare cases listed below.
- Every use of a padlock shows what it brings, and why, before you confirm it. That is what our game does for
  every other move.
- Bots use padlocks sensibly. A timed-out or absent player loses nothing they could have had.

## Not goals

- No choice of single cards: all twelve or none.
- No change to a game with the 78 cards. Every stored game replays as before.
- The setting is not remembered from one visit to the next. It starts off each time.

## What would make it a failure

- Somebody gets the extra cards without having turned them on, or joins such a table without being told.
- The table waits at the end of a turn although there is nothing to decide.

## The setting

"Extra cards", **off** unless turned on.

| Where | What there is |
| --- | --- |
| Home, the card "Solo" | A picker "Extra cards" beside the bot skill: "Off", "On" |
| Home, "Open a table" | The same picker |
| Waiting room | The host can change it there, as they change the bot skill. Everybody else reads it |
| Home, open tables | A table that has them says so in its line |
| "Play again" | Keeps it: solo starts with the same setting, and an online table goes back to its waiting room with it |

A game that is running keeps the cards it was dealt with, also over a restart of the server.

## The rules

**Set-up.** Six more cards are shuffled into each deck, which makes 45 Castle and 45 Village cards. The rest
stays as it is.

**The padlock.** Each of the twelve has a padlock ability in place of an effect that happens at once.

1. Placed face up, the card gets a key from the supply. It lies on the card, not with your keys.
2. That key, and no other, pays for the card's ability. So each ability is used once a game.
3. You can use **one** padlock a turn, on your own turn, also that of a card you have just placed:
   - before you take a card, before or after you spend a key; or
   - at the end of your turn, when the rows are full again. If you still can then, you are asked: use a padlock,
     or end the turn.
4. A key that still lies on a card at the end of the game joins your keys before the castles are counted.

**What the abilities do.**

- *Gain:* gold for what is counted, in your castle or in the castle of the neighbour that gives more.
- *New row:* throw away the three cards of the Castle or the Village row, and turn up three new ones. With three of
  these cards you also gain keys for what was on the cards you threw away.
- *Use a card beside it:* do what a card above, below, left or right of it does. That card keeps its own key. A
  discount can't be used this way: it already works.

**New ways to score.** The sum of the printed prices in the card's row or column, its own included. Points for
each different printed price. Points if there is at least one shield of a kind in the row or column. Points if
no card has a discount, or none has a purse, or none lies face down. A face-down card has no price.

### The cards

Ids go on from the 78, so that stored games stay valid. Shields by their first letters.

| Id | Slug | Deck | Price | Shields | Messenger | Padlock | Points |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 78 | `cartographer` | Castle | 3 | Sch | | 1 gold for each Castle card | 2 for each card with one shield |
| 79 | `ambassador` | Castle | 7 | Nob | yes | New row | The prices in its row |
| 80 | `relic-guard` | Castle | 0 | Mil | | 2 gold for each Faith | 5 if there is a Faith in its row |
| 81 | `bell-ringer` | Castle | 1 | Fai | yes | 2 gold for each Military | 8 without a discount card |
| 82 | `grand-archivist` | Castle | 8 | Nob Fai Sch | yes | New row, 2 keys for each Crafts thrown away | 3 for each different price |
| 83 | `seal-cutter` | Castle | 0 | Cra | | New row, 3 keys for each discount card thrown away | 5 if there is a Scholarship in its column |
| 84 | `auctioneer` | Village | 7 | Cra | yes | New row | The prices in its column |
| 85 | `puppeteer` | Village | 4 | Sch | | Use a card beside it | 7 if there is a Military in its row |
| 86 | `night-watchman` | Village | 4 | Pea | | 1 gold for each Castle card of a neighbour | 4 for each padlock card |
| 87 | `tax-collector` | Village | 3 | Mil | | New row, 3 keys for each purse card thrown away | 10 without a purse card |
| 88 | `matchmaker` | Village | 1 | Pea Pea | yes | Use a card beside it | 3 if there is a Nobility in its column |
| 89 | `village-elder` | Village | 5 | Mil Cra Pea | yes | New row, 2 keys for each Scholarship thrown away | 12 without a face-down card |

A card with three shields counts neither as a card with one shield nor as one with two.

### My calls where the rules are silent

The rules above come from a third-party rules page. **If the owner's printed sheet says otherwise, it wins.**

- The player picks which of the two rows is replaced. A row that has left the game can't be.
- A padlock card placed face down gets no key.
- A padlock is not the key action of the turn: you can do both.
- A price of 0 is a price of its own where different prices are counted.
- "Use a card beside it" can use another padlock card's ability, but not another card that itself uses a card
  beside it. It never moves the Messenger.
- A use that brings you nothing and changes no row is not offered. So nobody is asked at the end of a turn about
  a padlock that could only waste a key.

## Approaches

How a padlock is used:

1. **One move that names the card and the way it goes** (picked). The server sends each padlock you can use together
   with all its options and what each brings. The page lets you look, change your mind and go back, and sends one
   move. The game has one new state only: the end of a turn.
2. Use the padlock first, decide afterwards, as with a card that asks when it is placed. It shares that code, but
   the use can't be taken back once you see the options, and the game has to remember where it was interrupted.
3. Two moves, "choose the card beside it" and then "choose what it does". Smaller lists, but the server would have
   to hold a half-finished use, over a restart too.

Where the setting lives:

1. **On the table, read from the deal once a game runs** (picked). The stored deal lists every card, so it already
   says which game it is, and no database change is needed.
2. A column in the database. A second copy of something the deal says, which could disagree with it.

## The engine

- `CardInfo.padlock: Option<Effect>`. The twelve have no `effects`.
- New `Effect`s: `NewRow { keys, per }` and `Beside`.
- New `Tally`s: `Prices` (the sum of the printed prices), `DifferentPrices`, `Padlocks`.
- New `Score`s: `Any { points, tally, area }` (at least one), `NoneOf { points, tally }`, `AllUp { points }`.
- `Placed.key: bool`: a key lies on the card.
- `Phase::Padlock`: the active seat has placed its card and the rows are full; it may use a padlock or end the turn.
  The phase comes only when a padlock can be used.
- `Intent::Unlock { at, option }` and `Intent::EndTurn`.
- `Happening::Unlock { seat, at, beside }` and `Happening::EndTurn { seat }`; `at` and `beside` are places in the castle.
- **Points so far** count a key on a card as one point, because it joins your keys at the end. So using a padlock
  costs a point, and the numbers say so.
- When all turns are played, keys on cards go to their owners. It is told as `Happening::Keys { seat, from }`, so that
  it can't be mistaken for the gain of a last card.
- `Game::new` takes whether the extra cards are in. `deal` accepts the 78 or the 90 cards and nothing else.

## What each player is sent

- `View.extra`: the extra cards are in this game. A public fact.
- `Placed.key`: a key lies on this card. Public. Always false face down, so it tells nothing about a hidden card.
- `View.padlocks`: the padlocks **you** can use right now with their options. Nobody else is sent them, and
  nothing in them tells which cards a new row would turn up.
- `Option.beside` and `Option.row`: whose ability it is, and which row it replaces.

The contract is `docs/castle-protocol.md`. An older page can't draw the new cards, so the protocol becomes 3.

## The page

- **The card.** The strip under the picture begins with a padlock and then has the ability's signs. Three shields
  share the banner.
- **In a castle** the key lies on the card. When it is used, the padlock stands open.
- **Before you take a card,** a padlock you can use is a button on its card in your castle, and a third button with a
  padlock stands beside the two for keys. It opens in the place of the two rows, as a card's choice does: each way with what it
  brings and where your points go, one button that does it, and a way back.
- **At the end of the turn** the same place asks: the padlocks you can use, and "End turn".
- **A card beside it:** first which card, then, only if that card asks something itself, which way.
- Rules page: a topic "Padlocks", the new signs in the legend, and the twelve cards under a heading of their own in
  "All the cards".
- The count at the end explains the new ways to score as it explains the others.
- The pictures are drawn new, in the style of the 78 and with the same brief.

## Bots

- **Easy** uses a padlock only at the end of a turn when it adds points.
- **Normal** and **Hard** use one when the gold pays for a clearly better card now, when it adds enough points for how
  long it could still wait, and, for a new row, when the cards in reach are poor.
- Hard also gives an unused padlock a small value when it buys a card.
- A bot decides from its own view only.

## Time

At the end of a turn there are 30 seconds, as for a choice. A missed deadline is played by a Normal bot, as
everywhere else.

## Done when

- Every rule above has a test, each of the twelve cards has one of its own, and random games with the 90 cards play to
  the end and replay from their record.
- The leak tests cover `padlocks`, `Placed.key` and the order of the decks in a game with extra cards.
- A record written before this change still replays.
- A game with the extra cards runs to its count in the browser, solo and online, on a phone and on a wide window, in the
  light and the dark theme.
- The frames in `design/web.quill` show the new states.
