import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID as uuid } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../server/db.ts';
import { sqliteFile } from '../server/sqlite.ts';
import type { Change, SyncResponse } from '../shared/sync.ts';
import { song, startApp } from './helpers.ts';

const app = await startApp();
after(() => app.close());

async function account(name: string) {
  const b = app.browser();
  await b.signup(name);
  /** A device that remembers what it last saw. */
  const device = () => {
    const d: { id: string; since: number; sync(c?: Change[], since?: number): Promise<SyncResponse> } = { id: uuid(), since: 0, async sync(changes: Change[] = [], since = d.since): Promise<SyncResponse> {
      const r = await b.call('POST', '/sync', { device: d.id, since, changes });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      d.since = r.data.rev;
      return r.data;
    } };
    return d;
  };
  return { ...b, device };
}
const put = (uid: string, base: number, title: string, text?: string): Change => ({ kind: 'song', uid, base, data: song(title, text) as any });
const titles = (r: SyncResponse) => r.songs.map((s) => s.data.title).sort();

test('a song made offline reaches other devices once, even if replies are lost', async () => {
  const a = await account('ann'), one = a.device(), two = a.device(), uid = uuid();
  const first = await one.sync([put(uid, 0, 'Mine')]);
  assert.equal(first.results[0].status, 'ok');
  assert.equal(first.songs[0].uid, uid);
  // The reply never arrived, and the song was edited again before the retry.
  const again = await one.sync([put(uid, 0, 'Mine, edited')], 0);
  assert.equal(again.results[0].status, 'ok');
  assert.deepEqual(titles(await two.sync()), ['Mine, edited']);
  assert.deepEqual((await two.sync()).songs, []);
  assert.equal((await a.call('GET', '/songs')).data.length, 1);
  // Other people see nothing.
  assert.equal((await (await account('zoe')).device().sync()).songs.length, 0);
});

test('editing the same song on two devices keeps both versions', async () => {
  const a = await account('bea'), one = a.device(), two = a.device(), uid = uuid();
  const base = (await one.sync([put(uid, 0, 'Song')])).songs[0].rev;
  await two.sync();
  await one.sync([put(uid, base, 'Song', 'G\nFrom one')]);
  const change = put(uid, base, 'Song', 'G\nFrom two');
  assert.equal((await two.sync([change])).results[0].status, 'conflict');
  await two.sync([change], 0); // sent twice makes one copy
  const all = await one.sync([], 0);
  assert.deepEqual(titles(all), ['Song', 'Song (other version)']);
  assert.equal(all.songs.find((s) => s.uid === uid)!.data.original, 'G\nFrom one');
  // The same edit on both is not a clash.
  const now = all.songs.find((s) => s.uid === uid)!.rev;
  await one.sync([put(uid, now, 'Same')]);
  assert.equal((await two.sync([put(uid, now, 'Same')])).results[0].status, 'ok');
});

test('deletions spread and stay deleted, but never destroy an edit', async () => {
  const a = await account('cal'), one = a.device(), two = a.device(), x = uuid(), y = uuid();
  const made = await one.sync([put(x, 0, 'X'), put(y, 0, 'Y')]);
  const rev = (uid: string) => made.songs.find((s) => s.uid === uid)!.rev;
  await two.sync();
  await one.sync([{ kind: 'song', uid: x, base: rev(x), data: null }]);
  assert.deepEqual((await two.sync()).deleted, [x]);
  await one.sync([put(x, 0, 'X')]); // a late retry of the first upload
  assert.equal((await a.call('GET', '/songs')).data.length, 1);
  // Edited on one device, deleted on the other: the edit wins, whichever arrives first.
  await one.sync([put(y, rev(y), 'Y edited')]);
  assert.deepEqual(titles(await two.sync([{ kind: 'song', uid: y, base: rev(y), data: null }])), ['Y edited']);
  const y2 = (await one.sync([], 0)).songs[0].rev;
  await one.sync([{ kind: 'song', uid: y, base: y2, data: null }]);
  await two.sync([put(y, y2, 'Y again')]);
  assert.deepEqual(titles(await one.sync([], 0)), ['Y again']);
});

