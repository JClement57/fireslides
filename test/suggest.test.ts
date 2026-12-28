import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sameSuggestion, sameTitle } from '../shared/suggest.ts';

test('titles match despite how people type them', () => {
  for (const [a, b] of [['10,000 Reasons (Bless the Lord)', '10000 reasons'], ['You’re Worthy', "youre worthy"], ['The Blessing', 'Blessing'], ['Gloria à Dieu', 'gloria a dieu'], ['Love & Grace', 'love and grace'], ['The', 'the']])
    assert.ok(sameTitle(a, b), `${a} / ${b}`);
  for (const [a, b] of [['Holy', 'Holy Forever'], ['主恩典', '主禱文'], ['(Intro)', '(Outro)'], ['!!!', '???']]) assert.ok(!sameTitle(a, b), `${a} / ${b}`);
  assert.ok(sameSuggestion({ title: 'King', artist: '' }, { title: 'king', artist: 'Ann' }));
  assert.ok(!sameSuggestion({ title: 'King', artist: 'Bo' }, { title: 'king', artist: 'Ann' }));
});
