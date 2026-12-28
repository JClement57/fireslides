import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { settle, song, startApp } from './helpers.ts';

const app = await startApp();
after(() => app.close());

async function setup(n: string) {
  const host = app.browser(), mus = app.browser();
  await host.signup(`host${n}`); await mus.signup(`mus${n}`);
  const a = (await host.call('POST', '/songs', song('Song A'))).data;
  const b = (await mus.call('POST', '/songs', song('Song B', 'D   A\nHoly holy'))).data;
  const list = (await host.call('POST', '/setlists', { name: 'Night', items: [{ songId: a.id, key: 'A' }] })).data;
  const code = (await host.call('POST', '/rooms', { setlistId: list.id })).data.code;
  const h = await host.room(code, 'Host', 'musician');
  const m = await mus.room(code, 'Mia', 'musician');
  const g = await app.browser().room(code, 'Gus', 'musician');
  const s = await app.browser().room(code, 'Sam', 'singer');
  return { host, mus, code, h, m, g, s, b };
}

test('a guest musician adds from another musician; singers get no chords', async () => {
  const { h, m, g, s, b } = await setup('1');
  assert.equal(h.state!.me.isHost, true);
  assert.equal(h.state!.queue[0].key, 'A');
  assert.equal(s.state!.people.length, 4);
  const lib = await g.act('library', { q: '' });
  assert.deepEqual(lib.map((x: any) => [x.title, x.owner]), [['Song A', 'Host'], ['Song B', 'Mia']]);
  await g.act('add', { songId: b.id, ownerId: lib[1].ownerId, key: 'E', next: true });
  for (const p of [h, m, g, s]) assert.equal(p.state!.queue[1].title, 'Song B');
  assert.equal(m.state!.queue[1].key, 'E');
  assert.ok(!s.raw.some((r) => r.includes('"sym"')));
  await assert.rejects(s.act('library'), /Only musicians/);
  await assert.rejects(s.act('add', { songId: b.id, ownerId: lib[1].ownerId }), /Only musicians/);

  m.ws.close(); await settle();
  assert.equal((await g.act('library')).length, 1);
  await assert.rejects(g.act('add', { songId: b.id, ownerId: lib[1].ownerId }), /no longer available/);
  assert.ok(g.songs[g.state!.queue[1].id].sheet.sections[0].lines[0].chords.length);
  await s.act('role', { role: 'musician' });
  assert.ok(s.songs[s.state!.queue[0].id].sheet.sections[0].lines[0].chords.length);
});

test('permissions, co-leading, key changes and removal', async () => {
  const { h, m, g, s, b, code } = await setup('2');
  const [first] = h.state!.queue;
  for (const act of ['current', 'move', 'key', 'remove']) await assert.rejects(g.act(act, { id: first.id, key: 'D', to: 0 }));
  await assert.rejects(m.act('end')); await assert.rejects(m.act('kick', { id: g.state!.me.id }));
  await assert.rejects(m.act('constructor'));
  await m.act('add', { songId: b.id, ownerId: (await m.act('library', { q: 'Song B' }))[0].ownerId, key: 'D' });
  await h.act('coLeader', { id: g.state!.me.id, on: true });
  await g.act('key', { id: first.id, key: 'D' });
  assert.equal(m.state!.queue[0].key, 'D');
  assert.ok(m.notices.some((n) => n.includes('now in D')) && !s.notices.some((n) => n.includes('now in')));
  await g.act('current', { id: g.state!.queue[1].id });
  await assert.rejects(g.act('remove', { id: m.state!.queue[1].id }), /only remove songs you added/);
  await m.act('remove', { id: m.state!.queue[1].id });
  assert.equal(h.state!.currentId, first.id);
  await h.act('kick', { id: g.state!.me.id });
  assert.equal(g.closed, 'removed');
  assert.equal((await app.browser().room(code, 'Gus', 'musician', g.token)).closed, 'removed');
});

test('reconnecting keeps identity; ending closes and saves', async () => {
  const { host, h, m, b, code } = await setup('3');
  await m.act('add', { songId: b.id, ownerId: (await m.act('library', { q: 'Song B' }))[0].ownerId, key: 'F' });
  h.ws.close(); await settle();
  assert.equal(m.closed, '');
  const h2 = await host.room(code, '', 'singer', h.token);
  assert.deepEqual([h2.state!.me.id, h2.state!.me.role, h2.state!.canLead], [h.state!.me.id, 'musician', true]);
  await h2.act('end');
  assert.equal(m.closed, 'ended');
  assert.equal((await app.browser().call('GET', `/rooms/${code}`)).data.status, 'ended');
  assert.equal((await app.browser().room(code, 'x', 'singer')).closed, 'ended');
  assert.equal((await app.browser().call('POST', `/rooms/${code}/setlist`)).status, 403);
  const saved = (await host.call('POST', `/rooms/${code}/setlist`)).data;
  assert.deepEqual(saved.items.map((i: any) => i.key), ['A', 'F']);
  assert.equal((await host.call('GET', `/songs/${saved.items[1].songId}`)).data.title, 'Song B');
});

