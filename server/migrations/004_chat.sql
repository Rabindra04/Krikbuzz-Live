-- Step 7: fan chat.

-- One row per message a fan tried to send in the last few seconds, for the rate limit.
-- Kept in the database so the limit still holds with two servers.
CREATE TABLE chat_attempts (
  user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  at      TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX chat_attempts_user_time ON chat_attempts (user_id, at);
