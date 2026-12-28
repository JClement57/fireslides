import { useEffect, useSyncExternalStore } from 'react';
import { isMinorKey } from '../../shared/music.ts';
import { effectiveKey, plainLyrics, type SongData } from '../../shared/sheet.ts';
import type { Change, SetlistData, SyncResponse } from '../../shared/sync.ts';
import { api, HttpError, isOffline } from './api.ts';

/**
 * The library kept on this device. Every screen reads and writes here, so it works without a connection;
 * changes are uploaded in the background. The server's rules for clashes are in server/sync.ts.
 */
type Common = {
  pk: string; userId: number; uid: string;
  id: number | null;      // the server's id, once uploaded
  base: number;           // the server revision this copy is based on
  at: number;             // songs: when added. Setlists: when last changed
  edit: string | null;    // set while there is a change to upload; new for every change
  deleted: boolean;
  problem?: string;       // why the server refused it
};
type SongRec = Common & { kind: 'song'; data: SongData };
type ListRec = Common & { kind: 'setlist'; data: SetlistData };
type Rec = SongRec | ListRec;

export type LocalSong = SongData & { uid: string; base: number; createdAt: number; pending: boolean; problem?: string };
export type LocalSummary = { uid: string; title: string; artist: string; key: string | null; minor: boolean; createdAt: number; pending: boolean };
export type LocalSetlist = SetlistData & { uid: string; at: number; pending: boolean };
export type SyncState = 'ok' | 'syncing' | 'offline' | 'signedOut';

