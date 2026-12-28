import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cardFor, EXAMPLE_SONG, type Stage } from '../client/src/tutorialSteps.ts';
import { parseSheet } from '../shared/parse.ts';
import { allSymbols } from '../shared/sheet.ts';

const at = (stage: Stage, path: string, more = {}) => cardFor(stage, { path, hosting: false, offline: false, ...more });

test('the tutorial points at the next thing to press, wherever the person is', () => {
  const targets = (stage: Stage) => ['/', '/songs/new', '/songs/a', '/setlists', '/setlists/a'].map((p) => at(stage, p)?.target);
  assert.deepEqual(targets('song'), ['add-song', 'new-song', 'songs', 'songs', 'songs']);
  assert.deepEqual(targets('setlist'), ['setlists', 'setlists', 'setlists', 'new-setlist', 'add-to-setlist']);
  assert.deepEqual(targets('room'), ['setlists', 'setlists', 'setlists', 'setlist-list', 'open-room']);
});

test('hosting a room shows inviting, then leading, and earlier steps stay out of the way', () => {
  const room = (stage: Stage) => at(stage, '/room/ABC', { hosting: true });
  assert.equal(room('room')?.target, 'invite');
  assert.equal(room('room')?.last, undefined);
  assert.equal(room('lead')?.last, true);
  assert.equal(room('song'), null);
  assert.equal(room('setlist'), null);
  assert.equal(at('lead', '/'), null);
});

test('without a connection the hosting step can still be finished', () => {
  const card = at('room', '/setlists/a', { offline: true });
  assert.equal(card?.target, undefined);
  assert.equal(card?.last, true);
});

test('the example song reads cleanly', () => {
  const r = parseSheet(EXAMPLE_SONG);
  assert.deepEqual(r.flags, []);
  assert.equal(r.title, 'Amazing Grace');
  assert.ok(allSymbols(r.sheet).length > 8);
});
