import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { song, startApp } from './helpers.ts';

const app = await startApp();
after(() => app.close());

test('accounts', async () => {
  const b = app.browser();
  assert.equal((await b.call('GET', '/songs')).status, 401);
  assert.equal((await b.signup('ann')).status, 200);
  assert.equal((await b.call('GET', '/me')).data.name, 'ann');
  assert.equal((await app.browser().signup('ann')).status, 409);
  await b.call('POST', '/logout');
  assert.equal((await b.call('GET', '/me')).data, null);
  assert.equal((await b.call('POST', '/login', { email: 'ANN@example.com', password: 'wrong' })).status, 401);
  assert.equal((await b.call('POST', '/login', { email: 'ANN@example.com', password: 'test-pass-123' })).status, 200);
});

test('songs are private, searchable by lyrics, and leave setlists when deleted', async () => {
  const b = app.browser(), other = app.browser();
  await b.signup('ben'); await other.signup('cat');
  const s = (await b.call('POST', '/songs', song('100% Grace'))).data;
  const t = (await b.call('POST', '/songs', song('Other', 'words only'))).data;
  assert.equal((await b.call('GET', '/songs?q=hello')).data.length, 1);
  assert.equal((await b.call('GET', '/songs?q=%25')).data.length, 1);
  assert.equal((await other.call('GET', `/songs/${s.id}`)).status, 404);
  assert.equal((await other.call('PUT', `/songs/${s.id}`, { title: 'x' })).status, 404);
  await other.call('DELETE', `/songs/${s.id}`);
  assert.equal((await b.call('GET', `/songs/${s.id}`)).status, 200);
  assert.equal((await b.call('POST', '/songs', { title: 'bad' })).status, 400);
  assert.equal((await b.call('PUT', `/songs/${s.id}`, { playKey: 'A' })).data.sheet.sections.length, 1);

  const l = (await b.call('POST', '/setlists', { name: 'Fri', items: [{ songId: s.id, key: 'D' }, { songId: t.id, key: null }, { songId: s.id, key: 'E' }] })).data;
  assert.equal(l.items.length, 3);
  assert.equal((await b.call('GET', `/songs/${s.id}`)).data.key, 'G');
  assert.equal((await b.call('GET', '/songs')).data.find((x: any) => x.id === s.id).setlists, 1);
  await b.call('DELETE', `/songs/${s.id}`);
  assert.deepEqual((await b.call('GET', `/setlists/${l.id}`)).data.items, [{ songId: t.id, key: null }]);
  assert.equal((await other.call('POST', '/setlists', { name: 'steal', items: [{ songId: t.id }] })).data.items.length, 0);
});
