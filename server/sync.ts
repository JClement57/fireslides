import { normalizeKey } from '../shared/music.ts';
import { isUid, type Change, type Result, type SetlistData, type SyncResponse } from '../shared/sync.ts';
import { ApiError, cleanName, cleanSong } from './api.ts';
import { digest, type DB } from './db.ts';

const MARK = ' (other version)';

/** Take in a device's changes, then return everything it has not seen. */
export function syncLibrary(db: DB, userId: number, body: any): SyncResponse {
  const { device, changes } = body ?? {};
  if (!isUid(device) || !Array.isArray(changes) || changes.length > 1000) throw new ApiError(400, 'That sync request could not be read.');
  const since = Number.isSafeInteger(body.since) && body.since > 0 ? body.since as number : 0;
  return db.tx(() => {
    // Setlists refer to songs, so songs go first.
    const ordered = [...changes.filter((c) => c?.kind === 'song'), ...changes.filter((c) => c?.kind === 'setlist')] as Change[];
    const results = ordered.map((c) => {
      try { return apply(db, userId, device, c); } catch (e) {
        if (!(e instanceof ApiError)) throw e;
        return { uid: String(c.uid), status: 'rejected' as const, message: e.message };
      }
    });
    const { rev } = db.raw.prepare('SELECT rev FROM users WHERE id = ?').get(userId) as { rev: number };
    // A device ahead of the server means the server was restored from a backup, so start over.
    const full = since === 0 || since > rev, from = full ? 0 : since;
    // Always answer about what was sent, so the device ends up with the server's version of it.
    const sent = JSON.stringify(ordered.map((c) => String(c.uid)));
    const newer = (table: string) => db.raw.prepare(`SELECT * FROM ${table} WHERE user_id = ? AND (rev > ? OR uid IN (SELECT value FROM json_each(?)))`).all(userId, from, sent) as any[];
    const uids = new Map((db.raw.prepare('SELECT id, uid FROM songs WHERE user_id = ?').all(userId) as any[]).map((s) => [s.id, s.uid as string]));
    return {
      rev, full, results,
      songs: newer('songs').map((r) => ({ uid: r.uid, id: r.id, rev: r.rev, at: r.created_at, data: JSON.parse(r.data) })),
      setlists: newer('setlists').map((r) => ({ uid: r.uid, id: r.id, rev: r.rev, at: r.updated_at,
        data: { name: r.name, items: JSON.parse(r.items).flatMap((i: any) => uids.has(i.songId) ? [{ song: uids.get(i.songId)!, key: i.key }] : []) } })),
      deleted: newer('deleted').map((r) => r.uid),
    };
  });
}

function apply(db: DB, userId: number, device: string, c: Change): Result {
  if (!isUid(c.uid)) throw new ApiError(400, 'That change could not be read.');
  const base = Number(c.base) || 0, song = c.kind === 'song';
  const row = db.raw.prepare(`SELECT * FROM ${song ? 'songs' : 'setlists'} WHERE user_id = ? AND uid = ?`).get(userId, c.uid) as any;
  // Changed elsewhere since this device last looked. If this same device made that change, its reply was lost: no clash.
  const clash = row && row.edit_rev > base && row.device !== device;

  if (c.data === null) {
    if (row && !clash) { if (song) db.deleteSong(row.id, userId); else db.deleteSetlist(row.id, userId); }
    return { uid: c.uid, status: 'ok' }; // An edit elsewhere outranks a deletion, so the song comes back to this device.
  }
  const at = Math.min(Date.now(), Number.isSafeInteger(c.createdAt) && c.createdAt! > 0 ? c.createdAt! : Date.now());
  const by = { uid: c.uid, device, at };
  const what = song ? songParts(db, userId, c.data as object) : setlistParts(db, userId, c.data as SetlistData);
  if (!row) {
    // Deleted elsewhere. Bring it back only if this device really changed it.
    const gone = db.raw.prepare('SELECT last FROM deleted WHERE user_id = ? AND uid = ?').get(userId, c.uid) as { last: string } | undefined;
    if (gone?.last !== digest(what.full)) what.add(by);
    return { uid: c.uid, status: 'ok' };
  }
  if (what.same(row)) return { uid: c.uid, status: 'ok' };
  if (!clash) { what.update(row.id, device); return { uid: c.uid, status: 'ok' }; }
  // Keep both. The copy's uid depends on its content, so that sending it twice makes one copy.
  const h = digest(`${c.uid}|${device}|${what.full}`);
  const uid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  const known = db.raw.prepare(`SELECT 1 FROM ${song ? 'songs' : 'setlists'} WHERE user_id = ? AND uid = ? UNION SELECT 1 FROM deleted WHERE user_id = ? AND uid = ?`).get(userId, uid, userId, uid);
  if (!known) what.add({ ...by, uid }, MARK);
  return { uid: c.uid, status: 'conflict' };
}

type By = { uid: string; device: string; at: number };
type Parts = { full: string; same: (row: any) => boolean; add: (by: By, suffix?: string) => void; update: (id: number, device: string) => void };
const named = (name: string, suffix: string) => name.slice(0, 200 - suffix.length) + suffix;

function songParts(db: DB, userId: number, data: object): Parts {
  const s = cleanSong(data), text = JSON.stringify(s);
  return { full: text, same: (row) => row.data === text,
    add: (by, suffix = '') => { db.addSong(userId, { ...s, title: named(s.title, suffix) }, by); },
    update: (id, device) => db.updateSong(id, userId, s, device) };
}
function setlistParts(db: DB, userId: number, data: SetlistData): Parts {
  const name = cleanName(data?.name);
  if (!Array.isArray(data.items) || data.items.length > 500) throw new ApiError(400, 'That setlist could not be read.');
  const ids = new Map((db.raw.prepare('SELECT id, uid FROM songs WHERE user_id = ?').all(userId) as any[]).map((r) => [r.uid, r.id as number]));
  const items = data.items.filter((i) => ids.has(i?.song)).map((i) => ({ songId: ids.get(i.song)!, key: normalizeKey(i.key) }));
  const text = JSON.stringify(items);
  return { full: name + text, same: (row) => row.name === name && row.items === text,
    add: (by, suffix = '') => { db.addSetlist(userId, named(name, suffix), items, by); },
    update: (id, device) => db.updateSetlist(id, userId, name, items, device) };
}
