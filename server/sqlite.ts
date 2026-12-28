import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Engine } from './db.ts';

/** A database file on this computer. */
export function sqliteFile(path: string): Engine {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000');
  return {
    prepare: (sql) => db.prepare(sql),
    exec: (sql) => db.exec(sql),
    tx(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    version: () => (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
    setVersion: (n) => db.exec(`PRAGMA user_version = ${n}`),
    close: () => db.close(),
  };
}
