-- Castle Combo's games: every step of them, who sits at one, and what came of it.
-- castle_log holds what nobody may see, the order of the decks and the cards placed face down. It is
-- read by the game server alone, and never sent or logged.

-- One row per game. A table that plays again gets a new game with the same table_id.
-- `code` is null for a solo game. `turn` and `active` say whose turn it is, so that the home page can
-- be told without reading the log. `steps` is how many the log has: whoever adds to it has to know of all
-- of them, or is refused. `failures` counts how often the game has brought its table down.
-- outcome: running, finished (played to the end, with results), ended (given up or left, without).
-- A solo game that was put away is still running.
-- `seats` is JSON, by seat: user, name, bot, level, missedInARow (2 or more: away), missedTurns (cards
-- the server took), covered (the server plays the rest of this turn), gaveUp.
-- For whoever builds deleting an account: `seats` keeps the account id and the name of everybody who sat
-- here, and `host` an account id, for good and not only while the game runs. Blanking
-- castle_results.user_id alone would not forget anybody; it takes these two as well, and the row in
-- castle_seated. castle_log names no account.
CREATE TABLE castle_games (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL,
    code TEXT,
    solo BOOLEAN NOT NULL,
    open BOOLEAN NOT NULL,
    host TEXT NOT NULL,
    turn INTEGER NOT NULL,
    active INTEGER NOT NULL,
    seats TEXT NOT NULL,
    steps INTEGER NOT NULL,
    outcome TEXT NOT NULL DEFAULT 'running' CHECK (outcome IN ('running', 'finished', 'ended')),
    failures INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at TIMESTAMPTZ,
    CHECK (solo = (code IS NULL)),
    CHECK ((outcome = 'running') = (ended_at IS NULL))
);

-- A table plays one game at a time.
CREATE UNIQUE INDEX castle_games_running ON castle_games (table_id) WHERE outcome = 'running';

-- The game in steps, from the deal on. `body` is one step as JSON. Replaying them gives the game.
CREATE TABLE castle_log (
    game_id TEXT NOT NULL REFERENCES castle_games (id),
    seq INTEGER NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (game_id, seq)
);

-- Who sits at a running game. The key is the account, so nobody can have two seats. The row goes when
-- the seat is given up or the game is over.
CREATE TABLE castle_seated (
    user_id TEXT PRIMARY KEY REFERENCES users (id),
    game_id TEXT NOT NULL REFERENCES castle_games (id)
);

CREATE INDEX castle_seated_game ON castle_seated (game_id);

-- One row per seat of a finished game. `user_id` is null for a bot. `counted` is false for a bot, for
-- somebody who gave the seat up, and for somebody the server took five or more cards for.
CREATE TABLE castle_results (
    game_id TEXT NOT NULL REFERENCES castle_games (id),
    seat INTEGER NOT NULL,
    user_id TEXT REFERENCES users (id),
    total INTEGER NOT NULL,
    place INTEGER NOT NULL,
    gold INTEGER NOT NULL,
    counted BOOLEAN NOT NULL,
    PRIMARY KEY (game_id, seat)
);

CREATE INDEX castle_results_user ON castle_results (user_id) WHERE counted;