const records = new Map<string, Rec>();
const words = new WeakMap<SongData, string>();
const listeners = new Set<() => void>();
let user = 0, synced = 0, version = 0, state: SyncState = 'ok', onClash: (title: string) => void = () => {};
const changed = () => { version++; for (const l of listeners) l(); };
const setState = (s: SyncState) => { if (s !== state) { state = s; changed(); } };
const uuid = () => {
  if (crypto.randomUUID) return crypto.randomUUID(); // needs https or localhost
  const h = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

// ---- Storage on this device ----
let opening: Promise<IDBDatabase | null> | undefined;
/** Null where the browser blocks storage. The app then works online only. */
const database = () => opening ??= new Promise((ok) => {
  try {
    const r = indexedDB.open('fireslides', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('records', { keyPath: 'pk' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(null);
  } catch { ok(null); }
});
const ask = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
async function write(fn: (records: IDBObjectStore, meta: IDBObjectStore) => void) {
  const db = await database();
  if (!db) return;
  await new Promise<void>((ok, fail) => {
    const t = db.transaction(['records', 'meta'], 'readwrite');
    fn(t.objectStore('records'), t.objectStore('meta'));
    t.oncomplete = () => ok();
    t.onerror = t.onabort = () => fail(new Error('This device is out of storage space, so that could not be saved.'));
  });
}
async function read<T>(store: 'records' | 'meta', key?: string): Promise<T | undefined> {
  const db = await database();
  if (!db) return undefined;
  const s = db.transaction(store).objectStore(store);
  return ask(key === undefined ? s.getAll() : s.get(key)) as Promise<T>;
}
let device = '';
async function deviceId() {
  device ||= (await read<string>('meta', 'device')) ?? '';
  if (!device) { device = uuid(); await write((_r, m) => m.put(device, 'device')); }
  return device;
}

// Other tabs of the app share this storage.
const tabs = 'BroadcastChannel' in globalThis ? new BroadcastChannel('fireslides') : null;
if (tabs) tabs.onmessage = (e) => { if (e.data === 'signed-out') location.reload(); else if (user) void load(); };

let saving = 0;
async function load() {
  let all: Rec[];
  do { all = (await read<Rec[]>('records')) ?? []; } while (saving); // reading must not undo a save in progress
  records.clear();
  for (const r of all) if (r.userId === user) records.set(r.uid, r);
  changed();
}
async function save(...recs: Rec[]) {
  for (const r of recs) records.set(r.uid, r);
  changed();
  saving++;
  try { await write((s) => { for (const r of recs) s.put(r); }); } finally { saving--; }
  tabs?.postMessage('changed');
}

// ---- Opening and closing ----
export async function openLibrary(userId: number, clash: (title: string) => void) {
  onClash = clash;
  if (user === userId) { void sync(); return; }
  user = userId;
  const all = (await read<Rec[]>('records')) ?? [];
  // Someone else used this device and their sign-in ran out. Keep only what they have not uploaded.
  const stale = all.filter((r) => r.userId !== userId && !r.edit);
  if (stale.length) await write((s, m) => { for (const r of stale) { s.delete(r.pk); m.delete('since-' + r.userId); } });
  await load();
  void navigator.storage?.persist?.().catch(() => {});
  await Promise.race([sync(), new Promise((r) => setTimeout(r, records.size ? 0 : 8000))]);
}
/** Remove this person's songs from the device. */
export async function clearLibrary() {
  const id = user;
  user = synced = 0;
  records.clear();
  await running;
  const mine = ((await read<Rec[]>('records')) ?? []).filter((r) => r.userId === id).map((r) => r.pk);
  await write((s, m) => { for (const pk of mine) s.delete(pk); m.delete('since-' + id); });
  changed();
  tabs?.postMessage('signed-out');
}

// ---- Reading ----
const live = <K extends Rec['kind']>(kind: K) => [...records.values()].filter((r) => r.kind === kind && !r.deleted) as Extract<Rec, { kind: K }>[];
const find = (kind: Rec['kind'], ref: string) => {
  const r = records.get(ref) ?? [...records.values()].find((x) => x.kind === kind && String(x.id) === ref); // older links use the server's id
  return r && r.kind === kind && !r.deleted ? r : null;
};
export function songs(q = ''): LocalSummary[] {
  const want = q.trim().toLowerCase();
  const text = (d: SongData) => {
    let t = words.get(d);
    if (t === undefined) words.set(d, t = `${d.title}\n${d.artist}\n${plainLyrics(d.sheet)}`.toLowerCase());
    return t;
  };
  return live('song').filter((r) => !want || text(r.data).includes(want))
    .map((r) => ({ uid: r.uid, title: r.data.title, artist: r.data.artist, key: effectiveKey(r.data), minor: isMinorKey(r.data.key), createdAt: r.at, pending: !!r.edit }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}
export function song(ref: string): LocalSong | null {
  const r = find('song', ref) as SongRec | null;
  return r && { ...r.data, uid: r.uid, base: r.base, createdAt: r.at, pending: !!r.edit, problem: r.problem };
}
const toList = (r: ListRec): LocalSetlist => ({ uid: r.uid, name: r.data.name, at: r.at, pending: !!r.edit, items: r.data.items.filter((i) => find('song', i.song)) });
export const setlists = () => live('setlist').map(toList).sort((a, b) => b.at - a.at);
export function setlist(ref: string): LocalSetlist | null {
  const r = find('setlist', ref) as ListRec | null;
  return r && toList(r);
}
export const setlistsUsing = (uid: string) => setlists().filter((l) => l.items.some((i) => i.song === uid)).length;
const unsent = () => [...records.values()].filter((r) => r.edit);
/** This library has been compared with the server's since the app was opened. */
export const isSynced = () => !!user && synced === user;
export const pendingCount = () => unsent().length;

/** Re-render when the library or its connection changes. */
export function useLibrary() {
  useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => version);
  return { state, pending: pendingCount() };
}

// ---- Changing ----
async function put(kind: Rec['kind'], uid: string | null, data: SongData | SetlistData, base = Infinity): Promise<string> {
  const old = uid ? records.get(uid) : undefined, id = uid ?? uuid(), now = Date.now();
  await save({ pk: `${user}/${id}`, userId: user, uid: id, id: old?.id ?? null, base: Math.min(base, old?.base ?? 0),
    at: kind === 'song' && old ? old.at : now, deleted: false, kind, data, edit: uuid() } as Rec);
  soon();
  return id;
}
const songFields = (s: SongData): SongData => ({ title: s.title.trim() || 'Untitled', artist: s.artist, key: s.key, playKey: s.playKey,
  playNotation: s.playNotation, tempo: s.tempo, notes: s.notes, sheet: s.sheet, original: s.original,
  ...(s.credits?.trim() && { credits: s.credits.trim() }) });
/** `base` is the version an edit started from, so that a change arriving meanwhile is not overwritten. */
export const saveSong = (uid: string | null, s: SongData, base?: number) => put('song', uid, songFields(s), base);
export const saveSetlist = (uid: string | null, l: SetlistData) => put('setlist', uid, { name: l.name.trim(), items: l.items });
export async function remove(uid: string) {
  const r = records.get(uid);
  if (!r) return;
  // It may already have reached the server without us hearing back, so always tell the server.
  await save({ ...r, deleted: true, edit: uuid(), problem: undefined });
  soon();
}

// ---- Uploading and downloading ----
const BATCH = 1_000_000; // characters
let running: Promise<void> | null = null, again = false, timer: ReturnType<typeof setTimeout> | undefined;
const soon = (ms = 300) => { clearTimeout(timer); timer = setTimeout(() => void sync(), ms); };

/** Send what is waiting and fetch what is new. Never throws; the result shows in `state`. */
export function sync(): Promise<void> {
  if (!user) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      try {
        const go = () => exchange(user);
        // One tab at a time.
        await (navigator.locks ? navigator.locks.request('fireslides-sync', go) : go());
        setState('ok');
      } catch (e) {
        if (e instanceof HttpError && e.status === 401) setState('signedOut');
        else { setState('offline'); if (!isOffline(e)) console.error(e); soon(15_000); }
      }
    } while (again && state === 'ok');
  })().finally(() => { running = null; });
  return running;
}

async function exchange(me: number) {
  const sent = unsent().filter((r) => !r.problem).sort((a, b) => Number(a.kind === 'setlist') - Number(b.kind === 'setlist'));
  if (sent.length) setState('syncing');
  let since = (await read<number>('meta', 'since-' + me)) ?? 0;
  do {
    const batch: Rec[] = [], changes: Change[] = [];
    for (let size = 0; sent.length && batch.length < 200;) {
      const r = sent[0];
      const c = { kind: r.kind, uid: r.uid, base: r.base, createdAt: r.at, data: r.deleted ? null : r.data } as Change;
      size += JSON.stringify(c).length;
      if (batch.length && size > BATCH) break;
      batch.push(r); changes.push(c); sent.shift();
    }
    const res = await api<SyncResponse>('POST', '/sync', { device: await deviceId(), since, changes });
    if (user !== me) return;
    await take(me, res, batch, since);
    since = res.rev;
  } while (sent.length);
  if (synced !== me) { synced = me; changed(); }
}

async function take(me: number, res: SyncResponse, sent: Rec[], since: number) {
  const put = new Map<string, Rec>(), drop = new Set<string>();
  const now = (uid: string) => put.get(uid) ?? (drop.has(uid) ? undefined : records.get(uid));
  const clashes: string[] = [];
  for (const [i, r] of res.results.entries()) {
    // Songs were put first when sending, and the server answers in the same order.
    const was = sent[i], cur = now(r.uid);
    if (!cur) continue;
    if (r.status === 'conflict') clashes.push(was.kind === 'song' ? was.data.title : was.data.name);
    if (cur.edit !== was.edit) continue; // changed again meanwhile, so it still has to be sent
    if (r.status === 'rejected') put.set(cur.uid, { ...cur, problem: r.message });
    else if (cur.deleted) drop.add(cur.uid);
    else put.set(cur.uid, { ...cur, edit: null, problem: undefined });
  }
  const got = [...res.songs.map((s) => ({ ...s, kind: 'song' as const })), ...res.setlists.map((s) => ({ ...s, kind: 'setlist' as const }))];
  for (const s of got) {
    const cur = now(s.uid);
    if (cur?.edit) {
      // Keep the unsent change. Only if the server took our earlier version is it now based on the new one.
      const mine = res.results.some((r) => r.uid === s.uid && r.status === 'ok');
      put.set(s.uid, { ...cur, id: s.id, base: mine ? s.rev : cur.base });
    } else {
      drop.delete(s.uid);
      put.set(s.uid, { pk: `${me}/${s.uid}`, userId: me, uid: s.uid, id: s.id, base: s.rev, at: s.at, edit: null, deleted: false, kind: s.kind, data: s.data } as Rec);
    }
  }
  for (const uid of res.deleted) if (!got.some((s) => s.uid === uid) && now(uid) && !now(uid)!.edit) { put.delete(uid); drop.add(uid); }
  if (res.full && since > 0) {
    // The server went back to a backup. Send it anything it has lost.
    const has = new Set([...got.map((s) => s.uid), ...res.deleted]);
    for (const r of records.values()) if (!has.has(r.uid) && !now(r.uid)?.edit && !drop.has(r.uid)) { put.set(r.uid, { ...r, base: 0, edit: uuid() }); again = true; }
  }
  const seen = new Map([...put.keys(), ...drop].map((uid) => [uid, records.get(uid)?.edit ?? null]));
  for (const r of put.values()) records.set(r.uid, r);
  for (const uid of drop) records.delete(uid);
  let missed = false;
  await write((s, m) => {
    for (const [uid, edit] of seen) {
      const pk = `${me}/${uid}`, r = s.get(pk);
      r.onsuccess = () => {
        // Another tab may have changed it a moment ago. Its change stays, and is uploaded next.
        if (r.result && (r.result.edit ?? null) !== edit) missed = true;
        else if (put.has(uid)) s.put(put.get(uid)!); else s.delete(pk);
      };
    }
    m.put(res.rev, 'since-' + me);
  });
  if (missed) { await load(); again = true; }
  if (seen.size) { changed(); tabs?.postMessage('changed'); }
  clashes.forEach((t) => onClash(t));
}

/** The server's id for something, uploading it first. For features that need a connection, such as rooms. */
export async function serverId(uid: string): Promise<number> {
  await sync();
  const r = records.get(uid);
  if (!r?.id || r.edit) throw new Error(r?.problem ?? 'This needs a connection. Try again when you’re back online.');
  return r.id;
}

export function useAutoSync() {
  useEffect(() => {
    const go = () => { if (document.visibilityState === 'visible') void sync(); };
    const off = () => setState('offline');
    const every = setInterval(go, 60_000);
    addEventListener('online', go); addEventListener('offline', off); document.addEventListener('visibilitychange', go);
    return () => { clearInterval(every); removeEventListener('online', go); removeEventListener('offline', off); document.removeEventListener('visibilitychange', go); };
  }, []);
}
