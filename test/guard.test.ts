import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './helpers.ts';

const open = await startApp();
const app = await startApp({ publicUrl: 'https://songs.example.com', inviteCode: 'campfire', version: 'v9.9.9' });
after(() => { open.close(); app.close(); });
const from = (ip: string) => app.browser({ 'x-forwarded-for': `6.6.6.6, ${ip}` }); // visitors can fake all but the last

test('status, invite codes and public links', async () => {
  assert.deepEqual((await app.browser().call('GET', '/status')).data, { version: 'v9.9.9', inviteOnly: true });
  assert.equal((await open.browser().call('GET', '/status')).data.inviteOnly, false);
  const b = from('1.1.1.1');
  assert.equal((await b.signup('ann')).status, 403);
  assert.equal((await b.signup('ann', { invite: 'wrong' })).status, 403);
  assert.equal((await b.signup('ann', { invite: ' campfire ' })).status, 200);
  const { code } = (await b.call('POST', '/rooms', {})).data;
  assert.equal((await b.call('GET', `/rooms/${code}`)).data.joinUrl, `https://songs.example.com/room/${code}`);
});

test('guessing is limited per visitor, without affecting anyone else', async () => {
  const bad = from('2.2.2.2'), good = from('3.3.3.3');
  const last = async (n: number, fn: () => Promise<{ status: number }>) => { let s = 0; for (let i = 0; i < n; i++) s = (await fn()).status; return s; };
  assert.equal(await last(60, () => bad.call('GET', '/rooms/ZZZZZZ')), 404);
  assert.equal(await last(1, () => bad.call('GET', '/rooms/ZZZZZZ')), 429);
  assert.equal((await good.call('GET', '/rooms/ZZZZZZ')).status, 404);
  assert.equal(await last(11, () => bad.signup('x', { invite: 'no' })), 429);
  assert.equal((await good.signup('bea', { invite: 'campfire' })).status, 200);
  assert.equal(await last(9, () => bad.call('POST', '/login', { email: 'bea@example.com', password: 'nope' })), 429);
  assert.equal((await good.call('POST', '/login', { email: 'bea@example.com', password: 'test-pass-123' })).status, 200);
});
