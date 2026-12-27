-- Step 13: wicket push notifications.

-- The key pair that signs pushes. Kept here so it survives restarts and both servers share it.
CREATE TABLE push_keys (
  id          boolean PRIMARY KEY DEFAULT true CHECK (id),
  public_key  text NOT NULL,
  private_key text NOT NULL
);

-- One row per browser and match that asked for wicket alerts.
CREATE TABLE push_subscriptions (
  endpoint   text NOT NULL,
  match_id   text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (endpoint, match_id)
);
