-- The Worker creates these itself on first use. This file is here for reading and for manual setup.
CREATE TABLE IF NOT EXISTS runs (
  board TEXT NOT NULL,
  owner TEXT NOT NULL,        -- SHA-256 of a random key kept on the player's device
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  linkedin TEXT,
  time REAL NOT NULL,
  inputs TEXT NOT NULL,       -- every key press of the lap, so anyone can re-drive it
  at INTEGER NOT NULL,
  PRIMARY KEY (board, owner)
);
CREATE INDEX IF NOT EXISTS runs_by_time ON runs (board, time);
CREATE TABLE IF NOT EXISTS careers (
  board TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  profile TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS careers_by_date ON careers (at);
