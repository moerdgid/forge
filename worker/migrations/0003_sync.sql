-- One account-scoped snapshot of routines, history, active workout and favorites.
CREATE TABLE IF NOT EXISTS forge_sync (
  user_id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);