test('setlists sync with the songs they use, and deleting a song does not cause a clash', async () => {
  const a = await account('dee'), one = a.device(), two = a.device(), x = uuid(), y = uuid(), l = uuid();
  const list = (items: string[], base = 0, name = 'Fri'): Change => ({ kind: 'setlist', uid: l, base, data: { name, items: items.map((s) => ({ song: s, key: 'D' })) } });
  const r = await one.sync([list([x, y, x, uuid()]), put(x, 0, 'X'), put(y, 0, 'Y')]);
  assert.deepEqual(r.setlists[0].data.items.map((i) => i.song), [x, y, x]);
  await two.sync();
  await one.sync([{ kind: 'song', uid: x, base: r.rev, data: null }]);
  const s = await two.sync([list([y, x, y], r.setlists[0].rev, 'Friday')]);
  assert.equal(s.results[0].status, 'ok');
  assert.deepEqual([s.setlists.length, s.setlists[0].data.name, s.setlists[0].data.items.length], [1, 'Friday', 2]);
  // Rooms use the same setlist.
  const { code } = (await a.call('POST', '/rooms', { setlistId: s.setlists[0].id })).data;
  const host = await a.room(code, 'dee', 'musician');
  assert.deepEqual(host.state!.queue.map((q) => q.title), ['Y', 'Y']);
  host.ws.close();
});

test('songs added outside syncing reach devices, and bad changes do not block good ones', async () => {
  const a = await account('eve'), one = a.device();
  await one.sync();
  const s = (await a.call('POST', '/songs', song('From a room'))).data;
  assert.deepEqual((await one.sync()).songs.map((x) => x.uid), [s.uid]);
  const r = await one.sync([{ kind: 'song', uid: uuid(), base: 0, data: { title: 'bad' } as any }, put(uuid(), 0, 'Good'), { kind: 'song', uid: 'nope', base: 0, data: null }]);
  assert.deepEqual(r.results.map((x) => x.status), ['rejected', 'ok', 'rejected']);
  assert.equal((await a.call('POST', '/sync', { device: 'x', since: 0, changes: [] })).status, 400);
  assert.equal((await app.browser().call('POST', '/sync', {})).status, 401);
  assert.equal((await one.sync([], 9999)).full, true); // the server was restored from a backup
});

test('an older database is upgraded without changing anything in it', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'fs-')), 'old.db');
  const old = new DatabaseSync(path);
  old.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, pass TEXT NOT NULL);
    CREATE TABLE songs (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, title TEXT NOT NULL, artist TEXT NOT NULL, key TEXT, lyrics TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE setlists (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, name TEXT NOT NULL, items TEXT NOT NULL, updated_at INTEGER NOT NULL);
    INSERT INTO users VALUES (4, 'a@b.c', 'A', 'x'); INSERT INTO setlists VALUES (2, 4, 'L', '[{"songId":9,"key":"D"}]', 5);`);
  const data = JSON.stringify(song('Old'));
  old.prepare('INSERT INTO songs VALUES (9, 4, ?, ?, NULL, ?, ?, 1)').run('Old', '', '', data);
  old.close();
  let uid = '';
  for (let i = 0; i < 2; i++) {
    const db = openDb(sqliteFile(path)), r = db.raw.prepare('SELECT * FROM songs').get() as any;
    assert.deepEqual([r.id, r.data, r.created_at], [9, data, 1]);
    assert.match(r.uid, /^[0-9a-f-]{36}$/);
    if (i) assert.equal(r.uid, uid);
    uid = r.uid;
    assert.deepEqual(db.setlist(2, 4)!.items, [{ songId: 9, key: 'D' }]);
    db.raw.close();
  }
  const newer = new DatabaseSync(path);
  newer.exec('PRAGMA user_version = 999');
  newer.close();
  assert.throws(() => openDb(sqliteFile(path)), /newer version/);
});
