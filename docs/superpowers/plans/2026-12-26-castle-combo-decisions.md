# Castle Combo: decisions and open points

What was decided while [the plan](2026-12-26-castle-combo.md) was carried out, without asking the
owner each time, and what it would cost to change it. Then what is still open. As of commit
`de8c4b5`, and of `6cdf7d4` for the pictures. The numbers are those of the work log.

## Good to know now that the game is on

1. **There is no switch.** The first build had a setting that kept the game off until it was turned on.
   The owner had not asked for it, and it was taken out on 2026-12-28.
   **Names and rights** are still open: the publisher has not been asked. All names players see are in one
   file, `web/src/castle/names.ts`.
2. **The card pictures** are complete: the owner said yes to the other 51 on 2026-12-28.
3. **Back up before the update.** After it, an older version of the server no longer starts on the
   same database. The README has the steps for the update. A tested way back exists, but it deletes
   the tables of Castle Combo, so it is not in the README.
4. **One `castle-server` per database**, and all server images are rebuilt together.
5. **Finished games stay in the database** for good. Nothing cleans them up.
6. There is **no limit on tables or guest accounts** (guests: as before this work).
7. **Not tested**: Firefox, Safari, a Mac, and a real Windows contrast theme (only Edge's emulation).

Worth a look with your own eyes: the signs no drawing had, which were invented (they are on the rules
page); Castle and Village signs, which differ only in colour; the Banker's "+2 gold"; and His
Holiness's white cap, which may recall a real pope.

## Decisions

### Rules and server

| No. | Decision | If it is wrong |
| --- | -------- | -------------- |
| R1, R18 | A card says "loses" only for points that no spot and no choice can save | One line |
| R2, R55 | A card that asks something is shown with its best option; the server sends its true maximum | Small |
| R3 | A gap in a row closes to the left, new cards come in on the right | Animation only |
| R4 | "Play again" after a solo game starts at once with the same bots | Small |
| R5, R25 | An unknown message is an error, an unknown field is ignored; an unreadable message is answered with number 0 | A line |
| R6 | An open row always has three cards. A row whose pile runs dry closes, and its last cards leave the game | A rule in the engine |
| R7, R8, R11, R29 | What the server sends when nothing moved, when you have no seat and when you come back | Lines in the contract |
| R9, R17 | How the count shows gold, sets, pairs and awards | Small |
| R10 | An award two players share names both cards | None |
| R12, R53 | Purses show only what really lands on them | One condition |
| R14 | The front of a face-down card cannot be sent, by construction | None |
| R20, R21, R28 | How the hard bots think. They score about 4 points more than Normal and win 43 % of games against 27 % | One file, `bots.rs` |
| R34 | Taken back on 2026-12-30. It was: how full a purse counts is worked out from its points, with the gold you hold. The owner: not every purse fills by itself, the player decides. Now a purse shows only what lies on it, and after the last turn everybody says where their gold goes | None |
| R40, R78 | In a waiting room a guest without a connection loses the seat after 2 minutes, the host after 5 if somebody else is there | One constant |
| R41 | Turns that are missed are played by the server; the limit on messages is the same in tests | None |
| R43 | Only a turn whose card the server took counts as missed. Five of nine: no result | One condition |
| R47 | A host who leaves hands over to the next person who is connected | One condition |
| R49 | If the database can't answer at the start, the page is told and connects again | One branch |
| R50 | One seat per account is a rule of the database too | A new migration |
| R54 | An outage of the database can cost a player the turn | One unfair turn |
| R63 | Castle Combo cannot keep the site from starting | A few seconds of errors for this game |
| R65 | The local Compose file does not publish the game's port | Three lines |
| R79 | The README tells how to update and to back up first, not how to go back | A paragraph |
| R80 | A host cannot remove somebody who never presses Ready (as in Ocho). The way out is a new table | One message, one button |
| R81 | The list shows the 100 newest open tables | One number |
| R82 | The game's code is loaded only when it is opened | One commit |
| R84 | Settled itself: it was about the game's pictures while the game was switched off | None |

### What players see

| No. | Decision | If it is wrong |
| --- | -------- | -------------- |
| R24 | The smallest cards show only points and shields | None |
| R32, R33 | Signs no drawing had were invented, drawn afterwards and put on the rules page | The signs' file and two frames |
| R35, R36, R46 | Pink for the fifth seat, more icons of the same set, lime for the lit row's heading | Three colour lines |
| R39, R56, R59, R60, R64, R70, R83 | Sentences changed because a beginner could misread them or because they were not always true | Words only |
| R45 | The bot skill you pick is green in this game; Ocho is unchanged | One rule |
| R48 | Your own count runs to its end when somebody else presses "Play again" | One condition |
| R51 | The top button of "Your seat is gone" always means that nothing happens | One order |
| R52 | The reasons and "You would have 5" are built as drawn | Fields in the contract |
| R57 | The numbers on the spots leave out the key for the Messenger | One line |
| R58 | Two older drawings keep three cards for Calico | None |
| R62 | Your clock stands at the right end of the foot | One frame |
| R67 | One sentence for a seat that is gone, whatever the reason | One sentence |
| R68, R72 | A move that got lost says so: "Your move got lost. Try again." | One line |
| R69 | One sentence of the shared Games page is different for this game | One sentence |
| R71 | Confetti may still fall over the waiting room for three seconds | Looks only |
| R74 | On your turn the foot tells the last move and what it gave you | One line |
| R75 | A guest's name that does not fit becomes its number | One helper |
| R76 | A table that loads shows its own outline | One component |
| R77 | The other faults of the tour are fixed; game pieces keep their colours in contrast themes | Styles |
| R85, R87, R88, R89 | A long line gets smaller letters, then fewer words, then a second line. A name keeps at least three letters | Styles |
| R90 | The drawing of the deck, and the large finished fronts, stay with the first 27 cards | 51 more cards in one frame |
| R86 | A table code typed on an outdated page has to be typed again after it reloads | Carry it in the address |

### How the work was done

| No. | Decision | If it is wrong |
| --- | -------- | -------------- |
| P1 to P5 | Small gaps in the plan closed before the start: more types in the contract, what the mock server leaves out, cards without a picture, who builds which page, which tests run when | Small edits |
| R13, R22, R23, R27, R30, R31, R33, R38, R42, R61, R66, R73 | Several parts were built at the same time, each with its own files, and each was still reviewed | None left |
| R15, R16, R19 | Which tests run how. Three older lint lines keep CI from checking the whole workspace | One line in CI |
| R26 | The picture files keep the cards' names as their keys | A rename when the game gets its own names |
| R37 | The large source pictures are stored slightly compressed | The originals are only in a scratch folder |
| R85 | Two more small rounds of fixes after the final review than the method plans | None |

## Small things left open

**Players could notice, rarely**

- Two guests who share an award on a 360 px phone can both read "Gues…".
- "The Messenger walks to the … row" is also said when that row is closed.
- 10 seconds after Join, if the game's code hangs, the dialog is left even if somebody is using it.
- While the database is away nobody can leave a table, and the finish of a game can be delayed or lost.
- After a lost deal at an online table, a solo game can be refused until the host starts again or goes.
- Logging out in another tab leaves an open table seated (as in Ocho).
- If only the settings request fails, its notice comes up to 5 seconds late, and Ocho's rows keep "Join".
- A computer player's new card sometimes appears without flying.
- At 200 % zoom on a 390 px phone the page scrolls sideways.
- Shared, older: the white letter on a guest's green picture has a contrast of about 2:1; the ▶ on the
  phone's landing is 4 px off; a very long right-to-left host name is cut at its beginning.
- "23 → 35 points" above "Up to +12" shows the best way as if it were certain.
- A bot can spend a key at a cost of up to 3 points when cards score for keys.

**Code and tests only**

- `Castle::shields` repeats `Tally::Shields`; `cards.rs` holds types and table; a seat is a plain
  number; `view_tests.rs` tests two modules; `samples.rs` is compiled into the server.
- `short_of_cards` shortens only the Castle pile; `hard_speed` has no limit in debug builds.
- `OpenRow` in `Home.tsx` repeats `Option` of `skullking/parts.tsx`; two tests have the game's name in
  their titles; `ocho-server` has an unused dependency (`tower-http`, older).
- No test comes back at exactly 2 minutes; the crate's tests miss the real 5 second limit on a machine
  that is fully loaded.
- Two browser checks could be stricter: whether the code was really held back, and whether something
  lies over the edge of a button.
- Older browser scripts: `score.e2e.ts` fails in one place at two sizes, and the ranked script fails
  against the mock server. No script plays a hand of Ocho.
- In the design, "27 left" stands 3 px higher in the wide frames than on the page.
- `deploy.sh --backup` (older) ignores a changed database user or name and leaves an empty file.
- `docs/agent-rules/` still names the old lint command.

## What was tested on `de8c4b5`

The page's check, tests and build ran once more on `b74d6c7`, with all pictures and three fixes for
Ocho: 1837 passed, no errors.

| What | Result |
| ---- | ------ |
| Server: format, lint, build | no errors |
| Server: all games' tests | 433 passed, 1 skipped |
| Castle Combo's rules, release build | 113 passed |
| Page: check and build | no errors |
| Page: all tests | 1831 passed |
| Whole games of Castle Combo in Edge | 16 of 16, twice |
| Installed app | 7 of 7 |
| Skull King's scripts | 3 failures, the same as before this work |
| Ocho, played by a script and compared with the version before | no difference |
