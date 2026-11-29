import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type SqlValue = string | number | bigint | null | Uint8Array;
export type Params = Record<string, unknown>;

export type Db = DatabaseSync;

const MIGRATIONS: string[] = [
  /* 1: initial schema */ `
  CREATE TABLE listings (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    source_id TEXT NOT NULL,
    url TEXT NOT NULL,
    deal_type TEXT NOT NULL,
    property_type TEXT,
    title TEXT,
    description TEXT,
    price INTEGER,
    rooms REAL,
    sqm REAL,
    floor INTEGER,
    total_floors INTEGER,
    city_id TEXT,
    city TEXT,
    neighborhood TEXT,
    street TEXT,
    house_number TEXT,
    lat REAL,
    lng REAL,
    amenities TEXT NOT NULL DEFAULT '{}',
    images TEXT NOT NULL DEFAULT '[]',
    entry_date TEXT,
    is_agency INTEGER,
    contact_name TEXT,
    posted_at TEXT,
    updated_at TEXT,
    extra TEXT NOT NULL DEFAULT '{}',
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    details_at TEXT,
    group_id TEXT NOT NULL,
    dedup_key TEXT
  );
  CREATE INDEX idx_listings_search ON listings(deal_type, city_id, active);
  CREATE INDEX idx_listings_group ON listings(group_id);
  CREATE INDEX idx_listings_dedup ON listings(dedup_key);
  CREATE INDEX idx_listings_source ON listings(source, last_seen_at);

  CREATE TABLE price_history (
    listing_id TEXT NOT NULL,
    price INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX idx_price_history ON price_history(listing_id, at);

  CREATE TABLE households (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    household_id TEXT REFERENCES households(id) ON DELETE SET NULL,
    filters TEXT NOT NULL,
    onboarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );

  CREATE TABLE swipes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    listing_id TEXT NOT NULL,
    action TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, group_id)
  );
  CREATE INDEX idx_swipes_group ON swipes(group_id);
  CREATE INDEX idx_swipes_user_time ON swipes(user_id, created_at);

  CREATE TABLE source_state (
    source TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    config TEXT NOT NULL DEFAULT '{}',
    health TEXT NOT NULL DEFAULT 'never',
    message TEXT,
    last_run_at TEXT,
    next_run_at TEXT,
    last_found INTEGER,
    last_new INTEGER,
    failures INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE source_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    status TEXT NOT NULL,
    found INTEGER NOT NULL DEFAULT 0,
    inserted INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL DEFAULT 0,
    message TEXT
  );
  `,
];

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  const current = row?.user_version ?? 0;
  for (let v = current; v < MIGRATIONS.length; v++) {
    const sql = MIGRATIONS[v];
    if (!sql) continue;
    tx(db, () => {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

/** Convert JS values to what node:sqlite accepts (booleans → 0/1, undefined → null, objects → JSON). */
export function bind(params: Params): Record<string, SqlValue> {
  const out: Record<string, SqlValue> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) out[k] = null;
    else if (typeof v === 'boolean') out[k] = v ? 1 : 0;
    else if (typeof v === 'number') out[k] = Number.isFinite(v) ? v : null;
    else if (typeof v === 'string' || typeof v === 'bigint' || v instanceof Uint8Array) out[k] = v;
    else out[k] = JSON.stringify(v);
  }
  return out;
}

let txDepth = 0;
export function tx<T>(db: Db, fn: () => T): T {
  if (txDepth > 0) return fn();
  txDepth++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    txDepth--;
  }
}

export function parseJson<T>(s: unknown, fallback: T): T {
  if (typeof s !== 'string' || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export function nowIso(): string {
  return new Date().toISOString();
}
