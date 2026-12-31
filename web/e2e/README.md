# End-to-end: four browsers at one table

`npm run e2e` (from `web/`) runs `four-players.e2e.ts`: four browser contexts, each a guest of its
own, open and join a private table of four seats, play a whole game, reload one
page in the middle of a trick, and try to cheat. It is plan item C8.

It is not part of `npm run test`: it needs a browser and a dev server, and takes a minute or two.

## What it runs against

The page is always the real one, served by `vp dev` and talking through the dev proxy, the way it
will in production: `POST /api/v1/auth/guest` for the session cookie, then the WebSocket at
`/api/v1/ws`. Only the proxy's target changes (`SKT_API_TARGET`, read in `vite.config.ts`):

| Target                  | When                                                        | How                                                                 |
| ----------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------- |
| The Rust server         | Something answers `GET http://127.0.0.1:8080/api/v1/health` | Nothing to do: the script finds it.                                 |
| A server somewhere else | `SKT_E2E_TARGET=http://host:port npm run e2e`               | It must answer `/api/v1/health`, or the run fails.                  |
| The mock host           | Nothing answers on 8080, or `SKT_E2E_TARGET=mock`           | `mockHost.ts` puts the mock server of `src/net/mock` behind a port. |

So the day the Rust server serves guests, lobbies and the table (G3, G4, G5), the same script plays
against it with no change: start the server on 127.0.0.1:8080 and run `npm run e2e`. Until then the
absence of that server is not a failure. The first line the run prints says which target it used.

`SKT_E2E_HEADED=1` shows the browsers. `SKT_E2E_PORT=5173` pins the page's port, which is otherwise
a free one: a server that checks the `Origin` of the upgrade has to allow the page's origin.

### Castle Combo

`castle.e2e.ts` plays against `castle-server`, which has no mock. It needs both real servers on one
database, and the game's server at its fast pace:

| Server          | Start it with   | The run looks for it at                                   |
| --------------- | --------------- | --------------------------------------------------------- |
| `skt-server`    | nothing more    | `http://127.0.0.1:8080`, or what `SKT_E2E_TARGET` says    |
| `castle-server` | `CASTLE_FAST=1` | `http://127.0.0.1:8093`, or what `SKT_CASTLE_TARGET` says |

Start `skt-server` first. Use a database for tests only: every run leaves new guests and games in it.
Then, from `web/`:

```bash
SKT_E2E=1 vp test e2e/castle.e2e.ts
```

`npm run e2e` runs it too, with every other script. Without its servers it fails and says which one is
missing. `CASTLE_FAST=1` gives a player 3 seconds for a turn and 1.5 for a choice. At the end the run
says how much of them the slowest hands used, from the server's view to its `ok`. If the table takes a
turn that nobody let go, or a card needs more than 2.5 of the 3 seconds, the run fails and says whose turn
it was: the page is at fault, or the machine is too busy. It also fails when no card of the game of five
asked anything. That can be the deal: run it once more.
`SKT_E2E_SHOTS=<folder>` writes pictures, and one of every page when a test fails.

## The browser

Playwright drives the Chrome installed on the machine, or its Edge where there is no Chrome.
`SKT_E2E_CHROMIUM=<path>` names the browser to drive instead, for example Edge's `msedge.exe`. Where
there is none of them (CI), install Playwright's own once: `npx playwright-core install chromium`.

## Files

- `stage.ts`: picks the target, starts `vp dev` on a free port, launches the browser.
- `mockHost.ts`: the mock server with a real HTTP and WebSocket door, sessions by cookie.
- `player.ts`: one context, its page, every frame it exchanged, and the hands that click.
- `four-players.e2e.ts`: the script.
- `ranked-smoke.e2e.ts`: four accounts at one ranked table, reached over the sign-up page and the
  ranked page, and the record of the game. The mock host has no accounts: it needs the server.
- `solo.e2e.ts`: one guest starts a solo game from the setup page, reloads in the middle of a trick
  to the same hand with nothing played in between, and leaves.
- `empty-seat.e2e.ts`: three guests at a table. One stays away for two turns: the others see
  the seat marked OUT and play on, and the one who went is told once that the seat is lost.
  `SKT_E2E_SHOTS=<folder>` writes a picture of both.
- `quick-play.e2e.ts`: two guests in the casual queue, the second one four seconds late. Both are
  told the same `fillsAt`, the late page opens on what is left of the wait, the first page's rings
  run on, and when the time has come both show the bots sitting down and then the table.
- `pwa.e2e.ts`: the built page as an installed app. It builds the page, serves it with `vp preview`
  in front of the mock host, and takes both away: the page must still open and deal a game. Castle
  Combo's pictures, code and styles must not be among what the browser keeps.
- `ocho.e2e.ts`: Ocho's pages in a window: the menu at the table, on the match score and on the result is
  opened and pressed at three sizes in both themes, and the contrast of the line under the match score is
  measured. Its second group is who is at the table: players who are offline, away, out or gone, the ring
  of the clock, the question before a match is left, a lost connection, a lost seat, a match nobody wins
  and the host's choice of bots, each at the three sizes in both themes. It answers Ocho's socket itself, so it needs no game server and runs with
  `SKT_E2E_TARGET=mock`.
- `castle.e2e.ts`: Castle Combo. The home on a wide window, where nothing may lie over what sets up a
  solo game; the outline of a table that is still loading, which must stand where the table then is; a
  solo game on the smallest phone by tapping only, with its count, its result and the record on the
  home; a solo game with the extra cards and their padlocks; and five browsers at one table, where one cheats, one loses the network and one opens a second
  tab, up to the same points on all five and a second game.
- `castle-rows.e2e.ts`: Castle Combo's two rows. When the Messenger walks, only he and the light move: on
  a wide window no title, pile or card may move with him, and on a phone the Castle row stays above the
  Village row. A picked card's words must fit beside the row, for every Castle card, and a finger that
  is on a card while the rows fold must still press it. And the line that says who begins must find its
  room under your turns, whatever the player is called, and move nothing. It answers Castle's socket
  itself, so it needs no game server and runs with `SKT_E2E_TARGET=mock`.
- `castlePlayer.ts`: one player of `castle.e2e.ts`: the page, every frame it exchanged, the hands that
  tap, and what stands on screen.
- `castleBoxes.ts`: where things are on its pages: the parts of a table and of its outline, what lies
  over a button, and how much room a word has.
