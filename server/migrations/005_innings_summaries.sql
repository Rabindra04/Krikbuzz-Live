CREATE TABLE innings_summaries (
  match_id   text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  game       integer NOT NULL,
  innings    integer NOT NULL,
  summary    text NOT NULL,
  highlights jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, game, innings)
);
