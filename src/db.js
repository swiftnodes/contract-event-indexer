import Database from "better-sqlite3";
import { DB_PATH } from "./config.js";

export function openDb() {
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      config_name   TEXT NOT NULL,
      chain         TEXT NOT NULL,
      block_number  INTEGER NOT NULL,
      block_hash    TEXT NOT NULL,
      tx_hash       TEXT NOT NULL,
      log_index     INTEGER NOT NULL,
      event_name    TEXT NOT NULL,
      args_json     TEXT NOT NULL,
      indexed_at    INTEGER DEFAULT (unixepoch())
    );

    CREATE UNIQUE INDEX IF NOT EXISTS uniq_event_loc
      ON events(tx_hash, log_index);

    CREATE INDEX IF NOT EXISTS idx_config_block
      ON events(config_name, block_number);

    CREATE TABLE IF NOT EXISTS indexer_state (
      config_name      TEXT PRIMARY KEY,
      last_block       INTEGER NOT NULL,
      last_synced_at   INTEGER DEFAULT (unixepoch())
    );
  `);

  return db;
}

export const insertEvent = (db) => db.prepare(`
  INSERT OR IGNORE INTO events
    (config_name, chain, block_number, block_hash, tx_hash, log_index, event_name, args_json)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`);

export const upsertState = (db) => db.prepare(`
  INSERT INTO indexer_state (config_name, last_block, last_synced_at)
  VALUES (?, ?, unixepoch())
  ON CONFLICT(config_name) DO UPDATE SET
    last_block = excluded.last_block,
    last_synced_at = unixepoch()
`);

export const getState = (db) => db.prepare(
  `SELECT last_block FROM indexer_state WHERE config_name = ?`
);
