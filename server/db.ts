import { createHash, randomUUID } from 'node:crypto';
import { plainLyrics, type SetlistItem, type Song, type SongData, type SongSummary, type Setlist } from '../shared/sheet.ts';
import { isMinorKey } from '../shared/music.ts';

/** The part of node:sqlite this app uses. server/worker.ts offers the same on top of Cloudflare's storage. */
export type Engine = {
  prepare(sql: string): { get(...args: any[]): unknown; all(...args: any[]): unknown[]; run(...args: any[]): unknown };
  exec(sql: string): void;
  tx<T>(fn: () => T): T;
  version(): number;
  setVersion(n: number): void;
  close(): void;
};
export type DB = ReturnType<typeof openDb>;
/** Raise this when the tables change, and add the change to `migrate`. */
export const SCHEMA = 1;
export type User = { id: number; email: string; name: string };

export function openDb(db: Engine) {
  const found = db.version();
  if (found > SCHEMA) { db.close(); throw new Error('This database was made by a newer version of Fireslides. Update to that version, or restore an older backup.'); }
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS songs (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      title TEXT NOT NULL, artist TEXT NOT NULL, key TEXT, lyrics TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS songs_user ON songs (user_id);
    CREATE TABLE IF NOT EXISTS setlists (
      id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      name TEXT NOT NULL, items TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, host_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE,
      state TEXT NOT NULL, last_activity INTEGER NOT NULL, ended_at INTEGER);
  `);
  if (found < SCHEMA) migrate(db, found);

  const toSong = (r: any): Song => ({ ...(JSON.parse(r.data) as SongData), id: r.id, uid: r.uid, createdAt: r.created_at });
  const toSetlist = (r: any): Setlist => ({ id: r.id, uid: r.uid, name: r.name, items: JSON.parse(r.items), updatedAt: r.updated_at });

  const self = {
    raw: db,
    /** The account's change counter, moved on by one. */
    nextRev(userId: number): number {
      return (db.prepare('UPDATE users SET rev = rev + 1 WHERE id = ? RETURNING rev').get(userId) as { rev: number }).rev;
    },
    tx: <T>(fn: () => T): T => db.tx(fn),

    songs(userIds: number[], q = ''): (SongSummary & { ownerId: number })[] {
      if (!userIds.length) return [];
      const rows = db.prepare(`SELECT id, user_id, title, artist, key, json_extract(data, '$.key') AS source_key, created_at FROM songs
        WHERE user_id IN (SELECT value FROM json_each(?1)) AND (?2 = '' OR instr(lower(title), lower(?2)) OR instr(lower(artist), lower(?2)) OR instr(lower(lyrics), lower(?2)))
        ORDER BY title COLLATE NOCASE, id`).all(JSON.stringify(userIds), q) as any[];
      const uses = new Map<number, number>();
      for (const id of userIds) for (const s of self.setlists(id))
        for (const songId of new Set(s.items.map((i) => i.songId))) uses.set(songId, (uses.get(songId) ?? 0) + 1);
      return rows.map((r) => ({ id: r.id, ownerId: r.user_id, title: r.title, artist: r.artist, key: r.key,
        minor: isMinorKey(r.source_key), createdAt: r.created_at, setlists: uses.get(r.id) ?? 0 }));
    },
    song(id: number, userId: number): Song | null {
      const r = db.prepare('SELECT * FROM songs WHERE id = ? AND user_id = ?').get(id, userId);
      return r ? toSong(r) : null;
    },
    addSong(userId: number, s: SongData, by: Origin = {}): Song {
      const rev = self.nextRev(userId), uid = by.uid ?? randomUUID();
      db.prepare('DELETE FROM deleted WHERE user_id = ? AND uid = ?').run(userId, uid);
      const r = db.prepare('INSERT INTO songs (user_id, title, artist, key, lyrics, data, created_at, uid, rev, edit_rev, device) VALUES (?,?,?,?,?,?,?,?,?,?,?) RETURNING id')
        .get(userId, s.title, s.artist, s.playKey ?? s.key, plainLyrics(s.sheet), JSON.stringify(s), by.at ?? Date.now(), uid, rev, rev, by.device ?? null) as { id: number };
      return self.song(r.id, userId)!;
    },
    updateSong(id: number, userId: number, s: SongData, device: string | null = null) {
      const rev = self.nextRev(userId);
      db.prepare('UPDATE songs SET title=?, artist=?, key=?, lyrics=?, data=?, rev=?, edit_rev=?, device=? WHERE id=? AND user_id=?')
        .run(s.title, s.artist, s.playKey ?? s.key, plainLyrics(s.sheet), JSON.stringify(s), rev, rev, device, id, userId);
    },
    deleteSong(id: number, userId: number) {
      const r = db.prepare('DELETE FROM songs WHERE id=? AND user_id=? RETURNING uid, data').get(id, userId) as { uid: string; data: string } | undefined;
      if (!r) return;
      self.bury(userId, r.uid, r.data);
      // This is not an edit of the setlist, so edit_rev stays: it must not clash with a change made on another device.
      for (const l of self.setlists(userId)) if (l.items.some((i) => i.songId === id))
        db.prepare('UPDATE setlists SET items=?, rev=? WHERE id=?').run(JSON.stringify(l.items.filter((i) => i.songId !== id)), self.nextRev(userId), l.id);
    },

    /** Remember a deletion, so that other devices delete it too. */
    bury(userId: number, uid: string, last: string) {
      db.prepare('INSERT OR REPLACE INTO deleted (user_id, uid, rev, last) VALUES (?,?,?,?)').run(userId, uid, self.nextRev(userId), digest(last));
    },

    setlists(userId: number): Setlist[] {
      return db.prepare('SELECT * FROM setlists WHERE user_id = ? ORDER BY updated_at DESC, id DESC').all(userId).map(toSetlist);
    },
    setlist(id: number, userId: number): Setlist | null {
      const r = db.prepare('SELECT * FROM setlists WHERE id = ? AND user_id = ?').get(id, userId);
      return r ? toSetlist(r) : null;
    },
    addSetlist(userId: number, name: string, items: SetlistItem[], by: Origin = {}): Setlist {
      const rev = self.nextRev(userId), uid = by.uid ?? randomUUID();
      db.prepare('DELETE FROM deleted WHERE user_id = ? AND uid = ?').run(userId, uid);
      const r = db.prepare('INSERT INTO setlists (user_id, name, items, updated_at, uid, rev, edit_rev, device) VALUES (?,?,?,?,?,?,?,?) RETURNING id')
        .get(userId, name, JSON.stringify(items), by.at ?? Date.now(), uid, rev, rev, by.device ?? null) as { id: number };
      return self.setlist(r.id, userId)!;
    },
    updateSetlist(id: number, userId: number, name: string, items: SetlistItem[], device: string | null = null) {
      const rev = self.nextRev(userId);
      db.prepare('UPDATE setlists SET name=?, items=?, updated_at=?, rev=?, edit_rev=?, device=? WHERE id=? AND user_id=?')
        .run(name, JSON.stringify(items), Date.now(), rev, rev, device, id, userId);
    },
    deleteSetlist(id: number, userId: number) {
      const r = db.prepare('DELETE FROM setlists WHERE id=? AND user_id=? RETURNING uid, name, items').get(id, userId) as { uid: string; name: string; items: string } | undefined;
      if (r) self.bury(userId, r.uid, r.name + r.items);
    },
  };
  return self;
}

type Origin = { uid?: string; device?: string; at?: number };
export const digest = (s: string) => createHash('sha256').update(s).digest('hex');

/** Bring an older database up to date. Only ever add to this: people's data must survive every update. */
function migrate(db: Engine, from: number) {
  db.tx(() => {
    if (from < 1) {
      db.exec(`
        ALTER TABLE users ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;
        CREATE TABLE deleted (user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, uid TEXT NOT NULL,
          rev INTEGER NOT NULL, last TEXT NOT NULL, PRIMARY KEY (user_id, uid));
      `);
      for (const table of ['songs', 'setlists']) {
        db.exec(`
          ALTER TABLE ${table} ADD COLUMN uid TEXT;
          ALTER TABLE ${table} ADD COLUMN rev INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE ${table} ADD COLUMN edit_rev INTEGER NOT NULL DEFAULT 1;
          ALTER TABLE ${table} ADD COLUMN device TEXT;
        `);
        const set = db.prepare(`UPDATE ${table} SET uid = ? WHERE id = ?`);
        for (const { id } of db.prepare(`SELECT id FROM ${table}`).all() as { id: number }[]) set.run(randomUUID(), id);
        db.exec(`CREATE UNIQUE INDEX ${table}_uid ON ${table} (user_id, uid)`);
      }
    }
    db.setVersion(SCHEMA);
  });
}
