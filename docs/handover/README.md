# Handover log

This folder is the record of tasks that were handed between Claude and Grok. It is not a
queue. A file here is not work to do.

The rule is [ownership and handover](../agent-rules/ownership-and-handover.md). The initiator
writes a file only when the other agent has a task, then runs that agent's CLI with the file
as the prompt. When the task is finished, the initiator marks it closed in the table below.
The file stays, and the CLI result is the report. A file that a later prompt replaces is
marked withdrawn before that CLI runs. Nobody pastes a handover. Closed and withdrawn files
stay in this folder until the owner names a deletion.

## What to run

Nothing in this folder, unless the owner names that file in the current request.

| Files | What they are |
| ----- | ------------- |
| `001`–`192` | Closed records. The work they name is on `dev`. |
| `193` | Closed as a prompt. Phone landing proposal, already exported. The owner has not accepted it. |
| `194` | Withdrawn. `195` replaced it. Running it would turn the desktop landing frames into a phone page. |
| `195` | Closed as a prompt. Desktop landing proposal, already exported. The owner has not accepted it. |
| `196` | Withdrawn. The owner rejected the Games label in the logo row. |
| `197` | Withdrawn by `198`. The three-button menu was drawn, then rejected. |
| `198` | Withdrawn by `199`. `M5myF` is the PLAY button in the phone nav, not a section. |
| `199` | Closed. `M5myF` and `vMRbF` say Games. The three-button menu is gone. `design/gameon.pen` is 7,806,381 bytes, written 2026-10-17 20:59. |
| `200` | Drawn in the open Pen document, not on disk. The four Games frames are the library. The file on disk is still 7,444,055 bytes, written 2026-10-17 21:00. |
| `201` | Closed. The Games library is in the app, commit `ab63b50`. `vp test`: 848 passed. The pen file was not saved. |
| `202` | Closed. The Open games dialog is in the app, commits `027f220` and `841ee72`. `npm test`: 859 passed. `design/gameon.pen` is saved, 7,637,940 bytes, 2026-10-17 23:30, and not committed. |
| `203` | Closed. The Open games dialog picks Ocho's player count with a slider, commit `fbe91e2`. Games and Ocho sit-down tests: 82 passed. `design/gameon.pen` is saved, 7,673,732 bytes, 2026-10-17 23:39, and not committed. |
| `204` | Closed. The wide Open games dialog is a two-column card. Table sits above Match, and the player stops stay inside the column. Commits `8aba21a` and `9e5247b`. Games and Ocho tests: 82 passed. `design/gameon.pen` is saved, 7,690,711 bytes, 2026-10-18 00:04, and not committed. |
| `205` | Closed as a prompt. Claude CLI returned HTTP 429 `credits_required`, “Fable 5.1 requires usage credits.” Codex implemented the approved Quill flows locally under the credits exception. Web check and build passed, 863 tests passed, 20 mock/PWA and 16 live Rust browser checks passed across runs. Pencil MCP timed out identifying the open file twice, leaving `design/web.pen` sync outstanding. |
| `206` | Closed as a prompt. Claude CLI returned “Fable 5.1 requires usage credits.” Codex completed the desktop changes under the credits exception. Verified nine desktop references in `design/web.quill` covering landing, catalog, both tables, ranked, solo, profile, lobby and physical scoring. Phone and other legacy boards remain outside this new source. Web check, build, 864 tests and 21 browser checks passed across runs, including ranked on the local Rust server because the mock has no accounts. |
| `207` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex restored grid centering on wide Skull King scoreboard avatars under the credits exception. Web check, 864 tests, build and five live solo checks passed. Verified the Quill table reference uses names only. |
| `208` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex added confirmed cancellation of unfinished physical scoresheets under the credits exception. Saved and verified the tracker and confirmation in Quill. Web check, 866 tests, production build and both tracker browser tests passed. Verified the saved one-screen game and completed ranked record survived discard. |
| `209` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex moved cancellation to the Skull King overview under the credits exception. Verified the updated Quill tracker and both overview layouts. Web check, 866 tests, production build and both browser regressions passed. A separate saved game and ranked record survived discard. |
| `210` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex implemented the compact red cancel icon under the credits exception. Verified both Quill overview boards and five browser widths. Web check, 866 tests, build and both scoring tests on mock and local services passed. |
| `211` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex implemented the physical dealer draw and ElevenLabs cues under the credits exception. Verified Quill, desktop and mobile draws, audio timing, rotation, corrections, legacy resume and rematch. Web check, 868 tests, build and eight browser checks on mock services passed. |
| `212` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex implemented the three-second reveal and gold dealer token under the credits exception. Verified Quill, both browser layouts, audio timing, web check, 868 tests, build and eight browser checks on mock services. |
| `213` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex implemented the dealer handoff under the credits exception. Verified Quill, desktop and mobile endpoints, eight-player scroll and resize, skip, motion changes and missing targets. Web check, 868 tests, build and eight browser checks on mock services passed. |
| `214` | Closed as a prompt. Claude CLI exited 1 with “Fable 5.1 requires usage credits.” Codex implemented square dealer cards under the credits exception. Verified Quill and square dimensions, centering and overflow in 11 viewport sizes. Web check, 868 tests, build and eight browser checks on mock services passed. |
| `215` | Superseded locally by 216. The owner chose player cards instead of the earlier bid rows. |
| `216` | Closed. Claude CLI returned “Fable 5.1 requires usage credits.” Codex implemented the approved physical bid cards and direct picker under the credits exception. Verified Quill desktop, mobile and picker, web gates and browser checks across rounds 1–10 and two to eight players. |
| `217` | Closed. Claude CLI returned “Fable 5.1 requires usage credits.” Codex implemented the expandable physical bid slider under the credits exception. Verified Quill, web gates, taps, drags, vertical scrolling, keyboard, switching, corrections and resume. |
| `218` | Closed. Claude CLI returned “Fable 5.1 requires usage credits.” Codex refined the slider under the credits exception. Verified 19px knobs in Quill, continuous touch and mouse positions, release, cancellation, reduced motion, web gates and tracker browser tests. |
| `219` | Closed. Claude CLI returned “Fable 5.1 requires usage credits.” Codex implemented Quick setup under the credits exception. Four Quill frames, web gates and 23 browser tests verified. |
| `220` | Closed. Shared table sheet, editable Table options frames and Windows browser test support. |
| `221` | Closed. Trick pool, player sliders and scoring sheets. |
| `222` | Closed. Fixed-size bonus controls and scorecard layout checks. |
| `223` | Closed. Shared Solo slider styling, touch switching and editable Quill frames. |
| `224` | Closed. Read-only Skull King display, sharing and sequential round reveals. |
| `225` | Closed. Spectator highlights, final-round showdown, victory ceremony and official ranked places. |
| `226` | Closed. Local session handover for Skull King score corrections, spectator totals and dealer rotation. |

`171` was never written. Leave that gap.

Take the next number from the directory, as the handover rule says. It is one higher than the
highest prefix on disk, including untracked files. Do not reuse a number, including these
pairs, which were taken twice:

`009`, `061`, `071`, `074`, `126`, `127`, `134`, `147`, `148`, `149`, `151`.

## The landing proposals

`193`, `194` and `195` are three prompts for one redesign, written after `192` had already
been built. The drawings are untracked exports:

- `design/landing-phone-proposal.png`
- `design/landing-phone-dark.png`
- `design/landing-desktop-proposal.png`
- `design/landing-desktop-dark.png`

`design/gameon.pen` has uncommitted edits from that pass. This log does not change those
files. Do not run `193`, `194` or `195` again unless the owner names that file.
