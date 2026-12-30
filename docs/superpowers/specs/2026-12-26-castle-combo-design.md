# Castle Combo on GameOn: design

2026-12-26. Status: approved by the owner on 2026-12-26. Nothing is built yet.

Screens: the ninety-three `Castle-*` frames in `design/web.quill`, listed under [Screens](#screens).
Card pictures: `design/card-art/castle-combo/`.
"My call" marks a choice the designer made that the owner has not been asked about.

## Intent

Add Castle Combo as the third game on the shelf, after Skull King and Ocho. It is a 2 to 5 player
drafting game: nine turns, nine cards, one 3 by 3 castle. It should feel like it was always part of
GameOn: the same frame, the same table colours, the same way of sitting down, and a finish as good
as Skull King's.

It also brings something the shelf lacks. Skull King hides cards and Ocho is quick matching. Here
everything lies open and the fun is in seeing how cards add up. So the screens have one main job:
**show what a card would do for you before you take it.**

## Goals

- Play solo against 1 to 4 bots, or online with 2 to 5 seats, at an open table or by a code.
- A first-time player finishes a game without opening the rules.
- On a phone, the two rows, your castle, your gold and keys and the main button fit on one screen
  without scrolling, down to 360 by 664: a small phone with the browser's bars showing.
- The server decides everything, as for the other two games.

## Not in this version

Scoring a game played with real cards, the shared display, one phone passed around, ranked play,
playing without a connection, and the 12-card expansion. The first four are good next steps, and
nothing here should block them.

## What would make it a failure

- Players do sums in their head because the screen doesn't show the points.
- The screen shows a number and nobody can say where it comes from.
- A card's effect happens and nobody can tell what changed.
- It looks like a different app from Skull King.
- It copies the publisher's art or card text.
- The cards look like app tiles. They are playing cards: upright, illustrated, with a back.

## Constraints

- `AGENTS.md` and `docs/agent-rules/` apply. Claude builds the page, the server and the designs; ChatGPT
  makes the pictures.
- **Name and rights.** The name, the art and the card text belong to Catch Up Games. The art here is
  original and the wording is ours. "Castle Combo" is a working title: the live site is the deployed
  `dev` build, and the publisher's permission for the name is still open. There is no switch: the game is
  always on (the owner, 2026-12-28). The game's name, the Messenger's name and all card names sit in one
  data file, so a change of names touches nothing else. Don't use code or images from the Game Park or Board Game Arena versions.
- **Green.** Every green button, the picked half of a switch and every progress bar is Duolingo's green,
  `--green` (`#58cc02`); main buttons have the `--green-d` (`#58a700`) edge. The paler `--lime` is only
  for points and for outlining what is in reach or picked, never the fill of a button. Labels on
  green are dark: white on this green is too faint to meet our contrast rule.
- Colours come from `web/src/styles/tokens.css`. One token is new: `--purple-bg`, `#f3e5ff` in
  light and `#2b2350` in dark, beside `--blue-bg` and `--gold-bg`.

## Approaches

**A. Its own game server, as Ocho has (picked, my call).** A `castle-engine` crate with the rules
and a `castle-server` process with tables, reached at `/castle/v1`. The page only draws. One copy of
the rules, nothing to keep in step, and solo and online are the same thing. The cost: solo needs a
connection, and there is one more process to run.

**B. A browser copy of the rules first, then a server copy.** This is how Skull King grew. Solo
works offline and the first playable version comes sooner, but there are two rule engines for 78
cards that must agree exactly.

**C. Score real games first.** The smallest build, and it reuses the shared display. But Castle
Combo is scored once, at the end, so it would be used for two minutes a game, and it wouldn't put a
playable game on the shelf.

A is picked because Ocho already proved that shape here, and because everything lies open: the
server can send each player exactly what every possible move would give, so the page needs no rules.

## Screens

| Frame | Size | Shows |
| --- | --- | --- |
| `Castle-Shelf` | 1440 × 900 | The shelf with three games, as first planned |
| `Castle-Games`, `Castle-Phone-Games` | 1440 × 964, 390 × 1034 | The shelf as it runs: the whole Games page with three games |
| `Castle-Landing`, `Castle-Phone-Landing` | 1440 × 900, 390 × 844 | The first screen of the landing page with three games |
| `Castle-Open-games` | 1440 × 900 | The open games while Castle Combo's server is gone: its table can't be joined |
| `Castle-Phone-Open-games-Other-tab`, `Castle-Phone-Open-games-Out-of-date` | 390 × 844 | The two other notes in the open games: the game is open in another tab, and the page is too old |
| `Castle-Home`, `Castle-Phone-Home` | 1440 × 900, 390 × 844 | The game's own page, light and dark |
| `Castle-Home-Narrow` | 1200 × 900 | The same page in a window 1000 to 1359 px wide: the bots and their skill in two rows |
| `Castle-Home-Online`, `Castle-Phone-Home-Online` | 1440 × 1229, 390 × 1055 | The same page with Online open: open tables, a code, a table of your own |
| `Castle-Home-Seat`, `Castle-Phone-Home-Seat` | 1440 × 900, 390 × 844 | The question before another game when you have a seat in a running online game. Two buttons under each other: the green one keeps the seat |
| `Castle-Phone-Home-Seat-Dark` | 390 × 844 | The same question in the dark theme |
| `Castle-Home-Solo-running`, `Castle-Phone-Home-Solo-running` | 1440 × 900, 390 × 844 | The question when you have a solo game running: keep it or end it |
| `Castle-Phone-Home-Seat-waiting`, `Castle-Phone-Home-Seat-over`, `Castle-Phone-Home-Seat-gone` | 390 × 844 | What the question says while your table waits to start, when the game ends under it, and when the seat is gone (then "Cancel" is the green one) |
| `Castle-Phone-Home-Unreachable` | 390 × 844 | The home while the server can't be reached |
| `Castle-Home-Note`, `Castle-Phone-Home-Note` | 1440 × 900, 390 × 844 | The home with a note: your seat is gone |
| `Castle-Home-Notes`, `Castle-Phone-Home-Notes` | 1851 × 286, 1266 × 286 | The three notes, light and dark: the seat is gone, the guest session ended, you were signed out |
| `Castle-Phone-Unreachable`, `Castle-Phone-Out-of-date`, `Castle-Phone-No-answer` | 390 × 844 | The notices in place of the page: the server can't be reached, the page is too old, and not even GameOn answers |
| `Castle-Lobby-Host`, `Castle-Phone-Lobby-Host` | 1440 × 900, 390 × 1198 | The waiting room of the host |
| `Castle-Lobby-Guest`, `Castle-Phone-Lobby-Guest` | 1440 × 900, 390 × 921 | The waiting room of a guest |
| `Castle-Lobby-Host-Dark` | 1440 × 900 | The host's waiting room in the dark theme |
| `Castle-Table` | 1440 × 900 | The wide table with a card picked |
| `Castle-Table-Five` | 1440 × 900 | The wide table with five players, nothing picked: the foot tells the last move |
| `Castle-Phone-Your-turn` | 390 × 844 | Your turn, nothing picked: the foot tells the last move and what it gave you |
| `Castle-Last-move`, `Castle-Phone-Last-move` | 1602 × 640, 1266 × 768 | The line of the last move: in the foot of your turn without a gain, with one, with a long name, and the instruction in its place; and in the row while others play. On the phone also 360 wide |
| `Castle-Who-begins`, `Castle-Phone-Who-begins` | 1488 × 432, 1266 × 220 | The line under "Turn 1 of 9" that says who begins: another player, you, and a long name. On the phone also a guest, and 360 wide |
| `Castle-Guests`, `Castle-Phone-Guests` | 1440 × 900, 390 × 844 | Four and three guests: their tiles show the number of the name |
| `Castle-Loading`, `Castle-Phone-Loading` | 1440 × 900, 390 × 844 | The table before the first message: its own shapes, no words |
| `Castle-Phone-Place` | 390 × 844 | A card picked, points on every open spot |
| `Castle-Phone-Growing` | 390 × 844 | The same with a castle two wide: four columns to choose from, and a card that loses points |
| `Castle-Phone-Face-down` | 390 × 844 | The same card placed face down |
| `Castle-Phone-Castle-pick` | 390 × 844 | A card of the Castle row picked: its words stand under the row |
| `Castle-Phone-Waiting` | 390 × 844 | Another player's turn, their clock, the last move and what it gave you, the Castle row in reach |
| `Castle-Away`, `Castle-Phone-Away` | 1440 × 900, 390 × 844 | Five players, two of them away, while another one decides: until then the row has two cards. Its pile is used up |
| `Castle-Leave`, `Castle-Phone-Leave` | 1440 × 900, 390 × 844 | The question before you leave an online game. A solo game is left without one |
| `Castle-Small-Your-turn`, `Castle-Small-Place` | 360 × 664 | The same table on a small phone, five players |
| `Castle-Small-Too-expensive` | 360 × 664 | A card you can't pay in the row out of reach: a red cross on the coin in its line |
| `Castle-Phone-Too-expensive` | 390 × 72 | The switch under a picked card you can't pay: its price, and what you have |
| `Castle-Small-Four-rows` | 360 × 664 | A castle two by two with a card picked: four rows and four columns of spots, cards 37 px wide |
| `Castle-Phone-Card` | 390 × 844 | One card explained in words |
| `Castle-Choice`, `Castle-Phone-Choice` | 1440 × 900, 390 × 844 | An effect that asks you to choose: gold on your purse, or keys, with the reasons and the points under each |
| `Castle-Choice-Discard`, `Castle-Phone-Choice-Discard`, `Castle-Small-Choice-Discard` | 1440 × 900, 390 × 844, 360 × 664 | The Gravedigger: one of three cards to throw away, one chosen |
| `Castle-Choice-Purses`, `Castle-Phone-Choice-Purses` | 1440 × 900, 390 × 844 | The Steward: two purses to fill, tapped in your castle. Both chosen on the wide one, one of two on the phone |
| `Castle-Last-gold`, `Castle-Phone-Last-gold` | 1440 × 900, 390 × 844 | After the ninth turn: where the gold you have left goes. Nothing chosen on the wide one, 2 gold put on purses by tapping on the phone |
| `Castle-Last-gold-Waiting` | 1416 × 176 | The foot while others still say where their gold goes: several of them, one, and on a phone |
| `Castle-Out-of-reach`, `Castle-Phone-Out-of-reach` | 1440 × 900, 390 × 844 | Your turn with a card picked in the row the Messenger isn't at |
| `Castle-Notices`, `Castle-Phone-Notices` | 1602 × 640, 1266 × 520 | The foot five times: the picked card was taken, a move was refused, no connection, and a move got lost, on your turn and under a choice |
| `Castle-Clock`, `Castle-Phone-Clock` | 2436 × 332, 2094 × 272 | Your own clock at the right end of the foot: on your turn, beside the button, in the last 15 seconds with the number, under a choice. And another player's last 15 seconds, round their picture |
| `Castle-Small-Clock` | 360 × 664 | Your clock on a small phone, beside a picked card that still asks: each number is the most your score gains there |
| `Castle-Table-plays`, `Castle-Phone-Table-plays` | 1774 × 332, 1266 × 272 | The foot after your time ran out, and while you are away, with "I’m back". And the line of the last move when the table made it for you |
| `Castle-Connection-lost`, `Castle-Phone-Connection-lost` | 1440 × 900, 390 × 844 | The box over the darkened table when the connection is gone |
| `Castle-Connection-boxes`, `Castle-Phone-Connection-boxes` | 1800 × 294, 1488 × 294 | The other four boxes in that place: trying again, a solo game, another tab plays, the page is too old |
| `Castle-Phone-Rival` | 390 × 844 | Another player's castle |
| `Castle-Count` | 1440 × 900 | The count, halfway through your castle |
| `Castle-Phone-Counting` | 390 × 844 | The same moment on a phone |
| `Castle-Win`, `Castle-Phone-Win` | 1440 × 900, 390 × 844 | The winning screen: the winner, the scoreboard and the achievements |
| `Castle-Phone-Win-Shared` | 390 × 844 | The same with a shared first place: two winners, each with a crown |
| `Castle-Result` | 1440 × 900 | A castle looked at from the winning screen: its cards and what its player won |
| `Castle-Phone-Count` | 390 × 844 | The same on a phone |
| `Castle-Result-Shared`, `Castle-Phone-Result-Shared` | 1440 × 900, 390 × 844 | A castle after a shared first place: a small crown on each winner's picture |
| `Castle-Result-Notices`, `Castle-Phone-Result-Notices` | 1784 × 416, 1236 × 328 | The end of such a castle's page without a connection, and when the others already play again. On the phone also an achievement in two lines, 360 wide |
| `Castle-Cards` | 1440 × 1120 | How a card reads, every sign, the rarer ones in a group of their own, every state |
| `Castle-Deck` | 1440 × 760 | 27 of the 78 fronts and the back: the pattern for all of them, which the page builds itself |
| `Castle-Rules`, `Castle-Phone-Rules` | 1440 × 1116, 390 × 894 | The rules in short, every sign, and all the cards under two tabs, light and dark |
| `Castle-Phone-Rules-Cards` | 390 × 1125 | The same page on a phone, further down: every sign, and the cards |

Low windows on a wide screen have no frame. There the letters get smaller first; the sentence under
your points goes down to 13 px and then says the same in fewer words ("If the game ended now"). On a
phone the line of the last move, in the row while others play, may break inside a sentence: nothing of
it is cut, and the name stays.

The game's name is set like Skull King's: Pirata One, the second word green (the `logo` class).

Both tables are always dark, as Skull King's is. The shelf and the home page follow the theme.

### Shelf

The third live card has a purple backdrop, a fan of three cards, "Build a castle in nine cards" and
"2–5 players". The running Games page keeps its layout: where `Castle-Shelf` arranges things
differently, the running page wins. What changes is that four places written for exactly two games
take a list: the live cards on Games, the doors on the landing page, the filter over the open games,
and the game picker beside "Have a table code?". An open Castle Combo table appears in the same list
as the others; if its server can't be reached, the other games' tables still show.

### Home

Skull King's layout: name, "Jump back in" when a game is running, your record, three lines of rules
on the left; the fan and Play on the right. Solo opens to the number of bots (1 to 4, 3 chosen) and
their skill (Easy, Normal, Hard). Online opens to: open a table (2 to 5 seats, open or private),
open tables, and join with a code. The waiting room is Ocho's, with the same add-a-bot control and
without the team and match settings. The record shows games, wins and best castle, and is left out
until there is one finished game; on a phone it sits below the last row. A shared first place counts
as a win.

"Rules and all the cards" opens one page: the rules in short, as Ocho has them, and below them every
card front, Castle and Village under two tabs. The same page opens from the table's book icon, on a
phone from the menu at the top right, which also holds the sound switch. It is drawn in
`Castle-Rules`, and for a phone in `Castle-Phone-Rules` and `Castle-Phone-Rules-Cards`.

### Table

On a phone, from the top: leave, progress and turn, the rivals, the two rows, your castle, the
button. On a wide screen the rows, your castle and the rivals' castles stand side by side. From
1024 px the wide layout applies; below that, the phone layout, centred.

- The first player is drawn at random, so the table says who it is: "Calico begins" or "You begin", under
  "Turn 1 of 9" (`Castle-Who-begins`). The line stands there until your first turn is over, because until
  then the others can have a card more than you. Nothing moves when it goes. On a phone a long name is cut
  so that "begins" stays. It is read aloud once, when the game starts.
- The Messenger stands beside his row, next to its draw pile. That row is outlined and bright, and its
  title says so: "Messenger is here: take a card".
- The Castle row is always above the Village row. When the Messenger walks, only he and the light around
  his row go to the other one. On a wide screen nothing else moves: the row out of reach is dimmed but
  readable, and a dashed ring keeps his place there free.
- A phone has no room for two whole rows. The one out of reach shows its upper part: price, shields and
  Messenger sign, and a tap opens a card. When he walks, his row opens and the other one folds, and
  they keep their order.
- A price is shown after your discounts, with a small dark "−1" hanging on the coin.
- The price always stands on a gold coin. On a card you can't afford a small red cross sits at its edge.
  Picking it chooses "Face down" for you, and "Face up" says what you have: "4 gold, you have 1".
- The three cards you may take always stay bright, also while one of them is picked, so you can go on
  comparing. The picked one rises 8 px and gets a green outline. Only the other row is dimmed.
- In a castle a card shows only its scoring sign and what it is worth now. Its effect is over. A card
  with a purse shows the gold that lies on it ("3 of 5") instead of the sign. Gold you only hold is
  never shown on a purse: you put it there yourself, after the last turn.
- Your gold, keys, discounts and points stand in one line above your castle. Under the points is
  always one line that explains them.
- Rivals show gold, keys and a small castle, with a face-down card in the blue and gold of the back.
  Tap one to see it in full. Their points are never shown before the count, and the server doesn't
  send them (my call: it keeps the finish exciting).
- A guest's name that doesn't fit into a tile is shortened to its number: "4877". The foot, the line of
  the last move and spoken names stay "Guest 4877".
- With four rivals, a phone shows four narrower seats: a coloured dot, name, gold and keys, without
  the small castle. On a wide screen the four castles shrink to fit the same column.
- **Low screens.** Below 844 px of height the phone table gives way in this order: castle cards shrink
  from 67 to 50 px wide, then the row out of reach becomes one line (price, shields, name), then the
  words for a picked card take the place of the rivals. `Castle-Small-*` shows all three. Below 664 px
  the page scrolls, with the main button always in view.

## A turn

1. **Spend a key, if you like.** "Move Messenger" or "New cards", once a turn, before you take a
   card. New cards replaces the Messenger's row. Both ask nothing further. Both are off when you
   have no key or have used your one.
2. **Pick a card** in the bright row. It rises, and every spot where it can go shows the points it
   would add. Two lines say in words what it does **now** and what it scores at the **end**; the "i"
   beside them opens the card in full, and so does a long press or a tap on the lifted card. On a
   phone these words take the place of the other row, so they stand under a card of the Castle row
   (`Castle-Phone-Castle-pick`); on a wide screen they take that of the two key buttons.
   "Face up: pay 4" and "Face down: free, +6 gold, +2 keys, scores 0" switch the numbers. Picking is
   only on your screen: tap another card or ✕ to put it back.
3. **Pick a spot.** The card appears there and your points, gold and keys show before and after. One
   line says what the number is made of: "+8 = Monk 6 + 2 keys".
   The spot that adds most is chosen for nobody: the numbers are shown, no advice is given.
4. **Place it.** The button names the card and the price. Tapping the same spot twice does the same.
   Placing, spending a key and deciding are all final.
5. **The effect plays by itself**: gold or keys fly from the cards that earned them. If it needs a
   decision, the choice takes the place of the two rows, so your castle stays in view.
6. **The Messenger walks** if the card has his sign, the row fills up, and the turn passes.

Nine effects can ask for a decision:

| Cards | Decision |
| --- | --- |
| Banker, Barbarian, Bombardier, Militiaman, Blacksmith | One of two gains, each with the points it leads to |
| Steward | Which two purses to fill, only when more than two have room |
| Gravedigger, Guildmaster, Executioner | Which card in the other row to discard, each with what it gives |

Nothing is chosen beforehand: the button reads "Choose one" until you do. Gold for a purse says so
("It stays on your purse"), because it never reaches your counter.

One decision is no effect: after the ninth turn everybody with gold left and room on a purse says where
that gold goes (see The finish).

"Neighbour" means the player to your left or right, whichever gives more. The server picks the
better one; there is never a reason to want less.

### Points so far

"23 points so far" means: the score if the game ended now, by the end rules, with loose gold counted
into purses and one point per key. The gold is not on the purses: this is what your castle is worth if
you put it there after the last turn, and the line under the points says so. A position ("bottom row") counts only once it is settled: rows
when the castle is three high, columns when it is three wide. The number on a spot is the points so
far after placing there, minus the points so far now. If the card asks for a decision, the number
takes the choice that gives the most points.

**Every number has a reason.** The line under the points reads "What you would score if the game ended
now" when nothing is picked, or "Your score now if you put your gold on purses" while you hold gold and
have a purse with room. It reads "Each number is what your whole score gains there" once a card is picked,
and the sum itself once a spot is chosen. The sum names the card, the keys gained, and every other
card whose points change: "+6 = Philosopher 10 − 4 from the Vicar (2 gold spent)". A card that would
lose points shows it on its badge in orange, "10 → 6", as soon as the loss is certain. If the sum is
too long for the line, it names the two biggest parts and "the rest".

A card face down scores nothing, but its keys do. So that its "+2" isn't taken for points of the card, a
key stands beside each number that comes from the keys alone, and the line says "+2 = 2 keys, 1 point
each. The card scores 0".

The server works out these numbers for every seated player after every change, for all six cards in
both rows, and sends each player their own. So you can plan while others play, with real numbers:
picking a card on someone else's turn shows its points on your spots, without the button to place it.
A card explained in words gives the range over the open spots ("2 to 6 points"), never the best one.

### Where a card can go

A spot must touch one of your cards by a side, and no row or column may grow past three. The castle
has no fixed place until it is three wide and three high. While you choose a spot, a castle one or
three wide shows three columns, and one two wide shows four, so both sides are offered. Rows work the
same way. At four across the cards keep their size: a spot is 67 by 94 px on a phone and 50 by 70 px
on a small one. While four rows show, castle cards shrink so that the panel keeps its height, from 67
to 50 px wide on a phone and from 50 to 37 px on a small one, with every spot still at least 44 by
44 px to tap (a new frame, `Castle-Small-Four-rows`). Places you can't use are left blank, so a
castle two wide never looks four wide. At all other times the castle sits in its three by three. The
first card goes in the middle without asking.

### Time and leaving

The clock is Skull King's ring around the player's picture, with its own lengths: 60 seconds a turn,
30 for a decision, the same at every table. Yours stands at the right end of the foot. For the last
15 seconds the ring is orange, and yours shows the number. A missed deadline plays a Normal bot's
move for that turn. Two in a row mark the seat away, and an away seat is played after 1.5 seconds.
"I'm back" on the table, or any move, ends that. Solo has no clock. Bots take 0.8 to 1.5 seconds a
move. (My call; Ocho has no clock today.)

- **Solo:** ✕ goes home and keeps the game for "Jump back in". Starting a new one asks "End the game
  you have running?" and the old one leaves no result.
- **Online:** ✕ asks "Keep my seat" or "Give up my seat". Keeping it goes home, the clock runs on,
  and "Jump back in" returns to it. Giving it up puts a Normal bot there to the end, because an empty
  seat would change its neighbours' cards. That player gets no result.
- **Dropped connection:** the same as keeping the seat. A player gets no result when the server took
  the card for them in five or more of the nine turns, after a missed deadline or while they were
  away.
- **Nobody left:** after ten minutes without a person at the table an online game ends without
  results. A solo game is put away instead and comes back from the record.
- A player has one Castle Combo seat at a time. Opening or joining another table while seated offers
  these same two choices.

## The finish

1. "All turns are played. Say where your gold goes." Everybody with gold left and room on a purse decides
   that for themselves, all at the same time, with one clock of 30 seconds (none in solo). A tap on a
   purse in your castle puts 1 gold on it; a tap on a full one takes yours back. Two buttons do it at
   once: all that fits, and "Keep it". Nothing is chosen beforehand, and the points are those of the
   castle as it lies. The others see who is still choosing, and each decision as it is made. If the time
   runs out, or for a bot or somebody who is away, the table fills the purses in the order they were
   placed. If nobody has gold and room, this step is skipped. The owner asked for it on 2026-12-30:
   until then the gold ran onto the purses by itself.
2. Castles are counted from last place to first. Cards score in reading order. The scoring card is
   outlined, everything it counts is ringed with its share ("+2" on each of four crowns), and the rest
   dims. Beside the total stands "8 from the Jester" and one line of why. Then the keys. The bars move
   as it counts. A phone counts in the layout of `Castle-Phone-Count`, with the line of why where the
   achievements stand later.
3. The winning screen follows, `Castle-Win` and `Castle-Phone-Win`, as after a game of Skull King; the
   owner asked for that on 2026-12-28. The winner's picture stands before a slowly turning fan of light,
   under a crown, with "Ruler of the realm", "You win by 9" and the points. Then the scoreboard, from
   first to last, with gold, silver and bronze places and what the points are made of ("Cards 77 + keys
   4"), and the achievements as tiles. Ties go to the most gold outside purses, which then stands beside
   the points; after that the win is shared, and every winner has a crown.
4. It comes in step by step, in about four seconds: the crown drops, the places appear from last to
   first, and the achievements turn over one by one, each with a chime. Everybody hears the fanfare and
   sees the confetti, not only the winner. The buttons work at once. After a reload, or with reduced
   motion, all of it just stands there.
5. Picking a player shows how their castle scored, on a phone as `Castle-Phone-Count`, on a wide screen
   as `Castle-Result`: the castle, everybody's place, and what this player won (two on a phone, up to
   four on a wide screen). "Scoreboard" leads back.
6. "Play again" keeps the table and its people. "Leave" goes to the home page.

A castle takes about 8 seconds, and "Skip the count" jumps to the winning screen for you only. With reduced
motion each castle appears counted, one after the other.

There are six achievements, and every one that was earned is given, also several to one player. In this
order: Grand hall (the strongest row), Guest of honor (the best single card), Treasurer (the fullest
purses), Key keeper (the most keys left), Bargain hunter (the least gold paid for a castle) and Banner
bearer (the most shields of one kind). Two who are equal share one. None is given for a tie of more than
two, or for a value of 0. In 240 games between bots there were five or six each time.

## Cards

Proper playing cards, 5 to 7, laid out like the printed game's, so that whoever knows those finds
everything at its place. The owner asked for this on 2026-12-28, so that the cards are easier to read and
to recognise. The layout follows the printed cards; figures, banner, scroll and signs are our own
drawings. Castle is pale blue stone, Village pale wood.

- **Front.** The price top left, and hanging from it a banner with the name, read upwards: a blue cloth
  cut to a swallow's tail for Castle, a split brown board for Village. If the Messenger walks, his hat
  stands under the price in an arrow head that points to the row he goes to and has its colour: down and
  brown to Village, up and blue to Castle. Shields top right. The figure stands before a panel in the
  colour of its shield; two different shields quarter the panel in both colours, with a quiet outline of
  towers or houses on it. Under it, on the card itself, what happens now, with one line for each effect.
  At the foot a scroll with a red seal: what it scores at the end.
- **Names** show from 95 px wide, which is every card in a row, on phones too. Longer names have smaller
  letters. In the half-hidden row of a phone the name would be cut, so the banner is empty there.
- **The signs read like the printed game's.** The owner asked for this on 2026-12-28. The shapes and
  colours follow the printed cards; every sign is drawn by us. The six shields: Nobility blue with a
  crown, Faith purple with a cross, Scholarship green with a quill, Military red with crossed swords,
  Crafts orange with a hammer, Peasantry yellow with an ear of corn. Two shields stand in the printed
  order.
- **One sign, one meaning.** Points always stand on the same red wax seal: on the scoring line, on a
  card in a castle, in the count. Gold is always the coin with its number in it. A key is red; on a dark
  ground it is light red. A Castle card is a blue banner with a notch, a Village card a brown one with
  a slanted foot. A purse lies on its side with the most it holds written on it. Arrow heads at a shield
  say where it counts: left and right for the row, above and below for the column, all four for both. A
  discount is a gold ribbon with "−1" and the banner of its deck. The nine spots of a castle are one
  small grid, with a map pin on each spot that counts. Between signs stand short words: "per", "if", "or", "missing", "on each", "others".
- **Rarer signs.** Thirteen signs stand on only a few of the 78 cards. `Castle-Cards` and the rules page
  show them below the others as "Rarer signs", each with one short sentence. A small white card shows
  what a card must have to count.

  | Sign | In words |
  | --- | --- |
  | Different shields side by side on one white band | Each set of these shields |
  | Three brown shields with "=" on one white band | Every three shields alike |
  | Three brown banners on one white band | Every three Village cards |
  | Small card with one shield | Each card with one shield |
  | Small card with two shields | Each card with two shields |
  | Small card with a purse | Each card with a purse |
  | A purse with a coin on it | Each gold on any of your purses |
  | Small card with the gold ribbon "−1" | Each card with a discount |
  | Small card with a price, here 4 | Each card with this printed price |
  | Small card with the price "5+" | Each printed price of 5 or more |
  | A banner and three cards, the last with a red cross | Discard a card from that row and gain its price |
  | The words "fill 2" | Fill two of your purses to the top |
  | The word "all" | All players get it, you too |

- **The cards are the base game's.** 39 Castle and 39 Village cards, and nothing else: no expansion, and
  no setting for one. All 78 were compared with the printed cards on 2026-12-28.
- **In a castle** only the scroll is left, and the price gives way to today's points. Below 95 px the
  banner goes too, for more of the figure. At 37 px there is no room for the scroll either: the card
  shows its points and its shields only.
- **Back.** One for both decks: gold castle, crossed keys, midnight blue, with a plain margin so that
  the rounded corners cut nothing off. On a draw pile it has its deck's colour all round, and from 44 px
  wide a sash across it with what a card placed face down brings: 6 gold and 2 keys. In a castle it has
  neither: the server doesn't say which deck such a card came from. The owner can't look at it again.
- **Small castles** of rivals show only the pictures on their panels; below 20 px, squares in the decks'
  colours.

The figures were made with ChatGPT from our own descriptions, on a transparent ground. The card, the
panel, the emblem behind and every sign are drawn, never part of the picture, so a price or a rule can't
be wrong in the art. Everything is in `design/card-art/castle-combo/`: `figures/` cut out,
`fronts/` 27 of them finished at 1040 by 1456 in the look the cards had until 2026-12-28, `back.webp`, and
`tools/plates.py`, which builds the pictures of the page from them. All 78 characters and the Messenger are
done; `PROMPTS.md` there has the brief they were made with. The page gets each figure alone as a small web
picture, at most 120 KB each, loaded as needed, with its panel shown until then.

Six shields differ by picture as well as colour. `Castle-Cards` has every sign. Each card needs two
sentences in our own words: when you place it, and at the end. Write them from the card's data so
that sentence and rule can't differ, with the current value: "Now: 2 keys."

## States every screen needs

| State | What the player sees |
| --- | --- |
| Loading a table | `Castle-Loading`, `Castle-Phone-Loading`: the table's own shapes on its dark ground, in both themes: bar, rivals, two rows with cards, a castle of nine, foot. No spinner and no words; "Loading" is only spoken |
| Connection lost | Skull King's "Connection lost" box with "Try now", over the table |
| Can't reach the game | On its home: "Castle Combo can't be reached right now." and "Try again". The other games are not affected |
| No open tables | "No open tables right now. Open one and others can sit down." |
| Table gone or full | "That table is gone." and "That table is full." |
| Your turn | `Castle-Phone-Your-turn`, `Castle-Table-Five`, `Castle-Last-move`: while no card is picked and you have used no key, the line under "Your turn" tells the last rival's move and what it gave you: "Calico took the Innkeeper. You got 2 gold." Without a gain only the first sentence. On your first turn of a game, and after your own key, it says "Tap a card in the Village row" (wide: "Pick a card in the Village row"). The move is in the muted colour, the gain in light green. If both don't fit into one line, the gain takes a second one; a sentence breaks only when nothing else helps, and a long name that is cut with "…" keeps at least three letters. A notice takes the place of this line |
| Not your turn | `Castle-Phone-Waiting`: the title names who plays ("Anne is choosing"), the line below who comes next, the row shows the last move with its price and what it gave you: "Anne took the Innkeeper for free. You got 2 gold." Any card can be picked to plan ahead, and any castle opened |
| A move is refused | The card returns to the row, with one line saying why |
| An old page | "Reload to update", as Skull King has it: the first message carries a version number |

## What moves

A card flies from the row to its spot (420 ms, as in Ocho). Gold and keys fly to your counters
(300 ms). The Messenger walks between the rows (400 ms), and once he is there the light goes over to his
row (300 ms). A row slides to fill a gap. The points count up. On a phone the rows open and fold with
the light. Nothing else moves. With reduced motion things appear in place. Sounds reuse Skull King's
for a card, coins, your turn and the win; the key needs a new one.

## Server and messages

The exact names are fixed in a new `docs/castle-protocol.md`, written before either side builds, in
the style of `docs/ocho-protocol.md`. It must carry:

- **From the page:** a version number first; open, join, join an open table, give up the seat,
  ready, start, play again, add or remove a bot, bot skill, "I'm back"; and four moves: use a key
  (move or new cards), take (which card, which spot, face up or down), choose (which option), and
  after the last turn how much gold goes on each purse. No message names a seat.
- **To every seat:** both rows, the Messenger, how many cards are left in each deck and discard,
  every castle with gold, keys, purses and discounts, whose turn and its deadline, any open
  decision, and a list of what just happened for the animations.
- **To each player, about their own castle:** each card's points now, the points so far, and for all
  six cards in the rows the price, what the effect would give, and for each spot and way up what
  gold, keys and points become, and the parts of that sum: the card, the keys, and each other card
  whose points change. The page never works out a reason itself. At most 6 cards, 12 spots and two
  ways up.
- **Only at the end:** for each card what it counted and what each of those gave, the other castles'
  points, totals, places and awards.
- **On the home page:** your record and the game to jump back into.

The page's types are generated from the Rust types, as Skull King's are, into a folder of their own
under `web/src/protocol/generated/`.

The only hidden things are the order of the decks and a face-down card's front. Neither is ever
sent, and each has a leak test. Shuffles use the operating system's randomness. Bots get the view a
player in that seat gets.

**The record.** Every game is stored with its deal and its moves in order, and the result is written
in one transaction with a new forward migration. A running game can be rebuilt from its moves, so
it survives a restart and "Jump back in" works on another device. The record on the home page is
read from there. (Ocho stores nothing today; the server-authority rule asks for this.)

## Accessibility

Every card has a spoken label with its name, price, shields and both sentences. Spots are buttons
in a grid moved through with the arrow keys, labelled "Bottom left, adds 8 points". Escape puts a
card back. Turn changes and effects are announced. Targets are 44 px or more.

## Done when

- A full solo game and a full five-person game can be played at 360 by 664 and at 1440 px, in both
  themes, and a dropped player comes back to the same castle.
- Every one of the 78 cards has a test for its effect and its scoring.
- This sample game replays exactly. It is the one on the screens. The test sets the rows and the
  Messenger before each turn, since other players move him in between:

| Turn | Move | Spot (row, column) | Gold, keys after |
| --- | --- | --- | --- |
| Start | | | 15, 2 |
| 1 | Farmer for 5 | 3, 2 | 10, 4 |
| 2 | Key: new cards. Princess for 3 | 2, 2 | 7, 3 |
| 3 | Vicar for 0 | 1, 2 | 9, 3 (23 points so far) |
| 4 | Monk for 4 | 3, 1 | 5, 5 (31 points so far) |
| 5 | Philosopher for 2 | 1, 3 | 3, 5 |
| 6 | Jester for 1 | 2, 3 | 6, 5 |
| 7 | Key: move Messenger. Professor for 2 | 1, 1 | 8, 4 |
| 8 | Shepherd for 5 | 3, 3 | 4, 4 |
| 9 | Queen Mother for 1 | 2, 1 | 3, 4 and 2 gold on each purse |

The end: Professor 6, Vicar 10, Philosopher 10, Queen Mother 4, Princess 12, Jester 8, Monk 8,
Farmer 7, Shepherd 12, keys 4. **81 points.**

## Left to the builder

The inside of the engine and the server, table names, how the page is split into components, how
clever each bot level is (Easy may miss things, Normal plays the best points for now, Hard also
looks at what the next player gets), exact easing, and test layout.

Build order: rules, then server and messages, then the shelf for three games, then the table, then
the finish. The tile comes last.

---

## Appendix A: the rules

**Setup.** 78 cards: 39 Castle, 39 Village. Shuffle each deck. Turn up 3 of each. The Messenger
starts at the Village row. Everyone has 15 gold and 2 keys; the supply has no limit. The first
player is random, then clockwise. Everyone plays exactly nine turns.

**Turn.**
1. Optional, one key at most: move the Messenger to the other row, or discard the 3 cards in his
   row and turn up 3 new ones.
2. Take one card from his row. Face up: pay its price less your discounts, never below 0; a card
   doesn't discount itself. Face down: always allowed, pay nothing, gain 6 gold and 2 keys.
3. Place it at once, touching one of your cards by a side. No row or column may pass 3.
4. A face-up card's effect happens; the card counts itself. Two lines: both, unless it says "or".
5. If the card is face up and has the Messenger sign, he goes to the other row. Fill both rows to 3.

**Details.**
- Face-down cards have no shields, colour, price or score, and don't move the Messenger. They fill a
  spot, and they count for the Carpenter.
- "Neighbour" is one player directly left or right. "Opponents" is everyone else.
- Conditions on price use the printed price.
- Effects fill purses from the supply, up to each limit. You can't spend gold on a purse, and your
  own gold goes there only at the end.
- An empty deck is refilled by shuffling its discards. If a row still can't be filled to 3, that row
  leaves the game, the Messenger stays at the other one, and keys can only bring new cards.

**The end.** Each player may put leftover gold onto purses, up to each limit. Each face-up card scores, looking only
at your own castle. Each key is 1 point. Gold outside purses is 0. Ties: most gold outside purses,
then the win is shared.

## Appendix B: the 78 cards

Shields: Nob Nobility, Fai Faith, Sch Scholarship, Mil Military, Cra Crafts, Pea Peasantry.
⇄ moves the Messenger. "−1 Castle" takes 1 gold off every later Castle card, "−1 all" off both kinds.
"Purse N" scores 2 points per gold on it and holds N. "Cross" is the card's row and column, itself
counted once. "Type" is a different shield type in the castle, or in the row or column named. A "set"
or "pair" scores once for each complete one.

### Castle (39)
| Card | Cost | Shields | ⇄ | Ability | Scoring |
|---|---|---|---|---|---|
| Steward | 0 | Nob | | Fill 2 of your purses | Purse 3 |
| Chatelaine | 2 | Nob, Cra | | −1 Castle | 2 per type in row |
| Apothecary | 3 | Sch | ⇄ | −1 Castle | 3 per Sch in column |
| Baron | 3 | Nob | | −1 all | 10 if no Pea |
| Jester | 3 | Nob | ⇄ | 2 gold per Nob | 2 per Nob in cross |
| Nun | 3 | Fai | ⇄ | 1 gold per Castle card | 3 per Fai in column |
| Princess | 3 | Nob | ⇄ | −1 Castle | 3 per Nob in row |
| Queen Mother | 3 | Nob, Nob | | 2 gold on each purse | Purse 5 |
| Architect | 4 | Sch | ⇄ | −1 Village | 2 per type in grid |
| Cardinal | 4 | Fai | | 1 key per Castle card | 3 per Fai in row |
| Devout | 4 | Fai | | 1 gold per empty space | 10 if no Cra |
| Goldsmith | 4 | Sch, Cra | ⇄ | 1 key per two-shield card | 6 if left column |
| Gravedigger | 4 | Fai, Sch | | Discard 1 from Village row, gain its cost in gold | Purse 8 |
| Judge | 4 | Sch | ⇄ | 2 keys | 3 per Castle + Village pair |
| Pawnbroker | 4 | Cra | ⇄ | 1 gold per cost-4 card | 3 per cost-4 card |
| Professor | 4 | Sch | ⇄ | 1 gold per type | 3 per Sch in row |
| Royal Guard | 4 | Nob, Mil | ⇄ | All players gain 1 key | 3 per Nob in column |
| Scribe | 4 | Fai | ⇄ | 1 gold per Fai | 3 per Sch in cross |
| Astronomer | 5 | Sch, Sch | | −1 Castle | 8 if left column |
| Captain | 5 | Mil, Mil | ⇄ | −1 Village | 8 if right column |
| Chaplain | 5 | Fai | ⇄ | 1 gold per one-shield card | 2 per Village card |
| Duchess | 5 | Nob, Nob | | 2 keys | 8 if top row |
| Glassblower | 5 | Cra | ⇄ | 1 gold per Fai and per Cra | 4 per Fai + Cra set |
| Guildmaster | 5 | Cra, Cra | ⇄ | Discard 1 from Village row, gain its cost in keys | 5 if bottom row |
| Knight | 5 | Mil | | 1 gold per Castle card | 3 per Nob in cross |
| Mother Superior | 5 | Fai, Fai | | 4 keys | 5 if top row |
| Officer | 5 | Mil | | 1 gold per Nob and per Mil | 4 per Nob + Mil set |
| Templar | 5 | Fai, Mil | ⇄ | 1 gold per neighbour's Fai; 1 key per own Mil | 1 per key |
| Alchemist | 6 | Sch | | −1 all | 4 per discount card |
| Chancellor | 6 | Nob, Sch | | 1 key per Sch | 2 per Castle card |
| His Majesty | 6 | Nob, Fai | ⇄ | Opponents gain 1 gold | 4 per Nob in column |
| Lookout | 6 | Mil | | 1 key per Mil | 4 per type in column |
| Pilgrim | 6 | Fai | ⇄ | −1 Village | 4 per type in row |
| Prince | 6 | Nob | | 1 gold per Nob | 4 per Nob in row |
| Banker | 7 | Cra | ⇄ | 2 gold on each purse OR 3 keys | 1 per gold on all your purses |
| General | 7 | Mil | | 1 key per type | 6 per 3 identical shields |
| Her Majesty the Queen | 7 | Nob | | 1 key per Nob | 10 per Nob + Sch + Cra set |
| His Holiness | 7 | Fai | | 3 keys; opponents gain 1 key | 6 per missing type |
| Patron | 7 | Sch | | Opponents gain 2 gold | 5 per card costing 5+ |

### Village (39)
| Card | Cost | Shields | ⇄ | Ability | Scoring |
|---|---|---|---|---|---|
| Baker | 0 | Pea | | 1 gold per Pea; 1 key per Village card | 3 if middle of an edge |
| Beggar | 0 | Pea | | 1 gold per filled space | 2 per Fai in cross |
| Carpenter | 0 | Cra | ⇄ | 1 key per missing type | 8 if any face-down card |
| Executioner | 0 | Mil | ⇄ | Discard 1 from Castle row, gain its cost in gold | 1 per Castle card |
| Farmhand | 0 | Pea | ⇄ | −1 Village | Purse 5 |
| Innkeeper | 0 | Cra | | 2 gold on each purse; opponents gain 2 gold | Purse 6 |
| Spice Merchant | 0 | Cra | | 2 gold per Cra | 5 if middle row |
| Squire | 0 | Mil | | −1 all | 2 per Cra in cross |
| Traveler | 0 | Pea | | 3 gold per cost-0 card | 2 per cost-0 card |
| Vicar | 0 | Fai | ⇄ | 1 gold per Village card | Purse 5 |
| Woodcutter | 0 | Pea | | 1 gold per filled space | 5 if right column |
| Barbarian | 2 | Mil | ⇄ | 1 gold per neighbour's Sch OR 2 keys | 10 if no Sch |
| Beekeeper | 2 | Pea | | 2 gold on each purse | Purse 9 |
| Bombardier | 2 | Mil | | 1 gold per neighbour's Cra OR 2 keys | 3 per Mil in column |
| Fisherman | 2 | Pea, Pea | | −1 Castle | 4 if in a corner |
| Inventor | 2 | Sch, Sch | | 1 gold per Sch | 1 per Village card |
| Master-at-Arms | 2 | Mil, Mil | | 1 gold per Mil | Purse 4 |
| Militiaman | 2 | Mil | ⇄ | 1 gold per neighbour's Pea OR 2 keys | 3 per Mil in row |
| Miraculously Cured | 2 | Fai, Fai | ⇄ | 1 key per purse card | Purse 4 |
| Philosopher | 2 | Sch | | −1 Castle | 10 if no Mil |
| Potter | 2 | Cra, Cra | ⇄ | 2 gold on each purse | Purse 4 |
| Winemaker | 2 | Sch, Pea | | 1 gold per Village card | 2 per type in column |
| Armorer | 3 | Cra | | −1 all | 3 per Mil in cross |
| Clockmaker | 3 | Cra | ⇄ | 1 gold per Cra | 3 per Cra in row |
| Sculptor | 3 | Fai, Cra | ⇄ | 1 key per Fai | Purse 7 |
| Stonemason | 3 | Cra | ⇄ | −1 Village | 3 per Cra in column |
| Locksmith | 4 | Cra, Pea | ⇄ | 1 key per Cra | 1 per key |
| Monk | 4 | Fai, Pea | ⇄ | 1 key per Fai | 2 per Pea in cross |
| Revolutionary | 4 | Pea | ⇄ | 1 key per Village card | 9 if no Nob |
| Spy | 4 | Sch, Mil | | 1 gold per Sch; 1 key per neighbour's Mil | 6 if middle column |
| Stable Boy | 4 | Nob, Pea | | 1 key per Nob | 3 per Pea in column |
| Witch | 4 | Pea | ⇄ | 1 gold per Pea; 1 key per neighbour's Fai | 9 if no Fai |
| Blacksmith | 5 | Mil, Cra | | 1 gold per neighbour's Nob OR 2 keys | 2 per two-shield card |
| Doctor | 5 | Sch | ⇄ | 1 gold per Sch and per Pea | 4 per Sch + Pea set |
| Farmer | 5 | Pea, Pea | ⇄ | 1 key per Pea | 7 if bottom row |
| Shepherd | 5 | Pea | ⇄ | 1 gold per empty space | 3 per Pea in row |
| Usurper | 5 | Pea | ⇄ | 1 key per one-shield card | 2 per Castle card |
| Mercenary | 6 | Mil, Pea | | 1 gold per type | 7 per Fai + Mil + Pea set |
| Brigand | 7 | Pea | | 1 key per neighbour's Castle card | 7 per 3 Village cards |
