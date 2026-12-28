# Ocho game server

The account API stays `skt-server` at `/api/v1`. Ocho's lobby and tables are a separate
process, `ocho-server`, at `/ocho/v1`. The page proxies that prefix. The browser sends the
same `skt_session` cookie. Ocho checks it against `sessions` and does not issue cookies.

A frame is one JSON object. `t` is the kind.

## Client

| `t` | Fields | Who |
| --- | --- | --- |
| `hello` | `id` | first frame. If this account is already at a table, the server then sends `ocho.lobby`, and `ocho.seats` and `ocho.view` once a hand has been dealt. If it lost its seat meanwhile, the server sends `ocho.lost`, once |
| `ocho.create` | `id`, `players` (2–8), `teams` (only with 4), `match` (`one` or `to500`), `bots` (`easy`, `normal`, or `hard`, optional), `open` (optional) | anyone not seated |
| `ocho.join` | `id`, `code` | anyone not seated |
| `ocho.tables` | `id` | anyone |
| `ocho.joinOpen` | `id`, `lobby` (the lobby id) | anyone not seated |
| `ocho.leave` | `id` | a member, at any time. During a match the seat is given up for good ([Leaving](#leaving)) |
| `ocho.ready` | `id`, `ready` | a member, before the deal |
| `ocho.start` | `id` | the host, when every seat is filled and ready |
| `ocho.addBot` | `id` | the host, before the deal, while a seat is open. The bot is ready. Its level is `lobby.bots`, or `normal` when the table has not picked one yet |
| `ocho.removeBot` | `id`, `index` (index in `members`) | the host, before the deal. That member must be a bot |
| `ocho.bots` | `id`, `bots` (`easy`, `normal`, `hard`, or `null`) | the host, before the deal. Every bot already seated moves to that level, and every person is not ready. `null` is a table without bots: every bot leaves it |
| `ocho.play` | `id`, `card`, `color` (required for a wild) | the seat whose turn it is |
| `ocho.draw` | `id` | that seat, to draw one or take the stack |
| `ocho.keep` | `id` | that seat, to decline the card just drawn |
| `ocho.color` | `id`, `color` (`red`, `blue`, `green`, `yellow`) | that seat, when the opening card is a wild |
| `ocho.next` | `id` | the winner, between hands |
| `ping` | `id` | anyone, every 15 seconds. It changes nothing. The page gives the connection up when nothing at all has come after two of them, 15 seconds after the second |
| `ocho.back` | `id` | a seat that is `away`, to be `online` again. For any other seat it changes nothing |

The acting seat is the session. The message does not carry a seat or a user id.

## Server

| `t` | Fields |
| --- | --- |
| `ok` | `re` |
| `err` | `re`, `code`, `message` |
| `ocho.lobby` | `lobby`: `id`, `code`, `host`, `players`, `teams`, `firstTo500`, `bots` (the level, omitted when the table is without bots), `members` (`user`, `name`, `ready`, `bot`), `started` |
| `ocho.tables` | `tables`: `{ id, hostName, players, seated, teams, match }` (`match` is `one` or `to500`). Sent only to the player who asked, and before `ok` for that `id`. |
| `ocho.view` | `view`: the per-seat view from `ocho-engine`. Another seat's hand is absent. X-Ray cards are present only for the seat who played X-Ray, and they stay until that seat's next intent. |
| `ocho.seats` | `seats`: `{ name, status }` for every seat of the match, by seat. `clock`: `{ seat, left, of }` in milliseconds, or `null`. Sent before every `ocho.view`, and by itself when only a status or the clock changed. |
| `ocho.lost` | none. The player missed two turns in a row without a connection, and has no seat any more. |

`bots` on `ocho.create` is optional. Leave it out: the host is the only seat, and bots are
added one at a time with `ocho.addBot`. Set it and the server still fills every other seat,
for an older page. `lobby.bots` is the one skill for every bot. It is omitted until the host
sets it or the first bot sits down, and again after `ocho.bots` with `null`. Taking the last bot
out with `ocho.removeBot` leaves it as it is. It also says what happens when a player is gone:
see [A player who is gone](#a-player-who-is-gone).

`open` on `ocho.create` is optional. Leave it out, or send false: the table is private, as
before. Send true and the table is waiting in public until the first hand is dealt.
`ocho.tables` lists those waiting public tables, full ones included, oldest first. A private
table is not on it, and neither is any join code. `ocho.join` is still the code.
`ocho.joinOpen` sits at a listed table by its lobby id. A private id, or one that is not
there, is `NOT_FOUND` with "That table is gone." A full table, or one already dealt, is
`LOBBY_FULL` with "That table is full." The lobby frame does not repeat `open`. The list is
where a table shows that it is public.

After the deal, and after every accepted intent, the server plays each bot from that seat's own
view until a person must act. A bot who went out deals the next hand after 4 seconds, so the
score can be read. A person who went out still sends `ocho.next`.

A drawn card is in the hand. When it matches, that seat may play it or keep it.

## The clock

The server keeps the time, as it does for Skull King (`docs/protocol.md` §5.6). The page only
shows it.

| Case | Time |
| --- | --- |
| A turn, for a seat that is `online` or `offline` | 30 s |
| The next hand, when its winner is `online` or `away` | 20 s, then the server deals |
| The next hand, when nobody is there to deal it | 4 s, then the server deals |
| A turn of a bot, or of a seat that is `away` or `out` | played after 1.5 s |
| A match with one person and otherwise bots | no clock. While that person is `offline`, nothing moves |

`clock` is the wait for a person: `seat` is whom the table waits for, `left` is what was left when
the frame was sent, and `of` is the whole wait. It is `null` when the table waits for nobody or has
no clock. It starts anew with every accepted move, so also between drawing a card and playing it. It
does not start anew because a connection is lost or comes back.

A missed deadline is a missed turn. The server finishes that turn, and the match goes on. Not
dealing the next hand in time is not a missed turn.

## A player who is gone

`status` is one of these. It is public, and the only thing the others learn about a connection.

| `status` | Meaning |
| --- | --- |
| `online` | A person with a connection |
| `offline` | A person whose connection is gone. The seat is theirs, and the clock runs on |
| `away` | A person with a connection who missed two turns in a row. `ocho.back`, or any move, ends it |
| `bot` | A bot since the deal |
| `out` | The player left or lost the seat, and a bot plays it to the end |
| `gone` | The player left or lost the seat, and nobody plays it |

Losing the connection and coming back both start the count of missed turns anew. The second missed
turn in a row while `offline` takes the seat away. The player is told with `ocho.lost` at their next
`hello`. They are not at the table any more, and may sit down at another.

What stands in for a player depends on `lobby.bots` at the deal.

**A table with bots** (`lobby.bots` is a level, whether or not a bot sits there) does what Skull King
does. A missed turn, a turn while `away` and every turn of a seat that is `out` is played by a bot
from that seat's own view. That bot plays Normal, whatever level the table has.

**A table without bots** never plays a card for anybody.

- A missed turn, and a turn while `away`, draws one card and plays nothing. An open stack is taken, a
  card just drawn is kept, and an opening wild gets a colour at random.
- A seat that is given up or lost is `gone`. Its cards go under the discard, and come back with the
  next reshuffle. It is passed over, it is not dealt in again, and its points stay as they were. If a
  stack was aimed at it, the stack is gone with it. If it had to deal, the next seat deals.
- The match goes on while at least two players are left. When one is left, and in teams as soon as
  anybody is gone, the match ends: `phase` is `over` and `matchWinner` is `null`. Nobody has won, and
  the points stay as they were.

## Leaving

| Where | What `ocho.leave` does |
| --- | --- |
| Before the deal | You give up the seat |
| A match with one person | The match ends, and the table is gone |
| A match where another person still has a seat | Your seat is `out` or `gone`, as above. You can't come back |
| A match where nobody else has one | The match ends, and the table is gone |
| After the match | You leave the table. `seats` keeps your name for those who stay |

When a seat is lost instead of given up, the same rows hold.

## Errors

`code` on an error is `NOT_YOUR_TURN`, `ILLEGAL_MOVE`, `VALIDATION`, `ALREADY_SEATED`,
`NOT_FOUND`, `LOBBY_FULL`, `NOT_SEATED`, `GAME_RUNNING`, `NOT_HOST`, `NOT_READY`,
`NOT_STARTED`, or `INTERNAL`.
