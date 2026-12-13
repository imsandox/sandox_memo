import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema.js';
import { hashPassword } from '../auth/crypto.js';
import type { ServerConfig } from '../config.js';

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DbContext {
  sqlite: Database.Database;
  db: AppDatabase;
  ftsTokenizer: 'trigram' | 'unicode61';
}

export function ensureDataDirectories(dataDir: string): void {
  const dirs = [
    path.join(dataDir, 'db'),
    path.join(dataDir, 'assets'),
    path.join(dataDir, 'thumbs'),
    path.join(dataDir, 'backups', 'manual'),
    path.join(dataDir, 'backups', 'scheduled'),
    path.join(dataDir, 'backups', 'pre-restore'),
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function openDatabase(dbPath: string): DbContext {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');

  initializeSchema(sqlite);
  const ftsTokenizer = initializeFts(sqlite);

  const db = drizzle(sqlite, { schema });
  return { sqlite, db, ftsTokenizer };
}

function initializeSchema(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_agent TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      token_prefix TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      scope TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entries (
      id TEXT PRIMARY KEY,
      entry_date TEXT NOT NULL,
      entry_month_day TEXT NOT NULL,
      entry_time TEXT,
      title TEXT,
      content_md TEXT NOT NULL,
      content_plain TEXT NOT NULL,
      weather TEXT,
      location TEXT,
      place_name TEXT,
      country TEXT,
      province TEXT,
      city TEXT,
      district TEXT,
      latitude REAL,
      longitude REAL,
      geocode_status TEXT NOT NULL DEFAULT 'none',
      source TEXT NOT NULL,
      client_id TEXT UNIQUE,
      legacy_meta_json TEXT,
      pinned INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_entries_date ON entries(entry_date);
    CREATE INDEX IF NOT EXISTS idx_entries_month_day ON entries(entry_month_day);
    CREATE INDEX IF NOT EXISTS idx_entries_city ON entries(city);
    CREATE INDEX IF NOT EXISTS idx_entries_coords ON entries(latitude, longitude);
    CREATE INDEX IF NOT EXISTS idx_entries_deleted_date ON entries(deleted_at, entry_date);

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      color TEXT,
      icon TEXT,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entry_tags (
      entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      PRIMARY KEY (entry_id, tag_id)
    );
    CREATE INDEX IF NOT EXISTS idx_entry_tags_tag ON entry_tags(tag_id);

    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL UNIQUE,
      filename TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      thumb_path TEXT,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      width INTEGER,
      height INTEGER,
      original_url TEXT,
      taken_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_media_original_url ON media(original_url);

    CREATE TABLE IF NOT EXISTS entry_media (
      entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
      media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
      caption TEXT,
      display_width INTEGER,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (entry_id, media_id)
    );
    CREATE INDEX IF NOT EXISTS idx_entry_media_media ON entry_media(media_id);

    CREATE TABLE IF NOT EXISTS geocode_cache (
      query_normalized TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      place_name TEXT,
      country TEXT,
      province TEXT,
      city TEXT,
      district TEXT,
      raw_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saved_places (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alias TEXT NOT NULL UNIQUE,
      keywords_json TEXT,
      place_name TEXT,
      location TEXT,
      country TEXT,
      province TEXT,
      city TEXT,
      district TEXT,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backups (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      kind TEXT NOT NULL,
      size_bytes INTEGER,
      sha256 TEXT,
      entry_count INTEGER,
      media_count INTEGER,
      status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function initializeFts(sqlite: Database.Database): 'trigram' | 'unicode61' {
  const existing = sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'entries_fts'")
    .get() as { sql: string } | undefined;

  let tokenizer: 'trigram' | 'unicode61' = 'trigram';

  if (!existing) {
    try {
      sqlite.exec(`
        CREATE VIRTUAL TABLE entries_fts USING fts5(
          entry_id UNINDEXED,
          title,
          content_plain,
          location,
          weather,
          tokenize = 'trigram'
        );
      `);
      tokenizer = 'trigram';
    } catch {
      sqlite.exec(`
        CREATE VIRTUAL TABLE entries_fts USING fts5(
          entry_id UNINDEXED,
          title,
          content_plain,
          location,
          weather,
          tokenize = 'unicode61'
        );
      `);
      tokenizer = 'unicode61';
    }
  } else if (existing.sql.includes('unicode61')) {
    tokenizer = 'unicode61';
  }

  sqlite.exec(`
    CREATE TRIGGER IF NOT EXISTS entries_ai AFTER INSERT ON entries BEGIN
      INSERT INTO entries_fts(entry_id, title, content_plain, location, weather)
      VALUES (new.id, COALESCE(new.title, ''), COALESCE(new.content_plain, ''), COALESCE(new.location, ''), COALESCE(new.weather, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS entries_ad AFTER DELETE ON entries BEGIN
      DELETE FROM entries_fts WHERE entry_id = old.id;
    END;

    CREATE TRIGGER IF NOT EXISTS entries_au AFTER UPDATE OF title, content_plain, location, weather ON entries BEGIN
      DELETE FROM entries_fts WHERE entry_id = old.id;
      INSERT INTO entries_fts(entry_id, title, content_plain, location, weather)
      VALUES (new.id, COALESCE(new.title, ''), COALESCE(new.content_plain, ''), COALESCE(new.location, ''), COALESCE(new.weather, ''));
    END;
  `);

  return tokenizer;
}

export function rebuildFtsIndex(sqlite: Database.Database): void {
  sqlite.exec(`
    DELETE FROM entries_fts;
    INSERT INTO entries_fts(entry_id, title, content_plain, location, weather)
    SELECT id, COALESCE(title, ''), COALESCE(content_plain, ''), COALESCE(location, ''), COALESCE(weather, '')
    FROM entries;
  `);
}

export async function bootstrapInitialAdmin(ctx: DbContext, config: ServerConfig): Promise<void> {
  if (!config.initialAdminUser || !config.initialAdminPassword) {
    return;
  }
  const existing = ctx.sqlite.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existing.cnt > 0) {
    return;
  }
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(config.initialAdminPassword);
  ctx.sqlite
    .prepare(
      'INSERT INTO users (username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?)'
    )
    .run(config.initialAdminUser, passwordHash, now, now);
}
