-- Every synced record (pages, folders, smart folders). `rev` grows on each
-- accepted write; `seq` orders the change log that devices pull from.
CREATE TABLE IF NOT EXISTS records (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  data TEXT NOT NULL,
  seq INTEGER NOT NULL,
  device_id TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS records_seq ON records (seq);

-- Version history (server side), one row per accepted change to a page body.
CREATE TABLE IF NOT EXISTS page_versions (
  page_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  body TEXT NOT NULL,
  device_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (page_id, rev)
);

-- Public read-only share links.
CREATE TABLE IF NOT EXISTS shares (
  slug TEXT PRIMARY KEY,
  page_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS shares_page ON shares (page_id);

-- Single-row profile for share pages (name and @handle).
CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL DEFAULT '',
  handle TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO profile (id, name, handle) VALUES (1, '', '');

-- Uploaded images and attachments (bytes live in R2).
CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
