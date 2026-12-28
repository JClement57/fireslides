import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The folder that holds the settings, data and installed releases. FIRESLIDES_HOME is for tests. */
export const home = resolve(process.env.FIRESLIDES_HOME ?? join(import.meta.dirname, '..'));
if (existsSync(join(home, '.env'))) process.loadEnvFile(join(home, '.env'));
export const data = join(home, 'data'), releases = join(home, 'releases'), backups = join(data, 'backups');
export const dbPath = resolve(home, process.env.DB_PATH || 'data/app.db');
export const TAG = /^v\d+\.\d+\.\d+$/;
mkdirSync(data, { recursive: true });

export function readJson<T>(name: string): T | null { try { return JSON.parse(readFileSync(join(data, name), 'utf8')); } catch { return null; } }
export const writeJson = (name: string, v: unknown) => writeFileSync(join(data, name), JSON.stringify(v));
export type Want = { id: string; version: string };
export type Outcome = { id: string; ok: boolean; message: string };
export const installed = (version: string) => existsSync(join(releases, version, 'dist/index.html'));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const fail = (message: string): never => { console.error(message); process.exit(1); };

/** Copy the database safely, even while the app is using it. Returns the copy's path, or null if there is nothing to copy. */
export function backUp(kind: 'daily' | 'update' | 'manual', keep = Infinity): string | null {
  if (!existsSync(dbPath)) return null;
  mkdirSync(backups, { recursive: true });
  const path = join(backups, `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
  const db = new DatabaseSync(dbPath);
  try { db.exec('PRAGMA busy_timeout = 10000'); db.prepare('VACUUM INTO ?').run(path); } finally { db.close(); }
  const old = readdirSync(backups).filter((f) => f.startsWith(kind + '-')).sort().reverse().slice(keep);
  for (const f of old) rmSync(join(backups, f));
  return path;
}
