-- Step 3: live feed and simulator.

-- The players of each team, in batting order (the last five also bowl).
ALTER TABLE matches
  ADD COLUMN lineup_a JSONB,
  ADD COLUMN lineup_b JSONB;

ALTER TABLE balls
  -- The demo match loops forever: game 1, game 2, ... each with innings 1 and 2.
  -- "seq" keeps increasing across games.
  ADD COLUMN game              INT NOT NULL DEFAULT 1 CHECK (game >= 1),
  ADD COLUMN bowling_team      TEXT,
  -- The innings score right after this ball, saved together with the ball,
  -- so every ball carries a scoreboard that is correct to the ball.
  ADD COLUMN score_runs        INT NOT NULL DEFAULT 0 CHECK (score_runs >= 0),
  ADD COLUMN score_wickets     INT NOT NULL DEFAULT 0 CHECK (score_wickets >= 0),
  ADD COLUMN score_legal_balls INT NOT NULL DEFAULT 0 CHECK (score_legal_balls >= 0);

CREATE INDEX balls_match_game_innings ON balls (match_id, game, innings, seq);

UPDATE matches SET
  lineup_a = '["Rohan Kulkarni","Ishaan Mehta","Aditya Rane","Kabir Shetty","Dev Patil","Arjun Sawant","Yash Gaikwad","Nikhil Joshi","Tanmay Deshmukh","Omkar Pawar","Sahil Naik"]'::jsonb,
  lineup_b = '["Karthik Raman","Vignesh Iyer","Surya Natarajan","Arun Selvam","Dinesh Kumar","Pradeep Mani","Harish Venkat","Ashwin Balaji","Gokul Krishnan","Naveen Raj","Siddharth Muthu"]'::jsonb
WHERE id = 'demo';
