import Database from 'better-sqlite3';
import path from 'path';
import { config } from '../config';

const dbPath = path.resolve(config.dbPath);
export const db = new Database(dbPath);

// Enable WAL mode for better concurrent read performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id                    TEXT PRIMARY KEY,
    email                 TEXT UNIQUE NOT NULL,
    password_hash         TEXT NOT NULL,
    facebook_cookie_enc   TEXT,
    fb_cookie_status      TEXT NOT NULL DEFAULT 'none',
    failed_login_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until          INTEGER,
    refresh_token_hash    TEXT,
    created_at            INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS submitted_sales (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    title       TEXT NOT NULL,
    address     TEXT NOT NULL,
    lat         REAL NOT NULL,
    lng         REAL NOT NULL,
    start_date  TEXT NOT NULL,
    end_date    TEXT,
    sale_type   TEXT NOT NULL DEFAULT 'garage',
    description TEXT NOT NULL DEFAULT '',
    image_url   TEXT,
    source_url  TEXT,
    created_at  INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS user_sale_data (
    user_id    TEXT NOT NULL,
    sale_id    TEXT NOT NULL,
    notes      TEXT NOT NULL DEFAULT '',
    going      INTEGER NOT NULL DEFAULT 0,
    attended   INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, sale_id)
  );

  CREATE TABLE IF NOT EXISTS saved_searches (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL,
    label            TEXT NOT NULL,
    lat              REAL NOT NULL,
    lng              REAL NOT NULL,
    radius           INTEGER NOT NULL DEFAULT 25,
    last_notified_at INTEGER,
    last_sale_ids    TEXT NOT NULL DEFAULT '[]',
    created_at       INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS push_subscriptions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    endpoint   TEXT NOT NULL UNIQUE,
    p256dh     TEXT NOT NULL,
    auth       TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS geocode_cache (
    cache_key TEXT PRIMARY KEY,
    value     TEXT NOT NULL,
    cached_at INTEGER NOT NULL
  );
`);

console.log(`[db] SQLite database ready at ${dbPath}`);
