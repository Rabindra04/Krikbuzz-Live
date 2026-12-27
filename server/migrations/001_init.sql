-- Krikbuzz Live: core tables.

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Emails are unique regardless of upper/lower case.
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

CREATE TABLE matches (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  team_a          TEXT NOT NULL,
  team_b          TEXT NOT NULL,
  venue           TEXT,
  overs_per_innings INT NOT NULL DEFAULT 20 CHECK (overs_per_innings > 0),
  status          TEXT NOT NULL DEFAULT 'scheduled'
                    CHECK (status IN ('scheduled', 'live', 'finished')),
  is_demo         BOOLEAN NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per delivery. "seq" increases by one for every delivery of a match
-- and is what clients use to catch up (?since=<seq>).
CREATE TABLE balls (
  id            BIGSERIAL PRIMARY KEY,
  match_id      TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  seq           INT  NOT NULL CHECK (seq > 0),
  innings       INT  NOT NULL CHECK (innings >= 1),
  -- 0-based over number: over 0 is the first over.
  over_no       INT  NOT NULL CHECK (over_no >= 0),
  -- 1..6 for legal balls; a wide or no-ball repeats the number of the ball it replaces.
  ball_no       INT  NOT NULL CHECK (ball_no BETWEEN 1 AND 6),
  is_legal      BOOLEAN NOT NULL,
  batting_team  TEXT NOT NULL,
  striker       TEXT NOT NULL,
  non_striker   TEXT NOT NULL,
  bowler        TEXT NOT NULL,
  runs_bat      INT  NOT NULL DEFAULT 0 CHECK (runs_bat >= 0),
  extras        INT  NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type    TEXT CHECK (extra_type IN ('wide', 'no_ball', 'bye', 'leg_bye')),
  is_wicket     BOOLEAN NOT NULL DEFAULT false,
  wicket_kind   TEXT,
  dismissed     TEXT,
  -- Filled in later by the AI; the live feed never waits for it.
  commentary    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, seq)
);
CREATE INDEX balls_match_innings_over ON balls (match_id, innings, over_no);

CREATE TABLE predictions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id   TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  innings    INT  NOT NULL CHECK (innings >= 1),
  over_no    INT  NOT NULL CHECK (over_no >= 0),
  bucket     TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  -- NULL until the over is finished and the prediction is scored.
  points     INT,
  scored_at  TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- One prediction per fan per over.
  UNIQUE (match_id, user_id, innings, over_no)
);
CREATE INDEX predictions_unscored ON predictions (match_id, innings, over_no) WHERE points IS NULL;

CREATE TABLE chat_messages (
  id         BIGSERIAL PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  text       TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chat_messages_match_time ON chat_messages (match_id, id DESC);

-- The always-live demo match.
INSERT INTO matches (id, title, team_a, team_b, venue, overs_per_innings, status, is_demo)
VALUES ('demo', 'Mumbai Mavericks vs Chennai Chargers', 'Mumbai Mavericks', 'Chennai Chargers',
        'Wankhede Stadium, Mumbai', 20, 'live', true);
