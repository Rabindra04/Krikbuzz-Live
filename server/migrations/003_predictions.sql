-- Step 6: predictions.

-- The demo match loops (game 1, game 2, ...), so "innings 1, over 3" happens again
-- in every game. The game number is part of what a fan predicts.
ALTER TABLE predictions
  ADD COLUMN game INT NOT NULL DEFAULT 1 CHECK (game >= 1),
  -- Runs actually scored in the over. NULL until scored, and for an over never bowled.
  ADD COLUMN runs INT;

ALTER TABLE predictions DROP CONSTRAINT predictions_match_id_user_id_innings_over_no_key;
-- One prediction per fan per over.
ALTER TABLE predictions ADD CONSTRAINT predictions_one_per_over
  UNIQUE (match_id, user_id, game, innings, over_no);

DROP INDEX predictions_unscored;
CREATE INDEX predictions_open ON predictions (match_id, game, innings, over_no) WHERE scored_at IS NULL;
CREATE INDEX predictions_match_user ON predictions (match_id, user_id);
