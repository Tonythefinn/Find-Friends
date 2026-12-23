// Tietokanta: Noden sisäänrakennettu SQLite (node:sqlite), ei natiiveja riippuvuuksia.
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');

function openDb(file = process.env.DB_FILE || path.join(__dirname, 'kohtaamo.db')) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      email         TEXT UNIQUE COLLATE NOCASE,
      username      TEXT UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      google_sub    TEXT UNIQUE,
      name          TEXT NOT NULL DEFAULT '',
      birthdate     TEXT,
      gender        TEXT,              -- mies | nainen | muu
      interested_in TEXT DEFAULT 'kaikki', -- miehet | naiset | kaikki
      looking_for   TEXT DEFAULT 'ystavia', -- ystavia | treffit | suhde | seuraa
      bio           TEXT DEFAULT '',
      interests     TEXT DEFAULT '[]', -- JSON-taulukko
      lat           REAL,
      lng           REAL,
      age_min       INTEGER DEFAULT 18,
      age_max       INTEGER DEFAULT 99,
      max_km        INTEGER DEFAULT 100,
      is_demo       INTEGER DEFAULT 0,
      created_at    TEXT DEFAULT (datetime('now')),
      last_seen     TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS photos (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url      TEXT NOT NULL,
      position INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token      TEXT PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS swipes (
      from_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action     TEXT NOT NULL,       -- like | pass | superlike
      created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (from_id, to_id)
    );

    CREATE TABLE IF NOT EXISTS matches (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      user_a     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE (user_a, user_b)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id   INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      sender_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body       TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      read_at    TEXT
    );

    CREATE TABLE IF NOT EXISTS blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (blocker_id, blocked_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reason      TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_messages_match ON messages(match_id, id);
    CREATE INDEX IF NOT EXISTS idx_swipes_to ON swipes(to_id);
  `);
  return db;
}

module.exports = { openDb };
