-- Forge account-owned data. Identity IDs originate from Nexus Better Auth.
CREATE TABLE IF NOT EXISTS forge_routines (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_forge_routines_user ON forge_routines(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS forge_workouts (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, id)
);
CREATE INDEX IF NOT EXISTS idx_forge_workouts_user_started ON forge_workouts(user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS forge_preferences (
  user_id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(payload)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

-- Auth handoff codes: short lived, single use, stored only as hashes.
CREATE TABLE IF NOT EXISTS forge_auth_codes (
  code_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

CREATE TABLE IF NOT EXISTS forge_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_forge_sessions_user ON forge_sessions(user_id);
