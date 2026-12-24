-- Infusion raid board schema (D1). Non-destructive: only additive migrations.
CREATE TABLE IF NOT EXISTS raids (
  id            TEXT PRIMARY KEY,
  title         TEXT NOT NULL,
  raid_name     TEXT NOT NULL,
  size          INTEGER NOT NULL,
  notes         TEXT NOT NULL DEFAULT '',
  starts_at     INTEGER NOT NULL,          -- UTC epoch seconds
  duration_min  INTEGER NOT NULL DEFAULT 180,
  cancelled     INTEGER NOT NULL DEFAULT 0,
  version       INTEGER NOT NULL DEFAULT 1, -- bumped when card fields change
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS signups (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  raid_id       TEXT NOT NULL REFERENCES raids(id),
  name_norm     TEXT NOT NULL,
  name          TEXT NOT NULL,
  class         TEXT NOT NULL,
  spec          TEXT NOT NULL,
  role          TEXT NOT NULL,
  status        TEXT NOT NULL,
  membership    TEXT NOT NULL DEFAULT 'guild', -- 'guild' | 'pug'
  committed_at  INTEGER,                   -- epoch ms when seat was claimed
  updated_at    INTEGER NOT NULL,
  UNIQUE (raid_id, name_norm)
);

CREATE TABLE IF NOT EXISTS auth_attempts (
  key           TEXT PRIMARY KEY,          -- ip:window
  failures      INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_raids_start ON raids(starts_at);