test('rooms expire after 12 idle hours', { skip: !!process.env.TEST_URL && 'needs to change the clock' }, async () => {
  const { h, code } = await setup('4');
  app.clock.offset = 11.9 * 3600_000;
  assert.equal((await app.browser().call('GET', `/rooms/${code}`)).data.status, 'open');
  app.clock.offset = 12.1 * 3600_000;
  assert.equal((await app.browser().call('GET', `/rooms/${code}`)).data.status, 'ended');
  await settle();
  assert.equal(h.closed, 'ended');
  app.clock.offset = 0;
});

test('fifty people hear about a song change quickly', async () => {
  const { h, code } = await setup('5');
  const crowd = await Promise.all(Array.from({ length: 50 }, (_, i) => app.browser().room(code, `P${i}`, 'singer')));
  const lib = await h.act('library');
  await h.act('add', { songId: lib[0].id, ownerId: lib[0].ownerId, key: 'G' });
  const t = Date.now();
  await h.act('current', { id: h.state!.queue[1].id });
  while (!crowd.every((c) => c.state!.currentId === h.state!.queue[1].id)) { await settle(); assert.ok(Date.now() - t < 2000); }
});

test('singers suggest songs; the same song is counted once with everyone who wants it', async () => {
  const { h, m, g, s, b, code } = await setup('6');
  const t = await app.browser().room(code, 'Tia', 'singer');
  await s.act('suggest', { title: ' Way   Maker ' });
  await s.act('suggest', { title: 'Holy Forever', artist: 'Chris Tomlin' });
  await t.act('suggest', { title: 'holy forever (live)' });
  await s.act('suggest', { title: 'Holy Forever' }); // asking twice changes nothing
  for (const p of [h, m, g, s, t]) assert.deepEqual(p.state!.suggestions.map((x) => [x.title, x.artist, x.by]),
    [['Holy Forever', 'Chris Tomlin', ['Sam', 'Tia']], ['Way Maker', '', ['Sam']]]);
  assert.deepEqual([s, t, g].map((p) => p.state!.suggestions[1].mine), [true, false, false]);

  await assert.rejects(g.act('suggest', { title: 'X' }), /Musicians can add/);
  await assert.rejects(s.act('suggest', { title: '  ' }), /Enter the name/);
  await assert.rejects(s.act('suggest', { title: 'song a' }), /already in tonight/);
  await assert.rejects(t.act('dismiss', { id: s.state!.suggestions[0].id }), /Only the host/);

  const way = s.state!.suggestions[1].id;
  await t.act('want', { id: way, on: true });
  assert.deepEqual(h.state!.suggestions[1].by, ['Sam', 'Tia']);
  await s.act('want', { id: way, on: false }); await t.act('want', { id: way, on: false });
  assert.equal(h.state!.suggestions.length, 1);
  await assert.rejects(s.act('want', { id: way, on: true }), /has gone/);

  // Adding a song by its title, or for a suggestion with a different title, settles it.
  await t.act('suggest', { title: 'song b' }); await s.act('suggest', { title: 'That holy one' });
  const lib = await h.act('library', { q: 'Song B' });
  await h.act('add', { songId: b.id, ownerId: lib[0].ownerId, suggestion: h.state!.suggestions.find((x) => x.title === 'That holy one')!.id });
  assert.deepEqual(h.state!.suggestions.map((x) => x.title), ['Holy Forever']);
  assert.ok(t.notices.some((n) => n.includes('which you suggested')) && !g.notices.some((n) => n.includes('which you suggested')));

  await h.act('kick', { id: t.state!.me.id });
  assert.deepEqual(h.state!.suggestions[0].by, ['Sam']);
  await h.act('dismiss', { id: h.state!.suggestions[0].id });
  assert.equal(s.state!.suggestions.length, 0);
  for (let i = 0; i < 10; i++) await s.act('suggest', { title: `Wish ${i}` });
  await assert.rejects(s.act('suggest', { title: 'One more' }), /up to 10/);
});
