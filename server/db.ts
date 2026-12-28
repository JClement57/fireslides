import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { plainLyrics, type SetlistItem, type Song, type SongData, type SongSummary, type Setlist } from '../shared/sheet.ts';
import { isMinorKey } from '../shared/music.ts';

export type DB = ReturnType<typeof openDb>;
export type User = { id: number; email: string; name: string };

export function openDb(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;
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

  const toSong = (r: any): Song => ({ ...(JSON.parse(r.data) as SongData), id: r.id, createdAt: r.created_at });
  const toSetlist = (r: any): Setlist => ({ id: r.id, name: r.name, items: JSON.parse(r.items), updatedAt: r.updated_at });
  const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

  const self = {
    raw: db,
    tx<T>(fn: () => T): T {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },

    songs(userIds: number[], q = ''): (SongSummary & { ownerId: number })[] {
      if (!userIds.length) return [];
      const marks = userIds.map(() => '?').join(',');
      const rows = db.prepare(`SELECT id, user_id, title, artist, key, json_extract(data, '$.key') AS source_key, created_at FROM songs
        WHERE user_id IN (${marks}) AND (title LIKE ? ESCAPE '\\' OR artist LIKE ? ESCAPE '\\' OR lyrics LIKE ? ESCAPE '\\')
        ORDER BY title COLLATE NOCASE, id`).all(...userIds, like(q), like(q), like(q)) as any[];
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
    addSong(userId: number, s: SongData): Song {
      const r = db.prepare('INSERT INTO songs (user_id, title, artist, key, lyrics, data, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(userId, s.title, s.artist, s.playKey ?? s.key, plainLyrics(s.sheet), JSON.stringify(s), Date.now());
      return self.song(Number(r.lastInsertRowid), userId)!;
    },
    updateSong(id: number, userId: number, s: SongData) {
      db.prepare('UPDATE songs SET title=?, artist=?, key=?, lyrics=?, data=? WHERE id=? AND user_id=?')
        .run(s.title, s.artist, s.playKey ?? s.key, plainLyrics(s.sheet), JSON.stringify(s), id, userId);
    },
    deleteSong(id: number, userId: number) {
      self.tx(() => {
        const { changes } = db.prepare('DELETE FROM songs WHERE id=? AND user_id=?').run(id, userId);
        if (!changes) return;
        for (const l of self.setlists(userId)) if (l.items.some((i) => i.songId === id))
          self.updateSetlist(l.id, userId, l.name, l.items.filter((i) => i.songId !== id));
      });
    },

    setlists(userId: number): Setlist[] {
      return db.prepare('SELECT * FROM setlists WHERE user_id = ? ORDER BY updated_at DESC, id DESC').all(userId).map(toSetlist);
    },
    setlist(id: number, userId: number): Setlist | null {
      const r = db.prepare('SELECT * FROM setlists WHERE id = ? AND user_id = ?').get(id, userId);
      return r ? toSetlist(r) : null;
    },
    addSetlist(userId: number, name: string, items: SetlistItem[]): Setlist {
      const r = db.prepare('INSERT INTO setlists (user_id, name, items, updated_at) VALUES (?,?,?,?)').run(userId, name, JSON.stringify(items), Date.now());
      return self.setlist(Number(r.lastInsertRowid), userId)!;
    },
    updateSetlist(id: number, userId: number, name: string, items: SetlistItem[]) {
      db.prepare('UPDATE setlists SET name=?, items=?, updated_at=? WHERE id=? AND user_id=?').run(name, JSON.stringify(items), Date.now(), id, userId);
    },
    deleteSetlist(id: number, userId: number) {
      db.prepare('DELETE FROM setlists WHERE id=? AND user_id=?').run(id, userId);
    },
  };
  return self;
}
